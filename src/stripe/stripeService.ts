import Stripe from 'stripe';
import type { MarketplaceDatabase } from '../db/database.js';
import type { Order, Product } from '../types/marketplace.js';

export interface StripeLinkValidationResult {
  valid: boolean;
  normalizedUrl: string;
  reason?: string;
}

export function getAllowedStripeHosts(): string[] {
  const raw = process.env.ALLOWED_STRIPE_CHECKOUT_HOSTS || 'buy.stripe.com,checkout.stripe.com';
  return raw
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function validateStripePaymentLink(urlStr: string | undefined | null): StripeLinkValidationResult {
  const raw = String(urlStr || '').trim();
  if (!raw) {
    return { valid: false, normalizedUrl: '', reason: 'Stripe Payment Link is not configured yet.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { valid: false, normalizedUrl: '', reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, normalizedUrl: '', reason: 'Stripe Payment Link must use HTTPS.' };
  }

  const host = parsed.hostname.toLowerCase();
  const allowedHosts = getAllowedStripeHosts();
  if (!allowedHosts.includes(host)) {
    return {
      valid: false,
      normalizedUrl: '',
      reason: `Hostname "${host}" is not an approved Stripe domain (${allowedHosts.join(', ')}).`,
    };
  }

  if (!parsed.pathname || parsed.pathname === '/' || parsed.pathname.length < 4) {
    return {
      valid: false,
      normalizedUrl: '',
      reason: 'Stripe Payment Link must include a valid Stripe link path.',
    };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, normalizedUrl: '', reason: 'URL must not contain embedded credentials.' };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
  };
}

export function resolveProductStripeLink(
  product: Product,
  countrySlug?: string
): { url: string; validation: StripeLinkValidationResult; source: 'country' | 'default' | 'none' } {
  const cSlug = String(countrySlug || '').toLowerCase().trim();
  if (cSlug && product.countryPaymentLinks && product.countryPaymentLinks[cSlug]) {
    const countryLink = product.countryPaymentLinks[cSlug];
    const validation = validateStripePaymentLink(countryLink);
    return {
      url: validation.valid ? validation.normalizedUrl : '',
      validation,
      source: 'country',
    };
  }

  if (product.stripePaymentLink) {
    const validation = validateStripePaymentLink(product.stripePaymentLink);
    return {
      url: validation.valid ? validation.normalizedUrl : '',
      validation,
      source: 'default',
    };
  }

  return {
    url: '',
    validation: { valid: false, normalizedUrl: '', reason: 'Stripe Payment Link not configured.' },
    source: 'none',
  };
}

export function buildStripeCheckoutRedirectUrl(
  validatedBaseUrl: string,
  orderRef: string,
  customerEmail: string
): string {
  const url = new URL(validatedBaseUrl);
  url.searchParams.set('client_reference_id', orderRef);
  if (customerEmail) {
    url.searchParams.set('prefilled_email', customerEmail.trim());
  }
  return url.toString();
}

export function getStripeClient(): Stripe | null {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!key) return null;
  return new Stripe(key);
}

export async function createDirectStripeCheckoutSession(params: {
  product: Product;
  countryName: string;
  orderRef: string;
  onboardingToken: string;
  baseUrl: string;
}): Promise<{ sessionId: string; url: string } | null> {
  const stripe = getStripeClient();
  if (!stripe) return null;
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    client_reference_id: params.orderRef,
    metadata: {
      order_ref: params.orderRef,
      product_id: params.product.id,
      product_slug: params.product.slug,
      country_name: params.countryName,
    },
    line_items: [
      {
        price_data: {
          currency: 'eur',
          unit_amount: Math.round(params.product.priceEur * 100),
          product_data: {
            name: `${params.product.name} (${params.countryName})`,
            description: params.product.shortDesc.slice(0, 450),
          },
        },
        quantity: 1,
      },
    ],
    success_url: `${params.baseUrl}/payment/success?ref=${encodeURIComponent(params.orderRef)}&token=${encodeURIComponent(
      params.onboardingToken
    )}`,
    cancel_url: `${params.baseUrl}/payment/cancelled`,
  });
  if (!session.url) return null;
  return { sessionId: session.id, url: session.url };
}

export interface WebhookProcessResult {
  received: boolean;
  duplicate?: boolean;
  eventType: string;
  matchedOrderRef?: string;
  updatedPaymentStatus?: string;
  paidOrderForEmail?: Order | null;
}

