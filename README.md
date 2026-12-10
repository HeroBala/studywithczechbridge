# Study with Czech Bridge

**Operated by HJ Global Solutions s.r.o., Czech Republic**

Service-based international education e-commerce marketplace (`studywithczechbridge.com`) enabling international students to explore destinations, review transparent EUR pricing and requirements, purchase admission and visa support services via **Stripe-hosted Payment Links**, verify order status, and submit post-purchase onboarding documents — alongside the preserved student/counselor CRM portal (`/dashboard.html`, `/admin.html`).

## Architecture Overview

- **Backend (`server.ts`, `src/`)**: TypeScript Express server backed by persistent SQLite (`node:sqlite`, `data/marketplace.db`) with WAL mode and non-destructive schema versioning, Firebase RS256 token & staff role verification, Stripe Payment Link validator & HMAC-SHA256 webhook handler (`/api/webhooks/stripe`), Nodemailer SMTP dispatcher (`email-config.json`), and SSR SEO HTML + JSON-LD + `/sitemap.xml` + `/robots.txt` renderer.
- **Storefront (`frontend/css/marketplace.css`, `frontend/js/marketplace.js`)**: Dynamic country landing pages (`/study/czech-republic`, `/study/poland`, `/study/hungary`, `/study/lithuania`, `/study/latvia`, plus unlimited admin-created destinations), service catalog & packages (`/services`, `/packages`, `/services/:slug`), guest pre-checkout with EU consumer withdrawal consent, `/payment/success`, `/payment/cancelled`, `/order/status`, legal policy pages (`/legal/*`), and consent-gated analytics.
- **Admin E-Commerce Console (`/admin.html`, `frontend/js/admin-marketplace.js`)**: Protected staff workspace for Marketplace Overview & Funnel Analytics, Service Catalog CRUD, Stripe Payment Link Manager, Study Destinations & Categories Managers, Order & Onboarding Reconciliation + CSV Export, and Website/Legal/SEO Settings — preserving existing Admissions CRM tabs.

## Environment Variables

Copy `.env.example` and configure server-side environment variables securely (never commit secrets or client-expose private keys):

- `PORT` — HTTP server port (default `3000`)
- `APP_URL` — Public site base URL (e.g. `https://studywithczechbridge.com`)
- `STRIPE_SECRET_KEY` — Optional Stripe secret key (`sk_live_...` / `sk_test_...`) for verifying Price IDs
- `STRIPE_WEBHOOK_SECRET` — Required Stripe webhook signing secret (`whsec_...`) for `/api/webhooks/stripe`
- `ALLOWED_STRIPE_CHECKOUT_HOSTS` — Comma-separated allowed Stripe domains (default `buy.stripe.com,checkout.stripe.com`)
- `EMAIL_SMTP_HOST`, `EMAIL_SMTP_PORT`, `EMAIL_SMTP_SECURE`, `EMAIL_SMTP_USER`, `EMAIL_SMTP_PASS`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `EMAIL_ADMIN_NOTIFY`

## Stripe Payment Link & Webhook Setup

1. Log into `/admin.html` as staff/admin and open **Stripe Payment Links**.
2. Paste your official `https://buy.stripe.com/...` Payment Link for each active service (and optional country overrides). Products without a verified link remain disabled for checkout.
3. In Stripe Dashboard, configure each Payment Link's redirect URLs:
   - Success URL: `https://studywithczechbridge.com/payment/success`
   - Cancelled URL: `https://studywithczechbridge.com/payment/cancelled`
4. Register a Stripe Webhook endpoint pointing to `https://studywithczechbridge.com/api/webhooks/stripe` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `payment_intent.payment_failed`, and `charge.refunded`.

## Commands

- `npm run dev` — Start development server (`tsx server.ts` on port `3000`)
- `npm run lint` — Run ESLint checks across TypeScript sources and tests
- `npm run build` — Type-check and compile TypeScript (`dist/`)
- `npm test` — Run automated integration and webhook tests (`tests/*.test.ts`)
- `npm start` — Run compiled production server (`node dist/server.js`)
