import type { Category, Country, Product, SiteSettings } from '../types/marketplace.js';
import { getEffectiveProductPrice } from '../db/database.js';

export function escapeHtml(input: unknown): string {
  return String(input ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}

export function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export interface PageRenderOptions {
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
  settings: SiteSettings;
  countries: Country[];
  categories: Category[];
  products: Product[];
  activeCountry?: Country | null;
  activeProduct?: Product | null;
  legalSlug?: string;
  noindex?: boolean;
  isPreviewMode?: boolean;
}

export function renderMarketplaceHtml(opts: PageRenderOptions): string {
  const { settings, routePath, routeType, activeCountry, activeProduct, legalSlug } = opts;
  const baseUrl = (settings.seo.canonicalBaseUrl || 'https://studywithczechbridge.com').replace(/\/+$/, '');
  const canonicalUrl = `${baseUrl}${routePath === '/' ? '/' : routePath}`;

  let title = settings.seo.defaultTitle || `${settings.companyName} — Study in Europe & Student Services Marketplace`;
  let description = settings.seo.defaultDescription;
  const heroBg = settings.landingPage?.hero?.backgroundImageUrl || '/src/assets/images/hero_europe_students_prague_1796773394549.jpg';
  let ogImage = heroBg.startsWith('http') ? heroBg : `${baseUrl}${heroBg}`;

  if (routeType === 'country' && activeCountry) {
    title = `Study in ${activeCountry.name} — Admission & Visa Services | ${settings.companyName}`;
    description = activeCountry.shortIntro.slice(0, 158);
    if (activeCountry.bannerUrl) {
      ogImage = activeCountry.bannerUrl.startsWith('http') ? activeCountry.bannerUrl : `${baseUrl}${activeCountry.bannerUrl}`;
    }
  } else if (routeType === 'service' && activeProduct) {
    const effectivePrice = getEffectiveProductPrice(activeProduct, activeCountry?.slug);
    title = `${activeProduct.name} (EUR ${effectivePrice}) | ${settings.companyName}`;
    description = activeProduct.shortDesc.slice(0, 158);
    if (activeProduct.imageUrl) {
      ogImage = activeProduct.imageUrl.startsWith('http') ? activeProduct.imageUrl : `${baseUrl}${activeProduct.imageUrl}`;
    }
  } else if (routeType === 'services') {
    title = `All Education & Admission Services | ${settings.companyName}`;
    description = 'Browse individual university admission, nostrification, legalization, and student visa documentation services with transparent EUR pricing.';
  } else if (routeType === 'packages') {
    title = `Complete European Admission & Study Abroad Packages | ${settings.companyName}`;
    description = 'Compare Standard, Premium, and Complete Study Abroad Packages operated by HJ Global Solutions s.r.o. in Brno, Czech Republic.';
  } else if (routeType === 'how-it-works') {
    title = `How It Works — Online Checkout & Service Onboarding | ${settings.companyName}`;
  } else if (routeType === 'support') {
    title = `Student Support & Contact | ${settings.companyName}`;
  } else if (routeType === 'payment-success') {
    title = `Payment Return & Order Verification | ${settings.companyName}`;
  } else if (routeType === 'payment-cancelled') {
    title = `Payment Cancelled | ${settings.companyName}`;
  } else if (routeType === 'order-status') {
    title = `Order Status & Service Onboarding | ${settings.companyName}`;
  } else if (routeType === 'legal') {
    const policyLabels: Record<string, string> = {
      terms: 'Terms and Conditions',
      privacy: 'Privacy Policy',
      refund: 'Refund and Cancellation Policy',
      cookie: 'Cookie Policy',
      'service-delivery': 'Service Delivery Policy',
    };
    title = `${policyLabels[legalSlug || 'terms'] || 'Legal Policy'} | ${settings.companyName}`;
  }

  const seoKeywords = [
    'Study in Europe',
    'Study in Czech Republic',
    'Affordable universities in Europe',
    'Study abroad in Europe',
    'European university admission',
    'Study in Poland',
    'Study in Hungary',
    'Study in Lithuania',
    'Study in Latvia',
    'University application assistance',
    'European student visa assistance',
    'Part-time work while studying in Europe',
    'English-taught programmes in Europe',
    'European student lifestyle',
    'International student opportunities',
  ].join(', ');

  const structuredData: Record<string, unknown>[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: settings.companyName,
      legalName: settings.legalOperator,
      url: baseUrl,
      email: settings.supportEmail,
      telephone: settings.whatsapp,
      address: {
        '@type': 'PostalAddress',
        streetAddress: settings.registeredAddress,
        addressLocality: 'Brno',
        addressCountry: 'CZ',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: settings.companyName,
      url: baseUrl,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${baseUrl}/services?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  ];

  if (routeType === 'home') {
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Featured European Study Destinations',
      itemListElement: opts.countries.map((c, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: `Study in ${c.name}`,
        url: `${baseUrl}/study/${encodeURIComponent(c.slug)}`,
      })),
    });
  }

  if (routeType === 'service' && activeProduct) {
    const effectiveOfferPrice = getEffectiveProductPrice(activeProduct, activeCountry?.slug);
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: activeProduct.name,
      description: activeProduct.shortDesc,
      image: ogImage,
      brand: {
        '@type': 'Brand',
        name: settings.companyName,
      },
      offers: {
        '@type': 'Offer',
        priceCurrency: 'EUR',
        price: effectiveOfferPrice.toFixed(2),
        availability: activeProduct.stripePaymentLink
          ? 'https://schema.org/InStock'
          : 'https://schema.org/PreOrder',
        url: canonicalUrl,
      },
    });
  }

  if (routeType === 'country' && activeCountry) {
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
        { '@type': 'ListItem', position: 2, name: activeCountry.name, item: canonicalUrl },
      ],
    });
    if (activeCountry.faqs.length > 0) {
      structuredData.push({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: activeCountry.faqs.map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
      });
    }
  }

  const bootstrapPayload = {
    routeType,
    routePath,
    isPreviewMode: Boolean(opts.isPreviewMode),
    activeCountrySlug: activeCountry?.slug || null,
    activeProductSlug: activeProduct?.slug || null,
    legalSlug: legalSlug || null,
    settings: {
      companyName: settings.companyName,
      legalOperator: settings.legalOperator,
      companyRegistrationNumber: settings.companyRegistrationNumber,
      companyVatId: settings.companyVatId,
      registeredAddress: settings.registeredAddress,
      logoUrl: settings.logoUrl,
      faviconUrl: settings.faviconUrl || '/assets/logo-mark.svg',
      footerText: settings.footerText || '',
      announcementBanner: settings.announcementBanner || '',
      primaryColor: settings.primaryColor,
      accentColor: settings.accentColor,
      supportEmail: settings.supportEmail,
      admissionsEmail: settings.admissionsEmail,
      whatsapp: settings.whatsapp,
      socialLinks: settings.socialLinks,
      homepageHeadline: settings.homepageHeadline,
      homepageSubheadline: settings.homepageSubheadline,
      homepageBanners: settings.homepageBanners,
      featuredProductIds: settings.featuredProductIds,
      featuredCountrySlugs: settings.featuredCountrySlugs,
      legalPolicies: settings.legalPolicies,
      cookieConsentText: settings.cookieConsentText,
      landingPage: settings.landingPage,
    },
    countries: opts.countries,
    categories: opts.categories,
    products: opts.products.map((p) => {
      const hasStripeApi = Boolean((process.env.STRIPE_SECRET_KEY || '').trim());
      const hasCountryLink = Object.values(p.countryPaymentLinks || {}).some((l) => Boolean(l));
      const purchasableCountries: Record<string, boolean> = {};
      for (const [slug, url] of Object.entries(p.countryPaymentLinks || {})) {
        if (url || hasStripeApi) purchasableCountries[slug] = true;
      }
      return {
        ...p,
        stripePaymentLink: '',
        countryPaymentLinks: {},
        hasPaymentLink: Boolean(hasStripeApi || p.stripePaymentLink || hasCountryLink),
        hasDefaultPaymentLink: Boolean(hasStripeApi || p.stripePaymentLink),
        purchasableCountries,
      };
    }),
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="keywords" content="${escapeHtml(seoKeywords)}">
  <meta name="robots" content="${opts.noindex ? 'noindex, nofollow' : 'index, follow'}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${escapeHtml(settings.companyName)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(ogImage)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(ogImage)}">
  <link rel="icon" href="${escapeHtml(settings.faviconUrl || '/assets/logo-mark.svg')}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Manrope:wght@400;500;600;700;800&family=Playfair+Display:ital,wght@0,600;0,700;1,500;1,600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/marketplace.css">
  <script type="application/ld+json">${safeJsonForScript(structuredData)}</script>
</head>
<body>
  <div id="scb-app">
    <main style="max-width:1040px;margin:0 auto;padding:80px 24px;font-family:'Manrope',sans-serif;color:#071426;">
      <h1>${escapeHtml(settings.landingPage?.hero?.headline || title)}</h1>
      <p>${escapeHtml(settings.landingPage?.hero?.subtitle || description)}</p>
      <p>Study in Europe across Czech Republic, Poland, Hungary, Lithuania, and Latvia with transparent EUR university application assistance and European student visa documentation services from EUR 115.</p>
      <p>Operated by ${escapeHtml(settings.legalOperator)} (${escapeHtml(settings.registeredAddress)}). Contact ${escapeHtml(settings.supportEmail)}.</p>
    </main>
  </div>
  <script id="scb-bootstrap" type="application/json">${safeJsonForScript(bootstrapPayload)}</script>
  <script src="/vendor/gsap/gsap.min.js" defer></script>
  <script src="/vendor/gsap/ScrollTrigger.min.js" defer></script>
  <script src="/js/marketplace.js" defer></script>
</body>
</html>`;
}

export function renderSitemapXml(
  settings: SiteSettings,
  countries: Country[],
  products: Product[]
): string {
  const baseUrl = (settings.seo.canonicalBaseUrl || 'https://studywithczechbridge.com').replace(/\/+$/, '');
  const urls: Array<{ loc: string; lastmod?: string; priority: string }> = [
    { loc: `${baseUrl}/`, priority: '1.0' },
    { loc: `${baseUrl}/services`, priority: '0.9' },
    { loc: `${baseUrl}/packages`, priority: '0.9' },
    { loc: `${baseUrl}/how-it-works`, priority: '0.8' },
    { loc: `${baseUrl}/support`, priority: '0.7' },
    { loc: `${baseUrl}/legal/terms`, priority: '0.4' },
    { loc: `${baseUrl}/legal/privacy`, priority: '0.4' },
    { loc: `${baseUrl}/legal/refund`, priority: '0.4' },
    { loc: `${baseUrl}/legal/cookie`, priority: '0.4' },
    { loc: `${baseUrl}/legal/service-delivery`, priority: '0.4' },
  ];

  for (const c of countries) {
    urls.push({
      loc: `${baseUrl}/study/${encodeURIComponent(c.slug)}`,
      lastmod: c.updatedAt,
      priority: c.featured ? '0.9' : '0.8',
    });
  }

  for (const p of products) {
    urls.push({
      loc: `${baseUrl}/services/${encodeURIComponent(p.slug)}`,
      lastmod: p.updatedAt,
      priority: p.featured ? '0.8' : '0.7',
    });
  }

  const itemsXml = urls
    .map(
      (u) => `  <url>
    <loc>${escapeHtml(u.loc)}</loc>${u.lastmod ? `\n    <lastmod>${escapeHtml(u.lastmod)}</lastmod>` : ''}
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${itemsXml}
</urlset>`;
}

export function renderRobotsTxt(settings: SiteSettings): string {
  const baseUrl = (settings.seo.canonicalBaseUrl || 'https://studywithczechbridge.com').replace(/\/+$/, '');
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /admin.html
Disallow: /dashboard
Disallow: /dashboard.html
Disallow: /order/
Disallow: /payment/
Disallow: /api/

Sitemap: ${baseUrl}/sitemap.xml
`;
}