export async function processVerifiedStripeWebhook(
  db: MarketplaceDatabase,
  rawBody: Buffer | string,
  signatureHeader: string | string[] | undefined,
  webhookSecretOverride?: string
): Promise<WebhookProcessResult> {
  const secret = (webhookSecretOverride ?? process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
  if (!secret) {
    throw new Error('STRIPE_WEBHOOK_SECRET is not configured on the server.');
  }

  const sig = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader || '';
  if (!sig) {
    throw new Error('Missing Stripe-Signature header.');
  }

  const stripe = getStripeClient() || new Stripe('sk_test_webhook_verify_only');
  const event = stripe.webhooks.constructEvent(rawBody, sig, secret);

  if (db.hasWebhookEvent(event.id)) {
    return {
      received: true,
      duplicate: true,
      eventType: event.type,
    };
  }

  let matchedOrder: Order | null = null;
  let paidOrderForEmail: Order | null = null;

  if (
    event.type === 'checkout.session.completed' ||
    event.type === 'checkout.session.async_payment_succeeded' ||
    event.type === 'checkout.session.async_payment_failed'
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderRef =
      session.client_reference_id ||
      (session.metadata && session.metadata.order_ref) ||
      '';

    if (orderRef) {
      matchedOrder = db.getOrderByRef(orderRef);
    }
    if (!matchedOrder && session.id) {
      matchedOrder = db.getOrderByStripeSessionId(session.id);
    }
    const custEmail = session.customer_details?.email || session.customer_email || '';
    if (!matchedOrder && custEmail) {
      matchedOrder = db.findRecentPendingOrderByEmailAndLink(custEmail);
    }

    if (matchedOrder) {
      const paidCents = typeof session.amount_total === 'number' ? session.amount_total : null;
      const expectedCents = Math.round(matchedOrder.amountEur * 100);
      const currencyOk = !session.currency || session.currency.toLowerCase() === 'eur';
      const amountMatches = paidCents === null || Math.abs(paidCents - expectedCents) <= 1;

      const sessionPaymentIntent =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent?.id || matchedOrder.stripePaymentIntentId;

      const stripeEmail = (session.customer_details?.email || session.customer_email || '').trim().toLowerCase();
      const stripeName = (session.customer_details?.name || '').trim();
      const stripePhone = (session.customer_details?.phone || '').trim();

      if (event.type === 'checkout.session.async_payment_failed') {
        matchedOrder = db.updateOrder(matchedOrder.orderRef, {
          paymentStatus: 'Payment Failed',
          stripeSessionId: session.id,
          stripePaymentIntentId: sessionPaymentIntent,
          customerEmail: matchedOrder.customerEmail || stripeEmail,
          customerName: matchedOrder.customerName && matchedOrder.customerName !== 'Stripe Checkout Customer'
            ? matchedOrder.customerName
            : stripeName || matchedOrder.customerName,
        });
      } else if (
        event.type === 'checkout.session.async_payment_succeeded' ||
        (event.type === 'checkout.session.completed' && session.payment_status === 'paid')
      ) {
        if (currencyOk && amountMatches) {
          matchedOrder = db.updateOrder(matchedOrder.orderRef, {
            paymentStatus: 'Paid',
            deliveryStatus:
              matchedOrder.deliveryStatus === 'Pending Payment'
                ? 'Onboarding Ready'
                : matchedOrder.deliveryStatus,
            stripeSessionId: session.id,
            stripePaymentIntentId: sessionPaymentIntent,
            customerEmail: matchedOrder.customerEmail || stripeEmail,
            customerName: matchedOrder.customerName && matchedOrder.customerName !== 'Stripe Checkout Customer'
              ? matchedOrder.customerName
              : stripeName || matchedOrder.customerName,
            customerPhone: matchedOrder.customerPhone || stripePhone,
          });
          if (matchedOrder && !matchedOrder.receiptSentAt && matchedOrder.customerEmail) {
            paidOrderForEmail = matchedOrder;
          }
        } else {
          matchedOrder = db.updateOrder(matchedOrder.orderRef, {
            paymentStatus: 'Payment Verification Pending',
            stripeSessionId: session.id,
            stripePaymentIntentId: sessionPaymentIntent,
            internalNotes: `${matchedOrder.internalNotes}\n[Stripe Amount/Currency Mismatch: expected EUR ${matchedOrder.amountEur}, received ${
              paidCents !== null ? paidCents / 100 : 'unknown'
            } ${session.currency || ''}]`.trim(),
          });
        }
      } else if (event.type === 'checkout.session.completed') {
        matchedOrder = db.updateOrder(matchedOrder.orderRef, {
          paymentStatus: 'Payment Verification Pending',
          stripeSessionId: session.id,
          stripePaymentIntentId: sessionPaymentIntent,
        });
      }
    }
  } else if (event.type === 'payment_intent.payment_failed') {
    const pi = event.data.object as Stripe.PaymentIntent;
    const orderRef = pi.metadata?.order_ref || '';
    if (orderRef) matchedOrder = db.getOrderByRef(orderRef);
    if (matchedOrder) {
      matchedOrder = db.updateOrder(matchedOrder.orderRef, {
        paymentStatus: 'Payment Failed',
        stripePaymentIntentId: pi.id,
      });
    }
  } else if (event.type === 'charge.refunded') {
    const charge = event.data.object as Stripe.Charge;
    const piId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id || '';
    if (piId) {
      const found = db.listOrders().find((o) => o.stripePaymentIntentId === piId);
      if (found) {
        matchedOrder = db.updateOrder(found.orderRef, {
          paymentStatus: 'Refunded',
          deliveryStatus: 'Cancelled / Refunded',
        });
      }
    }
  }

  db.recordWebhookEvent(
    event.id,
    event.type,
    matchedOrder ? `matched:${matchedOrder.orderRef}` : 'unmatched',
    JSON.stringify({ eventId: event.id, type: event.type, orderRef: matchedOrder?.orderRef || null })
  );

  return {
    received: true,
    duplicate: false,
    eventType: event.type,
    matchedOrderRef: matchedOrder?.orderRef,
    updatedPaymentStatus: matchedOrder?.paymentStatus,
    paidOrderForEmail,
  };
}
