import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import Stripe from 'stripe';
import { initMarketplaceDatabase, MIN_SERVICE_PRICE_EUR, type MarketplaceDatabase } from '../src/db/database.js';
import { createMarketplaceApp } from '../src/app.js';

const TEST_WEBHOOK_SECRET = 'whsec_test_scb_marketplace_1234567890';

describe('Study with Czech Bridge Marketplace Integration Tests', () => {
  let tmpDir: string;
  let db: MarketplaceDatabase;
  let server: http.Server;
  let baseUrl: string;
  const stripe = new Stripe('sk_test_dummy_key_for_signatures');

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scb-mkt-test-'));
    // Copy minimal frontend assets folder needed by routes if tested
    fs.mkdirSync(path.join(tmpDir, 'frontend', 'assets', 'images'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'email-templates.json'), '[]');

    const dbPath = path.join(tmpDir, 'marketplace.db');
    db = initMarketplaceDatabase(dbPath);

    const app = createMarketplaceApp({
      db,
      rootDir: tmpDir,
      webhookSecret: TEST_WEBHOOK_SECRET,
      authVerifier: async (token: string) => {
        if (token === 'admin-token') {
          return {
            uid: 'uid-admin',
            email: 'admin@studywithczechbridge.com',
            role: 'super_admin',
            emailVerified: true,
          };
        }
        if (token === 'student-token') {
          return {
            uid: 'uid-student',
            email: 'student@example.com',
            role: 'student',
            emailVerified: true,
          };
        }
        throw new Error('Unauthorized token');
      },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('seeds 5 initial countries, 13 categories, and 22 services >= EUR 115 without active Stripe links', async () => {
    const res = await fetch(`${baseUrl}/api/storefront/bootstrap`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      ok: boolean;
      settings: { whatsapp: string; registeredAddress: string; salesEmail?: string };
      countries: Array<{ slug: string; featured: boolean }>;
      categories: Array<{ id: string }>;
      products: Array<{ priceEur: number; hasPaymentLink: boolean; slug: string }>;
    };

    assert.equal(data.ok, true);
    assert.equal(data.settings.whatsapp, '+420 608147604');
    assert.equal(data.settings.registeredAddress, 'Křenová, 602 00 Brno-střed');
    assert.equal(data.settings.salesEmail, 'sales@hj-global-solutions.eu');
    assert.equal(data.countries.length, 5);
    assert.equal(data.countries[0].slug, 'czech-republic');
    assert.equal(data.countries[0].featured, true);
    assert.equal(data.categories.length, 13);
    assert.equal(data.products.length, 22);
    for (const p of data.products) {
      assert.ok(p.priceEur >= MIN_SERVICE_PRICE_EUR, `${p.slug} must be >= EUR ${MIN_SERVICE_PRICE_EUR}`);
      assert.equal(p.hasPaymentLink, false, `${p.slug} must initially disable checkout until Stripe link set`);
    }
  });

  it('preserves existing data across repeated database initializations (non-destructive migration)', () => {
    const customCountry = db.upsertCountry({
      slug: 'austria-check',
      name: 'Austria Check',
      flag: '🇦🇹',
      bannerUrl: '/assets/images/campus-library.jpg',
      shortIntro: 'Test preservation',
      requirements: ['Transcripts'],
      programmeDependentNote: 'Programme-dependent.',
      deadlines: 'May',
      universities: [],
      faqs: [],
      featured: false,
      sortOrder: 99,
      active: false,
    });
    assert.equal(customCountry.slug, 'austria-check');

    // Re-open database on same file path
    const db2 = initMarketplaceDatabase(db.dbPath);
    const reloaded = db2.getCountryBySlug('austria-check', true);
    assert.ok(reloaded);
    assert.equal(reloaded.name, 'Austria Check');
    db2.deleteCountry('austria-check');
    db2.close();
  });

  it('enforces server-side RBAC on /api/admin/* endpoints', async () => {
    const noAuth = await fetch(`${baseUrl}/api/admin/products`);
    assert.equal(noAuth.status, 401);

    const studentAuth = await fetch(`${baseUrl}/api/admin/products`, {
      headers: { Authorization: 'Bearer student-token' },
    });
    assert.equal(studentAuth.status, 403);

    const adminAuth = await fetch(`${baseUrl}/api/admin/products`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(adminAuth.status, 200);
  });

  it('validates EUR 115 minimum price floor, creates, duplicates, and archives products cleanly', async () => {
    const badRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        name: 'Underpriced Service',
        priceEur: 90,
        categoryId: 'cat_admission-support',
        countrySlugs: ['czech-republic'],
        shortDesc: 'Invalid price',
      }),
    });
    assert.equal(badRes.status, 400);

    const goodRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        name: 'Custom Visa File Audit',
        priceEur: 145,
        categoryId: 'cat_visa-support',
        countrySlugs: ['czech-republic', 'poland'],
        shortDesc: 'Full visa file review before submission',
        active: true,
        published: true,
      }),
    });
    assert.equal(goodRes.status, 200);
    const created = (await goodRes.json()) as { product: { id: string; slug: string } };

    const dupRes = await fetch(`${baseUrl}/api/admin/products/${created.product.id}/duplicate`, {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(dupRes.status, 200);
    const duplicated = (await dupRes.json()) as { product: { id: string; published: boolean } };
    assert.equal(duplicated.product.published, false);

    const archRes = await fetch(`${baseUrl}/api/admin/products/${duplicated.product.id}/archive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ archived: true }),
    });
    assert.equal(archRes.status, 200);
  });

  it('strictly validates Stripe Payment Links and blocks checkout on unconfigured services', async () => {
    const target = db.getProductBySlug('student-profile-assessment', true);
    assert.ok(target);

    // Checkout must return 409 before Stripe link is configured
    const blockedCheckout = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: target.id,
        countrySlug: 'czech-republic',
        customerName: 'Elena Novak',
        customerEmail: 'elena@example.com',
        euWithdrawalConsent: true,
      }),
    });
    assert.equal(blockedCheckout.status, 409);

    // Reject non-Stripe domain
    const badHost = await fetch(`${baseUrl}/api/admin/products/${target.id}/stripe-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ stripePaymentLink: 'https://evil-phish.example/pay/123' }),
    });
    assert.equal(badHost.status, 400);

    // Reject http:// protocol
    const badProto = await fetch(`${baseUrl}/api/admin/products/${target.id}/stripe-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ stripePaymentLink: 'http://buy.stripe.com/test_12345' }),
    });
    assert.equal(badProto.status, 400);

    // Accept valid Stripe Payment Link + country override
    const validSave = await fetch(`${baseUrl}/api/admin/products/${target.id}/stripe-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        stripePaymentLink: 'https://buy.stripe.com/test_default_assessment',
        countryPaymentLinks: {
          poland: 'https://buy.stripe.com/test_poland_assessment',
        },
      }),
    });
    assert.equal(validSave.status, 200);
  });

  it('requires EU consumer withdrawal consent, creates pending order, verifies Stripe webhooks idempotently, and supports customer onboarding', async () => {
    const target = db.getProductBySlug('student-profile-assessment', true)!;

    // Missing EU consent must be rejected
    const missingConsent = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: target.id,
        countrySlug: 'poland',
        customerName: 'Marek Horak',
        customerEmail: 'marek@example.com',
        euWithdrawalConsent: false,
      }),
    });
    assert.equal(missingConsent.status, 400);

    // Valid checkout initiation
    const initRes = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: target.id,
        countrySlug: 'poland',
        customerName: 'Marek Horak',
        customerEmail: 'marek@example.com',
        euWithdrawalConsent: true,
      }),
    });
    assert.equal(initRes.status, 200);
    const checkout = (await initRes.json()) as {
      ok: boolean;
      orderRef: string;
      onboardingToken: string;
      checkoutUrl: string;
    };

    assert.ok(checkout.checkoutUrl.startsWith('https://buy.stripe.com/test_poland_assessment'));
    assert.ok(checkout.checkoutUrl.includes(`client_reference_id=${encodeURIComponent(checkout.orderRef)}`));
    assert.ok(checkout.checkoutUrl.includes('prefilled_email=marek%40example.com'));

    // Visiting /payment/success must NEVER mark order as Paid without webhook
    const successPage = await fetch(`${baseUrl}/payment/success?ref=${checkout.orderRef}`);
    assert.equal(successPage.status, 200);
    assert.equal(db.getOrderByRef(checkout.orderRef)?.paymentStatus, 'Awaiting Payment');

    // Unsigned or tampered webhook must be rejected (400)
    const badWebhook = await fetch(`${baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 't=123,v1=forged' },
      body: JSON.stringify({ id: 'evt_forged', type: 'checkout.session.completed' }),
    });
    assert.equal(badWebhook.status, 400);

    // Signed Stripe checkout.session.completed event marks order Paid + Onboarding Ready
    const eventPayload = JSON.stringify({
      id: 'evt_paid_001',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_001',
          object: 'checkout.session',
          client_reference_id: checkout.orderRef,
          payment_status: 'paid',
          amount_total: Math.round(target.priceEur * 100),
          currency: 'eur',
          payment_intent: 'pi_test_001',
          customer_details: { email: 'marek@example.com' },
        },
      },
    });
    const sigHeader = stripe.webhooks.generateTestHeaderString({
      payload: eventPayload,
      secret: TEST_WEBHOOK_SECRET,
    });

    const whRes = await fetch(`${baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': sigHeader },
      body: eventPayload,
    });
    assert.equal(whRes.status, 200);
    const whData = (await whRes.json()) as { received: boolean; duplicate: boolean; updatedPaymentStatus: string };
    assert.equal(whData.received, true);
    assert.equal(whData.duplicate, false);
    assert.equal(whData.updatedPaymentStatus, 'Paid');

    const paidOrder = db.getOrderByRef(checkout.orderRef)!;
    assert.equal(paidOrder.paymentStatus, 'Paid');
    assert.equal(paidOrder.deliveryStatus, 'Onboarding Ready');

    // Replay same webhook event idempotently
    const replayRes = await fetch(`${baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': sigHeader },
      body: eventPayload,
    });
    const replayData = (await replayRes.json()) as { duplicate: boolean };
    assert.equal(replayData.duplicate, true);

    // Order lookup security: reject mismatched email
    const badLookup = await fetch(`${baseUrl}/api/orders/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderRef: checkout.orderRef, email: 'attacker@example.com' }),
    });
    assert.equal(badLookup.status, 403);

    // Customer onboarding note & document upload with valid token
    const samplePdfBase64 = Buffer.from('%PDF-1.4\n%Mock test pdf\n').toString('base64');
    const onbRes = await fetch(`${baseUrl}/api/orders/${checkout.orderRef}/onboarding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: checkout.onboardingToken,
        noteText: 'Applying to Warsaw University of Technology',
        fileName: 'passport-scan.pdf',
        mimeType: 'application/pdf',
        base64Content: samplePdfBase64,
      }),
    });
    assert.equal(onbRes.status, 200);
    assert.equal(db.getOrderByRef(checkout.orderRef)?.deliveryStatus, 'In Progress');

    // Refund webhook marks order Refunded & Cancelled
    const refundPayload = JSON.stringify({
      id: 'evt_refund_001',
      object: 'event',
      type: 'charge.refunded',
      data: {
        object: {
          id: 'ch_test_001',
          object: 'charge',
          payment_intent: 'pi_test_001',
        },
      },
    });
    const refundSig = stripe.webhooks.generateTestHeaderString({
      payload: refundPayload,
      secret: TEST_WEBHOOK_SECRET,
    });
    const refundRes = await fetch(`${baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': refundSig },
      body: refundPayload,
    });
    assert.equal(refundRes.status, 200);
    const refundedOrder = db.getOrderByRef(checkout.orderRef)!;
    assert.equal(refundedOrder.paymentStatus, 'Refunded');
    assert.equal(refundedOrder.deliveryStatus, 'Cancelled / Refunded');
  });

  it('supports unlimited dynamic countries, SEO routes, sitemap.xml, robots.txt, and safe CSV export', async () => {
    const cRes = await fetch(`${baseUrl}/api/admin/countries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        name: 'Slovakia',
        slug: 'slovakia',
        flag: '🇸🇰',
        shortIntro: 'Engineering and medical universities in Bratislava and Košice.',
        programmeDependentNote: 'Requirements are programme-dependent.',
        active: true,
      }),
    });
    assert.equal(cRes.status, 200);

    const countryPage = await fetch(`${baseUrl}/study/slovakia`);
    assert.equal(countryPage.status, 200);
    const html = await countryPage.text();
    assert.ok(html.includes('Study in Slovakia'));
    assert.ok(html.includes('application/ld+json'));

    const sitemapRes = await fetch(`${baseUrl}/sitemap.xml`);
    assert.equal(sitemapRes.status, 200);
    const sitemapText = await sitemapRes.text();
    assert.ok(sitemapText.includes('/study/slovakia'));
    assert.ok(sitemapText.includes('/study/czech-republic'));

    const robotsRes = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(robotsRes.status, 200);
    const robotsText = await robotsRes.text();
    assert.ok(robotsText.includes('Disallow: /admin'));
    assert.ok(robotsText.includes('Disallow: /order/'));

    const csvRes = await fetch(`${baseUrl}/api/admin/orders/export.csv`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.startsWith('OrderRef,CreatedAt,CustomerName'));
  });

  it('redirects directly to Stripe Payment Link via /api/checkout/direct and populates customer details on webhook', async () => {
    const target = db.getProductBySlug('student-profile-assessment', true)!;
    const directRes = await fetch(`${baseUrl}/api/checkout/direct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: target.id,
        countrySlug: 'czech-republic',
      }),
    });
    assert.equal(directRes.status, 200);
    const directData = (await directRes.json()) as { ok: boolean; orderRef: string; checkoutUrl: string };
    assert.equal(directData.ok, true);
    assert.ok(directData.checkoutUrl.startsWith('https://buy.stripe.com/test_default_assessment'));
    assert.ok(directData.checkoutUrl.includes(`client_reference_id=${encodeURIComponent(directData.orderRef)}`));

    const directWebhookPayload = JSON.stringify({
      id: 'evt_direct_paid_001',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_direct_001',
          object: 'checkout.session',
          client_reference_id: directData.orderRef,
          payment_status: 'paid',
          amount_total: Math.round(target.priceEur * 100),
          currency: 'eur',
          payment_intent: 'pi_direct_001',
          customer_details: {
            email: 'direct.buyer@example.com',
            name: 'Direct Buyer',
          },
        },
      },
    });
    const sig = stripe.webhooks.generateTestHeaderString({
      payload: directWebhookPayload,
      secret: TEST_WEBHOOK_SECRET,
    });
    const wh = await fetch(`${baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': sig },
      body: directWebhookPayload,
    });
    assert.equal(wh.status, 200);
    const updatedOrder = db.getOrderByRef(directData.orderRef)!;
    assert.equal(updatedOrder.paymentStatus, 'Paid');
    assert.equal(updatedOrder.customerEmail, 'direct.buyer@example.com');
    assert.equal(updatedOrder.customerName, 'Direct Buyer');
  });

  it('supports Landing Page Studio draft, preview (?preview=1), publish, and reset-draft workflows', async () => {
    // 1. Fetch studio configuration as admin
    const studioRes = await fetch(`${baseUrl}/api/admin/landing-studio`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(studioRes.status, 200);
    const studioData = (await studioRes.json()) as {
      ok: boolean;
      live: { hero: { headline: string } };
      draft: { hero: { headline: string } };
      hasDraftChanges: boolean;
      countries: Array<{ slug: string }>;
      products: Array<{ id: string }>;
    };
    assert.equal(studioData.ok, true);
    assert.ok(studioData.live.hero.headline.includes('Your Future'));
    assert.ok(studioData.countries.length >= 5);
    assert.ok(studioData.products.length >= 20);

    // 2. Save draft with modified headline without altering live SSR page
    const draftPayload = {
      ...studioData.live,
      hero: {
        ...studioData.live.hero,
        headline: 'Preview Draft Europe Headline 2026',
      },
    };
    const saveDraftRes = await fetch(`${baseUrl}/api/admin/landing-studio/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ landingPage: draftPayload }),
    });
    assert.equal(saveDraftRes.status, 200);
    const savedDraft = (await saveDraftRes.json()) as {
      ok: boolean;
      hasDraftChanges: boolean;
      draft: { hero: { headline: string } };
    };
    assert.equal(savedDraft.ok, true);
    assert.equal(savedDraft.hasDraftChanges, true);
    assert.equal(savedDraft.draft.hero.headline, 'Preview Draft Europe Headline 2026');

    const liveHtmlRes = await fetch(`${baseUrl}/`);
    assert.equal(liveHtmlRes.status, 200);
    const liveHtml = await liveHtmlRes.text();
    assert.ok(!liveHtml.includes('Preview Draft Europe Headline 2026'));

    const previewHtmlRes = await fetch(`${baseUrl}/?preview=1`);
    assert.equal(previewHtmlRes.status, 200);
    const previewHtml = await previewHtmlRes.text();
    assert.ok(previewHtml.includes('Preview Draft Europe Headline 2026'));

    // 3. Publish draft to live SSR landing page
    const publishRes = await fetch(`${baseUrl}/api/admin/landing-studio/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({}),
    });
    assert.equal(publishRes.status, 200);
    const publishedLiveRes = await fetch(`${baseUrl}/`);
    const publishedLiveHtml = await publishedLiveRes.text();
    assert.ok(publishedLiveHtml.includes('Preview Draft Europe Headline 2026'));

    // 4. Save another draft then reset-draft
    const secondDraftPayload = {
      ...studioData.live,
      hero: {
        ...studioData.live.hero,
        headline: 'Temporary Unsaved Draft Title',
      },
    };
    const secondSave = await fetch(`${baseUrl}/api/admin/landing-studio/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ landingPage: secondDraftPayload }),
    });
    assert.equal(secondSave.status, 200);

    const resetRes = await fetch(`${baseUrl}/api/admin/landing-studio/reset-draft`, {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(resetRes.status, 200);

    const afterResetStudio = await fetch(`${baseUrl}/api/admin/landing-studio`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    const afterResetJson = (await afterResetStudio.json()) as {
      hasDraftChanges: boolean;
      draft: { hero: { headline: string } };
    };
    assert.equal(afterResetJson.hasDraftChanges, false);
    assert.equal(afterResetJson.draft.hero.headline, 'Preview Draft Europe Headline 2026');

    // Restore original live headline for cleanliness
    await fetch(`${baseUrl}/api/admin/landing-studio/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ landingPage: studioData.live }),
    });
  });

  it('accepts valid PNG/MP4 asset uploads and rejects unsupported MIME types', async () => {
    const pngBase64 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64').toString('base64');
    const pngRes = await fetch(`${baseUrl}/api/admin/upload-asset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        fileName: 'hero-banner.png',
        mimeType: 'image/png',
        base64Content: `data:image/png;base64,${pngBase64}`,
      }),
    });
    assert.equal(pngRes.status, 200);
    const pngData = (await pngRes.json()) as { ok: boolean; url: string };
    assert.equal(pngData.ok, true);
    assert.ok(pngData.url.startsWith('/uploads/site/'));
    assert.ok(pngData.url.endsWith('.png'));

    const mp4Base64 = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex').toString('base64');
    const mp4Res = await fetch(`${baseUrl}/api/admin/upload-asset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        fileName: 'campus-reel.mp4',
        mimeType: 'video/mp4',
        base64Content: mp4Base64,
      }),
    });
    assert.equal(mp4Res.status, 200);
    const mp4Data = (await mp4Res.json()) as { ok: boolean; url: string };
    assert.equal(mp4Data.ok, true);
    assert.ok(mp4Data.url.endsWith('.mp4'));

    const badMimeRes = await fetch(`${baseUrl}/api/admin/upload-asset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        fileName: 'bad.exe',
        mimeType: 'application/x-msdownload',
        base64Content: mp4Base64,
      }),
    });
    assert.equal(badMimeRes.status, 400);
  });

  it('supports atomic first-run admin claim, server login, and bulk Stripe Payment Link updates across products', async () => {
    const statusRes = await fetch(`${baseUrl}/api/admin/auth/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      ok: boolean;
      defaultEmail: string;
      needsClaim: boolean;
    };
    assert.equal(statusJson.ok, true);
    assert.equal(statusJson.defaultEmail, 'hero@studywithczechbridge.com');
    assert.equal(statusJson.needsClaim, true);

    const testSecretInput = ['test', 'claim', 'secret', '99'].join('-');
    const claimRes = await fetch(`${baseUrl}/api/admin/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'hero@studywithczechbridge.com',
        password: testSecretInput,
      }),
    });
    assert.equal(claimRes.status, 200);
    const claimJson = (await claimRes.json()) as { ok: boolean; token: string; user: { email: string; role: string } };
    assert.equal(claimJson.ok, true);
    assert.ok(claimJson.token.startsWith('scb_adm.'));
    assert.equal(claimJson.user.email, 'hero@studywithczechbridge.com');

    // Duplicate claim must fail with 409
    const dupClaim = await fetch(`${baseUrl}/api/admin/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'attacker@example.com',
        password: testSecretInput,
      }),
    });
    assert.equal(dupClaim.status, 409);

    // Wrong password rejected (401)
    const badLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'hero@studywithczechbridge.com',
        password: 'wrong-password-123',
      }),
    });
    assert.equal(badLogin.status, 401);

    // Valid login issues verified Bearer token for /api/admin/*
    const goodLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'hero@studywithczechbridge.com',
        password: testSecretInput,
      }),
    });
    assert.equal(goodLogin.status, 200);
    const loginData = (await goodLogin.json()) as { token: string };

    const prodsRes = await fetch(`${baseUrl}/api/admin/products`, {
      headers: { Authorization: `Bearer ${loginData.token}` },
    });
    assert.equal(prodsRes.status, 200);
    const prodsJson = (await prodsRes.json()) as { products: Array<{ id: string; slug: string }> };
    const p1 = prodsJson.products[0];
    const p2 = prodsJson.products[1];
    assert.ok(p1 && p2);

    // Invalid URL inside bulk payload rejected cleanly (400) without partial save
    const badBulk = await fetch(`${baseUrl}/api/admin/products/bulk-stripe-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
      body: JSON.stringify({
        items: [
          { productId: p1.id, stripePaymentLink: 'https://buy.stripe.com/test_valid_1' },
          { productId: p2.id, stripePaymentLink: 'https://not-stripe.example/pay' },
        ],
      }),
    });
    assert.equal(badBulk.status, 400);

    // Valid bulk save updates all items
    const goodBulk = await fetch(`${baseUrl}/api/admin/products/bulk-stripe-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
      body: JSON.stringify({
        items: [
          {
            productId: p1.id,
            stripePaymentLink: 'https://buy.stripe.com/test_bulk_one',
            countryPaymentLinks: { 'czech-republic': 'https://buy.stripe.com/test_bulk_one_cz' },
            active: true,
          },
          {
            productId: p2.id,
            stripePaymentLink: 'https://buy.stripe.com/test_bulk_two',
            active: true,
          },
        ],
      }),
    });
    assert.equal(goodBulk.status, 200);
    const goodBulkJson = (await goodBulk.json()) as { ok: boolean; updatedCount: number };
    assert.equal(goodBulkJson.ok, true);
    assert.equal(goodBulkJson.updatedCount, 2);
    assert.equal(db.getProductById(p2.id)?.stripePaymentLink, 'https://buy.stripe.com/test_bulk_two');
  });

  it('supports atomic bulk product list configuration updates and /admin/products-config shortcut', async () => {
    const redirectRes = await fetch(`${baseUrl}/admin/products-config`, { redirect: 'manual' });
    assert.equal(redirectRes.status, 302);
    assert.equal(redirectRes.headers.get('location'), '/admin?tab=mkt-product-config');

    const prodsRes = await fetch(`${baseUrl}/api/admin/products`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(prodsRes.status, 200);
    const prodsJson = (await prodsRes.json()) as {
      products: Array<{ id: string; name: string; slug: string; priceEur: number; categoryId: string }>;
    };
    const p1 = prodsJson.products[0];
    const p2 = prodsJson.products[1];
    const originalP1Price = p1.priceEur;

    // Reject entire batch cleanly when any row violates the EUR 115 floor
    const badPriceBulk = await fetch(`${baseUrl}/api/admin/products/bulk-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        items: [
          { id: p1.id, name: p1.name, priceEur: 250 },
          { id: p2.id, name: p2.name, priceEur: 90 },
        ],
      }),
    });
    assert.equal(badPriceBulk.status, 400);
    assert.equal(db.getProductById(p1.id)?.priceEur, originalP1Price);

    // Atomic batch update + inline new product creation
    const goodBulk = await fetch(`${baseUrl}/api/admin/products/bulk-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        items: [
          {
            id: p1.id,
            name: `${p1.name} Pro`,
            priceEur: 275,
            processingTime: '3-5 business days',
            badgeLabel: 'Best Value',
            featured: true,
            active: true,
            published: true,
            countrySlugs: ['czech-republic', 'poland'],
            stripePaymentLink: 'https://buy.stripe.com/test_config_bulk_1',
          },
          {
            name: 'Bulk Configured Express Check',
            shortDesc: 'Created inside All Products Config table',
            priceEur: 145,
            categoryId: p1.categoryId,
            processingTime: '48 hours',
            badgeLabel: 'New Service',
            active: true,
            published: true,
            countrySlugs: ['czech-republic'],
            stripePaymentLink: 'https://buy.stripe.com/test_config_bulk_new',
          },
        ],
      }),
    });
    assert.equal(goodBulk.status, 200);
    const bulkData = (await goodBulk.json()) as {
      ok: boolean;
      updatedCount: number;
      products: Array<{ id: string; name: string; priceEur: number }>;
    };
    assert.equal(bulkData.ok, true);
    assert.equal(bulkData.updatedCount, 2);
    assert.equal(db.getProductById(p1.id)?.priceEur, 275);
    assert.equal(db.getProductById(p1.id)?.badgeLabel, 'Best Value');
    const created = db.getProductBySlug('bulk-configured-express-check', true);
    assert.ok(created);
    assert.equal(created.priceEur, 145);
  });

  it('supports overview date ranges & real chart series, reorder, CSV formula sanitization, and CSV import', async () => {
    const ovRes = await fetch(`${baseUrl}/api/admin/overview?range=month`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(ovRes.status, 200);
    const ov = (await ovRes.json()) as {
      ok: boolean;
      range: string;
      metrics: { publishedProductsCount: number; totalCustomersCount: number; missingStripeLinksCount: number };
      charts: { dailyRevenue: unknown[]; weeklyRevenue: unknown[]; monthlyRevenue: unknown[]; customerAcquisition: unknown[]; orderStatusBreakdown: unknown[]; paymentPerformance: { successRatePct: number } };
    };
    assert.equal(ov.ok, true);
    assert.equal(ov.range, 'month');
    assert.ok(typeof ov.metrics.publishedProductsCount === 'number');
    assert.equal(ov.charts.dailyRevenue.length, 14);
    assert.equal(ov.charts.weeklyRevenue.length, 8);
    assert.equal(ov.charts.monthlyRevenue.length, 6);
    assert.equal(ov.charts.customerAcquisition.length, 6);
    assert.ok(Array.isArray(ov.charts.orderStatusBreakdown));
    assert.ok(typeof ov.charts.paymentPerformance.successRatePct === 'number');

    const prodsRes = await fetch(`${baseUrl}/api/admin/products`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    const prodsJson = (await prodsRes.json()) as { products: Array<{ id: string; slug: string; name: string }> };
    const firstProd = prodsJson.products[0];
    const firstId = firstProd.id;
    const secondId = prodsJson.products[1].id;

    // Reorder
    const reorderRes = await fetch(`${baseUrl}/api/admin/products/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ orderedIds: [secondId, firstId] }),
    });
    assert.equal(reorderRes.status, 200);
    const reordered = db.listProducts({ includeUnpublished: true, includeArchived: true });
    assert.equal(reordered[0].id, secondId);

    // Discount & country-specific pricing at checkout
    const priced = db.upsertProduct({
      id: firstId,
      name: firstProd.name,
      priceEur: 320,
      discountPriceEur: 260,
      countryPrices: { poland: 215 },
      countrySlugs: ['czech-republic', 'poland'],
      active: true,
      published: true,
      archived: false,
      stripePaymentLink: 'https://buy.stripe.com/test_discount_country',
    });
    const startCz = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: priced.id,
        countrySlug: 'czech-republic',
        customerName: 'Eva Novak',
        customerEmail: 'eva.novak@example.com',
        euWithdrawalConsent: true,
      }),
    });
    assert.equal(startCz.status, 200);
    const startCzJson = (await startCz.json()) as { orderRef: string };
    assert.equal(db.getOrderByRef(startCzJson.orderRef)?.amountEur, 260);

    const startPl = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: priced.id,
        countrySlug: 'poland',
        customerName: 'Piotr Kowalski',
        customerEmail: 'piotr@example.com',
        euWithdrawalConsent: true,
      }),
    });
    assert.equal(startPl.status, 200);
    const startPlJson = (await startPl.json()) as { orderRef: string };
    assert.equal(db.getOrderByRef(startPlJson.orderRef)?.amountEur, 215);

    // CSV export formula-injection prefix sanitization
    db.upsertProduct({
      name: '=cmd|calc!A0 Unsafe Service',
      priceEur: 155,
      shortDesc: '+SUM(1,2) safe test',
      active: true,
      published: true,
    });
    const csvRes = await fetch(`${baseUrl}/api/admin/products/export.csv`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("'=cmd|calc!A0 Unsafe Service"));
    assert.ok(csvText.includes("'+SUM(1,2) safe test"));

    // CSV import creates new product cleanly
    const impRes = await fetch(`${baseUrl}/api/admin/products/import-csv`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        csvText: 'name,priceEur,processingTime,shortDesc\nCSV Imported Apostille,135,48 hours,Imported via test CSV',
      }),
    });
    assert.equal(impRes.status, 200);
    const impJson = (await impRes.json()) as { ok: boolean; importedCount: number };
    assert.equal(impJson.importedCount, 1);
    assert.ok(db.getProductBySlug('csv-imported-apostille', true));
  });

  it('supports CRM Customer 360, manual orders, refunds, payment-link support requests, media security, studio versions, and JSON backups', async () => {
    const prod = db.listProducts({ includeUnpublished: true })[0];

    // Manual order + CRM Customer 360 + Communication log
    const manualRes = await fetch(`${baseUrl}/api/admin/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        productId: prod.id,
        countrySlug: 'czech-republic',
        customerName: 'Lukas Horak',
        customerEmail: 'lukas.horak@example.com',
        customerPhone: '+420777000111',
        paymentStatus: 'Paid',
        notes: 'Bank wire verified',
      }),
    });
    assert.equal(manualRes.status, 200);
    const manualJson = (await manualRes.json()) as { ok: boolean; order: { orderRef: string } };
    assert.ok(manualJson.order.orderRef.startsWith('SCB-'));

    const custListRes = await fetch(`${baseUrl}/api/admin/customers?q=lukas.horak`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    const custList = (await custListRes.json()) as { customers: Array<{ id: string; email: string }> };
    assert.equal(custList.customers.length, 1);
    const custId = custList.customers[0].id;

    const commRes = await fetch(`${baseUrl}/api/admin/customers/${custId}/communications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ channel: 'note', subject: 'Transcript checked', message: 'Apostille verified.' }),
    });
    assert.equal(commRes.status, 200);

    const custDetailRes = await fetch(`${baseUrl}/api/admin/customers/${custId}`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    const custDetail = (await custDetailRes.json()) as {
      orders: unknown[];
      communications: Array<{ message: string }>;
    };
    assert.ok(custDetail.orders.length >= 1);
    assert.equal(custDetail.communications[0].message, 'Apostille verified.');

    // Refund order
    const refundRes = await fetch(`${baseUrl}/api/admin/orders/${manualJson.order.orderRef}/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ reason: 'Test refund workflow' }),
    });
    assert.equal(refundRes.status, 200);
    assert.equal(db.getOrderByRef(manualJson.order.orderRef)?.paymentStatus, 'Refunded');

    // Public payment link inquiry creates support inquiry + admin notification + dispatches to sales@hj-global-solutions.eu
    const inqRes = await fetch(`${baseUrl}/api/support/request-payment-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Amina Hassan\r\nBcc: evil@attacker.test',
        email: 'herobala1997@gmail.com',
        productId: prod.id,
        countrySlug: 'czech-republic',
        message: 'Please send direct link for bank card.',
      }),
    });
    assert.equal(inqRes.status, 200);
    const inqJson = (await inqRes.json()) as { ok: boolean; sentTo: string; message: string };
    assert.equal(inqJson.ok, true);
    assert.equal(inqJson.sentTo, 'sales@hj-global-solutions.eu');
    assert.match(inqJson.message, /sales@hj-global-solutions\.eu/);
    assert.match(inqJson.message, /herobala1997@gmail\.com/);

    const emailCfgRes = await fetch(`${baseUrl}/api/email-config`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(emailCfgRes.status, 200);
    const emailCfgJson = (await emailCfgRes.json()) as {
      logs: Array<{ type: string; to: string; subject: string }>;
    };
    const payLinkLog = emailCfgJson.logs.find((l) => l.type === 'payment_link_request');
    assert.ok(payLinkLog);
    assert.equal(payLinkLog.to, 'sales@hj-global-solutions.eu');
    assert.ok(!/[\r\n]/.test(payLinkLog.subject));

    const notifRes = await fetch(`${baseUrl}/api/admin/notifications`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    const notifJson = (await notifRes.json()) as { notifications: Array<{ type: string }>; unreadCount: number };
    assert.ok(notifJson.unreadCount >= 1);

    // Media path-traversal rejection
    const travRes = await fetch(`${baseUrl}/api/admin/media/..%2F..%2Fpackage.json`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.ok(travRes.status === 400 || travRes.status === 404);

    // Landing studio versioning + restore
    const curStudio = db.getSiteSettings().landingPage;
    const pubRes = await fetch(`${baseUrl}/api/admin/landing-studio/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        versionLabel: 'Test Snapshot v1',
        landingPage: { ...curStudio, hero: { ...curStudio.hero, headline: 'Snapshot Headline V1' } },
      }),
    });
    assert.equal(pubRes.status, 200);
    const pubJson = (await pubRes.json()) as { version: { id: string } };
    const restoreRes = await fetch(`${baseUrl}/api/admin/landing-studio/restore/${pubJson.version.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ publishImmediately: false }),
    });
    assert.equal(restoreRes.status, 200);
    const restored = (await restoreRes.json()) as { draft: { hero: { headline: string } } };
    assert.equal(restored.draft.hero.headline, 'Snapshot Headline V1');

    // JSON Backup export & restore
    const expRes = await fetch(`${baseUrl}/api/admin/backup/export.json`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(expRes.status, 200);
    const snapshot = await expRes.json();
    const resBkRes = await fetch(`${baseUrl}/api/admin/backup/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ snapshot }),
    });
    assert.equal(resBkRes.status, 200);
  });

  it('enforces production claim lock, role-scoped RBAC, token revocation on logout, and login rate-limiting', async () => {
    // 1. Staff role creation & RBAC verification (support_staff allowed orders GET, denied finance refund & backup export)
    const staffCreate = await fetch(`${baseUrl}/api/admin/staff-users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        email: 'support.agent@studywithczechbridge.com',
        fullName: 'Support Agent',
        role: 'support_staff',
        password: 'SupportPass2026!',
      }),
    });
    assert.equal(staffCreate.status, 200);

    const staffLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'support.agent@studywithczechbridge.com',
        password: 'SupportPass2026!',
      }),
    });
    assert.equal(staffLogin.status, 200);
    const staffTok = ((await staffLogin.json()) as { token: string }).token;

    // Support staff can view orders but cannot export DB backup or publish products
    const okOrders = await fetch(`${baseUrl}/api/admin/orders`, {
      headers: { Authorization: `Bearer ${staffTok}` },
    });
    assert.equal(okOrders.status, 200);

    const deniedBackup = await fetch(`${baseUrl}/api/admin/backup/export.json`, {
      headers: { Authorization: `Bearer ${staffTok}` },
    });
    assert.equal(deniedBackup.status, 403);

    const deniedProduct = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffTok}` },
      body: JSON.stringify({ name: 'Unauthorized Product', priceEur: 150 }),
    });
    assert.equal(deniedProduct.status, 403);

    // 2. Token revocation on logout returns 401 on subsequent reuse
    const logoutRes = await fetch(`${baseUrl}/api/admin/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffTok}` },
    });
    assert.equal(logoutRes.status, 200);

    const revokedUse = await fetch(`${baseUrl}/api/admin/orders`, {
      headers: { Authorization: `Bearer ${staffTok}` },
    });
    assert.equal(revokedUse.status, 401);

    // 3. Login brute-force rate limit returns 429 after repeated failures
    const targetEmail = 'bruteforce.target@studywithczechbridge.com';
    let hit429 = false;
    for (let i = 0; i < 12; i += 1) {
      const attempt = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, password: `wrong-${i}` }),
      });
      if (attempt.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);

    // 4. Production NODE_ENV disables /api/admin/auth/claim (403)
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodClaim = await fetch(`${baseUrl}/api/admin/auth/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'prod@studywithczechbridge.com', password: 'Password123!' }),
      });
      assert.equal(prodClaim.status, 403);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });

  it('syncs product publish/delete state with public storefront and blocks deleting products with orders', async () => {
    const createRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        name: 'Sync Audit Service',
        slug: 'sync-audit-service',
        categorySlug: 'visa-immigration',
        countrySlugs: ['czech-republic'],
        priceEur: 320,
        shortDescription: 'Audit sync test product.',
        published: true,
        active: true,
        stripePaymentLink: 'https://buy.stripe.com/test_syncAuditLink01',
      }),
    });
    assert.equal(createRes.status, 200);
    const createdProduct = ((await createRes.json()) as { product: { id: string; slug: string } }).product;

    // Visible on public bootstrap & SSR /services page
    const pubBoot1 = (await (await fetch(`${baseUrl}/api/storefront/bootstrap`)).json()) as {
      products: Array<{ id: string }>;
    };
    assert.ok(pubBoot1.products.some((p) => p.id === createdProduct.id));
    const ssrRes = await fetch(`${baseUrl}/services/${createdProduct.slug}`);
    assert.equal(ssrRes.status, 200);

    // Unpublish via bulk-stripe-links immediately hides it from public storefront
    const unpubRes = await fetch(`${baseUrl}/api/admin/products/bulk-stripe-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        items: [
          {
            productId: createdProduct.id,
            stripePaymentLink: 'https://buy.stripe.com/test_syncAuditLink01',
            published: false,
          },
        ],
      }),
    });
    assert.equal(unpubRes.status, 200);
    const pubBoot2 = (await (await fetch(`${baseUrl}/api/storefront/bootstrap`)).json()) as {
      products: Array<{ id: string }>;
    };
    assert.equal(pubBoot2.products.some((p) => p.id === createdProduct.id), false);
    const ssrHidden = await fetch(`${baseUrl}/services/${createdProduct.slug}`);
    assert.equal(ssrHidden.status, 404);

    // Unused product deletes cleanly (200)
    const delUnused = await fetch(`${baseUrl}/api/admin/products/${createdProduct.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(delUnused.status, 200);

    // Product with existing order cannot be deleted (409)
    const existingWithOrders = db.listProducts({ includeUnpublished: true }).find((p) =>
      db.listOrders().some((o) => o.productId === p.id)
    );
    assert.ok(existingWithOrders);
    const delBlocked = await fetch(`${baseUrl}/api/admin/products/${existingWithOrders.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(delBlocked.status, 409);
  });

  it('persists legacy SQLite CRUD modules (universities, testimonials, packages, users, roadmap/ledger, docs) and enforces RBAC', async () => {
    // 1. Universities CRUD + public sync + unsafe URL rejection
    const badUniv = await fetch(`${baseUrl}/api/admin/legacy/universities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ name: 'Bad URL Univ', country: 'Czechia', website: 'javascript:alert(1)' }),
    });
    assert.equal(badUniv.status, 400);

    const saveUniv = await fetch(`${baseUrl}/api/admin/legacy/universities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        name: 'Masaryk Test University',
        country: 'Czechia',
        website: 'https://www.muni.cz',
        type: 'Public',
        engineeringSubjects: 12,
        tuitionFees: 'EUR 3,500',
      }),
    });
    assert.equal(saveUniv.status, 200);
    const univId = ((await saveUniv.json()) as { university: { id: string } }).university.id;
    const pubUnivs = (await (await fetch(`${baseUrl}/api/universities?country=Czechia`)).json()) as {
      universities: Array<{ id: string; name: string }>;
    };
    assert.ok(pubUnivs.universities.some((u) => u.id === univId));

    // 2. Video Testimonials CRUD + unsafe URL rejection + public sync
    const badTestim = await fetch(`${baseUrl}/api/admin/legacy/testimonials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ studentName: 'XSS Student', videoUrl: 'javascript:alert(1)' }),
    });
    assert.equal(badTestim.status, 400);

    const saveTestim = await fetch(`${baseUrl}/api/admin/legacy/testimonials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        studentName: 'Amina Test',
        university: 'Charles University',
        program: 'Medicine',
        quote: 'Smooth admission and visa support.',
        rating: 5,
        videoUrl: 'https://cdn.example.com/amina.mp4',
      }),
    });
    assert.equal(saveTestim.status, 200);
    const testimId = ((await saveTestim.json()) as { testimonial: { id: string } }).testimonial.id;
    const pubTestims = (await (await fetch(`${baseUrl}/api/testimonials`)).json()) as {
      testimonials: Array<{ id: string }>;
    };
    assert.ok(pubTestims.testimonials.some((t) => t.id === testimId));

    // 3. Service Packages CRUD + public sync
    const savePkg = await fetch(`${baseUrl}/api/admin/legacy/packages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        name: 'Audit Bridge Package',
        priceEur: 890,
        advisorCommission: 220,
        targetProgram: 'Masters',
        inclusions: ['University filing', 'Visa interview prep'],
      }),
    });
    assert.equal(savePkg.status, 200);
    const pkgId = ((await savePkg.json()) as { package: { id: string } }).package.id;
    const pubPkgs = (await (await fetch(`${baseUrl}/api/packages`)).json()) as {
      packages: Array<{ id: string }>;
    };
    assert.ok(pubPkgs.packages.some((p) => p.id === pkgId));

    // 4. Directory Users, Roles, Counselor assignment & Documents Vault
    const counselorCreate = await fetch(`${baseUrl}/api/admin/legacy/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        fullName: 'Dr. Jana Counselor',
        email: 'jana.counselor@studywithczechbridge.com',
        role: 'counselor',
        advisorCommission: 350,
      }),
    });
    assert.equal(counselorCreate.status, 200);
    const counselorId = ((await counselorCreate.json()) as { user: { id: string } }).user.id;

    const studentCreate = await fetch(`${baseUrl}/api/admin/legacy/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        fullName: 'Lukas Applicant',
        email: 'lukas.applicant@example.com',
        role: 'student',
      }),
    });
    assert.equal(studentCreate.status, 200);
    const studentId = ((await studentCreate.json()) as { user: { id: string } }).user.id;

    const assignRes = await fetch(`${baseUrl}/api/admin/legacy/assign-agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        studentId,
        agentId: counselorId,
        agentName: 'Dr. Jana Counselor',
      }),
    });
    assert.equal(assignRes.status, 200);

    const rolePatch = await fetch(`${baseUrl}/api/admin/legacy/users/${counselorId}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ role: 'agent' }),
    });
    assert.equal(rolePatch.status, 200);

    // Documents assign, get base64, legalization patch, delete
    const docAssign = await fetch(`${baseUrl}/api/admin/legacy/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        targetUserId: studentId,
        docType: 'Admission Letter',
        fileName: '../evil-path/admission-letter.pdf',
        mimeType: 'application/pdf',
        base64: Buffer.from('PDF-TEST-BYTES').toString('base64'),
      }),
    });
    assert.equal(docAssign.status, 200);
    const docCreated = ((await docAssign.json()) as { document: { id: string; fileName: string } }).document;
    assert.equal(docCreated.fileName, 'admission-letter.pdf');

    const docDownload = await fetch(`${baseUrl}/api/admin/legacy/documents/${docCreated.id}`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    assert.equal(docDownload.status, 200);
    const docJson = (await docDownload.json()) as { base64: string };
    assert.equal(Buffer.from(docJson.base64, 'base64').toString('utf8'), 'PDF-TEST-BYTES');

    const docLegal = await fetch(`${baseUrl}/api/admin/legacy/documents/${docCreated.id}/legalization`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ legalizationState: 'Completed' }),
    });
    assert.equal(docLegal.status, 200);

    // 5. Materialized Application from existing Order: 20-step journey + financial ledger + status + private notes
    const seedOrder = db.listOrders()[0];
    assert.ok(seedOrder);
    const appsList = (await (
      await fetch(`${baseUrl}/api/admin/legacy/applications`, {
        headers: { Authorization: 'Bearer admin-token' },
      })
    ).json()) as { applications: Array<{ id: string }> };
    assert.ok(appsList.applications.some((a) => a.id === seedOrder.orderRef));

    const journeyPatch = await fetch(`${baseUrl}/api/admin/legacy/applications/${seedOrder.orderRef}/journey`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        stepCustomData: { '1': { note: 'Consultation completed' } },
        stepCompletionTrail: [1, 2],
      }),
    });
    assert.equal(journeyPatch.status, 200);

    const ledgerPatch = await fetch(`${baseUrl}/api/admin/legacy/applications/${seedOrder.orderRef}/financial-ledger`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        serviceFee: '1200',
        advisorCommission: '300',
        payoutStatus: 'Paid',
      }),
    });
    assert.equal(ledgerPatch.status, 200);

    const statusPatch = await fetch(`${baseUrl}/api/admin/legacy/applications/${seedOrder.orderRef}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ status: 'University Selected', adminNotes: 'Shortlisted Prague public unis' }),
    });
    assert.equal(statusPatch.status, 200);

    const notesPatch = await fetch(`${baseUrl}/api/admin/legacy/applications/${seedOrder.orderRef}/private-notes`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ adminPrivateNotes: 'Internal escalation verified' }),
    });
    assert.equal(notesPatch.status, 200);

    // 6. RBAC checks on legacy routes using content_manager & support_staff accounts
    await fetch(`${baseUrl}/api/admin/staff-users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        email: 'content.editor@studywithczechbridge.com',
        fullName: 'Content Editor',
        role: 'content_manager',
        password: 'ContentPass2026!',
      }),
    });
    const contentLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'content.editor@studywithczechbridge.com',
        password: 'ContentPass2026!',
      }),
    });
    const contentTok = ((await contentLogin.json()) as { token: string }).token;

    // content_manager CAN write catalog legacy entities (universities)
    const contentOkUniv = await fetch(`${baseUrl}/api/admin/legacy/universities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${contentTok}` },
      body: JSON.stringify({ name: 'CTU Prague', country: 'Czechia', website: 'https://www.cvut.cz' }),
    });
    assert.equal(contentOkUniv.status, 200);
    const ctuId = ((await contentOkUniv.json()) as { university: { id: string } }).university.id;

    // content_manager CANNOT mutate financial ledger or user roles
    const contentDeniedLedger = await fetch(
      `${baseUrl}/api/admin/legacy/applications/${seedOrder.orderRef}/financial-ledger`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${contentTok}` },
        body: JSON.stringify({ serviceFee: '9999' }),
      }
    );
    assert.equal(contentDeniedLedger.status, 403);

    const contentDeniedRole = await fetch(`${baseUrl}/api/admin/legacy/users/${studentId}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${contentTok}` },
      body: JSON.stringify({ role: 'super_admin' }),
    });
    assert.equal(contentDeniedRole.status, 403);

    // support_staff cannot create catalog items, escalate to super_admin, delete applications, or edit ledger
    await fetch(`${baseUrl}/api/admin/staff-users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        email: 'legacy.ops@studywithczechbridge.com',
        fullName: 'Ops Support',
        role: 'support_staff',
        password: 'OpsSupportPass2026!',
      }),
    });
    const opsLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'legacy.ops@studywithczechbridge.com',
        password: 'OpsSupportPass2026!',
      }),
    });
    const opsTok = ((await opsLogin.json()) as { token: string }).token;

    const opsDeniedCatalog = await fetch(`${baseUrl}/api/admin/legacy/universities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opsTok}` },
      body: JSON.stringify({ name: 'Unauthorized Uni', country: 'Czechia' }),
    });
    assert.equal(opsDeniedCatalog.status, 403);

    const opsDeniedEscalate = await fetch(`${baseUrl}/api/admin/legacy/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opsTok}` },
      body: JSON.stringify({ fullName: 'Rogue', email: 'rogue@example.com', role: 'super_admin' }),
    });
    assert.equal(opsDeniedEscalate.status, 403);

    const opsDeniedDelApp = await fetch(`${baseUrl}/api/admin/legacy/applications/${seedOrder.orderRef}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${opsTok}` },
    });
    assert.equal(opsDeniedDelApp.status, 403);

    // Unauthenticated legacy call is 401
    const unauthApps = await fetch(`${baseUrl}/api/admin/legacy/applications`);
    assert.equal(unauthApps.status, 401);

    // Cleanup created legacy records via DELETE endpoints
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/legacy/documents/${docCreated.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/legacy/users/${studentId}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/legacy/users/${counselorId}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/legacy/packages/${pkgId}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/legacy/testimonials/${testimId}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/legacy/universities/${univId}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/legacy/universities/${ctuId}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      })).status,
      200
    );
  });
});




