import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { MarketplaceDatabase } from './db/database.js';
import { getEffectiveProductPrice, slugify } from './db/database.js';
import {
  buildStripeCheckoutRedirectUrl,
  createDirectStripeCheckoutSession,
  getStripeClient,
  processVerifiedStripeWebhook,
  resolveProductStripeLink,
  validateStripePaymentLink,
} from './stripe/stripeService.js';
import { createMailer } from './email/mailer.js';
import {
  createRequireRolesMiddleware,
  createRequireStaffMiddleware,
  ROLE_PERMISSIONS,
  verifyFirebaseStaffToken,
  type AuthenticatedStaff,
  type VerifyTokenFn,
} from './auth/verifyFirebase.js';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  getConfiguredAdminEmail,
  hasEnvAdminPassword,
  hashAdminPassword,
  isAdminSessionTokenFormat,
  isPublicAdminClaimDisabled,
  issueAdminSessionToken,
  recordFailedLogin,
  revokeAdminToken,
  verifyAdminPasswordHash,
  verifyAdminSessionToken,
  verifyEnvAdminCredentials,
} from './auth/adminAuth.js';
import {
  renderMarketplaceHtml,
  renderRobotsTxt,
  renderSitemapXml,
} from './seo/pageRenderer.js';
import type { AdminStaffUser, DeliveryStatus, PaymentStatus, Product, ProductBadge } from './types/marketplace.js';

export interface CreateAppOptions {
  db: MarketplaceDatabase;
  rootDir: string;
  authVerifier?: VerifyTokenFn;
  webhookSecret?: string;
}

const VALID_PAYMENT_STATUSES: PaymentStatus[] = [
  'Awaiting Payment',
  'Payment Verification Pending',
  'Paid',
  'Payment Failed',
  'Refunded',
];

const VALID_DELIVERY_STATUSES: DeliveryStatus[] = [
  'Pending Payment',
  'Onboarding Ready',
  'Documents Requested',
  'In Progress',
  'Completed',
  'On Hold',
  'Cancelled / Refunded',
];

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

const ALLOWED_DOC_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const trimmed = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${trimmed.replace(/"/g, '""')}"`;
}

function paramStr(val: string | string[] | undefined): string {
  return Array.isArray(val) ? val[0] || '' : val || '';
}

function getBaseUrl(req: express.Request): string {
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

export function createMarketplaceApp(options: CreateAppOptions) {
  const { db, rootDir } = options;
  const app = express();
  const mailer = createMailer(rootDir);
  const baseVerifier = options.authVerifier || verifyFirebaseStaffToken;
  const combinedVerifier: VerifyTokenFn = async (bearerToken: string) => {
    if (isAdminSessionTokenFormat(bearerToken)) {
      return verifyAdminSessionToken(bearerToken);
    }
    return baseVerifier(bearerToken);
  };
  const requireStaff = createRequireStaffMiddleware(combinedVerifier);

  const siteUploadDir = path.join(rootDir, 'data', 'uploads', 'site');
  const orderUploadDir = path.join(rootDir, 'data', 'uploads', 'orders');
  fs.mkdirSync(siteUploadDir, { recursive: true });
  fs.mkdirSync(orderUploadDir, { recursive: true });

  // 1. Stripe Webhook MUST receive raw Buffer BEFORE express.json()
  app.post(
    '/api/webhooks/stripe',
    express.raw({ type: 'application/json', limit: '2mb' }),
    async (req, res) => {
      try {
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''));
        const result = await processVerifiedStripeWebhook(
          db,
          rawBody,
          req.headers['stripe-signature'],
          options.webhookSecret
        );

        if (result.paidOrderForEmail) {
          db.createAdminNotification({
            type: 'payment',
            severity: 'success',
            title: `Payment verified — ${result.paidOrderForEmail.orderRef}`,
            message: `${result.paidOrderForEmail.customerName || result.paidOrderForEmail.customerEmail || 'Customer'} paid EUR ${result.paidOrderForEmail.amountEur} for ${result.paidOrderForEmail.productName}.`,
            linkTab: 'mkt-orders',
            entityId: result.paidOrderForEmail.orderRef,
          });
          const settings = db.getSiteSettings();
          await mailer.sendOrderConfirmationEmails(
            result.paidOrderForEmail,
            settings,
            getBaseUrl(req)
          );
          db.updateOrder(result.paidOrderForEmail.orderRef, {
            receiptSentAt: new Date().toISOString(),
          });
        }

        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Webhook verification failed';
        res.status(400).json({ ok: false, message: msg });
      }
    }
  );

  // 2. JSON Parser for all other routes
  app.use(express.json({ limit: '28mb' }));

  // 3. Static assets (site images, CSS, JS, logo, editorial assets, GSAP vendor, uploaded site assets — NOT private customer order uploads)
  app.use('/uploads/site', express.static(siteUploadDir));
  app.use(
    '/src/assets/images',
    express.static(path.join(rootDir, 'src', 'assets', 'images'), {
      maxAge: '1d',
    })
  );
  app.use(
    '/vendor/gsap',
    express.static(path.join(rootDir, 'node_modules', 'gsap', 'dist'), {
      maxAge: '7d',
    })
  );
  app.use(
    '/assets',
    express.static(path.join(rootDir, 'frontend', 'assets'), {
      maxAge: '1d',
    })
  );
  app.use('/css', express.static(path.join(rootDir, 'frontend', 'css')));
  app.use('/js', express.static(path.join(rootDir, 'frontend', 'js')));

  // 4. SEO: sitemap.xml & robots.txt
  app.get('/sitemap.xml', (_req, res) => {
    const settings = db.getSiteSettings();
    const countries = db.listCountries(false);
    const products = db.listProducts({ includeUnpublished: false });
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(renderSitemapXml(settings, countries, products));
  });

  app.get('/robots.txt', (_req, res) => {
    const settings = db.getSiteSettings();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(renderRobotsTxt(settings));
  });

  // 5. Public Storefront APIs
  app.get('/api/health', (_req, res) => {
    const cfg = mailer.getConfig();
    res.json({
      status: 'ok',
      emailConfigured: Boolean(cfg.host && cfg.user),
      stripeConfigured: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
    });
  });

  app.get('/api/storefront/bootstrap', (req, res) => {
    const countrySlug = String(req.query.country || '');
    const categorySlug = String(req.query.category || '');
    const search = String(req.query.q || '');
    const isPreview = req.query.preview === '1';

    const rawSettings = db.getSiteSettings();
    const settings = isPreview && rawSettings.landingPageDraft
      ? { ...rawSettings, landingPage: rawSettings.landingPageDraft }
      : rawSettings;
    const countries = db.listCountries(false);
    const categories = db.listCategories(false);
    const hasStripeApi = Boolean(getStripeClient());
    const products = db
      .listProducts({
        includeUnpublished: false,
        countrySlug: countrySlug || undefined,
        categorySlug: categorySlug || undefined,
        search: search || undefined,
      })
      .map((p) => {
        const purchasableCountries: Record<string, boolean> = {};
        for (const cSlug of p.countrySlugs) {
          purchasableCountries[cSlug] = hasStripeApi || resolveProductStripeLink(p, cSlug).validation.valid;
        }
        const defaultValid = hasStripeApi || resolveProductStripeLink(p).validation.valid;
        return {
          ...p,
          stripePaymentLink: '',
          countryPaymentLinks: {},
          hasPaymentLink: defaultValid || Object.values(purchasableCountries).some(Boolean),
          hasDefaultPaymentLink: defaultValid,
          purchasableCountries,
        };
      });

    res.json({ ok: true, settings, countries, categories, products });
  });

  app.get('/api/countries', (_req, res) => {
    res.json({ ok: true, countries: db.listCountries(false) });
  });

  app.get('/api/countries/:slug', (req, res) => {
    const country = db.getCountryBySlug(req.params.slug, false);
    if (!country) {
      res.status(404).json({ ok: false, message: 'Study destination not found.' });
      return;
    }
    const hasStripeApi = Boolean(getStripeClient());
    const products = db.listProducts({ includeUnpublished: false, countrySlug: country.slug }).map((p) => ({
      ...p,
      stripePaymentLink: '',
      countryPaymentLinks: {},
      hasPaymentLink: hasStripeApi || resolveProductStripeLink(p, country.slug).validation.valid,
    }));
    res.json({ ok: true, country, products });
  });

  app.get('/api/services/:slug', (req, res) => {
    const product = db.getProductBySlug(req.params.slug, false);
    if (!product) {
      res.status(404).json({ ok: false, message: 'Service not found.' });
      return;
    }
    const hasStripeApi = Boolean(getStripeClient());
    const purchasableCountries: Record<string, boolean> = {};
    for (const cSlug of product.countrySlugs) {
      purchasableCountries[cSlug] = hasStripeApi || resolveProductStripeLink(product, cSlug).validation.valid;
    }
    res.json({
      ok: true,
      product: {
        ...product,
        stripePaymentLink: '',
        countryPaymentLinks: {},
        hasPaymentLink:
          hasStripeApi ||
          resolveProductStripeLink(product).validation.valid ||
          Object.values(purchasableCountries).some(Boolean),
        purchasableCountries,
      },
    });
  });

  // 6. Checkout Initiation (Strict Product + Stripe Domain Validation + EU Consent)
  app.post('/api/checkout/initiate', (req, res) => {
    const {
      productId,
      productSlug,
      countrySlug,
      customerName,
      customerEmail,
      customerPhone,
      notes,
      euWithdrawalConsent,
    } = req.body || {};

    const product = productId
      ? db.getProductById(String(productId))
      : db.getProductBySlug(String(productSlug || ''), false);

    if (!product || !product.active || !product.published || product.archived) {
      res.status(404).json({ ok: false, message: 'Selected service is currently unavailable.' });
      return;
    }

    const cleanCountrySlug = String(countrySlug || 'czech-republic').toLowerCase().trim();
    const country = db.getCountryBySlug(cleanCountrySlug, false);
    if (!country) {
      res.status(400).json({ ok: false, message: 'Please select a valid study destination country.' });
      return;
    }

    if (product.countrySlugs.length > 0 && !product.countrySlugs.includes(country.slug)) {
      res.status(400).json({
        ok: false,
        message: `This service is not currently offered for ${country.name}.`,
      });
      return;
    }

    const resolved = resolveProductStripeLink(product, country.slug);
    if (!resolved.validation.valid || !resolved.url) {
      res.status(409).json({
        ok: false,
        code: 'STRIPE_LINK_MISSING',
        message: 'Online checkout for this service is not yet enabled. Please contact support or choose another service.',
      });
      return;
    }

    const cleanName = String(customerName || '').trim();
    const cleanEmail = String(customerEmail || '').trim().toLowerCase();
    if (!cleanName || cleanName.length < 2) {
      res.status(400).json({ ok: false, message: 'Please enter your full name.' });
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ ok: false, message: 'Please enter a valid email address.' });
      return;
    }
    if (euWithdrawalConsent !== true) {
      res.status(400).json({
        ok: false,
        message: 'Please confirm the service terms and immediate performance consent before proceeding to payment.',
      });
      return;
    }

    const effectivePrice = getEffectiveProductPrice(product, country.slug);
    const order = db.createOrder({
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      countrySlug: country.slug,
      countryName: country.name,
      amountEur: effectivePrice,
      currency: 'EUR',
      customerName: cleanName,
      customerEmail: cleanEmail,
      customerPhone: String(customerPhone || '').trim(),
      notes: String(notes || '').trim().slice(0, 1500),
      paymentStatus: 'Awaiting Payment',
      deliveryStatus: 'Pending Payment',
      stripeSessionId: '',
      stripePaymentIntentId: '',
      stripePaymentLinkUsed: resolved.url,
      assignedStaff: '',
      internalNotes: '',
      euWithdrawalConsent: true,
      euConsentTimestamp: new Date().toISOString(),
    });

    db.trackAnalyticsEvent({
      eventName: 'stripe_redirect',
      countrySlug: country.slug,
      productSlug: product.slug,
      categorySlug: product.categoryId,
      sessionAnonId: 'server-checkout',
      meta: { orderRef: order.orderRef, amountEur: order.amountEur },
    });

    const checkoutUrl = buildStripeCheckoutRedirectUrl(resolved.url, order.orderRef, cleanEmail);

    res.json({
      ok: true,
      orderRef: order.orderRef,
      onboardingToken: order.onboardingToken,
      checkoutUrl,
      statusUrl: `/order/status?ref=${encodeURIComponent(order.orderRef)}&token=${encodeURIComponent(
        order.onboardingToken
      )}`,
    });
  });

  // 6b. 1-Click Direct Buy -> Redirect straight to Stripe Payment Link (or Stripe Checkout Session)
  app.post('/api/checkout/direct', async (req, res) => {
    const { productId, productSlug, countrySlug } = req.body || {};

    const product = productId
      ? db.getProductById(String(productId))
      : db.getProductBySlug(String(productSlug || ''), false);

    if (!product || !product.active || !product.published || product.archived) {
      res.status(404).json({ ok: false, message: 'Selected service is currently unavailable.' });
      return;
    }

    const fallbackSlug = product.countrySlugs[0] || 'czech-republic';
    const cleanCountrySlug = String(countrySlug || fallbackSlug).toLowerCase().trim();
    const country = db.getCountryBySlug(cleanCountrySlug, false) || db.getCountryBySlug(fallbackSlug, false);
    if (!country) {
      res.status(400).json({ ok: false, message: 'Please select a valid study destination country.' });
      return;
    }

    const resolved = resolveProductStripeLink(product, country.slug);
    const hasPaymentLink = resolved.validation.valid && Boolean(resolved.url);
    const hasStripeApi = Boolean(getStripeClient());

    if (!hasPaymentLink && !hasStripeApi) {
      res.status(409).json({
        ok: false,
        code: 'STRIPE_LINK_MISSING',
        message: 'Stripe Payment Link is not configured for this service yet.',
      });
      return;
    }

    const effectivePrice = getEffectiveProductPrice(product, country.slug);
    const order = db.createOrder({
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      countrySlug: country.slug,
      countryName: country.name,
      amountEur: effectivePrice,
      currency: 'EUR',
      customerName: 'Stripe Checkout Customer',
      customerEmail: '',
      customerPhone: '',
      notes: 'Direct Buy Now redirect to Stripe Checkout',
      paymentStatus: 'Awaiting Payment',
      deliveryStatus: 'Pending Payment',
      stripeSessionId: '',
      stripePaymentIntentId: '',
      stripePaymentLinkUsed: resolved.url || 'stripe_checkout_session',
      assignedStaff: '',
      internalNotes: '',
      euWithdrawalConsent: true,
      euConsentTimestamp: new Date().toISOString(),
    });

    let checkoutUrl = '';
    if (hasPaymentLink) {
      checkoutUrl = buildStripeCheckoutRedirectUrl(resolved.url, order.orderRef, '');
    } else {
      try {
        const session = await createDirectStripeCheckoutSession({
          product,
          countryName: country.name,
          orderRef: order.orderRef,
          onboardingToken: order.onboardingToken,
          baseUrl: getBaseUrl(req),
        });
        if (session) {
          db.updateOrder(order.orderRef, { stripeSessionId: session.sessionId });
          checkoutUrl = session.url;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to initialize Stripe Checkout session.';
        res.status(502).json({ ok: false, message: msg });
        return;
      }
    }

    if (!checkoutUrl) {
      res.status(409).json({
        ok: false,
        code: 'STRIPE_LINK_MISSING',
        message: 'Stripe Payment Link is not configured for this service yet.',
      });
      return;
    }

    db.trackAnalyticsEvent({
      eventName: 'stripe_redirect',
      countrySlug: country.slug,
      productSlug: product.slug,
      categorySlug: product.categoryId,
      sessionAnonId: 'direct-checkout',
      meta: { orderRef: order.orderRef, amountEur: order.amountEur, mode: 'direct' },
    });

    res.json({
      ok: true,
      orderRef: order.orderRef,
      onboardingToken: order.onboardingToken,
      checkoutUrl,
    });
  });

  // 7. Secure Order Lookup (Requires matching token OR email verification — zero PII leaked)
  function authorizeOrderCustomer(
    orderRef: string,
    token?: string,
    email?: string
  ) {
    const order = db.getOrderByRef(orderRef.trim().toUpperCase());
    if (!order) return null;
    const tok = String(token || '').trim();
    const em = String(email || '').trim().toLowerCase();
    if (tok && crypto.timingSafeEqual(Buffer.from(tok), Buffer.from(order.onboardingToken.slice(0, tok.length).padEnd(tok.length, ' '))) && tok === order.onboardingToken) {
      return order;
    }
    if (em && em === order.customerEmail.toLowerCase()) {
      return order;
    }
    return undefined;
  }

  app.post('/api/orders/lookup', (req, res) => {
    const { orderRef, email, token } = req.body || {};
    if (!orderRef || (!email && !token)) {
      res.status(400).json({ ok: false, message: 'Order reference and email (or secure access token) are required.' });
      return;
    }
    const authorized = authorizeOrderCustomer(String(orderRef), token, email);
    if (authorized === null) {
      res.status(404).json({ ok: false, message: 'No matching order was found.' });
      return;
    }
    if (authorized === undefined) {
      res.status(403).json({ ok: false, message: 'Email address or access token does not match this order.' });
      return;
    }

    const product = db.getProductById(authorized.productId) || db.getProductBySlug(authorized.productSlug, true);
    const onboardingEntries = db.listOrderOnboardingEntries(authorized.orderRef);

    res.json({
      ok: true,
      order: {
        orderRef: authorized.orderRef,
        productName: authorized.productName,
        productSlug: authorized.productSlug,
        countryName: authorized.countryName,
        countrySlug: authorized.countrySlug,
        amountEur: authorized.amountEur,
        currency: authorized.currency,
        customerName: authorized.customerName,
        customerEmail: authorized.customerEmail,
        paymentStatus: authorized.paymentStatus,
        deliveryStatus: authorized.deliveryStatus,
        onboardingInstructions: product?.onboardingInstructions || '',
        deliverables: product?.deliverables || [],
        requirements: product?.requirements || [],
        createdAt: authorized.createdAt,
        updatedAt: authorized.updatedAt,
      },
      onboardingEntries: onboardingEntries.map((e) => ({
        id: e.id,
        entryType: e.entryType,
        fileName: e.fileName,
        noteText: e.noteText,
        createdAt: e.createdAt,
      })),
    });
  });

  app.post('/api/orders/:orderRef/onboarding', async (req, res) => {
    const { token, email, noteText, fileName, mimeType, base64Content } = req.body || {};
    const order = authorizeOrderCustomer(paramStr(req.params.orderRef), token, email);
    if (!order) {
      res.status(order === null ? 404 : 403).json({
        ok: false,
        message: 'Valid order reference and verification are required.',
      });
      return;
    }

    if (order.paymentStatus !== 'Paid' && order.paymentStatus !== 'Payment Verification Pending') {
      res.status(409).json({
        ok: false,
        message: 'Document onboarding opens once payment is verified or pending confirmation.',
      });
      return;
    }

    let savedPath = '';
    let cleanFileName = '';
    let cleanMime = '';
    let entryType: 'note' | 'document' = 'note';

    if (base64Content && fileName) {
      cleanMime = String(mimeType || '').toLowerCase();
      const ext = ALLOWED_DOC_MIME[cleanMime];
      if (!ext) {
        res.status(400).json({
          ok: false,
          message: 'Unsupported file format. Please upload PDF, JPG, PNG, WEBP, DOC, or DOCX.',
        });
        return;
      }

      const rawBase64 = String(base64Content).replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(rawBase64, 'base64');
      if (buf.length > 8 * 1024 * 1024) {
        res.status(400).json({ ok: false, message: 'File size must not exceed 8 MB.' });
        return;
      }

      cleanFileName = path.basename(String(fileName)).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
      const storageName = `${order.orderRef}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
      savedPath = path.join(orderUploadDir, storageName);
      fs.writeFileSync(savedPath, buf);
      entryType = 'document';
    } else if (!String(noteText || '').trim()) {
      res.status(400).json({ ok: false, message: 'Please provide an onboarding note or select a file to upload.' });
      return;
    }

    const entry = db.addOrderOnboardingEntry({
      orderId: order.id,
      orderRef: order.orderRef,
      entryType,
      fileName: cleanFileName,
      mimeType: cleanMime,
      filePath: savedPath,
      noteText: String(noteText || '').trim().slice(0, 2000),
      submittedByEmail: order.customerEmail,
    });

    if (order.paymentStatus === 'Paid' && order.deliveryStatus === 'Onboarding Ready') {
      db.updateOrder(order.orderRef, { deliveryStatus: 'In Progress' });
    }

    const settings = db.getSiteSettings();
    await mailer.sendEmail({
      to: settings.supportEmail || mailer.getConfig().adminEmail,
      subject: `Onboarding Submission Received — ${order.orderRef}`,
      text: `Customer ${order.customerName} (${order.customerEmail}) submitted an onboarding ${entryType} for ${order.orderRef}.\nFile: ${cleanFileName || 'None'}\nNote: ${entry.noteText || 'None'}`,
      type: 'order_onboarding',
    });

    res.json({ ok: true, entry });
  });

  // 8. Public Support Form & Consent-Gated Analytics
  app.post('/api/support/inquiry', async (req, res) => {
    const { name, email, countrySlug, orderRef, subject, message } = req.body || {};
    const cleanName = String(name || '').replace(/[\r\n]+/g, ' ').trim();
    const cleanEmail = String(email || '').replace(/[\r\n]+/g, '').trim().toLowerCase();
    const cleanMsg = String(message || '').trim();
    const cleanOrderRef = String(orderRef || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 40);
    const cleanSubjectLine = String(subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    if (!cleanName || !cleanEmail || cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !cleanMsg) {
      res.status(400).json({ ok: false, message: 'Valid name, email, and message are required.' });
      return;
    }

    const inquiry = db.createSupportInquiry({
      type: 'general',
      name: cleanName.slice(0, 120),
      email: cleanEmail,
      countrySlug: String(countrySlug || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80),
      orderRef: cleanOrderRef,
      productId: '',
      productName: '',
      message: `${cleanSubjectLine ? `${cleanSubjectLine}\n` : ''}${cleanMsg}`.slice(0, 3000),
    });

    db.createAdminNotification({
      type: 'inquiry',
      severity: 'info',
      title: `New support message from ${cleanName}`,
      message: String(cleanSubjectLine || inquiry.message.slice(0, 100)),
      linkTab: 'messages',
      entityId: inquiry.id,
    });

    const settings = db.getSiteSettings();
    const target = settings.supportEmail || mailer.getConfig().adminEmail || 'support@studywithczechbridge.com';
    await mailer.sendEmail({
      to: target,
      replyTo: cleanEmail,
      subject: `Support Inquiry from ${cleanName.slice(0, 80)}${cleanOrderRef ? ` (Ref: ${cleanOrderRef})` : ''}`,
      text: `From: ${cleanName} <${cleanEmail}>\nCountry: ${countrySlug || 'Not specified'}\nOrder Ref: ${cleanOrderRef || 'None'}\n\n${cleanMsg}`,
      type: 'support_inquiry',
    });
    res.json({ ok: true, inquiryId: inquiry.id, message: 'Your support inquiry has been received. We respond within 24–48 hours.' });
  });

  app.post('/api/support/request-payment-link', async (req, res) => {
    const { name, email, productId, productSlug, countrySlug, message } = req.body || {};
    const cleanEmail = String(email || '').replace(/[\r\n]+/g, '').trim().toLowerCase();
    const cleanName = String(name || 'Interested Student').replace(/[\r\n]+/g, ' ').trim() || 'Interested Student';
    const cleanCountrySlug = String(countrySlug || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
    if (!cleanEmail || cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ ok: false, message: 'Please enter a valid email address so we can send your payment link.' });
      return;
    }

    const product = productId
      ? db.getProductById(String(productId))
      : productSlug
        ? db.getProductBySlug(String(productSlug), false)
        : null;

    const serviceTitle = String(product ? product.name : productSlug || 'Requested Service')
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 180);
    const inquiry = db.createSupportInquiry({
      type: 'payment_link_request',
      name: cleanName.slice(0, 120),
      email: cleanEmail,
      countrySlug: cleanCountrySlug,
      orderRef: '',
      productId: product?.id || '',
      productName: serviceTitle,
      message: String(message || `Student requested an active Stripe payment link for ${serviceTitle}.`).slice(0, 2000),
    });

    db.createAdminNotification({
      type: 'missing_link',
      severity: 'warning',
      title: `Payment link requested for ${serviceTitle}`,
      message: `${cleanName} (${cleanEmail}) requested checkout link${cleanCountrySlug ? ` for ${cleanCountrySlug}` : ''}.`,
      linkTab: 'mkt-stripe',
      entityId: product?.id || inquiry.id,
    });

    const settings = db.getSiteSettings();
    const configuredSales = String(settings.salesEmail || '').replace(/[\r\n]+/g, '').trim();
    const target =
      configuredSales && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configuredSales)
        ? configuredSales
        : 'sales@hj-global-solutions.eu';

    const emailResult = await mailer.sendEmail({
      to: target,
      replyTo: cleanEmail,
      subject: `Stripe Payment Link Requested — ${serviceTitle}`,
      text: `Student: ${cleanName} <${cleanEmail}>\nService: ${serviceTitle}\nCountry: ${cleanCountrySlug || 'Any'}\nMessage: ${inquiry.message}`,
      type: 'payment_link_request',
    });

    res.json({
      ok: true,
      inquiryId: inquiry.id,
      sentTo: target,
      emailSent: emailResult.sentReal,
      emailStatus: emailResult.statusMessage,
      message: `Payment link request sent to ${target}! Our team will send your direct Stripe Payment Link to ${cleanEmail}.`,
    });
  });

  app.post('/api/analytics/track', (req, res) => {
    const { eventName, countrySlug, productSlug, categorySlug, sessionAnonId, meta } = req.body || {};
    const allowedEvents = new Set([
      'country_select',
      'product_view',
      'service_detail_view',
      'buy_now_click',
      'stripe_redirect',
      'search_query',
    ]);
    const cleanName = String(eventName || '');
    if (!allowedEvents.has(cleanName)) {
      res.status(400).json({ ok: false, message: 'Invalid analytics event.' });
      return;
    }
    db.trackAnalyticsEvent({
      eventName: cleanName,
      countrySlug: String(countrySlug || '').slice(0, 80),
      productSlug: String(productSlug || '').slice(0, 120),
      categorySlug: String(categorySlug || '').slice(0, 80),
      sessionAnonId: String(sessionAnonId || '').slice(0, 64),
      meta: typeof meta === 'object' && meta ? (meta as Record<string, unknown>) : {},
    });
    res.json({ ok: true });
  });

  // 8b. Server-Side Marketplace Admin Authentication (scrypt + HMAC Bearer Session + RBAC)
  app.get('/api/admin/auth/status', (_req, res) => {
    const envConfigured = hasEnvAdminPassword();
    const hasDbCred = db.hasAdminCredential();
    const publicClaimDisabled = isPublicAdminClaimDisabled();
    res.json({
      ok: true,
      defaultEmail: getConfiguredAdminEmail(),
      needsClaim: !publicClaimDisabled && !envConfigured && !hasDbCred,
      envConfigured,
      publicClaimDisabled,
    });
  });

  app.post('/api/admin/auth/claim', (req, res) => {
    if (isPublicAdminClaimDisabled()) {
      res.status(403).json({
        ok: false,
        message: 'Public admin setup is disabled in production. Configure ADMIN_EMAIL and ADMIN_PASSWORD environment variables.',
      });
      return;
    }

    const rateKey = `${req.ip || 'ip'}:claim`;
    const limit = checkLoginRateLimit(rateKey);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({
        ok: false,
        message: `Too many setup attempts. Try again in ${limit.retryAfterSec} seconds.`,
      });
      return;
    }

    if (hasEnvAdminPassword() || db.hasAdminCredential()) {
      res.status(409).json({
        ok: false,
        message: 'Admin credentials are already configured. Please sign in with your admin password.',
      });
      return;
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      recordFailedLogin(rateKey);
      res.status(400).json({ ok: false, message: 'Please enter a valid admin email address.' });
      return;
    }
    if (password.length < 6) {
      recordFailedLogin(rateKey);
      res.status(400).json({ ok: false, message: 'Password must be at least 6 characters.' });
      return;
    }

    const passwordHash = hashAdminPassword(password);
    const claimed = db.claimFirstAdminCredential(email, passwordHash, 'super_admin');
    if (!claimed) {
      res.status(409).json({
        ok: false,
        message: 'Admin account was already claimed. Please sign in.',
      });
      return;
    }

    clearLoginRateLimit(rateKey);
    db.addAuditLog({
      actorEmail: email,
      actorRole: 'super_admin',
      action: 'admin_account_claimed',
      entityType: 'admin_credentials',
      entityId: email,
      details: { method: 'first_run_claim' },
    });

    const token = issueAdminSessionToken(email, 'super_admin');
    res.json({
      ok: true,
      token,
      user: {
        email,
        role: 'super_admin',
        fullName: 'Marketplace Administrator',
        permissions: ROLE_PERMISSIONS.super_admin,
      },
    });
  });

  app.post('/api/admin/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const rateKey = `${req.ip || 'ip'}:${email || 'anon'}`;
    const limit = checkLoginRateLimit(rateKey);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({
        ok: false,
        message: `Too many failed sign-in attempts. Please wait ${limit.retryAfterSec} seconds.`,
      });
      return;
    }

    if (!email || !password) {
      res.status(400).json({ ok: false, message: 'Email and password are required.' });
      return;
    }

    if (hasEnvAdminPassword() && email === getConfiguredAdminEmail()) {
      if (!verifyEnvAdminCredentials(email, password)) {
        recordFailedLogin(rateKey);
        res.status(401).json({ ok: false, message: 'Invalid admin email or password.' });
        return;
      }
      clearLoginRateLimit(rateKey);
      const token = issueAdminSessionToken(email, 'super_admin');
      res.json({
        ok: true,
        token,
        user: {
          email,
          role: 'super_admin',
          fullName: 'Marketplace Administrator',
          permissions: ROLE_PERMISSIONS.super_admin,
        },
      });
      return;
    }

    const cred = db.getAdminCredential(email);
    if (cred && verifyAdminPasswordHash(password, cred.passwordHash)) {
      clearLoginRateLimit(rateKey);
      const role = cred.role || 'super_admin';
      const token = issueAdminSessionToken(cred.email, role);
      res.json({
        ok: true,
        token,
        user: {
          email: cred.email,
          role,
          fullName: 'Marketplace Administrator',
          permissions: ROLE_PERMISSIONS[role] || ['overview'],
        },
      });
      return;
    }

    const staffUser = db.getStaffUserByEmail(email);
    if (staffUser && staffUser.active && staffUser.passwordHash && verifyAdminPasswordHash(password, staffUser.passwordHash)) {
      clearLoginRateLimit(rateKey);
      db.upsertStaffUser({ ...staffUser, lastLoginAt: new Date().toISOString() });
      const token = issueAdminSessionToken(staffUser.email, staffUser.role);
      res.json({
        ok: true,
        token,
        user: {
          email: staffUser.email,
          role: staffUser.role,
          fullName: staffUser.fullName || staffUser.email,
          permissions: ROLE_PERMISSIONS[staffUser.role] || ['overview'],
        },
      });
      return;
    }

    recordFailedLogin(rateKey);
    res.status(401).json({ ok: false, message: 'Invalid admin email or password.' });
  });

  app.post('/api/admin/auth/logout', (req, res) => {
    const authHeader = String(req.headers.authorization || '');
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = match ? match[1].trim() : String(req.body?.token || '').trim();
    if (token) {
      revokeAdminToken(token);
    }
    res.json({ ok: true, message: 'Signed out cleanly.' });
  });

  app.get('/api/admin/auth/me', requireStaff, (req, res) => {
    const staff = (req as express.Request & { staffUser?: AuthenticatedStaff }).staffUser;
    const email = staff?.email || '';
    const role = staff?.role || 'super_admin';
    const staffRec = email ? db.getStaffUserByEmail(email) : null;
    res.json({
      ok: true,
      user: {
        email,
        role,
        fullName: staffRec?.fullName || 'Marketplace Administrator',
        permissions: ROLE_PERMISSIONS[role] || ['overview'],
      },
    });
  });

  app.post('/api/admin/auth/change-password', requireStaff, (req, res) => {
    const actor = actorInfo(req);
    const isEnvSuperAdmin = hasEnvAdminPassword() && actor.email.toLowerCase() === getConfiguredAdminEmail();
    if (isEnvSuperAdmin) {
      res.status(400).json({
        ok: false,
        message: 'Primary administrator password is controlled by server environment configuration.',
      });
      return;
    }
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6) {
      res.status(400).json({ ok: false, message: 'New password must be at least 6 characters.' });
      return;
    }

    const existingCred = db.getAdminCredential(actor.email);
    const existingStaff = db.getStaffUserByEmail(actor.email);
    if (existingCred) {
      if (!verifyAdminPasswordHash(currentPassword, existingCred.passwordHash)) {
        res.status(401).json({ ok: false, message: 'Current password is incorrect.' });
        return;
      }
      db.upsertAdminCredential(actor.email, hashAdminPassword(newPassword), actor.role || 'super_admin');
    } else if (existingStaff) {
      if (existingStaff.passwordHash && !verifyAdminPasswordHash(currentPassword, existingStaff.passwordHash)) {
        res.status(401).json({ ok: false, message: 'Current password is incorrect.' });
        return;
      }
      db.upsertStaffUser({ ...existingStaff, passwordHash: hashAdminPassword(newPassword) });
    } else {
      db.upsertAdminCredential(actor.email, hashAdminPassword(newPassword), actor.role || 'super_admin');
    }

    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'admin_password_updated',
      entityType: 'admin_credentials',
      entityId: actor.email,
      details: {},
    });
    res.json({ ok: true, message: 'Admin password updated.' });
  });

  // 9. Protected Admin E-Commerce & Control Center APIs
  function actorInfo(req: express.Request): { email: string; role: string } {
    const staff = (req as express.Request & { staffUser?: AuthenticatedStaff }).staffUser;
    return { email: staff?.email || 'staff', role: staff?.role || 'admin' };
  }

  function requireRoles(allowedRoles: string[]): express.RequestHandler {
    const checkRole = createRequireRolesMiddleware(allowedRoles);
    return (req, res, next) => {
      requireStaff(req, res, (err?: unknown) => {
        if (err) {
          next(err);
          return;
        }
        checkRole(req, res, next);
      });
    };
  }

  const requireCatalogWrite = requireRoles(['content_manager']);
  const requireFinance = requireRoles(['finance_manager', 'finance']);
  const requireOrdersWrite = requireRoles([
    'finance_manager',
    'finance',
    'counselor',
    'councilor',
    'agent',
    'admission_officer',
    'officer',
  ]);
  const requireOperations = requireRoles([
    'finance_manager',
    'finance',
    'counselor',
    'councilor',
    'agent',
    'admission_officer',
    'officer',
    'support_staff',
    'staff',
  ]);
  const requireSuperAdmin = requireRoles([]);

  function computeDateBounds(rangeRaw: string, fromRaw?: string, toRaw?: string): { startMs: number; endMs: number; range: string } {
    const now = new Date();
    const endOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999);
    const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
    const range = String(rangeRaw || 'all').toLowerCase().trim();

    if (range === 'today') {
      return { startMs: startOfToday, endMs: endOfToday, range };
    }
    if (range === '7d') {
      return { startMs: startOfToday - 6 * 86400000, endMs: endOfToday, range };
    }
    if (range === 'month') {
      return { startMs: Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1), endMs: endOfToday, range };
    }
    if (range === 'last_month') {
      const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
      const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 23, 59, 59, 999);
      return { startMs: start, endMs: end, range };
    }
    if (range === 'year') {
      return { startMs: Date.UTC(now.getUTCFullYear(), 0, 1), endMs: endOfToday, range };
    }
    if (range === 'custom' && fromRaw) {
      const s = Date.parse(fromRaw);
      const e = toRaw ? Date.parse(`${toRaw}T23:59:59.999Z`) : endOfToday;
      if (Number.isFinite(s) && Number.isFinite(e)) {
        return { startMs: s, endMs: e, range };
      }
    }
    return { startMs: 0, endMs: endOfToday + 86400000, range: 'all' };
  }

  app.get('/api/admin/overview', requireStaff, (req, res) => {
    const bounds = computeDateBounds(
      String(req.query.range || 'all'),
      req.query.from ? String(req.query.from) : undefined,
      req.query.to ? String(req.query.to) : undefined
    );

    const allProducts = db.listProducts({ includeUnpublished: true, includeArchived: true });
    const activeProducts = allProducts.filter((p) => p.active && p.published && !p.archived);
    const draftProducts = allProducts.filter((p) => !p.archived && (!p.published || !p.active));
    const missingLinks = activeProducts.filter((p) => {
      const hasAnyCountry = Object.values(p.countryPaymentLinks || {}).some((u) => validateStripePaymentLink(u).valid);
      return !validateStripePaymentLink(p.stripePaymentLink).valid && !hasAnyCountry;
    });

    const allOrders = db.listOrders();
    const inRangeOrders = allOrders.filter((o) => {
      const t = Date.parse(o.createdAt);
      return Number.isFinite(t) ? t >= bounds.startMs && t <= bounds.endMs : true;
    });

    const paidOrdersAll = allOrders.filter((o) => o.paymentStatus === 'Paid');
    const paidOrdersRange = inRangeOrders.filter((o) => o.paymentStatus === 'Paid');
    const pendingOrdersRange = inRangeOrders.filter(
      (o) => o.paymentStatus === 'Awaiting Payment' || o.paymentStatus === 'Payment Verification Pending'
    );
    const failedOrdersRange = inRangeOrders.filter((o) => o.paymentStatus === 'Payment Failed');
    const refundedOrdersRange = inRangeOrders.filter((o) => o.paymentStatus === 'Refunded');

    const now = new Date();
    const monthStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const revenueThisMonthEur = paidOrdersAll
      .filter((o) => Date.parse(o.createdAt) >= monthStartMs)
      .reduce((sum, o) => sum + o.amountEur, 0);

    const totalRevenueEur = paidOrdersAll.reduce((sum, o) => sum + o.amountEur, 0);
    const verifiedRevenueEur = paidOrdersRange.reduce((sum, o) => sum + o.amountEur, 0);

    const customers = db.listCustomers();
    const newCustomersCount = customers.filter((c) => {
      const t = Date.parse(c.createdAt);
      return Number.isFinite(t) ? t >= bounds.startMs && t <= bounds.endMs : false;
    }).length;

    const activeApplicationsCount = allOrders.filter(
      (o) =>
        o.paymentStatus === 'Paid' &&
        o.deliveryStatus !== 'Completed' &&
        o.deliveryStatus !== 'Cancelled / Refunded'
    ).length;

    const pendingTasksCount = db.listStaffTasks().filter((t) => t.status !== 'done').length;
    const unreadMessagesCount = db.listSupportInquiries({ status: 'new' }).length;

    const byCountry: Record<string, { countryName: string; count: number; revenueEur: number }> = {};
    const byService: Record<string, { productName: string; count: number; revenueEur: number }> = {};
    for (const o of paidOrdersRange) {
      byCountry[o.countrySlug] = byCountry[o.countrySlug] || {
        countryName: o.countryName,
        count: 0,
        revenueEur: 0,
      };
      byCountry[o.countrySlug].count += 1;
      byCountry[o.countrySlug].revenueEur += o.amountEur;

      byService[o.productSlug] = byService[o.productSlug] || {
        productName: o.productName,
        count: 0,
        revenueEur: 0,
      };
      byService[o.productSlug].count += 1;
      byService[o.productSlug].revenueEur += o.amountEur;
    }

    // Daily (last 14 UTC days), Weekly (last 8 weeks), Monthly (last 6 months) real revenue series
    const dailyRevenue: Array<{ label: string; revenueEur: number; count: number }> = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      const key = d.toISOString().slice(0, 10);
      const dayPaid = paidOrdersAll.filter((o) => String(o.createdAt || '').slice(0, 10) === key);
      dailyRevenue.push({
        label: key.slice(5),
        revenueEur: Number(dayPaid.reduce((s, o) => s + o.amountEur, 0).toFixed(2)),
        count: dayPaid.length,
      });
    }

    const weeklyRevenue: Array<{ label: string; revenueEur: number; count: number }> = [];
    for (let w = 7; w >= 0; w -= 1) {
      const wEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - w * 7, 23, 59, 59, 999);
      const wStart = wEnd - 6 * 86400000 - (23 * 3600000 + 59 * 60000 + 59999);
      const wkPaid = paidOrdersAll.filter((o) => {
        const t = Date.parse(o.createdAt);
        return t >= wStart && t <= wEnd;
      });
      weeklyRevenue.push({
        label: new Date(wStart).toISOString().slice(5, 10),
        revenueEur: Number(wkPaid.reduce((s, o) => s + o.amountEur, 0).toFixed(2)),
        count: wkPaid.length,
      });
    }

    const monthlyRevenue: Array<{ label: string; revenueEur: number; count: number }> = [];
    const customerAcquisition: Array<{ label: string; count: number }> = [];
    for (let m = 5; m >= 0; m -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
      const ym = d.toISOString().slice(0, 7);
      const moPaid = paidOrdersAll.filter((o) => String(o.createdAt || '').slice(0, 7) === ym);
      const moCust = customers.filter((c) => String(c.createdAt || '').slice(0, 7) === ym);
      monthlyRevenue.push({
        label: ym,
        revenueEur: Number(moPaid.reduce((s, o) => s + o.amountEur, 0).toFixed(2)),
        count: moPaid.length,
      });
      customerAcquisition.push({ label: ym, count: moCust.length });
    }

    const orderStatusCounts: Record<string, number> = {};
    for (const o of inRangeOrders) {
      orderStatusCounts[o.deliveryStatus] = (orderStatusCounts[o.deliveryStatus] || 0) + 1;
    }
    const orderStatusBreakdown = Object.entries(orderStatusCounts).map(([status, count]) => ({ status, count }));

    const decidedCount = paidOrdersRange.length + failedOrdersRange.length + refundedOrdersRange.length;
    const paymentPerformance = {
      paid: paidOrdersRange.length,
      pending: pendingOrdersRange.length,
      failed: failedOrdersRange.length,
      refunded: refundedOrdersRange.length,
      successRatePct: decidedCount > 0 ? Math.round((paidOrdersRange.length / decidedCount) * 100) : 100,
    };

    res.json({
      ok: true,
      range: bounds.range,
      metrics: {
        totalRevenueEur: Number(totalRevenueEur.toFixed(2)),
        revenueThisMonthEur: Number(revenueThisMonthEur.toFixed(2)),
        verifiedSalesCount: paidOrdersRange.length,
        verifiedRevenueEur: Number(verifiedRevenueEur.toFixed(2)),
        pendingPaymentsCount: pendingOrdersRange.length,
        totalOrdersCount: inRangeOrders.length,
        totalCustomersCount: customers.length,
        newCustomersCount,
        activeApplicationsCount,
        activeProductsCount: activeProducts.length,
        publishedProductsCount: activeProducts.length,
        draftProductsCount: draftProducts.length,
        missingStripeLinksCount: missingLinks.length,
        pendingTasksCount,
        unreadMessagesCount,
        countriesCount: db.listCountries(true).length,
      },
      missingStripeProducts: missingLinks.map((p) => ({ id: p.id, slug: p.slug, name: p.name, priceEur: p.priceEur })),
      salesByCountry: Object.entries(byCountry)
        .map(([slug, v]) => ({ slug, ...v }))
        .sort((a, b) => b.revenueEur - a.revenueEur),
      salesByService: Object.entries(byService)
        .map(([slug, v]) => ({ slug, ...v }))
        .sort((a, b) => b.revenueEur - a.revenueEur),
      charts: {
        dailyRevenue,
        weeklyRevenue,
        monthlyRevenue,
        customerAcquisition,
        orderStatusBreakdown,
        paymentPerformance,
      },
      recentOrders: inRangeOrders.slice(0, 12),
      analytics: db.getAnalyticsSummary(),
    });
  });

  app.get('/api/admin/products', requireStaff, (_req, res) => {
    const products = db.listProducts({ includeUnpublished: true, includeArchived: true }).map((p) => ({
      ...p,
      stripeLinkValid: resolveProductStripeLink(p).validation.valid,
    }));
    res.json({ ok: true, products });
  });

  app.post('/api/admin/products', requireCatalogWrite, (req, res) => {
    const body = req.body || {};
    if (!body.name || !String(body.name).trim()) {
      res.status(400).json({ ok: false, message: 'Service product name is required.' });
      return;
    }
    const minPrice = db.getMinServicePriceEur();
    const settings = db.getSiteSettings();
    const effectiveMin = settings.allowAdminMinPriceOverride && body.allowBelowMinPrice ? 1 : minPrice;
    const price = Number(body.priceEur);
    if (!Number.isFinite(price) || price < effectiveMin) {
      res.status(400).json({
        ok: false,
        message: `Service price must be at least EUR ${effectiveMin}.`,
      });
      return;
    }

    let discountPriceEur: number | null = null;
    if (body.discountPriceEur !== undefined && body.discountPriceEur !== null && body.discountPriceEur !== '') {
      const disc = Number(body.discountPriceEur);
      if (!Number.isFinite(disc) || disc < effectiveMin || disc >= price) {
        res.status(400).json({
          ok: false,
          message: `Discount price must be between EUR ${effectiveMin} and less than regular price (EUR ${price}).`,
        });
        return;
      }
      discountPriceEur = Math.round(disc * 100) / 100;
    }

    const cleanedCountryPrices: Record<string, number> = {};
    if (body.countryPrices && typeof body.countryPrices === 'object') {
      for (const [cSlug, val] of Object.entries(body.countryPrices)) {
        if (val === '' || val === null || val === undefined) continue;
        const cp = Number(val);
        if (!Number.isFinite(cp) || cp < effectiveMin) {
          res.status(400).json({
            ok: false,
            message: `Country price for ${cSlug} must be at least EUR ${effectiveMin}.`,
          });
          return;
        }
        cleanedCountryPrices[cSlug] = Math.round(cp * 100) / 100;
      }
    }

    if (body.stripePaymentLink) {
      const check = validateStripePaymentLink(body.stripePaymentLink);
      if (!check.valid) {
        res.status(400).json({ ok: false, message: check.reason || 'Invalid Stripe Payment Link.' });
        return;
      }
      body.stripePaymentLink = check.normalizedUrl;
    }

    if (body.countryPaymentLinks && typeof body.countryPaymentLinks === 'object') {
      const cleaned: Record<string, string> = {};
      for (const [cSlug, link] of Object.entries(body.countryPaymentLinks)) {
        if (!link) continue;
        const check = validateStripePaymentLink(String(link));
        if (!check.valid) {
          res.status(400).json({
            ok: false,
            message: `Invalid Stripe link for ${cSlug}: ${check.reason}`,
          });
          return;
        }
        cleaned[cSlug] = check.normalizedUrl;
      }
      body.countryPaymentLinks = cleaned;
    }

    const validBadges: ProductBadge[] = ['Popular', 'Recommended', 'Best Value', 'New Service', ''];
    const badgeLabel = validBadges.includes(body.badgeLabel) ? body.badgeLabel : '';

    const saved = db.upsertProduct({
      ...body,
      priceEur: Math.round(price * 100) / 100,
      discountPriceEur,
      countryPrices: body.countryPrices !== undefined ? cleanedCountryPrices : undefined,
      badgeLabel,
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: body.id ? 'product_updated' : 'product_created',
      entityType: 'product',
      entityId: saved.id,
      details: { name: saved.name, priceEur: saved.priceEur, discountPriceEur: saved.discountPriceEur, published: saved.published },
    });

    res.json({ ok: true, product: saved });
  });

  app.post('/api/admin/products/:id/stripe-link', requireCatalogWrite, async (req, res) => {
    const product = db.getProductById(paramStr(req.params.id));
    if (!product) {
      res.status(404).json({ ok: false, message: 'Product not found.' });
      return;
    }

    const { stripePaymentLink, countryPaymentLinks, stripeProductId, stripePriceId, active } = req.body || {};

    let normalizedDefault = '';
    if (stripePaymentLink && String(stripePaymentLink).trim()) {
      const check = validateStripePaymentLink(String(stripePaymentLink));
      if (!check.valid) {
        res.status(400).json({ ok: false, message: check.reason });
        return;
      }
      normalizedDefault = check.normalizedUrl;
    }

    const cleanedCountryLinks: Record<string, string> = {};
    if (countryPaymentLinks && typeof countryPaymentLinks === 'object') {
      for (const [cSlug, link] of Object.entries(countryPaymentLinks)) {
        if (!link || !String(link).trim()) continue;
        const check = validateStripePaymentLink(String(link));
        if (!check.valid) {
          res.status(400).json({ ok: false, message: `${cSlug}: ${check.reason}` });
          return;
        }
        cleanedCountryLinks[cSlug] = check.normalizedUrl;
      }
    }

    let priceVerified = product.priceVerified;
    const stripeClient = getStripeClient();
    if (stripeClient && stripePriceId) {
      try {
        const stripePrice = await stripeClient.prices.retrieve(String(stripePriceId).trim());
        if (
          stripePrice.currency?.toLowerCase() === 'eur' &&
          typeof stripePrice.unit_amount === 'number' &&
          Math.abs(stripePrice.unit_amount - Math.round(product.priceEur * 100)) <= 1
        ) {
          priceVerified = true;
        } else {
          priceVerified = false;
        }
      } catch {
        priceVerified = false;
      }
    }

    const updated = db.upsertProduct({
      ...product,
      stripePaymentLink: normalizedDefault,
      countryPaymentLinks: cleanedCountryLinks,
      stripeProductId: stripeProductId !== undefined ? String(stripeProductId).trim() : product.stripeProductId,
      stripePriceId: stripePriceId !== undefined ? String(stripePriceId).trim() : product.stripePriceId,
      priceVerified,
      active: active !== undefined ? Boolean(active) : product.active,
    });

    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'stripe_link_updated',
      entityType: 'product',
      entityId: updated.id,
      details: {
        hasDefaultLink: Boolean(updated.stripePaymentLink),
        countryOverrides: Object.keys(updated.countryPaymentLinks),
        priceVerified: updated.priceVerified,
      },
    });

    res.json({ ok: true, product: updated });
  });

  app.post('/api/admin/products/bulk-stripe-links', requireCatalogWrite, async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!items || items.length === 0) {
      res.status(400).json({ ok: false, message: 'At least one product configuration item is required.' });
      return;
    }

    type NormalizedBulkItem = {
      productId: string;
      normalizedDefault: string;
      cleanedCountryLinks: Record<string, string>;
      stripeProductId?: string;
      stripePriceId?: string;
      active?: boolean;
      published?: boolean;
    };

    const validated: NormalizedBulkItem[] = [];
    for (const raw of items) {
      const pid = String(raw?.productId || '').trim();
      const product = db.getProductById(pid);
      if (!product) {
        res.status(404).json({ ok: false, message: `Product not found: ${pid || '(empty id)'}` });
        return;
      }

      let normalizedDefault = '';
      if (raw?.stripePaymentLink && String(raw.stripePaymentLink).trim()) {
        const check = validateStripePaymentLink(String(raw.stripePaymentLink));
        if (!check.valid) {
          res.status(400).json({ ok: false, message: `${product.name}: ${check.reason}` });
          return;
        }
        normalizedDefault = check.normalizedUrl;
      }

      const cleanedCountryLinks: Record<string, string> = {};
      if (raw?.countryPaymentLinks && typeof raw.countryPaymentLinks === 'object') {
        for (const [cSlug, link] of Object.entries(raw.countryPaymentLinks)) {
          if (!link || !String(link).trim()) continue;
          const check = validateStripePaymentLink(String(link));
          if (!check.valid) {
            res.status(400).json({ ok: false, message: `${product.name} (${cSlug}): ${check.reason}` });
            return;
          }
          cleanedCountryLinks[cSlug] = check.normalizedUrl;
        }
      }

      validated.push({
        productId: product.id,
        normalizedDefault,
        cleanedCountryLinks,
        stripeProductId: raw?.stripeProductId !== undefined ? String(raw.stripeProductId).trim() : undefined,
        stripePriceId: raw?.stripePriceId !== undefined ? String(raw.stripePriceId).trim() : undefined,
        active: raw?.active !== undefined ? Boolean(raw.active) : undefined,
        published: raw?.published !== undefined ? Boolean(raw.published) : undefined,
      });
    }

    const updatedProducts = [];
    for (const item of validated) {
      const existing = db.getProductById(item.productId)!;
      const saved = db.upsertProduct({
        ...existing,
        stripePaymentLink: item.normalizedDefault,
        countryPaymentLinks: item.cleanedCountryLinks,
        stripeProductId: item.stripeProductId !== undefined ? item.stripeProductId : existing.stripeProductId,
        stripePriceId: item.stripePriceId !== undefined ? item.stripePriceId : existing.stripePriceId,
        active: item.active !== undefined ? item.active : existing.active,
        published: item.published !== undefined ? item.published : existing.published,
      });
      updatedProducts.push({
        ...saved,
        stripeLinkValid: resolveProductStripeLink(saved).validation.valid,
      });
    }

    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'bulk_stripe_links_updated',
      entityType: 'product',
      entityId: 'bulk',
      details: { count: updatedProducts.length },
    });

    res.json({ ok: true, updatedCount: updatedProducts.length, products: updatedProducts });
  });

  app.post('/api/admin/products/bulk-update', requireCatalogWrite, (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!items || items.length === 0) {
      res.status(400).json({ ok: false, message: 'At least one product item is required.' });
      return;
    }
    if (items.length > 200) {
      res.status(400).json({ ok: false, message: 'Maximum 200 products can be updated in a single batch.' });
      return;
    }

    const minPrice = db.getMinServicePriceEur();
    const validBadges: ProductBadge[] = ['Popular', 'Recommended', 'Best Value', 'New Service', ''];
    const seenSlugs = new Set<string>();

    type NormalizedProductUpdate = {
      existingId?: string;
      payload: Partial<Product> & { name: string };
    };

    const validated: NormalizedProductUpdate[] = [];

    for (let i = 0; i < items.length; i += 1) {
      const raw = items[i] || {};
      const rowLabel = `Row ${i + 1}`;
      const rawId = raw.id ? String(raw.id).trim() : '';
      const existing = rawId ? db.getProductById(rawId) : null;
      if (rawId && !existing) {
        res.status(404).json({ ok: false, message: `${rowLabel}: Product not found (${rawId}).` });
        return;
      }

      const name = String(raw.name || '').trim();
      if (!name) {
        res.status(400).json({ ok: false, message: `${rowLabel}: Service name is required.` });
        return;
      }

      const price = Number(raw.priceEur);
      if (!Number.isFinite(price) || price < minPrice) {
        res.status(400).json({
          ok: false,
          message: `${name}: Price must be at least EUR ${minPrice}.`,
        });
        return;
      }

      let discountPriceEur = existing?.discountPriceEur ?? null;
      if (raw.discountPriceEur !== undefined) {
        if (raw.discountPriceEur === null || raw.discountPriceEur === '') {
          discountPriceEur = null;
        } else {
          const disc = Number(raw.discountPriceEur);
          if (!Number.isFinite(disc) || disc < minPrice || disc >= price) {
            res.status(400).json({
              ok: false,
              message: `${name}: Discount price must be at least EUR ${minPrice} and less than EUR ${price}.`,
            });
            return;
          }
          discountPriceEur = Math.round(disc * 100) / 100;
        }
      }

      const requestedSlug = raw.slug !== undefined ? slugify(String(raw.slug || name)) : existing?.slug || slugify(name);
      if (seenSlugs.has(requestedSlug)) {
        res.status(400).json({
          ok: false,
          message: `${name}: Duplicate URL slug "${requestedSlug}" inside batch.`,
        });
        return;
      }
      const slugOwner = db.getProductBySlug(requestedSlug, true);
      if (slugOwner && (!existing || slugOwner.id !== existing.id)) {
        res.status(400).json({
          ok: false,
          message: `${name}: URL slug "${requestedSlug}" is already in use by "${slugOwner.name}".`,
        });
        return;
      }
      seenSlugs.add(requestedSlug);

      let categoryId = existing?.categoryId || 'cat_profile-assessment';
      if (raw.categoryId !== undefined && String(raw.categoryId).trim()) {
        const cat = db.getCategoryById(String(raw.categoryId).trim());
        if (!cat) {
          res.status(400).json({ ok: false, message: `${name}: Invalid category (${raw.categoryId}).` });
          return;
        }
        categoryId = cat.id;
      }

      let normalizedStripeLink = existing?.stripePaymentLink || '';
      if (raw.stripePaymentLink !== undefined) {
        const trimmedLink = String(raw.stripePaymentLink || '').trim();
        if (trimmedLink) {
          const check = validateStripePaymentLink(trimmedLink);
          if (!check.valid) {
            res.status(400).json({ ok: false, message: `${name}: ${check.reason}` });
            return;
          }
          normalizedStripeLink = check.normalizedUrl;
        } else {
          normalizedStripeLink = '';
        }
      }

      let cleanedCountryLinks = existing?.countryPaymentLinks || {};
      if (raw.countryPaymentLinks !== undefined && raw.countryPaymentLinks && typeof raw.countryPaymentLinks === 'object') {
        const nextLinks: Record<string, string> = {};
        for (const [cSlug, link] of Object.entries(raw.countryPaymentLinks as Record<string, unknown>)) {
          if (!link || !String(link).trim()) continue;
          const check = validateStripePaymentLink(String(link));
          if (!check.valid) {
            res.status(400).json({ ok: false, message: `${name} (${cSlug}): ${check.reason}` });
            return;
          }
          nextLinks[cSlug] = check.normalizedUrl;
        }
        cleanedCountryLinks = nextLinks;
      }

      let countrySlugs = existing?.countrySlugs;
      if (Array.isArray(raw.countrySlugs)) {
        countrySlugs = raw.countrySlugs
          .map((s: unknown) => slugify(String(s || '')))
          .filter(Boolean);
      }

      const rawBadge = raw.badgeLabel !== undefined ? String(raw.badgeLabel) : existing?.badgeLabel || '';
      const badgeLabel = validBadges.includes(rawBadge as ProductBadge) ? (rawBadge as ProductBadge) : '';

      const sortOrderNum =
        raw.sortOrder !== undefined && Number.isFinite(Number(raw.sortOrder))
          ? Math.round(Number(raw.sortOrder))
          : existing?.sortOrder ?? 100;

      validated.push({
        existingId: existing?.id,
        payload: {
          ...(existing || {}),
          id: existing?.id,
          name,
          slug: requestedSlug,
          shortDesc: raw.shortDesc !== undefined ? String(raw.shortDesc).trim() : existing?.shortDesc ?? '',
          fullDesc: raw.fullDesc !== undefined ? String(raw.fullDesc).trim() : existing?.fullDesc ?? '',
          priceEur: Math.round(price * 100) / 100,
          discountPriceEur,
          categoryId,
          countrySlugs,
          processingTime:
            raw.processingTime !== undefined
              ? String(raw.processingTime).trim()
              : existing?.processingTime ?? '5–7 business days',
          badgeLabel,
          stripePaymentLink: normalizedStripeLink,
          countryPaymentLinks: cleanedCountryLinks,
          active: raw.active !== undefined ? Boolean(raw.active) : existing?.active ?? true,
          published: raw.published !== undefined ? Boolean(raw.published) : existing?.published ?? true,
          featured: raw.featured !== undefined ? Boolean(raw.featured) : existing?.featured ?? false,
          archived: raw.archived !== undefined ? Boolean(raw.archived) : existing?.archived ?? false,
          sortOrder: sortOrderNum,
        },
      });
    }

    const savedProducts: Array<Product & { stripeLinkValid: boolean }> = [];
    db.db.exec('BEGIN IMMEDIATE');
    try {
      for (const item of validated) {
        const saved = db.upsertProduct(item.payload);
        savedProducts.push({
          ...saved,
          stripeLinkValid: resolveProductStripeLink(saved).validation.valid,
        });
      }
      db.db.exec('COMMIT');
    } catch (err) {
      db.db.exec('ROLLBACK');
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to save product updates.',
      });
      return;
    }

    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'bulk_products_updated',
      entityType: 'product',
      entityId: 'bulk',
      details: { count: savedProducts.length },
    });

    res.json({ ok: true, updatedCount: savedProducts.length, products: savedProducts });
  });

  app.post('/api/admin/products/reorder', requireCatalogWrite, (req, res) => {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(String) : [];
    if (!orderedIds.length) {
      res.status(400).json({ ok: false, message: 'orderedIds array is required.' });
      return;
    }
    db.reorderProducts(orderedIds);
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'products_reordered',
      entityType: 'product',
      entityId: 'order',
      details: { count: orderedIds.length },
    });
    res.json({ ok: true });
  });

  app.delete('/api/admin/products/:id', requireCatalogWrite, (req, res) => {
    const id = paramStr(req.params.id);
    const existing = db.getProductById(id);
    if (!existing) {
      res.status(404).json({ ok: false, message: 'Product not found.' });
      return;
    }
    const result = db.deleteProduct(id);
    if (result.hasOrders) {
      res.status(409).json({
        ok: false,
        message: `Cannot permanently delete "${existing.name}" because ${result.orderCount} customer order(s) reference it. Archive it instead to remove it from the public catalog.`,
      });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'product_deleted',
      entityType: 'product',
      entityId: id,
      details: { name: existing.name, slug: existing.slug },
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/products/export.csv', requireStaff, (_req, res) => {
    const products = db.listProducts({ includeUnpublished: true, includeArchived: true });
    const header = [
      'id',
      'slug',
      'name',
      'categoryId',
      'priceEur',
      'discountPriceEur',
      'processingTime',
      'badgeLabel',
      'countrySlugs',
      'stripePaymentLink',
      'active',
      'published',
      'featured',
      'archived',
      'sortOrder',
      'shortDesc',
    ];
    const lines = [header.join(',')];
    for (const p of products) {
      lines.push(
        [
          p.id,
          p.slug,
          p.name,
          p.categoryId,
          p.priceEur.toFixed(2),
          p.discountPriceEur != null ? p.discountPriceEur.toFixed(2) : '',
          p.processingTime,
          p.badgeLabel,
          p.countrySlugs.join('|'),
          p.stripePaymentLink,
          p.active ? 'true' : 'false',
          p.published ? 'true' : 'false',
          p.featured ? 'true' : 'false',
          p.archived ? 'true' : 'false',
          p.sortOrder,
          p.shortDesc,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="products-catalog.csv"');
    res.send(lines.join('\n'));
  });

  app.post('/api/admin/products/import-csv', requireCatalogWrite, (req, res) => {
    const csvText = String(req.body?.csvText || '').trim();
    if (!csvText) {
      res.status(400).json({ ok: false, message: 'csvText is required.' });
      return;
    }

    const parseCsvRows = (raw: string): string[][] => {
      const rows: string[][] = [];
      let curRow: string[] = [];
      let curCell = '';
      let inQuotes = false;
      for (let i = 0; i < raw.length; i += 1) {
        const ch = raw[i];
        const next = raw[i + 1];
        if (inQuotes) {
          if (ch === '"' && next === '"') {
            curCell += '"';
            i += 1;
          } else if (ch === '"') {
            inQuotes = false;
          } else {
            curCell += ch;
          }
        } else if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          curRow.push(curCell);
          curCell = '';
        } else if (ch === '\n' || ch === '\r') {
          if (ch === '\r' && next === '\n') i += 1;
          curRow.push(curCell);
          if (curRow.some((c) => c.trim() !== '')) rows.push(curRow);
          curRow = [];
          curCell = '';
        } else {
          curCell += ch;
        }
      }
      curRow.push(curCell);
      if (curRow.some((c) => c.trim() !== '')) rows.push(curRow);
      return rows;
    };

    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      res.status(400).json({ ok: false, message: 'CSV must contain a header row and at least one product row.' });
      return;
    }
    const headers = rows[0].map((h) => h.trim());
    const minPrice = db.getMinServicePriceEur();
    const categories = db.listCategories(true);
    const defaultCategoryId = categories[0]?.id || 'cat_profile-assessment';
    const payloads: Array<Partial<Product> & { name: string }> = [];

    for (let r = 1; r < rows.length; r += 1) {
      const rec: Record<string, string> = {};
      headers.forEach((h, idx) => {
        const rawVal = (rows[r][idx] || '').trim();
        rec[h] = rawVal.startsWith("'") && /^[=+\-@]/.test(rawVal.slice(1)) ? rawVal.slice(1) : rawVal;
      });
      const name = (rec.name || '').trim();
      if (!name) {
        res.status(400).json({ ok: false, message: `Row ${r + 1}: Missing product name.` });
        return;
      }
      const price = Number(rec.priceEur || minPrice);
      if (!Number.isFinite(price) || price < minPrice) {
        res.status(400).json({ ok: false, message: `Row ${r + 1} (${name}): Price must be >= EUR ${minPrice}.` });
        return;
      }
      let stripePaymentLink = (rec.stripePaymentLink || '').trim();
      if (stripePaymentLink) {
        const chk = validateStripePaymentLink(stripePaymentLink);
        if (!chk.valid) {
          res.status(400).json({ ok: false, message: `Row ${r + 1} (${name}): ${chk.reason}` });
          return;
        }
        stripePaymentLink = chk.normalizedUrl;
      }
      const existing = (rec.id && db.getProductById(rec.id)) || (rec.slug && db.getProductBySlug(rec.slug, true)) || null;
      const catId = rec.categoryId && db.getCategoryById(rec.categoryId) ? rec.categoryId : existing?.categoryId || defaultCategoryId;
      payloads.push({
        ...(existing || {}),
        id: existing?.id,
        slug: rec.slug ? slugify(rec.slug) : existing?.slug || slugify(name),
        name,
        categoryId: catId,
        priceEur: Math.round(price * 100) / 100,
        discountPriceEur: rec.discountPriceEur ? Number(rec.discountPriceEur) : existing?.discountPriceEur ?? null,
        processingTime: rec.processingTime || existing?.processingTime || '5–7 business days',
        badgeLabel: (rec.badgeLabel as ProductBadge) || existing?.badgeLabel || '',
        countrySlugs: rec.countrySlugs ? rec.countrySlugs.split('|').map((s) => slugify(s)).filter(Boolean) : existing?.countrySlugs || ['czech-republic'],
        stripePaymentLink: rec.stripePaymentLink !== undefined ? stripePaymentLink : existing?.stripePaymentLink || '',
        active: rec.active ? rec.active === 'true' : existing?.active ?? true,
        published: rec.published ? rec.published === 'true' : existing?.published ?? true,
        featured: rec.featured ? rec.featured === 'true' : existing?.featured ?? false,
        archived: rec.archived ? rec.archived === 'true' : existing?.archived ?? false,
        sortOrder: rec.sortOrder ? Number(rec.sortOrder) : existing?.sortOrder ?? 100 + r,
        shortDesc: rec.shortDesc || existing?.shortDesc || '',
      });
    }

    const imported: Product[] = [];
    db.db.exec('BEGIN IMMEDIATE');
    try {
      for (const p of payloads) {
        imported.push(db.upsertProduct(p));
      }
      db.db.exec('COMMIT');
    } catch (err) {
      db.db.exec('ROLLBACK');
      res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'CSV import failed.' });
      return;
    }

    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'products_csv_imported',
      entityType: 'product',
      entityId: 'csv',
      details: { count: imported.length },
    });
    res.json({ ok: true, importedCount: imported.length, products: imported });
  });

  app.post('/api/admin/products/:id/duplicate', requireCatalogWrite, (req, res) => {
    const prodId = paramStr(req.params.id);
    const copy = db.duplicateProduct(prodId);
    if (!copy) {
      res.status(404).json({ ok: false, message: 'Product not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'product_duplicated',
      entityType: 'product',
      entityId: copy.id,
      details: { sourceId: prodId, copyName: copy.name },
    });
    res.json({ ok: true, product: copy });
  });

  app.post('/api/admin/products/:id/archive', requireCatalogWrite, (req, res) => {
    const archived = req.body?.archived !== false;
    const updated = db.archiveProduct(paramStr(req.params.id), archived);
    if (!updated) {
      res.status(404).json({ ok: false, message: 'Product not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: archived ? 'product_archived' : 'product_unarchived',
      entityType: 'product',
      entityId: updated.id,
      details: { name: updated.name },
    });
    res.json({ ok: true, product: updated });
  });

  app.get('/api/admin/countries', requireStaff, (_req, res) => {
    res.json({ ok: true, countries: db.listCountries(true) });
  });

  app.post('/api/admin/countries', requireCatalogWrite, (req, res) => {
    const body = req.body || {};
    if (!body.name || !String(body.name).trim()) {
      res.status(400).json({ ok: false, message: 'Country name is required.' });
      return;
    }
    const cleanSlug = slugify(body.slug || body.name);
    const saved = db.upsertCountry({ ...body, slug: cleanSlug, name: String(body.name).trim() });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'country_saved',
      entityType: 'country',
      entityId: saved.slug,
      details: { name: saved.name, active: saved.active, featured: saved.featured },
    });
    res.json({ ok: true, country: saved });
  });

  app.delete('/api/admin/countries/:slug', requireCatalogWrite, (req, res) => {
    const countrySlug = paramStr(req.params.slug);
    const deleted = db.deleteCountry(countrySlug);
    if (!deleted) {
      res.status(404).json({ ok: false, message: 'Country not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'country_deleted',
      entityType: 'country',
      entityId: countrySlug,
      details: {},
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/categories', requireStaff, (_req, res) => {
    res.json({ ok: true, categories: db.listCategories(true) });
  });

  app.post('/api/admin/categories', requireCatalogWrite, (req, res) => {
    const body = req.body || {};
    if (!body.name || !String(body.name).trim()) {
      res.status(400).json({ ok: false, message: 'Category name is required.' });
      return;
    }
    const saved = db.upsertCategory({ ...body, name: String(body.name).trim() });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'category_saved',
      entityType: 'category',
      entityId: saved.id,
      details: { name: saved.name, active: saved.active },
    });
    res.json({ ok: true, category: saved });
  });

  app.delete('/api/admin/categories/:id', requireCatalogWrite, (req, res) => {
    const catId = paramStr(req.params.id);
    const ok = db.deleteCategory(catId);
    if (!ok) {
      res.status(404).json({ ok: false, message: 'Category not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'category_deleted',
      entityType: 'category',
      entityId: catId,
      details: {},
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/orders', requireStaff, (req, res) => {
    const orders = db.listOrders({
      paymentStatus: req.query.paymentStatus ? String(req.query.paymentStatus) : undefined,
      deliveryStatus: req.query.deliveryStatus ? String(req.query.deliveryStatus) : undefined,
      countrySlug: req.query.countrySlug ? String(req.query.countrySlug) : undefined,
      search: req.query.q ? String(req.query.q) : undefined,
    });
    res.json({ ok: true, orders });
  });

  app.post('/api/admin/orders', requireOrdersWrite, (req, res) => {
    const { productId, productSlug, countrySlug, customerName, customerEmail, customerPhone, amountEur, paymentStatus, deliveryStatus, notes } = req.body || {};
    const product = productId
      ? db.getProductById(String(productId))
      : productSlug
        ? db.getProductBySlug(String(productSlug), true)
        : null;
    if (!product) {
      res.status(400).json({ ok: false, message: 'Please select a valid service product.' });
      return;
    }
    const country = db.getCountryBySlug(String(countrySlug || product.countrySlugs[0] || 'czech-republic'), true);
    if (!country) {
      res.status(400).json({ ok: false, message: 'Please select a valid study destination.' });
      return;
    }
    const cleanEmail = String(customerEmail || '').trim().toLowerCase();
    const cleanName = String(customerName || '').trim();
    if (!cleanName || !cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ ok: false, message: 'Customer full name and valid email are required.' });
      return;
    }
    const finalAmount = Number.isFinite(Number(amountEur)) && Number(amountEur) > 0
      ? Number(amountEur)
      : getEffectiveProductPrice(product, country.slug);

    const pStatus: PaymentStatus = VALID_PAYMENT_STATUSES.includes(paymentStatus) ? paymentStatus : 'Paid';
    const dStatus: DeliveryStatus = VALID_DELIVERY_STATUSES.includes(deliveryStatus)
      ? deliveryStatus
      : pStatus === 'Paid'
        ? 'Onboarding Ready'
        : 'Pending Payment';

    const order = db.createOrder({
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      countrySlug: country.slug,
      countryName: country.name,
      amountEur: finalAmount,
      currency: 'EUR',
      customerName: cleanName,
      customerEmail: cleanEmail,
      customerPhone: String(customerPhone || '').trim(),
      notes: String(notes || 'Manual admin order').trim(),
      paymentStatus: pStatus,
      deliveryStatus: dStatus,
      stripeSessionId: '',
      stripePaymentIntentId: '',
      stripePaymentLinkUsed: 'manual_admin_order',
      assignedStaff: actorInfo(req).email,
      internalNotes: '',
      euWithdrawalConsent: true,
      euConsentTimestamp: new Date().toISOString(),
    });

    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'manual_order_created',
      entityType: 'order',
      entityId: order.orderRef,
      details: { amountEur: order.amountEur, customerEmail: order.customerEmail },
    });
    res.json({ ok: true, order });
  });

  app.post('/api/admin/orders/:orderRef/refund', requireFinance, (req, res) => {
    const existing = db.getOrderByRef(paramStr(req.params.orderRef));
    if (!existing) {
      res.status(404).json({ ok: false, message: 'Order not found.' });
      return;
    }
    const reason = String(req.body?.reason || 'Refund processed by administrator').trim();
    const actor = actorInfo(req);
    const refundStamp = `[Refunded ${new Date().toISOString().slice(0, 10)} by ${actor.email}: ${reason}]`;
    const mergedNotes = existing.internalNotes ? `${existing.internalNotes}\n${refundStamp}` : refundStamp;

    const updated = db.updateOrder(existing.orderRef, {
      paymentStatus: 'Refunded',
      deliveryStatus: 'Cancelled / Refunded',
      internalNotes: mergedNotes,
    });

    db.createAdminNotification({
      type: 'refund',
      severity: 'warning',
      title: `Order refunded — ${existing.orderRef}`,
      message: `EUR ${existing.amountEur} refunded for ${existing.customerName || existing.customerEmail}. Reason: ${reason}`,
      linkTab: 'mkt-refunds',
      entityId: existing.orderRef,
    });

    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'order_refunded',
      entityType: 'order',
      entityId: existing.orderRef,
      details: { amountEur: existing.amountEur, reason },
    });

    res.json({ ok: true, order: updated });
  });

  app.get('/api/admin/orders/export.csv', requireStaff, (_req, res) => {
    const orders = db.listOrders();
    const header = [
      'OrderRef',
      'CreatedAt',
      'CustomerName',
      'CustomerEmail',
      'CustomerPhone',
      'Country',
      'Service',
      'AmountEUR',
      'PaymentStatus',
      'DeliveryStatus',
      'AssignedStaff',
      'StripeSessionId',
      'EUConsentTimestamp',
    ];
    const lines = [header.join(',')];
    for (const o of orders) {
      lines.push(
        [
          o.orderRef,
          o.createdAt,
          o.customerName,
          o.customerEmail,
          o.customerPhone,
          o.countryName,
          o.productName,
          o.amountEur.toFixed(2),
          o.paymentStatus,
          o.deliveryStatus,
          o.assignedStaff,
          o.stripeSessionId,
          o.euConsentTimestamp,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="orders-export.csv"');
    res.send(lines.join('\n'));
  });

  app.get('/api/admin/orders/:orderRef/onboarding', requireStaff, (req, res) => {
    const order = db.getOrderByRef(paramStr(req.params.orderRef));
    if (!order) {
      res.status(404).json({ ok: false, message: 'Order not found.' });
      return;
    }
    const entries = db.listOrderOnboardingEntries(order.orderRef);
    res.json({ ok: true, order, entries });
  });

  app.get('/api/admin/orders/:orderRef/documents/:docId', requireStaff, (req, res) => {
    const entries = db.listOrderOnboardingEntries(paramStr(req.params.orderRef));
    const entry = entries.find((e) => e.id === paramStr(req.params.docId) && e.filePath);
    if (!entry || !fs.existsSync(entry.filePath)) {
      res.status(404).json({ ok: false, message: 'Document file not found.' });
      return;
    }
    res.setHeader('Content-Type', entry.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${entry.fileName || 'document'}"`);
    fs.createReadStream(entry.filePath).pipe(res);
  });

  app.patch('/api/admin/orders/:orderRef', requireOrdersWrite, async (req, res) => {
    const existing = db.getOrderByRef(paramStr(req.params.orderRef));
    if (!existing) {
      res.status(404).json({ ok: false, message: 'Order not found.' });
      return;
    }

    const { paymentStatus, deliveryStatus, assignedStaff, internalNotes, sendConfirmationEmail } = req.body || {};

    if (paymentStatus && !VALID_PAYMENT_STATUSES.includes(paymentStatus)) {
      res.status(400).json({ ok: false, message: 'Invalid payment status.' });
      return;
    }
    if (deliveryStatus && !VALID_DELIVERY_STATUSES.includes(deliveryStatus)) {
      res.status(400).json({ ok: false, message: 'Invalid delivery status.' });
      return;
    }

    const nextPayment = paymentStatus || existing.paymentStatus;
    let nextDelivery = deliveryStatus || existing.deliveryStatus;
    if (nextPayment === 'Paid' && existing.deliveryStatus === 'Pending Payment' && !deliveryStatus) {
      nextDelivery = 'Onboarding Ready';
    }

    const updated = db.updateOrder(existing.orderRef, {
      paymentStatus: nextPayment,
      deliveryStatus: nextDelivery,
      assignedStaff: assignedStaff !== undefined ? String(assignedStaff).trim() : existing.assignedStaff,
      internalNotes: internalNotes !== undefined ? String(internalNotes).trim() : existing.internalNotes,
    });

    if (updated && nextPayment === 'Paid' && (sendConfirmationEmail || !existing.receiptSentAt)) {
      const settings = db.getSiteSettings();
      await mailer.sendOrderConfirmationEmails(updated, settings, getBaseUrl(req));
      db.updateOrder(updated.orderRef, { receiptSentAt: new Date().toISOString() });
    }

    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'order_updated',
      entityType: 'order',
      entityId: existing.orderRef,
      details: {
        previousPaymentStatus: existing.paymentStatus,
        nextPaymentStatus: nextPayment,
        previousDeliveryStatus: existing.deliveryStatus,
        nextDeliveryStatus: nextDelivery,
      },
    });

    res.json({ ok: true, order: db.getOrderByRef(existing.orderRef) });
  });

  // 9b. Customers CRM Endpoints
  app.get('/api/admin/customers', requireStaff, (req, res) => {
    const customers = db.listCustomers({
      search: req.query.q ? String(req.query.q) : undefined,
      countrySlug: req.query.countrySlug ? String(req.query.countrySlug) : undefined,
      tag: req.query.tag ? String(req.query.tag) : undefined,
    });
    res.json({ ok: true, customers });
  });

  app.post('/api/admin/customers', requireOperations, (req, res) => {
    const body = req.body || {};
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ ok: false, message: 'Valid customer email is required.' });
      return;
    }
    const customer = db.upsertCustomer({ ...body, email: cleanEmail });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: body.id ? 'customer_updated' : 'customer_created',
      entityType: 'customer',
      entityId: customer.id,
      details: { email: customer.email, fullName: customer.fullName },
    });
    res.json({ ok: true, customer });
  });

  app.get('/api/admin/customers/:id', requireStaff, (req, res) => {
    const customer = db.getCustomerById(paramStr(req.params.id));
    if (!customer) {
      res.status(404).json({ ok: false, message: 'Customer not found.' });
      return;
    }
    const orders = db.listOrders().filter((o) => o.customerEmail.toLowerCase() === customer.email.toLowerCase());
    const communications = db.listCustomerCommunications(customer.id);
    const onboardingDocuments = orders.flatMap((o) =>
      db.listOrderOnboardingEntries(o.orderRef).map((e) => ({ ...e, productName: o.productName }))
    );
    res.json({ ok: true, customer, orders, communications, onboardingDocuments });
  });

  app.post('/api/admin/customers/:id/communications', requireOperations, async (req, res) => {
    const customer = db.getCustomerById(paramStr(req.params.id));
    if (!customer) {
      res.status(404).json({ ok: false, message: 'Customer not found.' });
      return;
    }
    const { channel, subject, message, body: bodyLegacy, sendEmail } = req.body || {};
    const textBody = String(message || bodyLegacy || '').trim();
    if (!textBody) {
      res.status(400).json({ ok: false, message: 'Message or note text is required.' });
      return;
    }
    const actor = actorInfo(req);
    const entry = db.addCustomerCommunication({
      customerId: customer.id,
      customerEmail: customer.email,
      channel: channel || 'note',
      subject: String(subject || '').trim(),
      message: textBody,
      actorEmail: actor.email,
    });
    if (sendEmail && customer.email) {
      await mailer.sendEmail({
        to: customer.email,
        subject: entry.subject || 'Update from Study with Czech Bridge',
        text: entry.message,
        type: 'crm_communication',
      });
    }
    res.json({ ok: true, communication: entry });
  });

  // 9c. Notifications, Inquiries, Activity, Tasks, Webhook Events
  app.get('/api/admin/notifications', requireStaff, (req, res) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 50)));
    res.json({ ok: true, ...db.listAdminNotifications(limit) });
  });

  app.post('/api/admin/notifications/:id/read', requireStaff, (req, res) => {
    db.markNotificationRead(paramStr(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/admin/notifications/read-all', requireStaff, (_req, res) => {
    db.markAllNotificationsRead();
    res.json({ ok: true });
  });

  app.get('/api/admin/inquiries', requireStaff, (req, res) => {
    const inquiries = db.listSupportInquiries({
      status: req.query.status ? String(req.query.status) : undefined,
      type: req.query.type ? String(req.query.type) : undefined,
      search: req.query.q ? String(req.query.q) : undefined,
    });
    res.json({ ok: true, inquiries });
  });

  app.patch('/api/admin/inquiries/:id', requireOperations, async (req, res) => {
    const { status, staffReply, sendEmailReply } = req.body || {};
    const updated = db.updateSupportInquiry(paramStr(req.params.id), { status, staffReply });
    if (!updated) {
      res.status(404).json({ ok: false, message: 'Inquiry not found.' });
      return;
    }
    if (sendEmailReply && staffReply && updated.email) {
      await mailer.sendEmail({
        to: updated.email,
        subject: `Re: ${updated.productName ? `Payment Link — ${updated.productName}` : 'Study with Czech Bridge Support'}`,
        text: String(staffReply),
        type: 'inquiry_reply',
      });
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'inquiry_updated',
      entityType: 'support_inquiry',
      entityId: updated.id,
      details: { status: updated.status },
    });
    res.json({ ok: true, inquiry: updated });
  });

  app.get('/api/admin/activity', requireStaff, (req, res) => {
    const limit = Math.min(200, Math.max(20, Number(req.query.limit || 80)));
    const logs = db.listAuditLogs(limit).map((l) => ({
      id: l.id,
      kind: 'audit',
      title: l.action.replace(/_/g, ' '),
      actor: l.actorEmail,
      detail: `${l.entityType} (${l.entityId})`,
      createdAt: l.createdAt,
    }));
    const webhooks = db.listWebhookEvents(40).map((w) => ({
      id: w.id,
      kind: 'webhook',
      title: `Stripe: ${w.eventType}`,
      actor: 'stripe-webhook',
      detail: w.payloadSummary || w.status,
      createdAt: w.processedAt,
    }));
    const orders = db.listOrders().slice(0, 40).map((o) => ({
      id: o.id,
      kind: 'order',
      title: `Order ${o.orderRef} — ${o.paymentStatus}`,
      actor: o.customerEmail || o.customerName,
      detail: `${o.productName} · EUR ${o.amountEur}`,
      createdAt: o.createdAt,
    }));
    const inquiries = db.listSupportInquiries().slice(0, 40).map((inq) => ({
      id: inq.id,
      kind: 'inquiry',
      title: inq.type === 'payment_link_request' ? `Link Request: ${inq.productName}` : `Support Inquiry (${inq.name})`,
      actor: inq.email,
      detail: `${inq.type} · ${inq.status}`,
      createdAt: inq.createdAt,
    }));

    const feed = [...logs, ...webhooks, ...orders, ...inquiries]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit);
    res.json({ ok: true, feed, webhooks: db.listWebhookEvents(50) });
  });

  app.get('/api/admin/tasks', requireStaff, (_req, res) => {
    res.json({ ok: true, tasks: db.listStaffTasks() });
  });

  app.post('/api/admin/tasks', requireOperations, (req, res) => {
    const body = req.body || {};
    if (!body.title || !String(body.title).trim()) {
      res.status(400).json({ ok: false, message: 'Task title is required.' });
      return;
    }
    const task = db.upsertStaffTask({ ...body, title: String(body.title).trim() });
    res.json({ ok: true, task });
  });

  app.delete('/api/admin/tasks/:id', requireOperations, (req, res) => {
    const deleted = db.deleteStaffTask(paramStr(req.params.id));
    if (!deleted) {
      res.status(404).json({ ok: false, message: 'Task not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/settings', requireStaff, (_req, res) => {
    res.json({ ok: true, settings: db.getSiteSettings() });
  });

  app.put('/api/admin/settings', requireCatalogWrite, (req, res) => {
    const body = { ...(req.body || {}) } as Record<string, unknown>;
    for (const field of ['supportEmail', 'admissionsEmail', 'salesEmail'] as const) {
      if (body[field] !== undefined) {
        const cleanVal = String(body[field] || '').replace(/[\r\n]+/g, '').trim();
        if (cleanVal && (cleanVal.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanVal))) {
          res.status(400).json({ ok: false, message: `Invalid email format for ${field}.` });
          return;
        }
        body[field] = cleanVal;
      }
    }
    const updated = db.updateSiteSettings(body);
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'settings_updated',
      entityType: 'site_settings',
      entityId: 'main',
      details: { companyName: updated.companyName, legalOperator: updated.legalOperator },
    });
    res.json({ ok: true, settings: updated });
  });

  app.get('/api/admin/landing-studio', requireStaff, (_req, res) => {
    const settings = db.getSiteSettings();
    res.json({
      ok: true,
      live: settings.landingPage,
      draft: settings.landingPageDraft || settings.landingPage,
      hasDraftChanges: Boolean(settings.landingPageDraft),
      featuredProductIds: settings.featuredProductIds,
      featuredCountrySlugs: settings.featuredCountrySlugs,
      seo: settings.seo,
      countries: db.listCountries(true),
      products: db.listProducts({ includeUnpublished: true, includeArchived: false }),
      versions: db.listLandingVersions(20),
    });
  });

  app.put('/api/admin/landing-studio/draft', requireCatalogWrite, (req, res) => {
    const body = req.body || {};
    const draftPayload = body.landingPage || body.draft;
    if (!draftPayload || typeof draftPayload !== 'object') {
      res.status(400).json({ ok: false, message: 'Landing page configuration payload is required.' });
      return;
    }
    const updated = db.updateSiteSettings({
      landingPageDraft: draftPayload,
      featuredProductIds: Array.isArray(body.featuredProductIds) ? body.featuredProductIds : undefined,
      featuredCountrySlugs: Array.isArray(body.featuredCountrySlugs) ? body.featuredCountrySlugs : undefined,
      seo: body.seo && typeof body.seo === 'object' ? body.seo : undefined,
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'landing_studio_draft_saved',
      entityType: 'site_settings',
      entityId: 'landing_page_draft',
      details: { headline: updated.landingPageDraft?.hero?.headline || '' },
    });
    res.json({
      ok: true,
      draft: updated.landingPageDraft || updated.landingPage,
      hasDraftChanges: Boolean(updated.landingPageDraft),
    });
  });

  app.post('/api/admin/landing-studio/publish', requireCatalogWrite, (req, res) => {
    const cur = db.getSiteSettings();
    const body = req.body || {};
    const nextLive = body.landingPage || cur.landingPageDraft || cur.landingPage;
    const actor = actorInfo(req);

    const updated = db.updateSiteSettings({
      landingPage: nextLive,
      landingPageDraft: undefined,
      homepageHeadline: nextLive.hero?.headline || cur.homepageHeadline,
      homepageSubheadline: nextLive.hero?.subtitle || cur.homepageSubheadline,
      primaryColor: nextLive.brandPalette?.midnightNavy || cur.primaryColor,
      accentColor: nextLive.brandPalette?.emeraldGreen || cur.accentColor,
      featuredProductIds: Array.isArray(body.featuredProductIds) ? body.featuredProductIds : cur.featuredProductIds,
      featuredCountrySlugs: Array.isArray(body.featuredCountrySlugs) ? body.featuredCountrySlugs : cur.featuredCountrySlugs,
      seo: body.seo && typeof body.seo === 'object' ? body.seo : cur.seo,
    });

    const version = db.saveLandingVersion(
      String(body.versionLabel || `Published ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`),
      actor.email,
      updated.landingPage
    );

    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'landing_page_published',
      entityType: 'site_settings',
      entityId: 'landing_page',
      details: { headline: updated.landingPage.hero.headline, versionId: version.id },
    });
    res.json({ ok: true, live: updated.landingPage, settings: updated, version });
  });

  app.get('/api/admin/landing-studio/versions', requireStaff, (_req, res) => {
    res.json({ ok: true, versions: db.listLandingVersions(25) });
  });

  app.post('/api/admin/landing-studio/versions', requireCatalogWrite, (req, res) => {
    const cur = db.getSiteSettings();
    const actor = actorInfo(req);
    const snapshot = db.saveLandingVersion(
      String(req.body?.label || `Manual Snapshot ${new Date().toISOString().slice(0, 16)}`),
      actor.email,
      cur.landingPageDraft || cur.landingPage
    );
    res.json({ ok: true, version: snapshot });
  });

  app.post('/api/admin/landing-studio/restore/:id', requireCatalogWrite, (req, res) => {
    const version = db.getLandingVersion(paramStr(req.params.id));
    if (!version) {
      res.status(404).json({ ok: false, message: 'Landing page version not found.' });
      return;
    }
    const publishImmediately = req.body?.publishImmediately === true;
    const updated = db.updateSiteSettings(
      publishImmediately ? { landingPage: version.landingPage, landingPageDraft: undefined } : { landingPageDraft: version.landingPage }
    );
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'landing_version_restored',
      entityType: 'landing_versions',
      entityId: version.id,
      details: { publishImmediately, label: version.label },
    });
    res.json({ ok: true, draft: updated.landingPageDraft || updated.landingPage, live: updated.landingPage });
  });

  app.post('/api/admin/landing-studio/reset-draft', requireCatalogWrite, (req, res) => {
    const updated = db.updateSiteSettings({ landingPageDraft: undefined });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'landing_studio_draft_reset',
      entityType: 'site_settings',
      entityId: 'landing_page_draft',
      details: {},
    });
    res.json({ ok: true, draft: updated.landingPage });
  });

  app.get('/api/admin/media', requireStaff, (_req, res) => {
    const files: Array<{ fileName: string; url: string; sizeBytes: number; createdAt: string }> = [];
    if (fs.existsSync(siteUploadDir)) {
      for (const name of fs.readdirSync(siteUploadDir)) {
        const full = path.join(siteUploadDir, name);
        const stat = fs.statSync(full);
        if (stat.isFile()) {
          files.push({
            fileName: name,
            url: `/uploads/site/${name}`,
            sizeBytes: stat.size,
            createdAt: stat.mtime.toISOString(),
          });
        }
      }
      files.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    }
    res.json({ ok: true, files });
  });

  app.delete('/api/admin/media/:filename', requireCatalogWrite, (req, res) => {
    const rawName = path.basename(paramStr(req.params.filename));
    if (!rawName || rawName === '.' || rawName === '..' || !/^[a-zA-Z0-9._-]+$/.test(rawName)) {
      res.status(400).json({ ok: false, message: 'Invalid media filename.' });
      return;
    }
    const baseDir = path.resolve(siteUploadDir);
    const resolved = path.resolve(baseDir, rawName);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ ok: false, message: 'Media file not found.' });
      return;
    }
    fs.unlinkSync(resolved);
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'media_asset_deleted',
      entityType: 'media',
      entityId: rawName,
      details: {},
    });
    res.json({ ok: true });
  });

  app.post('/api/admin/upload-asset', requireCatalogWrite, (req, res) => {
    const { fileName, mimeType, base64Content } = req.body || {};
    const ext = ALLOWED_IMAGE_MIME[String(mimeType || '').toLowerCase()];
    if (!ext || !base64Content) {
      res.status(400).json({ ok: false, message: 'Valid PNG, JPG, WEBP, SVG, MP4, or WEBM media file required.' });
      return;
    }
    const raw = String(base64Content).replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(raw, 'base64');
    if (buf.length > 18 * 1024 * 1024) {
      res.status(400).json({ ok: false, message: 'Media file size must not exceed 18 MB.' });
      return;
    }
    const safeStem = slugify(path.basename(String(fileName || 'asset'), path.extname(String(fileName || ''))));
    const finalName = `${safeStem}-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(siteUploadDir, finalName), buf);
    res.json({ ok: true, url: `/uploads/site/${finalName}` });
  });

  app.get('/api/admin/staff-users', requireSuperAdmin, (_req, res) => {
    res.json({ ok: true, users: db.listStaffUsers(), roles: Object.keys(ROLE_PERMISSIONS) });
  });

  app.post('/api/admin/staff-users', requireSuperAdmin, (req, res) => {
    const { id, email, fullName, role, active, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ ok: false, message: 'Valid staff email is required.' });
      return;
    }
    const allowedStaffRoles: AdminStaffUser['role'][] = [
      'super_admin',
      'admin',
      'finance_manager',
      'counselor',
      'content_manager',
      'support_staff',
    ];
    const cleanRole: AdminStaffUser['role'] = allowedStaffRoles.includes(role) ? role : 'support_staff';
    if (!id && (!password || String(password).length < 6)) {
      res.status(400).json({ ok: false, message: 'Initial password (min 6 chars) is required for new staff accounts.' });
      return;
    }
    const saved = db.upsertStaffUser({
      id: id ? String(id) : undefined,
      email: cleanEmail,
      fullName: String(fullName || cleanEmail.split('@')[0]).trim(),
      role: cleanRole,
      active: active !== false,
      passwordHash: password ? hashAdminPassword(String(password)) : undefined,
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: id ? 'staff_user_updated' : 'staff_user_created',
      entityType: 'admin_staff_users',
      entityId: saved.id,
      details: { email: saved.email, role: saved.role, active: saved.active },
    });
    res.json({ ok: true, user: saved });
  });

  app.delete('/api/admin/staff-users/:id', requireSuperAdmin, (req, res) => {
    const id = paramStr(req.params.id);
    const deleted = db.deleteStaffUser(id);
    if (!deleted) {
      res.status(404).json({ ok: false, message: 'Staff user not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'staff_user_deleted',
      entityType: 'admin_staff_users',
      entityId: id,
      details: {},
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/backup/export.json', requireSuperAdmin, (req, res) => {
    const snapshot = db.exportDatabaseSnapshot();
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'database_backup_exported',
      entityType: 'database',
      entityId: 'export',
      details: {},
    });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="scb-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(snapshot, null, 2));
  });

  app.post('/api/admin/backup/restore', requireSuperAdmin, (req, res) => {
    try {
      const snapshot = req.body?.snapshot || req.body;
      const result = db.restoreDatabaseSnapshot(snapshot);
      const actor = actorInfo(req);
      db.addAuditLog({
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'database_backup_restored',
        entityType: 'database',
        entityId: 'restore',
        details: result.restoredCounts,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to restore backup snapshot.',
      });
    }
  });

  app.get('/api/admin/audit-logs', requireStaff, (_req, res) => {
    res.json({ ok: true, logs: db.listAuditLogs(150) });
  });

  // 10. Protected Email & Notification Endpoints
  app.get('/api/email-templates', requireStaff, (_req, res) => {
    res.json({ ok: true, templates: mailer.loadEmailTemplates() });
  });

  app.post('/api/email-templates', requireStaff, (req, res) => {
    const { id, title, category, subject, body } = req.body || {};
    if (!title || !subject || !body) {
      res.status(400).json({ ok: false, message: 'Title, subject, and body are required.' });
      return;
    }
    const templates = mailer.loadEmailTemplates();
    if (id) {
      const idx = templates.findIndex((t) => t.id === id);
      if (idx !== -1) {
        templates[idx] = { ...templates[idx], title, category: category || 'General', subject, body };
      } else {
        templates.unshift({ id, title, category: category || 'General', subject, body });
      }
    } else {
      templates.unshift({
        id: 'tpl-' + Math.random().toString(36).substring(2, 9),
        title,
        category: category || 'General',
        subject,
        body,
      });
    }
    mailer.saveEmailTemplates(templates);
    res.json({ ok: true, message: 'Email template saved successfully.', templates });
  });

  app.delete('/api/email-templates/:id', requireStaff, (req, res) => {
    const templates = mailer.loadEmailTemplates().filter((t) => t.id !== req.params.id);
    mailer.saveEmailTemplates(templates);
    res.json({ ok: true, message: 'Template deleted.', templates });
  });

  app.post('/api/send-template-email', requireStaff, async (req, res) => {
    const { to, subject, body, variables } = req.body || {};
    if (!to || !subject || !body) {
      res.status(400).json({ ok: false, message: 'Recipient, subject, and body are required.' });
      return;
    }
    let finalSubject = String(subject);
    let finalBody = String(body);
    const vars = (variables || {}) as Record<string, unknown>;
    Object.keys(vars).forEach((key) => {
      const regex = new RegExp(`\\{${key}\\}`, 'gi');
      const val = vars[key] != null ? String(vars[key]) : '';
      finalSubject = finalSubject.replace(regex, val);
      finalBody = finalBody.replace(regex, val);
    });

    const cfg = mailer.getConfig();
    const formattedHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #cbd5e1; border-radius: 10px; background: #ffffff;">
        <div style="background: #14315e; color: #ffffff; padding: 18px 20px; border-radius: 8px 8px 0 0; text-align: center;">
          <h2 style="margin: 0; font-size: 1.3rem;">Study with Czech Bridge</h2>
        </div>
        <div style="padding: 22px 0; color: #334155; font-size: 0.98rem; line-height: 1.6; white-space: pre-line;">${finalBody}</div>
        <div style="border-top: 1px solid #e2e8f0; padding-top: 14px; text-align: center; color: #94a3b8; font-size: 0.82rem;">
          Study with Czech Bridge · HJ Global Solutions s.r.o. · Brno, Czech Republic · ${cfg.fromEmail}
        </div>
      </div>`;

    const logResult = await mailer.sendEmail({
      to: String(to),
      subject: finalSubject,
      text: finalBody,
      html: formattedHtml,
      type: 'admin_template_email',
    });
    res.json({ ok: true, message: `Email sent to ${to}`, result: logResult });
  });

  app.get('/api/email-config', requireStaff, (_req, res) => {
    res.json({ ok: true, config: mailer.getSafeConfig(), logs: mailer.getLogs(20) });
  });

  app.post('/api/email-config', requireSuperAdmin, (req, res) => {
    mailer.updateConfig(req.body || {});
    res.json({ ok: true, message: 'Private email & SMTP settings updated successfully.' });
  });

  app.post('/api/test-email', requireStaff, async (req, res) => {
    const cfg = mailer.getConfig();
    const targetEmail = req.body?.recipient || cfg.adminEmail || 'info@studywithczechbridge.com';
    const result = await mailer.sendEmail({
      to: targetEmail,
      subject: 'Test Email — StudyWithCzechBridge Private SMTP Integration',
      text: `Hello,\n\nThis is a test notification from Study with Czech Bridge.\nTimestamp: ${new Date().toISOString()}`,
      type: 'test',
    });
    res.json({ ok: true, result });
  });

  app.post('/api/notify-login', async (req, res) => {
    const cfg = mailer.getConfig();
    const { email, fullName, role } = req.body || {};
    let userAlert = null;
    if (cfg.notifyOnLogin && email) {
      userAlert = await mailer.sendEmail({
        to: email,
        subject: 'Account Login Notification — Study with Czech Bridge',
        text: `Hello ${fullName || 'User'},\n\nA new login was recorded for your account (${role || 'Student'}) on ${new Date().toISOString()}.`,
        type: 'login_user',
      });
    }
    res.json({ ok: true, userAlert });
  });

  app.post('/api/notify-admission-update', async (req, res) => {
    const cfg = mailer.getConfig();
    const { studentEmail, studentName, stepTitle, newStatus, adminNotes } = req.body || {};
    let userAlert = null;
    if (cfg.notifyOnAdmissionUpdate && studentEmail) {
      userAlert = await mailer.sendEmail({
        to: studentEmail,
        subject: `Update: ${stepTitle || 'Admission Status'} (${newStatus || 'Updated'})`,
        text: `Dear ${studentName || 'Student'},\n\nMilestone: ${stepTitle || 'General'}\nStatus: ${newStatus}\n${adminNotes ? `Notes: ${adminNotes}` : ''}`,
        type: 'admission_update_student',
      });
    }
    res.json({ ok: true, userAlert });
  });

  app.post('/api/notify-counselor-assigned', async (req, res) => {
    const { studentEmail, studentName, counselorName, counselorEmail } = req.body || {};
    let studentAlert = null;
    if (studentEmail) {
      studentAlert = await mailer.sendEmail({
        to: studentEmail,
        subject: `Advisor Assigned: ${counselorName || 'Specialist'}`,
        text: `Dear ${studentName || 'Student'},\n\n${counselorName || 'An advisor'} (${counselorEmail || ''}) has been assigned to support your application.`,
        type: 'counselor_assigned_student',
      });
    }
    res.json({ ok: true, studentAlert });
  });

  app.post('/api/notify-task-assigned', async (req, res) => {
    const { toEmail, toName, taskTitle, taskDescription, dueDate } = req.body || {};
    let alert = null;
    if (toEmail) {
      alert = await mailer.sendEmail({
        to: toEmail,
        subject: `Task Assigned: ${taskTitle || 'New Task'}`,
        text: `Dear ${toName || 'User'},\n\nTask: ${taskTitle}\n${taskDescription || ''}\nDue: ${dueDate || 'Flexible'}`,
        type: 'task_assigned',
      });
    }
    res.json({ ok: true, alert });
  });

  app.post('/api/welcome', async (req, res) => {
    const { email, fullName } = req.body || {};
    const result = await mailer.sendEmail({
      to: email,
      subject: 'Welcome to Study with Czech Bridge',
      text: `Dear ${fullName || 'Student'},\n\nWelcome to Study with Czech Bridge (HJ Global Solutions s.r.o., Brno, Czech Republic).`,
      type: 'welcome',
    });
    res.json({ ok: true, message: `Welcome email sent to ${email}`, details: result });
  });

  // 11. Preserved Existing HTML Portal Routes (Student Dashboard, Auth, Legacy Admin)
  const preservedHtmlPages = [
    'admin',
    'admin.html',
    'dashboard',
    'dashboard.html',
    'apply',
    'apply.html',
    'login',
    'login.html',
    'register',
    'register.html',
    'programs',
    'programs.html',
    'about',
    'about.html',
    'contact',
    'contact.html',
  ];

  app.get(['/admin/products-config', '/products-config'], (_req, res) => {
    res.redirect('/admin?tab=mkt-product-config');
  });

  for (const page of preservedHtmlPages) {
    app.get(`/${page}`, (req, res, next) => {
      const htmlName = page.endsWith('.html') ? page : `${page}.html`;
      const fullPath = path.join(rootDir, 'frontend', htmlName);
      if (fs.existsSync(fullPath)) {
        res.sendFile(fullPath);
        return;
      }
      next();
    });
  }

  // 11B. Public Data & Admin Legacy Operations Endpoints (SQLite-Backed)
  const LEGACY_APP_STATUSES = [
    'Pending Review',
    'Under Review',
    'Document Requested',
    'Document Received',
    'Document Evaluated',
    'Legalization',
    'Super Legalization',
    'Nostrification',
    'University Selected',
    'Program Selected',
    'Applied to Universities',
    'Waiting for Entrance Exam',
    'Conditional Admission Letter Received',
    'Tuition Fees Paid',
    'Main Offer Letter Received',
    'Prepared Documents for Visa',
    'Appointment Scheduled',
    'Interview Preparation',
    'Visa Processing',
    'Accepted',
    'Rejected',
    'Dropped',
    'Pending Payment',
    'Onboarding Ready',
    'In Progress',
    'Completed',
    'Cancelled / Refunded',
  ];

  function isSafeExternalOrLocalUrl(raw: string): boolean {
    const val = String(raw || '').trim();
    if (!val) return true;
    if (val.startsWith('/')) return true;
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }

  function listMergedDirectoryUsers() {
    const dirUsers = db.listDirectoryUsers();
    const seenEmails = new Set(dirUsers.map((u) => u.email.toLowerCase()).filter(Boolean));
    const seenIds = new Set(dirUsers.map((u) => u.id));
    const result = [...dirUsers];

    for (const st of db.listStaffUsers()) {
      const em = st.email.toLowerCase();
      if (seenIds.has(st.id) || (em && seenEmails.has(em))) continue;
      seenIds.add(st.id);
      if (em) seenEmails.add(em);
      result.push({
        id: st.id,
        fullName: st.fullName || st.email,
        email: st.email,
        phone: '',
        role: st.role || 'support_staff',
        assignedAgentId: '',
        assignedAgentName: '',
        assignedAgentEmail: '',
        assignedAgentPhone: '',
        specializationTrack: '',
        advisorCommission: 300,
        capacity: 15,
        status: st.active ? 'Active' : 'Inactive',
        notes: '',
        createdAt: st.createdAt,
        updatedAt: st.updatedAt,
      });
    }

    for (const c of db.listCustomers()) {
      const em = c.email.toLowerCase();
      if (seenIds.has(c.id) || (em && seenEmails.has(em))) continue;
      seenIds.add(c.id);
      if (em) seenEmails.add(em);
      result.push({
        id: c.id,
        fullName: c.fullName || c.email,
        email: c.email,
        phone: c.phone || '',
        role: 'student',
        assignedAgentId: '',
        assignedAgentName: '',
        assignedAgentEmail: '',
        assignedAgentPhone: '',
        specializationTrack: '',
        advisorCommission: 0,
        capacity: 15,
        status: 'Active',
        notes: c.notes || '',
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      });
    }

    return result;
  }

  function orderToApplicationRecord(o: ReturnType<typeof db.listOrders>[number]) {
    return {
      id: o.orderRef || o.id,
      userId: o.customerEmail || o.orderRef,
      fullName: o.customerName || o.customerEmail || 'Customer',
      email: o.customerEmail || '',
      phone: o.customerPhone || '',
      nationality: '',
      targetCountry: o.countryName || 'Czech Republic',
      serviceTrack: 'Service Order',
      program: o.productName || 'Marketplace Service',
      level: `Order ${o.orderRef || ''}`,
      intake: o.createdAt ? String(o.createdAt).slice(0, 10) : '—',
      status: o.deliveryStatus || 'Onboarding Ready',
      assignedAgentId: o.assignedStaff || '',
      assignedAgentName: o.assignedStaff || '',
      assignedAgentEmail: '',
      assignedAgentPhone: '',
      adminNotes: o.internalNotes || '',
      adminPrivateNotes: '',
      serviceFee: String(o.amountEur || 0),
      requiredDepositAmount: String(o.amountEur || 0),
      customDueAmount: '',
      paymentDueDate: '',
      depositStatus: o.paymentStatus === 'Paid' ? 'Deposit Paid' : 'Pending Deposit',
      advisorCommission: '0',
      payoutStatus: o.paymentStatus === 'Paid' ? 'Paid' : 'Pending',
      deposits:
        o.paymentStatus === 'Paid'
          ? [
              {
                id: `ord_${o.orderRef}`,
                amount: o.amountEur || 0,
                date: String(o.createdAt || '').slice(0, 10),
                description: `Stripe Order ${o.orderRef}`,
                method: 'Stripe',
                ref: o.stripePaymentIntentId || o.stripeSessionId || o.orderRef,
                status: 'Verified',
              },
            ]
          : [],
      expenses: [],
      stepCustomData: {},
      stepCompletionTrail: [],
      submittedAt: o.createdAt,
      updatedAt: o.updatedAt || o.createdAt,
    };
  }

  function listMergedApplications() {
    const persisted = db.listStudentApplications();
    const seen = new Set(persisted.map((a) => a.id));
    const merged = [...persisted];
    for (const o of db.listOrders()) {
      const refId = o.orderRef || o.id;
      if (seen.has(refId)) continue;
      seen.add(refId);
      merged.push(orderToApplicationRecord(o));
    }
    return merged;
  }

  function ensureMaterializedApplication(idOrRef: string) {
    const existing = db.getStudentApplicationById(idOrRef);
    if (existing) return existing;
    const order = db.getOrderByRef(idOrRef);
    if (!order) return null;
    return db.upsertStudentApplication(orderToApplicationRecord(order));
  }

  // Public read endpoints for landing/portal widgets
  app.get('/api/universities', (req, res) => {
    const all = db.listUniversities();
    const countrySet = Array.from(new Set(all.map((u) => u.country).filter(Boolean))).sort();
    const qCountry = typeof req.query.country === 'string' ? req.query.country.trim().toLowerCase() : '';
    const qType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : '';
    const qSearch = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const filtered = all.filter((u) => {
      if (qCountry && u.country.toLowerCase() !== qCountry) return false;
      if (qType && u.type.toLowerCase() !== qType) return false;
      if (qSearch) {
        const hay = `${u.name} ${u.country} ${u.website} ${u.tuitionFees} ${u.type}`.toLowerCase();
        if (!hay.includes(qSearch)) return false;
      }
      return true;
    });
    res.json({ ok: true, universities: filtered, countries: countrySet });
  });

  app.get('/api/testimonials', (_req, res) => {
    res.json({ ok: true, testimonials: db.listVideoTestimonials() });
  });

  app.get('/api/packages', (_req, res) => {
    res.json({ ok: true, packages: db.listServicePackages() });
  });

  // Admin Universities CRUD
  app.get('/api/admin/legacy/universities', requireStaff, (_req, res) => {
    const universities = db.listUniversities();
    const countries = Array.from(new Set(universities.map((u) => u.country).filter(Boolean))).sort();
    res.json({ ok: true, universities, countries });
  });

  app.post('/api/admin/legacy/universities', requireCatalogWrite, (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const country = String(b.country || '').trim();
    if (!name || !country) {
      res.status(400).json({ ok: false, message: 'University name and country are required.' });
      return;
    }
    const website = String(b.website || '').trim();
    if (website && !isSafeExternalOrLocalUrl(website)) {
      res.status(400).json({ ok: false, message: 'Website URL must use http:// or https://.' });
      return;
    }
    const university = db.upsertUniversity({
      id: b.id ? String(b.id) : undefined,
      country,
      countryTotalUniv: Number(b.countryTotalUniv ?? b.countryTotal ?? 1),
      name,
      website,
      type: String(b.type || 'Public'),
      scienceSubjects: Number(b.scienceSubjects || 0),
      commerceSubjects: Number(b.commerceSubjects || 0),
      artsSubjects: Number(b.artsSubjects || 0),
      engineeringSubjects: Number(b.engineeringSubjects || 0),
      tuitionFees: String(b.tuitionFees || 'Contact Faculty'),
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'university_saved',
      entityType: 'university',
      entityId: university.id,
      details: { name: university.name, country: university.country },
    });
    res.json({ ok: true, university });
  });

  app.delete('/api/admin/legacy/universities/:id', requireCatalogWrite, (req, res) => {
    const id = paramStr(req.params.id);
    const deleted = db.deleteUniversity(id);
    if (!deleted) {
      res.status(404).json({ ok: false, message: 'University record not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'university_deleted',
      entityType: 'university',
      entityId: id,
      details: {},
    });
    res.json({ ok: true });
  });

  // Admin Video Testimonials CRUD
  app.get('/api/admin/legacy/testimonials', requireStaff, (_req, res) => {
    res.json({ ok: true, testimonials: db.listVideoTestimonials() });
  });

  app.post('/api/admin/legacy/testimonials', requireCatalogWrite, (req, res) => {
    const b = req.body || {};
    const studentName = String(b.studentName || '').trim();
    const videoUrl = String(b.videoUrl || '').trim();
    const posterUrl = String(b.posterUrl || '').trim();
    if (!studentName || !videoUrl) {
      res.status(400).json({ ok: false, message: 'Student name and video URL are required.' });
      return;
    }
    if (!isSafeExternalOrLocalUrl(videoUrl) || (posterUrl && !isSafeExternalOrLocalUrl(posterUrl))) {
      res.status(400).json({ ok: false, message: 'Video and poster URLs must use http://, https://, or relative / paths.' });
      return;
    }
    const testimonial = db.upsertVideoTestimonial({
      id: b.id ? String(b.id) : undefined,
      studentName,
      location: String(b.location || ''),
      university: String(b.university || ''),
      program: String(b.program || ''),
      quote: String(b.quote || ''),
      rating: Number(b.rating || 5),
      videoUrl,
      posterUrl,
      videoType: String(b.videoType || 'mp4'),
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'testimonial_saved',
      entityType: 'testimonial',
      entityId: testimonial.id,
      details: { studentName: testimonial.studentName },
    });
    res.json({ ok: true, testimonial });
  });

  app.delete('/api/admin/legacy/testimonials/:id', requireCatalogWrite, (req, res) => {
    const id = paramStr(req.params.id);
    const deleted = db.deleteVideoTestimonial(id);
    if (!deleted) {
      res.status(404).json({ ok: false, message: 'Testimonial not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'testimonial_deleted',
      entityType: 'testimonial',
      entityId: id,
      details: {},
    });
    res.json({ ok: true });
  });

  // Admin Service Packages CRUD
  app.get('/api/admin/legacy/packages', requireStaff, (_req, res) => {
    res.json({ ok: true, packages: db.listServicePackages() });
  });

  app.post('/api/admin/legacy/packages', requireCatalogWrite, (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) {
      res.status(400).json({ ok: false, message: 'Package name is required.' });
      return;
    }
    const pkg = db.upsertServicePackage({
      id: b.id ? String(b.id) : undefined,
      name,
      priceEur: Number(b.priceEur ?? 0),
      advisorCommission: Number(b.advisorCommission ?? 0),
      targetProgram: String(b.targetProgram || 'All Degrees'),
      description: String(b.description || ''),
      inclusions: Array.isArray(b.inclusions)
        ? b.inclusions.map((s: unknown) => String(s))
        : String(b.inclusions || '')
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'package_saved',
      entityType: 'service_package',
      entityId: pkg.id,
      details: { name: pkg.name, priceEur: pkg.priceEur },
    });
    res.json({ ok: true, package: pkg });
  });

  app.delete('/api/admin/legacy/packages/:id', requireCatalogWrite, (req, res) => {
    const id = paramStr(req.params.id);
    const deleted = db.deleteServicePackage(id);
    if (!deleted) {
      res.status(404).json({ ok: false, message: 'Service package not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'package_deleted',
      entityType: 'service_package',
      entityId: id,
      details: {},
    });
    res.json({ ok: true });
  });

  // Admin Directory Users & Counselors
  app.get('/api/admin/legacy/users', requireStaff, (_req, res) => {
    res.json({ ok: true, users: listMergedDirectoryUsers() });
  });

  app.post('/api/admin/legacy/users', requireOperations, (req, res) => {
    const b = req.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    const fullName = String(b.fullName || '').trim();
    if (!email || !email.includes('@') || !fullName) {
      res.status(400).json({ ok: false, message: 'Full name and valid email address are required.' });
      return;
    }
    const actor = actorInfo(req);
    const requestedRole = String(b.role || 'student').trim().toLowerCase();
    if ((requestedRole === 'super_admin' || requestedRole === 'admin') && actor.role !== 'super_admin') {
      res.status(403).json({ ok: false, message: 'Only Super Admin can grant administrative roles.' });
      return;
    }

    const user = db.upsertDirectoryUser({
      id: b.id ? String(b.id) : undefined,
      fullName,
      email,
      phone: b.phone !== undefined ? String(b.phone) : undefined,
      role: requestedRole,
      assignedAgentId: b.assignedAgentId !== undefined ? String(b.assignedAgentId) : undefined,
      assignedAgentName: b.assignedAgentName !== undefined ? String(b.assignedAgentName) : undefined,
      specializationTrack: b.specializationTrack !== undefined ? String(b.specializationTrack) : undefined,
      advisorCommission: b.advisorCommission !== undefined ? Number(b.advisorCommission) : undefined,
      capacity: b.capacity !== undefined ? Number(b.capacity) : undefined,
      status: b.status !== undefined ? String(b.status) : undefined,
      notes: b.notes !== undefined ? String(b.notes) : undefined,
    });

    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'directory_user_saved',
      entityType: 'directory_user',
      entityId: user.id,
      details: { email: user.email, role: user.role },
    });
    res.json({ ok: true, user });
  });

  app.patch('/api/admin/legacy/users/:id/role', requireSuperAdmin, (req, res) => {
    const id = paramStr(req.params.id);
    const newRole = String(req.body?.role || '').trim().toLowerCase();
    if (!newRole) {
      res.status(400).json({ ok: false, message: 'Role is required.' });
      return;
    }
    const merged = listMergedDirectoryUsers().find((u) => u.id === id);
    if (!merged) {
      res.status(404).json({ ok: false, message: 'User not found.' });
      return;
    }
    const updated = db.upsertDirectoryUser({
      ...merged,
      id: merged.id,
      role: newRole,
    });
    const staffRoleMap: Record<string, AdminStaffUser['role']> = {
      super_admin: 'super_admin',
      admin: 'admin',
      finance_manager: 'finance_manager',
      finance: 'finance_manager',
      counselor: 'counselor',
      councilor: 'counselor',
      agent: 'counselor',
      content_manager: 'content_manager',
      support_staff: 'support_staff',
      staff: 'support_staff',
    };
    const mappedStaffRole = staffRoleMap[newRole];
    const staffRow = db.getStaffUserByEmail(merged.email);
    if (staffRow && mappedStaffRole && staffRow.role !== mappedStaffRole && newRole !== 'student') {
      db.upsertStaffUser({ id: staffRow.id, email: staffRow.email, fullName: staffRow.fullName, role: mappedStaffRole });
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'directory_user_role_updated',
      entityType: 'directory_user',
      entityId: updated.id,
      details: { email: updated.email, role: newRole },
    });
    res.json({ ok: true, user: updated });
  });

  app.post('/api/admin/legacy/assign-agent', requireOperations, (req, res) => {
    const { studentId, agentId, agentName } = req.body || {};
    const targetKey = String(studentId || '').trim();
    if (!targetKey) {
      res.status(400).json({ ok: false, message: 'Student identifier is required.' });
      return;
    }
    const mergedUsers = listMergedDirectoryUsers();
    const agentObj = agentId ? mergedUsers.find((u) => u.id === String(agentId)) : null;
    const resolvedName = String(agentName || agentObj?.fullName || '').trim();
    const resolvedId = String(agentId || '').trim();
    const resolvedEmail = agentObj?.email || '';
    const resolvedPhone = agentObj?.phone || '';

    const studentUser = mergedUsers.find(
      (u) => u.id === targetKey || u.email.toLowerCase() === targetKey.toLowerCase()
    );
    if (studentUser) {
      db.upsertDirectoryUser({
        ...studentUser,
        assignedAgentId: resolvedId,
        assignedAgentName: resolvedName,
        assignedAgentEmail: resolvedEmail,
        assignedAgentPhone: resolvedPhone,
      });
    }

    const apps = db.listStudentApplications().filter(
      (a) => a.id === targetKey || a.userId === targetKey || a.email.toLowerCase() === targetKey.toLowerCase()
    );
    for (const appRec of apps) {
      db.upsertStudentApplication({
        ...appRec,
        assignedAgentId: resolvedId,
        assignedAgentName: resolvedName,
        assignedAgentEmail: resolvedEmail,
        assignedAgentPhone: resolvedPhone,
      });
    }

    const orders = db.listOrders().filter(
      (o) => o.orderRef === targetKey || o.customerEmail.toLowerCase() === targetKey.toLowerCase()
    );
    for (const ord of orders) {
      db.updateOrder(ord.orderRef, { assignedStaff: resolvedName || resolvedId });
    }

    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'counselor_assigned',
      entityType: 'directory_user',
      entityId: targetKey,
      details: { agentId: resolvedId, agentName: resolvedName },
    });
    res.json({ ok: true });
  });

  app.delete('/api/admin/legacy/users/:id', requireSuperAdmin, (req, res) => {
    const id = paramStr(req.params.id);
    const dirDeleted = db.deleteDirectoryUser(id);
    const staffDeleted = db.deleteStaffUser(id);
    if (!dirDeleted && !staffDeleted) {
      res.status(404).json({ ok: false, message: 'User record not found or is protected.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'directory_user_deleted',
      entityType: 'directory_user',
      entityId: id,
      details: {},
    });
    res.json({ ok: true });
  });

  // Admin Student Applications, 20-Step Roadmap & Financial Ledger
  app.get('/api/admin/legacy/applications', requireStaff, (_req, res) => {
    res.json({
      ok: true,
      applications: listMergedApplications(),
      statuses: LEGACY_APP_STATUSES,
    });
  });

  app.get('/api/admin/legacy/applications/:id', requireStaff, (req, res) => {
    const id = paramStr(req.params.id);
    const appRec = listMergedApplications().find((a) => a.id === id || a.userId === id);
    if (!appRec) {
      res.status(404).json({ ok: false, message: 'Application record not found.' });
      return;
    }
    const docsByUser = appRec.userId ? db.listUserDocuments(appRec.userId) : [];
    const docsByApp = appRec.id !== appRec.userId ? db.listUserDocuments(appRec.id) : [];
    const seenDoc = new Set(docsByUser.map((d) => d.id));
    const documents = [...docsByUser, ...docsByApp.filter((d) => !seenDoc.has(d.id))];
    res.json({
      ok: true,
      application: appRec,
      documents,
      statuses: LEGACY_APP_STATUSES,
    });
  });

  app.patch('/api/admin/legacy/applications/:id/status', requireOperations, (req, res) => {
    const id = paramStr(req.params.id);
    const existing = ensureMaterializedApplication(id);
    if (!existing) {
      res.status(404).json({ ok: false, message: 'Application record not found.' });
      return;
    }
    const { status, adminNotes } = req.body || {};
    const nextStatus = status ? String(status).trim() : existing.status;
    const updated = db.upsertStudentApplication({
      ...existing,
      status: nextStatus,
      adminNotes: adminNotes !== undefined ? String(adminNotes) : existing.adminNotes,
    });
    if (db.getOrderByRef(id)) {
      const mappedDeliveryStatus: DeliveryStatus | undefined = VALID_DELIVERY_STATUSES.includes(
        nextStatus as DeliveryStatus
      )
        ? (nextStatus as DeliveryStatus)
        : nextStatus === 'Document Requested'
        ? 'Documents Requested'
        : nextStatus === 'Accepted'
        ? 'Completed'
        : nextStatus === 'Rejected' || nextStatus === 'Dropped'
        ? 'Cancelled / Refunded'
        : undefined;
      const orderPatch: { deliveryStatus?: DeliveryStatus; internalNotes?: string } = {};
      if (mappedDeliveryStatus) {
        orderPatch.deliveryStatus = mappedDeliveryStatus;
      }
      if (adminNotes !== undefined) {
        orderPatch.internalNotes = String(adminNotes);
      }
      if (Object.keys(orderPatch).length > 0) {
        db.updateOrder(id, orderPatch);
      }
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'application_status_updated',
      entityType: 'student_application',
      entityId: updated.id,
      details: { status: nextStatus },
    });
    res.json({ ok: true, application: updated });
  });

  app.patch('/api/admin/legacy/applications/:id/journey', requireOperations, (req, res) => {
    const id = paramStr(req.params.id);
    const existing = ensureMaterializedApplication(id);
    if (!existing) {
      res.status(404).json({ ok: false, message: 'Application record not found.' });
      return;
    }
    const { stepCustomData, stepCompletionTrail } = req.body || {};
    const updated = db.upsertStudentApplication({
      ...existing,
      stepCustomData:
        stepCustomData && typeof stepCustomData === 'object'
          ? (stepCustomData as Record<string, Record<string, unknown>>)
          : existing.stepCustomData,
      stepCompletionTrail: Array.isArray(stepCompletionTrail)
        ? stepCompletionTrail.map((n: unknown) => Number(n)).filter((n) => Number.isFinite(n))
        : existing.stepCompletionTrail,
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'application_journey_updated',
      entityType: 'student_application',
      entityId: updated.id,
      details: { completedCount: updated.stepCompletionTrail.length },
    });
    res.json({ ok: true, application: updated });
  });

  app.patch('/api/admin/legacy/applications/:id/financial-ledger', requireFinance, (req, res) => {
    const id = paramStr(req.params.id);
    const existing = ensureMaterializedApplication(id);
    if (!existing) {
      res.status(404).json({ ok: false, message: 'Application record not found.' });
      return;
    }
    const b = req.body || {};
    const updated = db.upsertStudentApplication({
      ...existing,
      serviceFee: b.serviceFee !== undefined ? String(b.serviceFee) : existing.serviceFee,
      requiredDepositAmount:
        b.requiredDepositAmount !== undefined ? String(b.requiredDepositAmount) : existing.requiredDepositAmount,
      customDueAmount: b.customDueAmount !== undefined ? String(b.customDueAmount) : existing.customDueAmount,
      paymentDueDate: b.paymentDueDate !== undefined ? String(b.paymentDueDate) : existing.paymentDueDate,
      depositStatus: b.depositStatus !== undefined ? String(b.depositStatus) : existing.depositStatus,
      advisorCommission:
        b.advisorCommission !== undefined ? String(b.advisorCommission) : existing.advisorCommission,
      payoutStatus: b.payoutStatus !== undefined ? String(b.payoutStatus) : existing.payoutStatus,
      deposits: Array.isArray(b.deposits) ? b.deposits : existing.deposits,
      expenses: Array.isArray(b.expenses) ? b.expenses : existing.expenses,
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'application_ledger_updated',
      entityType: 'student_application',
      entityId: updated.id,
      details: {
        serviceFee: updated.serviceFee,
        advisorCommission: updated.advisorCommission,
        payoutStatus: updated.payoutStatus,
      },
    });
    res.json({ ok: true, application: updated });
  });

  app.patch('/api/admin/legacy/applications/:id/private-notes', requireOperations, (req, res) => {
    const id = paramStr(req.params.id);
    const existing = ensureMaterializedApplication(id);
    if (!existing) {
      res.status(404).json({ ok: false, message: 'Application record not found.' });
      return;
    }
    const updated = db.upsertStudentApplication({
      ...existing,
      adminPrivateNotes: String(req.body?.adminPrivateNotes ?? ''),
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'application_private_notes_updated',
      entityType: 'student_application',
      entityId: updated.id,
      details: {},
    });
    res.json({ ok: true, application: updated });
  });

  app.delete('/api/admin/legacy/applications/:id', requireSuperAdmin, (req, res) => {
    const id = paramStr(req.params.id);
    const deleted = db.deleteStudentApplication(id);
    if (!deleted) {
      res.status(404).json({ ok: false, message: 'Application record not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'application_deleted',
      entityType: 'student_application',
      entityId: id,
      details: {},
    });
    res.json({ ok: true });
  });

  // Admin Documents Vault CRUD
  app.get('/api/admin/legacy/documents', requireStaff, (req, res) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : undefined;
    res.json({ ok: true, documents: db.listUserDocuments(userId) });
  });

  app.get('/api/admin/legacy/documents/:id', requireStaff, (req, res) => {
    const id = paramStr(req.params.id);
    const doc = db.getUserDocumentById(id);
    if (!doc) {
      res.status(404).json({ ok: false, message: 'Document not found.' });
      return;
    }
    res.json({
      ok: true,
      document: doc,
      base64: doc.base64,
      mimeType: doc.mimeType,
      fileName: doc.fileName,
    });
  });

  app.post('/api/admin/legacy/documents', requireOperations, (req, res) => {
    const b = req.body || {};
    const targetUserId = String(b.targetUserId || b.userId || '').trim();
    if (!targetUserId) {
      res.status(400).json({ ok: false, message: 'Target user ID is required.' });
      return;
    }
    const base64 = String(b.base64 || '');
    if (base64.length > 16 * 1024 * 1024) {
      res.status(413).json({ ok: false, message: 'Document exceeds maximum 12MB upload limit.' });
      return;
    }
    const matchedUser = listMergedDirectoryUsers().find(
      (u) => u.id === targetUserId || u.email.toLowerCase() === targetUserId.toLowerCase()
    );
    const matchedApp = !matchedUser
      ? listMergedApplications().find((a) => a.userId === targetUserId || a.id === targetUserId)
      : null;

    const doc = db.upsertUserDocument({
      id: b.id ? String(b.id) : undefined,
      userId: targetUserId,
      userName: String(b.userName || matchedUser?.fullName || matchedApp?.fullName || ''),
      userEmail: String(b.userEmail || matchedUser?.email || matchedApp?.email || ''),
      docType: String(b.docType || 'Official Document'),
      fileName: path.basename(String(b.fileName || 'document.pdf')) || 'document.pdf',
      mimeType: String(b.mimeType || 'application/pdf'),
      base64,
      legalizationState: String(b.legalizationState || 'None'),
      notesFromAdmin: String(b.notes || b.notesFromAdmin || ''),
      assignedBySuperAdmin: true,
    });
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'document_assigned',
      entityType: 'user_document',
      entityId: doc.id,
      details: { userId: doc.userId, fileName: doc.fileName, docType: doc.docType },
    });
    res.json({ ok: true, document: { ...doc, base64: '' } });
  });

  app.patch('/api/admin/legacy/documents/:id/legalization', requireOperations, (req, res) => {
    const id = paramStr(req.params.id);
    const legalizationState = String(req.body?.legalizationState || 'None').trim();
    const updated = db.updateUserDocumentLegalization(id, legalizationState);
    if (!updated) {
      res.status(404).json({ ok: false, message: 'Document not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'document_legalization_updated',
      entityType: 'user_document',
      entityId: updated.id,
      details: { legalizationState },
    });
    res.json({ ok: true, document: updated });
  });

  app.delete('/api/admin/legacy/documents/:id', requireOperations, (req, res) => {
    const id = paramStr(req.params.id);
    const deleted = db.deleteUserDocument(id);
    if (!deleted) {
      res.status(404).json({ ok: false, message: 'Document not found.' });
      return;
    }
    const actor = actorInfo(req);
    db.addAuditLog({
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'document_deleted',
      entityType: 'user_document',
      entityId: id,
      details: {},
    });
    res.json({ ok: true });
  });

  // 12. Dynamic Storefront SSR Pages
  function sendStorefrontPage(
    res: express.Response,
    opts: {
      routePath: string;
      routeType:
        | 'home'
        | 'country'
        | 'services'
        | 'service'
        | 'packages'
        | 'how-it-works'
        | 'support'
        | 'payment-success'
        | 'payment-cancelled'
        | 'order-status'
        | 'legal';
      activeCountrySlug?: string;
      activeProductSlug?: string;
      legalSlug?: string;
      noindex?: boolean;
      statusCode?: number;
      previewDraft?: boolean;
    }
  ) {
    const rawSettings = db.getSiteSettings();
    const isPreviewMode = Boolean(opts.previewDraft && rawSettings.landingPageDraft);
    const settings = isPreviewMode && rawSettings.landingPageDraft
      ? { ...rawSettings, landingPage: rawSettings.landingPageDraft }
      : rawSettings;
    const countries = db.listCountries(false);
    const categories = db.listCategories(false);
    const products = db.listProducts({ includeUnpublished: false });

    const activeCountry = opts.activeCountrySlug
      ? db.getCountryBySlug(opts.activeCountrySlug, false)
      : null;
    const activeProduct = opts.activeProductSlug
      ? db.getProductBySlug(opts.activeProductSlug, false)
      : null;

    if (opts.routeType === 'country' && !activeCountry) {
      res.status(404);
    } else if (opts.routeType === 'service' && !activeProduct) {
      res.status(404);
    } else if (opts.statusCode) {
      res.status(opts.statusCode);
    }

    const html = renderMarketplaceHtml({
      routePath: opts.routePath,
      routeType: opts.routeType,
      settings,
      countries,
      categories,
      products,
      activeCountry,
      activeProduct,
      legalSlug: opts.legalSlug,
      noindex: opts.noindex || opts.previewDraft,
      isPreviewMode: Boolean(opts.previewDraft),
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  app.get(['/', '/index.html'], (req, res) =>
    sendStorefrontPage(res, {
      routePath: '/',
      routeType: 'home',
      previewDraft: req.query.preview === '1',
    })
  );

  app.get('/study/:slug', (req, res) => {
    const slug = paramStr(req.params.slug);
    sendStorefrontPage(res, {
      routePath: `/study/${slug}`,
      routeType: 'country',
      activeCountrySlug: slug,
    });
  });

  app.get(['/services', '/services.html'], (_req, res) =>
    sendStorefrontPage(res, { routePath: '/services', routeType: 'services' })
  );

  app.get('/services/:slug', (req, res) => {
    const slug = paramStr(req.params.slug);
    sendStorefrontPage(res, {
      routePath: `/services/${slug}`,
      routeType: 'service',
      activeProductSlug: slug,
    });
  });

  app.get('/packages', (_req, res) =>
    sendStorefrontPage(res, { routePath: '/packages', routeType: 'packages' })
  );

  app.get('/how-it-works', (_req, res) =>
    sendStorefrontPage(res, { routePath: '/how-it-works', routeType: 'how-it-works' })
  );

  app.get('/support', (_req, res) =>
    sendStorefrontPage(res, { routePath: '/support', routeType: 'support' })
  );

  app.get('/payment/success', (_req, res) =>
    sendStorefrontPage(res, { routePath: '/payment/success', routeType: 'payment-success', noindex: true })
  );

  app.get('/payment/cancelled', (_req, res) =>
    sendStorefrontPage(res, { routePath: '/payment/cancelled', routeType: 'payment-cancelled', noindex: true })
  );

  app.get('/order/status', (_req, res) =>
    sendStorefrontPage(res, { routePath: '/order/status', routeType: 'order-status', noindex: true })
  );

  app.get('/legal/:policySlug', (req, res) => {
    const policySlug = paramStr(req.params.policySlug);
    sendStorefrontPage(res, {
      routePath: `/legal/${policySlug}`,
      routeType: 'legal',
      legalSlug: policySlug,
    });
  });

  // Fallback for unknown storefront paths
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ ok: false, message: 'API endpoint not found.' });
      return;
    }
    sendStorefrontPage(res, { routePath: '/', routeType: 'home' });
  });

  return app;
}
