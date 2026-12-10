(function () {
  var bootstrapEl = document.getElementById('scb-bootstrap');
  if (!bootstrapEl) return;

  var DATA = JSON.parse(bootstrapEl.textContent || '{}');
  var INITIAL_PARAMS = new URLSearchParams(window.location.search);
  var STATE = {
    routeType: DATA.routeType || 'home',
    isPreviewMode: Boolean(DATA.isPreviewMode),
    activeCountrySlug: DATA.activeCountrySlug || 'czech-republic',
    activeProductSlug: DATA.activeProductSlug || null,
    legalSlug: DATA.legalSlug || 'terms',
    settings: DATA.settings || {},
    countries: DATA.countries || [],
    categories: DATA.categories || [],
    products: DATA.products || [],
    filterCountry: INITIAL_PARAMS.get('country') || DATA.activeCountrySlug || 'all',
    filterCategory: INITIAL_PARAMS.get('category') || 'all',
    searchQuery: INITIAL_PARAMS.get('q') || '',
    highlightedServiceSlug: INITIAL_PARAMS.get('service') || '',
    activeModalProduct: null,
    activeModalTab: 'overview',
    checkoutProduct: null,
    checkoutCountrySlug: DATA.activeCountrySlug || 'czech-republic',
  };

  var COOKIE_KEY = 'scb_cookie_consent_v1';
  var ANON_ID_KEY = 'scb_anon_id_v1';
  var rotatingTimer = null;
  var cleanupFns = [];

  function esc(val) {
    return String(val == null ? '' : val).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function getLandingConfig() {
    var lp = (STATE.settings && STATE.settings.landingPage) || {};
    return lp;
  }

  function applyBrandPalette() {
    var lp = getLandingConfig();
    var p = lp.brandPalette || {};
    var rootStyle = document.documentElement.style;
    if (p.midnightNavy) rootStyle.setProperty('--scb-navy', p.midnightNavy);
    if (p.deepBlue) rootStyle.setProperty('--scb-blue', p.deepBlue);
    if (p.emeraldGreen) rootStyle.setProperty('--scb-emerald', p.emeraldGreen);
    if (p.champagneGold) rootStyle.setProperty('--scb-gold', p.champagneGold);
    if (p.softIvory) rootStyle.setProperty('--scb-ivory', p.softIvory);
    if (p.pureWhite) rootStyle.setProperty('--scb-white', p.pureWhite);
  }

  function getSession() {
    try {
      return JSON.parse(localStorage.getItem('cb_session') || 'null');
    } catch {
      return null;
    }
  }

  function getAnonId() {
    var id = localStorage.getItem(ANON_ID_KEY);
    if (!id) {
      id = 'anon_' + Math.random().toString(36).slice(2, 12);
      localStorage.setItem(ANON_ID_KEY, id);
    }
    return id;
  }

  function getConsentStatus() {
    return localStorage.getItem(COOKIE_KEY) || '';
  }

  function trackEvent(eventName, payload) {
    if (getConsentStatus() !== 'accepted') return;
    fetch('/api/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        Object.assign(
          {
            eventName: eventName,
            sessionAnonId: getAnonId(),
          },
          payload || {}
        )
      ),
    }).catch(function () {});
  }

  function fmtPrice(eur) {
    var num = Number(eur || 0);
    return 'EUR ' + (Number.isInteger(num) ? num : num.toFixed(2));
  }

  function getEffectivePrice(product, countrySlug) {
    if (!product) return 0;
    if (
      countrySlug &&
      countrySlug !== 'all' &&
      product.countryPrices &&
      Number.isFinite(Number(product.countryPrices[countrySlug])) &&
      Number(product.countryPrices[countrySlug]) > 0
    ) {
      return Number(product.countryPrices[countrySlug]);
    }
    if (
      product.discountPriceEur != null &&
      Number.isFinite(Number(product.discountPriceEur)) &&
      Number(product.discountPriceEur) > 0 &&
      Number(product.discountPriceEur) < Number(product.priceEur)
    ) {
      return Number(product.discountPriceEur);
    }
    return Number(product.priceEur || 0);
  }

  function renderPriceHtml(product, countrySlug) {
    var eff = getEffectivePrice(product, countrySlug);
    var base = Number(product && product.priceEur ? product.priceEur : eff);
    if (eff < base) {
      return (
        '<span class="scb-price-eur scb-mono">' +
        fmtPrice(eff) +
        '</span> <span class="scb-mono" style="font-size:0.82rem;color:var(--scb-subtle);text-decoration:line-through;margin-left:4px;">' +
        fmtPrice(base) +
        '</span>'
      );
    }
    return '<span class="scb-price-eur scb-mono">' + fmtPrice(eff) + '</span>';
  }

  function isPurchasableForCountry(product, countrySlug) {
    if (!product || !product.active || !product.published || product.archived) return false;
    if (countrySlug && countrySlug !== 'all' && product.purchasableCountries && product.purchasableCountries[countrySlug]) {
      return true;
    }
    return Boolean(product.hasDefaultPaymentLink || product.hasPaymentLink);
  }

  function getCountryBySlug(slug) {
    return STATE.countries.find(function (c) {
      return c.slug === slug;
    });
  }

  function getIconSvg(key) {
    var icons = {
      compass: '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
      building: '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4"/></svg>',
      'file-check': '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="m9 15 2 2 4-4"/></svg>',
      shield: '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
      package: '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="m16.5 9.4-9-5.19M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    };
    return icons[key] || icons['file-check'];
  }

  function renderCheckSvg() {
    return '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>';
  }

  function getCardMotifSvg(idx) {
    var motifs = [
      '<svg width="72" height="72" fill="none" stroke="currentColor" stroke-width="1.2" viewBox="0 0 64 64"><circle cx="32" cy="32" r="24"/><path d="M8 32h48M32 8a36 36 0 0 1 0 48M32 8a36 36 0 0 0 0 48"/></svg>',
      '<svg width="72" height="72" fill="none" stroke="currentColor" stroke-width="1.2" viewBox="0 0 64 64"><path d="M12 52h40M18 52V24l14-10 14 10v28M28 52V36h8v16"/></svg>',
      '<svg width="72" height="72" fill="none" stroke="currentColor" stroke-width="1.2" viewBox="0 0 64 64"><rect x="12" y="18" width="40" height="28" rx="4"/><path d="M12 28h40M22 18v28M42 18v28"/></svg>',
      '<svg width="72" height="72" fill="none" stroke="currentColor" stroke-width="1.2" viewBox="0 0 64 64"><path d="M8 46l16-20 12 14 10-12 10 18H8z"/><circle cx="46" cy="18" r="5"/></svg>',
      '<svg width="72" height="72" fill="none" stroke="currentColor" stroke-width="1.2" viewBox="0 0 64 64"><path d="M32 10l18 8v14c0 12-8 20-18 24-10-4-18-12-18-24V18l18-8z"/><path d="M24 32l6 6 12-12"/></svg>',
      '<svg width="72" height="72" fill="none" stroke="currentColor" stroke-width="1.2" viewBox="0 0 64 64"><circle cx="32" cy="32" r="20"/><path d="M32 18v14l10 6"/></svg>',
    ];
    return motifs[idx % motifs.length];
  }

  function renderPreviewBanner() {
    var html = '';
    if (STATE.isPreviewMode) {
      html +=
        '<div class="scb-preview-bar">' +
          '<span><strong>Draft Preview Mode</strong> — Reviewing unpublished Landing Page Studio changes.</span>' +
          '<div class="scb-preview-bar-actions">' +
            '<a href="/">View Live Site</a>' +
            '<a href="/admin.html#mkt-studio">Back to Studio</a>' +
          '</div>' +
        '</div>';
    }
    var bannerText = STATE.settings && STATE.settings.announcementBanner ? String(STATE.settings.announcementBanner).trim() : '';
    if (bannerText && STATE.routeType !== 'home') {
      html +=
        '<div style="background:#0F172A;color:#F8FAFC;font-size:0.82rem;text-align:center;padding:8px 16px;border-bottom:1px solid rgba(255,255,255,0.12);">' +
          esc(bannerText) +
        '</div>';
    }
    return html;
  }

  function renderHeader() {
    var s = getSession();
    var lp = getLandingConfig();
    var navCfg = lp.navigation || {};
    var isStaff =
      s &&
      s.role &&
      ['super_admin', 'admin', 'counselor', 'agent', 'admission_officer', 'finance_manager', 'staff'].indexOf(
        String(s.role).toLowerCase()
      ) !== -1;

    var defaultItems = [
      { id: 'discover', label: 'Discover Europe', href: '/#lifestyle', visible: true },
      { id: 'destinations', label: 'Study Destinations', href: '/#destinations', hasMegaMenu: true, visible: true },
      { id: 'services', label: 'Explore Services', href: '/services', visible: true },
      { id: 'packages', label: 'Service Packages', href: '/packages', visible: true },
      { id: 'how-it-works', label: 'How It Works', href: '/how-it-works', visible: true },
      { id: 'support', label: 'Support', href: '/support', visible: true },
    ];

    var navItems = (Array.isArray(navCfg.items) && navCfg.items.length ? navCfg.items : defaultItems).filter(function (it) {
      return it.visible !== false;
    });

    function isNavActive(item) {
      if (STATE.routeType === 'country' && (item.id === 'destinations' || item.hasMegaMenu)) return true;
      if ((STATE.routeType === 'services' || STATE.routeType === 'service') && item.href === '/services') return true;
      if (STATE.routeType === 'packages' && item.href === '/packages') return true;
      if (STATE.routeType === 'how-it-works' && item.href === '/how-it-works') return true;
      if (STATE.routeType === 'support' && item.href === '/support') return true;
      return false;
    }

    var linksHtml = navItems
      .map(function (item) {
        var active = isNavActive(item);
        if (item.hasMegaMenu || item.id === 'destinations') {
          return (
            '<li class="scb-nav-item" id="scb-mega-trigger-wrap">' +
              '<button type="button" class="scb-nav-link ' + (active ? 'active' : '') + '" id="scb-mega-btn" aria-expanded="false" aria-controls="scb-mega-menu">' +
                esc(item.label) +
                '<svg width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>' +
              '</button>' +
            '</li>'
          );
        }
        return (
          '<li class="scb-nav-item">' +
            '<a href="' + esc(item.href) + '" class="scb-nav-link ' + (active ? 'active' : '') + '" data-nav-href="' + esc(item.href) + '">' + esc(item.label) + '</a>' +
          '</li>'
        );
      })
      .join('');

    var megaCardsHtml = STATE.countries.slice(0, 5).map(function (c) {
      var cProducts = STATE.products.filter(function (p) {
        return p.countrySlugs.length === 0 || p.countrySlugs.indexOf(c.slug) !== -1;
      });
      var minPrice = cProducts.reduce(function (m, p) {
        var ep = getEffectivePrice(p, c.slug);
        return ep < m ? ep : m;
      }, 115);

      return (
        '<a href="/study/' + esc(c.slug) + '" class="scb-mega-card">' +
          '<div class="scb-mega-thumb">' +
            '<img src="' + esc(c.bannerUrl || '/assets/images/campus-library.jpg') + '" alt="Study in ' + esc(c.name) + '" loading="lazy" referrerPolicy="no-referrer">' +
          '</div>' +
          '<div class="scb-mega-info">' +
            '<div class="scb-mega-title"><span>' + esc(c.flag) + '</span><span>' + esc(c.name) + '</span></div>' +
            '<div class="scb-mega-sub">' + cProducts.length + ' Services &middot; From <strong class="scb-mono">' + fmtPrice(minPrice) + '</strong></div>' +
          '</div>' +
        '</a>'
      );
    }).join('');

    var accountLink = isStaff
      ? '<a href="/admin.html" class="scb-btn scb-btn-outline scb-btn-sm scb-nav-account-btn">Admin</a>'
      : '<a href="/order/status" class="scb-btn scb-btn-outline scb-btn-sm scb-nav-account-btn">Order Status</a>';

    var ctaLabel = navCfg.ctaLabel || 'Start Your Journey';
    var ctaHref = navCfg.ctaHref || '/#destinations';
    var headerClass = STATE.routeType === 'home' ? 'scb-header over-hero' : 'scb-header scrolled';

    return (
      '<header class="' + headerClass + '" id="scb-site-header">' +
        '<div class="scb-container scb-nav-container scb-nav-row" id="scb-nav-row">' +
          '<a href="/" class="scb-brand">' +
            '<span class="scb-brand-logo-wrap">' +
              '<img src="' + esc(STATE.settings.logoUrl || '/assets/logo-mark.svg') + '" alt="' + esc(STATE.settings.companyName) + '" referrerPolicy="no-referrer">' +
            '</span>' +
            '<span class="scb-brand-text">' +
              '<span class="scb-brand-title">' + esc(STATE.settings.companyName || 'Study with Czech Bridge') + '</span>' +
              '<span class="scb-brand-sub">HJ Global Solutions s.r.o.</span>' +
            '</span>' +
          '</a>' +
          '<ul class="scb-nav-links" id="scb-nav-links">' + linksHtml + '</ul>' +
          '<div class="scb-nav-actions" id="scb-nav-actions">' +
            '<form class="scb-nav-search" id="scb-header-search-form">' +
              '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
              '<input type="search" id="scb-header-search-input" placeholder="Search services..." value="' + esc(STATE.searchQuery) + '" aria-label="Search services">' +
            '</form>' +
            '<button type="button" class="scb-search-toggle" id="scb-search-toggle-btn" aria-label="Search services" aria-expanded="false" aria-controls="scb-search-drawer">' +
              '<svg width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
            '</button>' +
            accountLink +
            '<a href="' + esc(ctaHref) + '" class="scb-btn scb-btn-primary scb-btn-sm scb-nav-cta scb-magnetic-cta">' + esc(ctaLabel) + '</a>' +
            '<button type="button" class="scb-mobile-toggle" id="scb-mobile-menu-btn" aria-label="Toggle navigation menu" aria-expanded="false" aria-controls="scb-mobile-drawer">' +
              '<svg width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="scb-search-drawer" id="scb-search-drawer" aria-hidden="true">' +
          '<div class="scb-container scb-nav-container">' +
            '<form class="scb-search-drawer-form" id="scb-popover-search-form">' +
              '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
              '<input type="search" id="scb-popover-search-input" placeholder="Search European study services, visas, admissions..." value="' + esc(STATE.searchQuery) + '" aria-label="Search European study services">' +
              '<button type="submit" class="scb-btn scb-btn-primary scb-btn-sm">Search</button>' +
              '<button type="button" class="scb-search-drawer-close" id="scb-search-close-btn" aria-label="Close search">&times;</button>' +
            '</form>' +
          '</div>' +
        '</div>' +
        '<div class="scb-mega-menu" id="scb-mega-menu" aria-hidden="true">' +
          '<div class="scb-container scb-nav-container">' +
            '<div class="scb-mega-grid">' + megaCardsHtml + '</div>' +
            '<div class="scb-mega-foot">' +
              '<span>Choose a destination to view transparent EUR admission, nostrification, and visa support services.</span>' +
              '<a href="/services" class="scb-btn scb-btn-navy scb-btn-sm">Browse All ' + STATE.products.length + ' Services &rarr;</a>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="scb-mobile-drawer" id="scb-mobile-drawer" aria-hidden="true">' +
          '<form class="scb-drawer-search-form" id="scb-drawer-search-form">' +
            '<input type="search" id="scb-drawer-search-input" placeholder="Search services..." value="' + esc(STATE.searchQuery) + '" aria-label="Search services in menu">' +
            '<button type="submit" class="scb-btn scb-btn-navy scb-btn-sm">Find</button>' +
          '</form>' +
          '<nav aria-label="Mobile navigation">' +
            navItems.map(function (item) {
              if (item.hasMegaMenu || item.id === 'destinations') {
                return (
                  '<div class="scb-drawer-dest-group">' +
                    '<button type="button" class="scb-drawer-dest-toggle" id="scb-drawer-dest-toggle" aria-expanded="false" aria-controls="scb-drawer-dest-panel">' +
                      '<span>' + esc(item.label) + '</span>' +
                      '<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>' +
                    '</button>' +
                    '<div class="scb-drawer-dest-panel" id="scb-drawer-dest-panel" hidden>' +
                      STATE.countries.map(function (c) {
                        return '<a href="/study/' + esc(c.slug) + '" class="scb-drawer-sublink">' + esc(c.flag) + ' Study in ' + esc(c.name) + '</a>';
                      }).join('') +
                      '<a href="/#destinations" class="scb-drawer-sublink scb-drawer-sublink-all">View All Study Destinations &rarr;</a>' +
                    '</div>' +
                  '</div>'
                );
              }
              return '<a href="' + esc(item.href) + '">' + esc(item.label) + '</a>';
            }).join('') +
            '<a href="/order/status">Order Status</a>' +
            (isStaff ? '<a href="/admin.html">Admin Console</a>' : '<a href="/login.html">Client Portal Login</a>') +
          '</nav>' +
          '<div class="scb-drawer-ctas">' +
            '<a href="/order/status" class="scb-btn scb-btn-outline scb-btn-sm">Order Status</a>' +
            '<a href="' + esc(ctaHref) + '" class="scb-btn scb-btn-primary scb-btn-sm">' + esc(ctaLabel) + '</a>' +
          '</div>' +
        '</div>' +
      '</header>'
    );
  }

  function renderFooter() {
    var year = new Date().getFullYear();
    var st = STATE.settings;
    return (
      '<footer class="scb-footer">' +
        '<div class="scb-container">' +
          '<div class="scb-footer-grid">' +
            '<div>' +
              '<h4>' + esc(st.companyName || 'Study with Czech Bridge') + '</h4>' +
              '<p style="font-size:0.86rem;line-height:1.6;margin:0 0 10px;">Operated by <strong>' + esc(st.legalOperator || 'HJ Global Solutions s.r.o.') + '</strong>, Czech Republic.<br>' + esc(st.registeredAddress || 'Křenová, 602 00 Brno-střed') + '</p>' +
              '<p style="font-size:0.78rem;color:#94A3B8;margin:0;">' + esc(st.footerText || 'Independent private education support marketplace. University admission and consular visa decisions remain exclusively with accredited institutions and official authorities.') + '</p>' +
            '</div>' +
            '<div>' +
              '<h4>Destinations</h4>' +
              '<ul>' +
                STATE.countries.slice(0, 6).map(function (c) {
                  return '<li><a href="/study/' + esc(c.slug) + '">' + esc(c.flag) + ' Study in ' + esc(c.name) + '</a></li>';
                }).join('') +
              '</ul>' +
            '</div>' +
            '<div>' +
              '<h4>Marketplace &amp; Orders</h4>' +
              '<ul>' +
                '<li><a href="/services">All Services</a></li>' +
                '<li><a href="/packages">Service Packages</a></li>' +
                '<li><a href="/how-it-works">How Purchasing Works</a></li>' +
                '<li><a href="/order/status">Track Order &amp; Onboarding</a></li>' +
                '<li><a href="/login.html">Client &amp; Staff Portal</a></li>' +
              '</ul>' +
            '</div>' +
            '<div>' +
              '<h4>Support &amp; Legal</h4>' +
              '<ul>' +
                '<li><a href="tel:' + esc(String(st.whatsapp || '+420 608147604').replace(/[^\d+]/g, '')) + '">' + esc(st.whatsapp || '+420 608147604') + '</a></li>' +
                '<li><a href="mailto:' + esc(st.supportEmail || 'support@studywithczechbridge.com') + '">' + esc(st.supportEmail || 'support@studywithczechbridge.com') + '</a></li>' +
                '<li><a href="/legal/terms">Terms and Conditions</a></li>' +
                '<li><a href="/legal/privacy">Privacy Policy</a></li>' +
                '<li><a href="/legal/refund">Refund &amp; Cancellation Policy</a></li>' +
                '<li><a href="/legal/service-delivery">Service Delivery Policy</a></li>' +
                '<li><a href="/legal/cookie">Cookie Policy</a></li>' +
                '<li><button type="button" id="scb-open-cookie-prefs" style="background:none;border:none;color:#CBD5E1;padding:0;cursor:pointer;font-size:0.86rem;text-decoration:underline;">Cookie Preferences</button></li>' +
              '</ul>' +
            '</div>' +
          '</div>' +
          '<div class="scb-footer-bottom">' +
            '<span>&copy; ' + year + ' ' + esc(st.companyName) + ' &middot; Operated by ' + esc(st.legalOperator) + '</span>' +
            '<span>' + esc(st.companyRegistrationNumber || '') + '</span>' +
          '</div>' +
        '</div>' +
      '</footer>'
    );
  }

  function renderProductCard(product, selectedCountrySlug) {
    var countryContext = selectedCountrySlug && selectedCountrySlug !== 'all' ? selectedCountrySlug : 'czech-republic';
    var countryObj = getCountryBySlug(countryContext);
    var countryLabel =
      selectedCountrySlug && selectedCountrySlug !== 'all' && countryObj
        ? countryObj.flag + ' ' + countryObj.name
        : product.countrySlugs.length + ' European destinations';
    var purchasable = isPurchasableForCountry(product, countryContext);
    var isHomeLanding = STATE.routeType === 'home';
    var isHighlighted = !isHomeLanding && STATE.highlightedServiceSlug === product.slug;
    var servicesTargetUrl = '/services?service=' + encodeURIComponent(product.slug) + '&country=' + encodeURIComponent(countryContext);

    var deliverablesHtml = (product.deliverables || [])
      .slice(0, 3)
      .map(function (d) {
        return '<li>' + renderCheckSvg() + '<span>' + esc(d) + '</span></li>';
      })
      .join('');

    var actionsHtml = isHomeLanding
      ? '<div class="scb-card-actions">' +
          '<button type="button" class="scb-btn scb-btn-outline scb-btn-sm scb-quick-view-btn" data-slug="' + esc(product.slug) + '">View Details</button>' +
          '<a href="' + servicesTargetUrl + '" class="scb-btn scb-btn-primary scb-btn-sm">Select &amp; Buy &rarr;</a>' +
        '</div>'
      : '<div class="scb-card-actions">' +
          '<button type="button" class="scb-btn scb-btn-outline scb-btn-sm scb-quick-view-btn" data-slug="' + esc(product.slug) + '">View Details</button>' +
          '<button type="button" class="scb-btn scb-btn-primary scb-btn-sm scb-buy-btn" data-slug="' + esc(product.slug) + '" data-country="' + esc(countryContext) + '">' +
            (purchasable ? 'Buy Now' : 'Buy / Payment Link') +
          '</button>' +
        '</div>';

    return (
      '<article class="scb-product-card ' + (isHighlighted ? 'is-highlighted' : '') + '" id="service-card-' + esc(product.slug) + '" data-product-slug="' + esc(product.slug) + '">' +
        '<div class="scb-product-top">' +
          '<div class="scb-product-icon">' + getIconSvg(product.iconKey) + '</div>' +
          (isHighlighted
            ? '<span class="scb-tag-rect" style="background:#ECFDF5;color:#065F46;border-color:#A7F3D0;">Selected Service</span>'
            : (product.badgeLabel ? '<span class="scb-tag-rect">' + esc(product.badgeLabel) + '</span>' : '')) +
        '</div>' +
        '<div class="scb-meta-line">' + esc(product.categoryName || 'Education Service') + ' &middot; ' + esc(countryLabel) + '</div>' +
        '<h3 class="scb-product-title"><a href="' + (isHomeLanding ? servicesTargetUrl : '/services/' + esc(product.slug)) + '">' + esc(product.name) + '</a></h3>' +
        '<p class="scb-product-desc">' + esc(product.shortDesc) + '</p>' +
        '<ul class="scb-deliverables-mini">' + deliverablesHtml + '</ul>' +
        '<div class="scb-product-foot">' +
          '<div class="scb-price-row">' +
            '<div>' + renderPriceHtml(product, countryContext) + '</div>' +
            '<span class="scb-availability ' + (purchasable ? 'ok' : 'pending') + '">' +
              (purchasable ? 'Direct Stripe Payment' : 'Direct Payment Request') +
            '</span>' +
          '</div>' +
          '<div style="font-size:0.78rem;color:var(--scb-subtle);margin-bottom:10px;">' + esc(product.processingTime || 'Standard review turnaround') + '</div>' +
          actionsHtml +
        '</div>' +
      '</article>'
    );
  }

  function renderFilterBar(showCountryFilter) {
    var catOptions =
      '<option value="all">All Service Categories</option>' +
      STATE.categories
        .map(function (c) {
          return '<option value="' + esc(c.slug) + '" ' + (STATE.filterCategory === c.slug ? 'selected' : '') + '>' + esc(c.name) + '</option>';
        })
        .join('');

    var countryOptions =
      '<option value="all">All Study Destinations</option>' +
      STATE.countries
        .map(function (c) {
          return '<option value="' + esc(c.slug) + '" ' + (STATE.filterCountry === c.slug ? 'selected' : '') + '>' + esc(c.flag + ' ' + c.name) + '</option>';
        })
        .join('');

    return (
      '<div class="scb-filter-bar">' +
        '<input type="search" id="scb-catalog-search" placeholder="Search services, deliverables, or countries..." value="' + esc(STATE.searchQuery) + '">' +
        (showCountryFilter ? '<select id="scb-catalog-country" aria-label="Filter by country">' + countryOptions + '</select>' : '') +
        '<select id="scb-catalog-category" aria-label="Filter by category">' + catOptions + '</select>' +
      '</div>'
    );
  }

  function getFilteredProducts(countryOverride) {
    var targetCountry = countryOverride || STATE.filterCountry;
    var cat = STATE.filterCategory;
    var q = STATE.searchQuery.toLowerCase().trim();

    return STATE.products.filter(function (p) {
      if (targetCountry && targetCountry !== 'all') {
        if (p.countrySlugs.length > 0 && p.countrySlugs.indexOf(targetCountry) === -1) return false;
      }
      if (cat && cat !== 'all') {
        var catObj = STATE.categories.find(function (c) {
          return c.slug === cat || c.id === cat;
        });
        if (!catObj || (p.categoryId !== catObj.id && p.categoryId !== cat)) return false;
      }
      if (q) {
        var hay = [p.name, p.shortDesc, p.categoryName || '', p.countrySlugs.join(' '), (p.deliverables || []).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderHomeHeroSection(hero) {
    var keywords = Array.isArray(hero.rotatingKeywords) && hero.rotatingKeywords.length
      ? hero.rotatingKeywords
      : ['Opportunity', 'Freedom', 'European Lifestyle', 'Affordable Education', 'International Community', 'Personal Growth', 'Career Possibilities'];
    var firstWord = keywords[0];
    var trustItems = [
      'Czech Republic registered company',
      'Secure Stripe payments',
      'Transparent EUR service pricing',
      'Individual services & full packages',
    ];
    var fallbackImg = '/src/assets/images/hero_europe_students_prague_1796773394549.jpg';
    var mediaHtml = hero.backgroundVideoUrl
      ? '<video autoplay muted loop playsinline poster="' + esc(hero.backgroundImageUrl || fallbackImg) + '"><source src="' + esc(hero.backgroundVideoUrl) + '"></video>'
      : '<img src="' + esc(hero.backgroundImageUrl || fallbackImg) + '" alt="International university students in Europe" referrerPolicy="no-referrer">';

    return (
      '<section class="scb-cinema-hero" id="hero">' +
        '<div class="scb-cinema-media">' + mediaHtml + '</div>' +
        '<div class="scb-cinema-scrim"></div>' +
        '<div class="scb-container scb-cinema-content-wrap">' +
          '<div class="scb-cinema-inner">' +
            '<div class="scb-cinema-kicker scb-hero-stagger">Study with Czech Bridge &middot; Brno, Czech Republic</div>' +
            '<h1 class="scb-cinema-title scb-hero-stagger">' + esc(hero.headline || 'Your Future. Your Freedom. Your Europe.') + '</h1>' +
            '<p class="scb-cinema-subtitle scb-hero-stagger">' + esc(hero.subtitle || 'Discover world-class education, international opportunities and a new way of life. Your European journey starts here.') + '</p>' +
            '<div class="scb-rotator-box scb-hero-stagger">' +
              '<span class="scb-rotator-prefix">' + esc(hero.rotatingPrefix || 'Discover a world of') + '</span>' +
              '<span class="scb-rotator-stage"><span class="scb-rotator-word" id="scb-rotator-word" data-speed="' + esc(hero.keywordSpeedMs || 2600) + '">' + esc(firstWord) + '</span></span>' +
            '</div>' +
            '<div class="scb-cinema-ctas scb-hero-stagger">' +
              '<a href="' + esc(hero.primaryCtaHref || '/#destinations') + '" class="scb-btn scb-btn-primary scb-btn-lg scb-magnetic-cta">' + esc(hero.primaryCtaLabel || 'Explore Study Destinations') + '</a>' +
              '<a href="' + esc(hero.secondaryCtaHref || '/services') + '" class="scb-btn scb-btn-glass scb-btn-lg">' + esc(hero.secondaryCtaLabel || 'Discover Our Services') + '</a>' +
            '</div>' +
            '<div class="scb-cinema-trust scb-hero-stagger">' +
              trustItems.map(function (t) {
                return '<span>' + renderCheckSvg() + '<span>' + esc(t) + '</span></span>';
              }).join('') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="scb-cinema-scroll-row">' +
          '<a href="#lifestyle" class="scb-scroll-cue" aria-label="Scroll to discover European student life">' +
            '<span>Scroll to Explore</span>' +
            '<span class="scb-scroll-line"></span>' +
          '</a>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHomeLifestyleSection(lifestyle) {
    var chapters = Array.isArray(lifestyle.chapters) ? lifestyle.chapters : [];
    var chaptersHtml = chapters.map(function (ch, idx) {
      var num = (idx + 1 < 10 ? '0' : '') + (idx + 1);
      var reversed = idx % 2 === 1 ? ' is-reversed' : '';
      var mediaHtml = ch.videoUrl
        ? '<video autoplay muted loop playsinline poster="' + esc(ch.imageUrl || '/assets/images/campus-library.jpg') + '"><source src="' + esc(ch.videoUrl) + '"></video>'
        : '<img src="' + esc(ch.imageUrl || '/assets/images/campus-library.jpg') + '" alt="' + esc(ch.keyword) + '" loading="lazy" referrerPolicy="no-referrer">';

      return (
        '<article class="scb-chapter-card scb-reveal-chapter' + reversed + '" id="chapter-' + esc(ch.id || num) + '">' +
          '<div class="scb-chapter-media">' + mediaHtml + '</div>' +
          '<div class="scb-chapter-content">' +
            '<div class="scb-chapter-meta"><span class="scb-chapter-index">' + num + ' / 0' + chapters.length + '</span><span>' + esc(ch.keyword) + '</span></div>' +
            '<h3>' + esc(ch.headline) + '</h3>' +
            '<p class="scb-chapter-body">' + esc(ch.body) + '</p>' +
            '<a href="' + esc(ch.ctaHref || '/services') + '" class="scb-btn scb-btn-navy scb-btn-sm scb-chapter-cta">' + esc(ch.ctaLabel || 'Explore Services') + ' &rarr;</a>' +
            (ch.note ? '<p class="scb-chapter-note">' + esc(ch.note) + '</p>' : '') +
          '</div>' +
        '</article>'
      );
    }).join('');

    return (
      '<section class="scb-section scb-section-ivory" id="lifestyle">' +
        '<div class="scb-container">' +
          '<div class="scb-section-head">' +
            '<div>' +
              '<div class="scb-eyebrow">European Student Life</div>' +
              '<h2>' + esc(lifestyle.title || "Europe Is More Than a Destination. It's a Way of Life.") + '</h2>' +
              '<p>' + esc(lifestyle.subtitle || '') + '</p>' +
            '</div>' +
            '<a href="/services" class="scb-btn scb-btn-outline scb-btn-sm">Browse All Services</a>' +
          '</div>' +
          '<div class="scb-chapters-stack">' + chaptersHtml + '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHomeOpportunitySection(wall) {
    var cards = Array.isArray(wall.cards) ? wall.cards : [];
    var cardsHtml = cards.map(function (card, idx) {
      var sizeClass = card.size === 'wide' ? ' size-wide' : card.size === 'tall' ? ' size-tall' : '';
      var toneClass = ' tone-' + (card.tone || 'navy');
      var hasPhoto = Boolean(card.imageUrl);
      var mediaLayer = hasPhoto
        ? '<div class="scb-bento-bg"><img src="' + esc(card.imageUrl) + '" alt="' + esc(card.title) + '" loading="lazy" referrerPolicy="no-referrer"></div><div class="scb-bento-scrim"></div>'
        : '<div class="scb-bento-svg" aria-hidden="true">' + getCardMotifSvg(idx) + '</div>';

      return (
        '<a href="' + esc(card.ctaHref || '/services') + '" class="scb-bento-card scb-bento-item' + sizeClass + toneClass + (hasPhoto ? ' has-photo' : '') + '">' +
          mediaLayer +
          '<div class="scb-bento-content">' +
            '<div class="scb-bento-kicker">' + esc(card.keyword) + '</div>' +
            '<h3>' + esc(card.title) + '</h3>' +
            '<p>' + esc(card.description) + '</p>' +
            '<span class="scb-bento-link">' + esc(card.ctaLabel || 'Explore') + ' &rarr;</span>' +
          '</div>' +
        '</a>'
      );
    }).join('');

    return (
      '<section class="scb-section" id="opportunity-wall">' +
        '<div class="scb-container">' +
          '<div class="scb-section-head">' +
            '<div>' +
              '<div class="scb-eyebrow">Twelve Perspectives on Europe</div>' +
              '<h2>' + esc(wall.title || 'Imagine Your Life in Europe.') + '</h2>' +
              '<p>' + esc(wall.subtitle || '') + '</p>' +
            '</div>' +
            '<a href="/#destinations" class="scb-btn scb-btn-outline scb-btn-sm">Compare Countries</a>' +
          '</div>' +
          '<div class="scb-bento-grid">' + cardsHtml + '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHomeDestinationsSection(destCfg) {
    var st = STATE.settings;
    var featuredSlugs = Array.isArray(st.featuredCountrySlugs) && st.featuredCountrySlugs.length
      ? st.featuredCountrySlugs
      : STATE.countries.map(function (c) { return c.slug; });
    var visibleCountries = STATE.countries.filter(function (c) {
      return c.active && featuredSlugs.indexOf(c.slug) !== -1;
    });
    if (!visibleCountries.length) visibleCountries = STATE.countries;

    var destinationsHtml = visibleCountries.map(function (c, idx) {
      var cProducts = STATE.products.filter(function (p) {
        return p.countrySlugs.length === 0 || p.countrySlugs.indexOf(c.slug) !== -1;
      });
      var minPrice = cProducts.reduce(function (min, p) {
        var ep = getEffectivePrice(p, c.slug);
        return ep < min ? ep : min;
      }, 115);

      var catsSet = {};
      cProducts.forEach(function (p) {
        if (p.categoryName) catsSet[p.categoryName] = true;
      });
      var catSummary = Object.keys(catsSet).slice(0, 3).join(' · ');
      var gridSpanClass = visibleCountries.length === 5 && idx < 2 ? ' is-hero-country' : '';

      return (
        '<article class="scb-country-card ' + (c.slug === 'czech-republic' ? 'featured' : '') + gridSpanClass + '">' +
          '<div class="scb-country-thumb">' +
            '<img src="' + esc(c.bannerUrl || '/assets/images/campus-library.jpg') + '" alt="Study in ' + esc(c.name) + '" loading="lazy" referrerPolicy="no-referrer">' +
          '</div>' +
          '<div class="scb-country-body">' +
            '<div class="scb-country-meta">' + (c.slug === 'czech-republic' ? 'Primary Destination · Brno HQ' : cProducts.length + ' Services Available') + '</div>' +
            '<h3 class="scb-country-title"><span>' + esc(c.flag) + '</span><span>' + esc(c.name) + '</span></h3>' +
            '<p class="scb-country-desc">' + esc(c.shortIntro) + '</p>' +
            (catSummary ? '<div class="scb-country-categories">' + esc(catSummary) + '</div>' : '') +
            '<div class="scb-country-foot">' +
              '<span class="scb-price-from">From <strong class="scb-mono">' + fmtPrice(minPrice) + '</strong></span>' +
              '<a href="/study/' + esc(c.slug) + '" class="scb-btn scb-btn-navy scb-btn-sm">Browse Services &rarr;</a>' +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }).join('');

    return (
      '<section class="scb-section scb-section-ivory" id="destinations">' +
        '<div class="scb-container">' +
          '<div class="scb-section-head">' +
            '<div>' +
              '<div class="scb-eyebrow">European Study Destinations</div>' +
              '<h2>' + esc(destCfg.title || 'Five Countries. One European Dream.') + '</h2>' +
              '<p>' + esc(destCfg.subtitle || '') + '</p>' +
            '</div>' +
            '<a href="/services" class="scb-btn scb-btn-outline scb-btn-sm">View All ' + STATE.products.length + ' Services</a>' +
          '</div>' +
          '<div class="scb-country-grid">' + destinationsHtml + '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHomeStorytellingSection(story) {
    var statements = Array.isArray(story.statements) ? story.statements : [];
    var bgUrl = story.backgroundImageUrl || '/src/assets/images/hero_europe_students_prague_1796773394549.jpg';
    return (
      '<section class="scb-story-section" id="storytelling">' +
        '<div class="scb-story-bg"><img src="' + esc(bgUrl) + '" alt="Students walking in Europe" loading="lazy" referrerPolicy="no-referrer"></div>' +
        '<div class="scb-story-scrim"></div>' +
        '<div class="scb-container">' +
          '<div class="scb-story-inner">' +
            '<div class="scb-cinema-kicker" style="margin-bottom:16px;">A Future Built Across Borders</div>' +
            '<div class="scb-story-lines">' +
              statements.map(function (line) {
                return '<p class="scb-story-line">' + esc(line) + '</p>';
              }).join('') +
            '</div>' +
            '<div class="scb-story-finale">' +
              '<h2>' + esc(story.finalHeadline || 'Your European Journey Starts With One Decision.') + '</h2>' +
              '<a href="' + esc(story.ctaHref || '/#destinations') + '" class="scb-btn scb-btn-primary scb-btn-lg scb-magnetic-cta">' + esc(story.ctaLabel || 'Choose Your Destination') + '</a>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHomeServicesSection(svcCfg) {
    var st = STATE.settings;
    var packages = STATE.products.filter(function (p) {
      return p.categoryId === 'cat_complete-service-packages';
    });
    var popularIds = st.featuredProductIds || [];
    var popularProducts = STATE.products.filter(function (p) {
      return popularIds.indexOf(p.id) !== -1 || p.featured;
    });
    if (popularProducts.length === 0) popularProducts = STATE.products.slice(0, 6);

    var filteredGridProducts =
      STATE.searchQuery || STATE.filterCategory !== 'all' || STATE.filterCountry !== 'all'
        ? getFilteredProducts()
        : popularProducts.slice(0, 6);

    return (
      '<section class="scb-section" id="popular-services">' +
        '<div class="scb-container">' +
          '<div class="scb-section-head">' +
            '<div>' +
              '<div class="scb-eyebrow">Online Education Marketplace</div>' +
              '<h2>' + esc(svcCfg.title || 'Your Dream. Our Expertise.') + '</h2>' +
              '<p>' + esc(svcCfg.subtitle || 'Choose exactly the support you need. Transparent pricing, professional assistance and secure online payments.') + '</p>' +
            '</div>' +
            '<a href="' + esc(svcCfg.ctaHref || '/services') + '" class="scb-btn scb-btn-navy scb-btn-sm">' + esc(svcCfg.ctaLabel || 'Explore All Services') + '</a>' +
          '</div>' +
          renderFilterBar(true) +
          '<div class="scb-product-grid" id="scb-product-grid">' +
            (filteredGridProducts.length
              ? filteredGridProducts.map(function (p) { return renderProductCard(p, STATE.filterCountry); }).join('')
              : '<div style="grid-column:1/-1;padding:32px;text-align:center;color:var(--scb-muted);border:1px dashed var(--scb-line-strong);border-radius:12px;">No services match your current search or filters.</div>') +
          '</div>' +
        '</div>' +
      '</section>' +
      '<section class="scb-section scb-section-ivory" id="packages-preview">' +
        '<div class="scb-container">' +
          '<div class="scb-section-head">' +
            '<div>' +
              '<div class="scb-eyebrow">End-to-End Bundles</div>' +
              '<h2>Recommended Service Packages</h2>' +
              '<p>Coordinated admissions, nostrification, visa documentation, and arrival support bundled for clarity.</p>' +
            '</div>' +
            '<a href="/packages" class="scb-btn scb-btn-outline scb-btn-sm">Compare All Packages</a>' +
          '</div>' +
          '<div class="scb-package-grid">' +
            packages
              .map(function (pkg, idx) {
                var pkgServicesUrl = '/services?service=' + encodeURIComponent(pkg.slug) + '&country=czech-republic';
                return (
                  '<div class="scb-package-card ' + (idx === 2 ? 'highlighted' : '') + '">' +
                    '<div class="scb-meta-line">' + esc(pkg.badgeLabel || 'Service Bundle') + '</div>' +
                    '<h3 style="font-size:1.22rem;margin-bottom:8px;">' + esc(pkg.name) + '</h3>' +
                    '<div style="margin-bottom:10px;">' + renderPriceHtml(pkg, 'czech-republic') + '</div>' +
                    '<p style="font-size:0.9rem;color:var(--scb-muted);margin:0 0 14px;">' + esc(pkg.shortDesc) + '</p>' +
                    '<ul class="scb-deliverables-mini" style="margin-bottom:18px;">' +
                      (pkg.deliverables || []).map(function (d) { return '<li>' + renderCheckSvg() + '<span>' + esc(d) + '</span></li>'; }).join('') +
                    '</ul>' +
                    '<div class="scb-card-actions">' +
                      '<button type="button" class="scb-btn scb-btn-outline scb-btn-sm scb-quick-view-btn" data-slug="' + esc(pkg.slug) + '">Details</button>' +
                      '<a href="' + pkgServicesUrl + '" class="scb-btn scb-btn-primary scb-btn-sm">Select &amp; Buy &rarr;</a>' +
                    '</div>' +
                  '</div>'
                );
              })
              .join('') +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHomeHowItWorksSection(hiw) {
    var steps = Array.isArray(hiw.steps) && hiw.steps.length ? hiw.steps : [
      { number: '01', title: 'Choose Your Country', description: 'Compare destinations and programme-dependent requirements.' },
      { number: '02', title: 'Select Your Service', description: 'Inspect deliverables, documents needed, and transparent EUR pricing.' },
      { number: '03', title: 'Pay Securely', description: 'Checkout online as a guest through encrypted Stripe Checkout.' },
      { number: '04', title: 'Start Your European Journey', description: 'Upload onboarding scans and work directly with our Brno team.' },
    ];
    return (
      '<section class="scb-section" id="how-it-works">' +
        '<div class="scb-container">' +
          '<div class="scb-section-head">' +
            '<div>' +
              '<div class="scb-eyebrow">Guest Checkout Workflow</div>' +
              '<h2>' + esc(hiw.title || 'How It Works') + '</h2>' +
              '<p>' + esc(hiw.subtitle || '') + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="scb-steps-wrap">' +
            '<div class="scb-steps-connector" aria-hidden="true"><div class="scb-steps-connector-fill" id="scb-steps-line"></div></div>' +
            '<div class="scb-steps-grid">' +
              steps.map(function (step) {
                return (
                  '<div class="scb-step-card scb-step-reveal">' +
                    '<div class="scb-step-num">' + esc(step.number) + '</div>' +
                    '<h3 style="font-size:1.08rem;margin-bottom:8px;">' + esc(step.title) + '</h3>' +
                    '<p style="font-size:0.88rem;color:var(--scb-muted);margin:0;">' + esc(step.description) + '</p>' +
                  '</div>'
                );
              }).join('') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHomeFaqSection() {
    var faqs = [
      {
        q: 'Do I need to book a consultation or create an account before buying?',
        a: 'No. Guest checkout is enabled for all services. Select your destination country, review requirements and deliverables, and proceed directly to Stripe Checkout.',
      },
      {
        q: 'What does the service fee include, and what third-party fees are separate?',
        a: 'Service prices in EUR cover professional guidance, review, and administrative support by HJ Global Solutions s.r.o. University application fees, tuition, nostrification authority fees, translations, apostilles, and embassy visa fees are paid separately to official institutions.',
      },
      {
        q: 'Do your services guarantee university admission or visa approval?',
        a: 'No. Admission and visa decisions are issued independently by universities and government authorities. We provide accurate preparation, auditing, and structured coordination without false guarantees.',
      },
      {
        q: 'Can students travel across Europe or work part-time while studying?',
        a: 'Short-term Schengen travel and part-time student work rights depend on your destination country laws, residence permit status, and university enrolment mode.',
      },
      {
        q: 'How are online payments processed?',
        a: 'All card payments are processed directly by Stripe using encrypted Stripe-hosted Checkout pages. We never store your payment card details.',
      },
    ];

    return (
      '<section class="scb-section scb-section-ivory" id="faq">' +
        '<div class="scb-container">' +
          '<div class="scb-section-head"><div><div class="scb-eyebrow">Transparency &amp; Clarity</div><h2>Frequently Asked Questions</h2><p>Clear answers on pricing, scope, Stripe checkout, EU rules, and university policies.</p></div></div>' +
          '<div class="scb-faq-list">' +
            faqs
              .map(function (f, i) {
                return (
                  '<div class="scb-faq-item ' + (i === 0 ? 'open' : '') + '">' +
                    '<button type="button" class="scb-faq-btn" aria-expanded="' + (i === 0 ? 'true' : 'false') + '">' + esc(f.q) + '<span>+</span></button>' +
                    '<div class="scb-faq-body">' + esc(f.a) + '</div>' +
                  '</div>'
                );
              })
              .join('') +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHomeClosingSection(closing) {
    var bgImg = closing.backgroundImageUrl || '/src/assets/images/closing_europe_sunset_skyline_1796773396290.jpg';
    return (
      '<section class="scb-closing-cta" id="closing-cta">' +
        '<div class="scb-closing-bg"><img src="' + esc(bgImg) + '" alt="European riverfront skyline at sunset" loading="lazy" referrerPolicy="no-referrer"></div>' +
        '<div class="scb-closing-scrim"></div>' +
        '<div class="scb-container">' +
          '<div class="scb-closing-inner">' +
            '<div class="scb-cinema-kicker" style="margin-bottom:14px;">Study with Czech Bridge &middot; HJ Global Solutions s.r.o.</div>' +
            '<h2>' + esc(closing.headline || 'Europe Is Waiting. Your Future Starts Now.') + '</h2>' +
            '<p>' + esc(closing.subtitle || 'Take the first step towards your international education journey. Choose your destination, select your service and get started today.') + '</p>' +
            '<div class="scb-closing-actions" style="display:flex;flex-wrap:wrap;gap:14px;margin-bottom:26px;">' +
              '<a href="' + esc(closing.primaryCtaHref || '/#destinations') + '" class="scb-btn scb-btn-primary scb-btn-lg scb-magnetic-cta">' + esc(closing.primaryCtaLabel || 'Start My European Journey') + '</a>' +
              '<a href="' + esc(closing.secondaryCtaHref || '/services') + '" class="scb-btn scb-btn-glass scb-btn-lg">' + esc(closing.secondaryCtaLabel || 'Explore All Services') + '</a>' +
            '</div>' +
            '<div class="scb-cinema-trust">' +
              '<span>' + renderCheckSvg() + 'Brno-registered European operator</span>' +
              '<span>' + renderCheckSvg() + 'Stripe encrypted checkout</span>' +
              '<span>' + renderCheckSvg() + 'Guest checkout available</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHomePage() {
    var lp = getLandingConfig();
    var defaultOrder = [
      'hero',
      'lifestyle',
      'opportunity-wall',
      'destinations',
      'storytelling',
      'services',
      'how-it-works',
      'faq',
      'closing-cta',
    ];
    var order = Array.isArray(lp.sectionsOrder) && lp.sectionsOrder.length ? lp.sectionsOrder : defaultOrder;
    var vis = lp.sectionVisibility || {};

    return order
      .map(function (key) {
        if (vis[key] === false) return '';
        switch (key) {
          case 'hero':
            return renderHomeHeroSection(lp.hero || {});
          case 'lifestyle':
            return renderHomeLifestyleSection(lp.lifestyle || {});
          case 'opportunity-wall':
            return renderHomeOpportunitySection(lp.opportunityWall || {});
          case 'destinations':
            return renderHomeDestinationsSection(lp.destinationsSection || {});
          case 'storytelling':
            return renderHomeStorytellingSection(lp.storytelling || {});
          case 'services':
            return renderHomeServicesSection(lp.servicesSection || {});
          case 'how-it-works':
            return renderHomeHowItWorksSection(lp.howItWorks || {});
          case 'faq':
            return renderHomeFaqSection();
          case 'closing-cta':
            return renderHomeClosingSection(lp.closingCta || {});
          default:
            return '';
        }
      })
      .join('');
  }

  function renderCountryPage() {
    var c = getCountryBySlug(STATE.activeCountrySlug);
    if (!c) {
      return (
        '<section class="scb-section"><div class="scb-container">' +
          '<h1>Destination Not Found</h1><p style="color:var(--scb-muted);">This study destination is unavailable.</p>' +
          '<a href="/" class="scb-btn scb-btn-navy">Back to Home</a>' +
        '</div></section>'
      );
    }

    var countryProducts = getFilteredProducts(c.slug);
    var allCountryProducts = STATE.products.filter(function (p) {
      return p.countrySlugs.length === 0 || p.countrySlugs.indexOf(c.slug) !== -1;
    });
    var minPrice = allCountryProducts.reduce(function (m, p) {
      var ep = getEffectivePrice(p, c.slug);
      return ep < m ? ep : m;
    }, 115);

    return (
      '<section class="scb-country-hero">' +
        '<div class="scb-container scb-country-hero-grid">' +
          '<div>' +
            '<div class="scb-eyebrow">' + esc(c.flag) + ' Study Destination Marketplace</div>' +
            '<h1 style="font-size:clamp(1.9rem,3.4vw,2.7rem);margin-bottom:12px;">Study in ' + esc(c.name) + '</h1>' +
            '<p style="color:var(--scb-muted);font-size:1.02rem;margin:0 0 18px;">' + esc(c.shortIntro) + '</p>' +
            '<div style="display:flex;flex-wrap:wrap;gap:18px;font-size:0.9rem;font-weight:700;color:var(--scb-navy);margin-bottom:18px;">' +
              '<span>Starting at <span class="scb-mono">' + fmtPrice(minPrice) + '</span></span>' +
              '<span>' + allCountryProducts.length + ' Active Services</span>' +
              '<span>Guest Checkout via Stripe</span>' +
            '</div>' +
            '<a href="#country-catalog" class="scb-btn scb-btn-primary">Browse ' + esc(c.name) + ' Services</a>' +
          '</div>' +
          '<div class="scb-country-hero-img">' +
            '<img src="' + esc(c.bannerUrl || '/assets/images/campus-library.jpg') + '" alt="Study in ' + esc(c.name) + '" referrerPolicy="no-referrer">' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="scb-section" id="country-catalog">' +
        '<div class="scb-container">' +
          '<div class="scb-section-head"><div><h2>Available Services for ' + esc(c.name) + '</h2><p>Select any individual support service or complete bundle for ' + esc(c.name) + '.</p></div></div>' +
          renderFilterBar(false) +
          '<div class="scb-product-grid" id="scb-product-grid">' +
            countryProducts.map(function (p) { return renderProductCard(p, c.slug); }).join('') +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="scb-section scb-section-alt">' +
        '<div class="scb-container scb-country-details-grid">' +
          '<div>' +
            '<h2 style="margin-bottom:12px;">Admission Requirements &amp; Timelines</h2>' +
            '<p style="font-size:0.88rem;color:var(--scb-warn-ink);background:var(--scb-warn-bg);border:1px solid #FDE68A;padding:10px 14px;border-radius:8px;margin-bottom:14px;"><strong>Programme-Dependent Notice:</strong> ' + esc(c.programmeDependentNote) + '</p>' +
            '<ul style="padding-left:20px;color:var(--scb-muted);display:flex;flex-direction:column;gap:8px;">' +
              (c.requirements || []).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') +
            '</ul>' +
            '<p style="margin-top:14px;font-size:0.92rem;color:var(--scb-navy);"><strong>Typical Intakes &amp; Deadlines:</strong> ' + esc(c.deadlines) + '</p>' +
          '</div>' +
          '<div>' +
            '<h3 style="margin-bottom:12px;">Key Universities in ' + esc(c.name) + '</h3>' +
            '<div style="display:flex;flex-direction:column;gap:10px;">' +
              (c.universities || []).map(function (u) {
                return '<div style="background:#fff;border:1px solid var(--scb-line);border-radius:10px;padding:12px 14px;">' +
                  '<div style="font-weight:700;color:var(--scb-navy);">' + esc(u.name) + '</div>' +
                  '<div style="font-size:0.82rem;color:var(--scb-subtle);">' + esc(u.city) + ' &middot; ' + esc(u.type) + '</div>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>' +

      (c.faqs && c.faqs.length
        ? '<section class="scb-section"><div class="scb-container"><h2 style="margin-bottom:18px;">' + esc(c.name) + ' FAQs</h2><div class="scb-faq-list">' +
            c.faqs.map(function (f) {
              return '<div class="scb-faq-item open"><button type="button" class="scb-faq-btn">' + esc(f.question) + '<span>+</span></button><div class="scb-faq-body">' + esc(f.answer) + '</div></div>';
            }).join('') +
          '</div></div></section>'
        : '')
    );
  }

  function renderAllServicesPage(packagesOnly) {
    var list = getFilteredProducts().filter(function (p) {
      return packagesOnly ? p.categoryId === 'cat_complete-service-packages' : true;
    });
    return (
      '<section class="scb-section">' +
        '<div class="scb-container">' +
          '<div class="scb-section-head">' +
            '<div>' +
              '<div class="scb-eyebrow">' + (packagesOnly ? 'Bundled Solutions' : 'Complete Service Catalog') + '</div>' +
              '<h1>' + (packagesOnly ? 'European Service Packages' : 'All Study Abroad & Admission Services') + '</h1>' +
              '<p>Transparent EUR service pricing, itemized deliverables, and Stripe Checkout when configured.</p>' +
            '</div>' +
          '</div>' +
          renderFilterBar(!packagesOnly) +
          '<div class="scb-product-grid" id="scb-product-grid">' +
            (list.length
              ? list.map(function (p) { return renderProductCard(p, STATE.filterCountry); }).join('')
              : '<div style="grid-column:1/-1;padding:36px;text-align:center;color:var(--scb-muted);border:1px dashed var(--scb-line-strong);border-radius:12px;">No matching services found.</div>') +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderProductTabsContent(product, tab) {
    if (tab === 'overview') {
      return '<p style="margin-top:0;">' + esc(product.fullDesc || product.shortDesc) + '</p>' +
        '<div style="font-size:0.88rem;color:var(--scb-muted);"><strong>Available Destinations:</strong> ' +
        (product.countrySlugs || []).map(function (slug) {
          var c = getCountryBySlug(slug);
          return c ? c.flag + ' ' + c.name : slug;
        }).join(' &middot; ') + '</div>';
    }
    if (tab === 'included') {
      return '<ul style="padding-left:20px;margin:0;display:flex;flex-direction:column;gap:8px;">' +
        (product.deliverables || []).map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') +
        '</ul>';
    }
    if (tab === 'requirements') {
      return '<ul style="padding-left:20px;margin:0;display:flex;flex-direction:column;gap:8px;">' +
        (product.requirements || []).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') +
        '</ul>';
    }
    if (tab === 'process') {
      return '<ol style="padding-left:20px;margin:0;display:flex;flex-direction:column;gap:8px;">' +
        (product.processSteps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
        '</ol>';
    }
    if (tab === 'time') {
      return '<p style="margin:0;"><strong>Estimated Processing Timeline:</strong><br>' + esc(product.processingTime || 'Subject to authority & university schedule.') + '</p>';
    }
    if (tab === 'important') {
      return '<div class="scb-alert warn" style="margin-bottom:10px;"><strong>Important Fee &amp; Outcome Disclaimer</strong><br>' + esc(product.exclusions) + '</div>' +
        '<p style="margin:0;font-size:0.9rem;color:var(--scb-muted);">Study with Czech Bridge does not guarantee university admission, visa issuance, or embassy appointment slots.</p>';
    }
    if (tab === 'refund') {
      return '<p style="margin:0;">' + esc(product.refundPolicy) + ' <a href="/legal/refund" style="color:var(--scb-emerald);font-weight:700;text-decoration:underline;">Read full Refund Policy</a>.</p>';
    }
    return '';
  }

  function renderServiceDetailPage() {
    var p = STATE.products.find(function (item) {
      return item.slug === STATE.activeProductSlug;
    });
    if (!p) {
      return '<section class="scb-section"><div class="scb-container"><h1>Service Not Found</h1><a href="/services" class="scb-btn scb-btn-navy">Browse All Services</a></div></section>';
    }
    document.body.classList.add('has-mobile-buy-bar');
    var defaultCountry = p.countrySlugs[0] || 'czech-republic';
    var purchasable = isPurchasableForCountry(p, defaultCountry);

    var tabs = [
      ['overview', 'Overview'],
      ['included', "What's Included"],
      ['requirements', 'Requirements'],
      ['process', 'Process'],
      ['time', 'Processing Time'],
      ['important', 'Important Info'],
      ['refund', 'Refund Policy'],
    ];

    return (
      '<section class="scb-section">' +
        '<div class="scb-container">' +
          '<div style="font-size:0.84rem;color:var(--scb-subtle);margin-bottom:14px;"><a href="/">Home</a> / <a href="/services">Services</a> / <span>' + esc(p.name) + '</span></div>' +
          '<div class="scb-detail-layout">' +
            '<div>' +
              '<div class="scb-eyebrow">' + esc(p.categoryName || 'Student Service') + '</div>' +
              '<h1 style="font-size:clamp(1.8rem,3vw,2.4rem);margin-bottom:12px;">' + esc(p.name) + '</h1>' +
              '<p style="font-size:1.05rem;color:var(--scb-muted);margin:0 0 22px;">' + esc(p.shortDesc) + '</p>' +
              '<div style="border-radius:14px;overflow:hidden;border:1px solid var(--scb-line);aspect-ratio:16/9;margin-bottom:24px;">' +
                '<img src="' + esc(p.imageUrl || '/assets/images/campus-library.jpg') + '" alt="' + esc(p.name) + '" style="width:100%;height:100%;object-fit:cover;" referrerPolicy="no-referrer">' +
              '</div>' +
              '<div style="border:1px solid var(--scb-line);border-radius:12px;overflow:hidden;background:#fff;">' +
                '<div class="scb-tabs" id="scb-page-tabs">' +
                  tabs.map(function (t, i) {
                    return '<button type="button" class="scb-tab-btn ' + (i === 0 ? 'active' : '') + '" data-tab="' + t[0] + '">' + esc(t[1]) + '</button>';
                  }).join('') +
                '</div>' +
                '<div class="scb-modal-body" id="scb-page-tab-content">' + renderProductTabsContent(p, 'overview') + '</div>' +
              '</div>' +
            '</div>' +
            '<aside class="scb-purchase-box">' +
              '<div class="scb-meta-line">Professional Service Fee</div>' +
              '<div id="scb-detail-price" style="margin-bottom:8px;">' + renderPriceHtml(p, defaultCountry) + '</div>' +
              '<div style="font-size:0.86rem;color:var(--scb-muted);margin-bottom:16px;">' + esc(p.processingTime) + '</div>' +
              '<div class="scb-form-group">' +
                '<label for="scb-detail-country">Target Study Destination</label>' +
                '<select id="scb-detail-country">' +
                  STATE.countries
                    .filter(function (c) { return p.countrySlugs.length === 0 || p.countrySlugs.indexOf(c.slug) !== -1; })
                    .map(function (c) { return '<option value="' + esc(c.slug) + '">' + esc(c.flag + ' ' + c.name) + '</option>'; })
                    .join('') +
                '</select>' +
              '</div>' +
              '<button type="button" class="scb-btn scb-btn-primary scb-buy-btn" id="scb-detail-buy-btn" style="width:100%;margin-bottom:10px;" data-slug="' + esc(p.slug) + '" data-country="' + esc(defaultCountry) + '">' +
                (purchasable ? 'Buy Now — ' + fmtPrice(getEffectivePrice(p, defaultCountry)) : 'Buy / Payment Link — ' + fmtPrice(getEffectivePrice(p, defaultCountry))) +
              '</button>' +
              '<div style="font-size:0.78rem;color:var(--scb-subtle);text-align:center;">Payments are securely processed by Stripe.</div>' +
              '<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--scb-line);font-size:0.8rem;color:var(--scb-muted);">' +
                'Direct checkout enabled. Third-party university, translation, and embassy fees are separate.' +
              '</div>' +
            '</aside>' +
          '</div>' +
        '</div>' +
      '</section>' +
      '<div class="scb-sticky-mobile-buy">' +
        '<div><div style="font-size:0.75rem;color:var(--scb-subtle);">' + esc(p.name) + '</div><strong id="scb-sticky-detail-price" class="scb-mono">' + fmtPrice(getEffectivePrice(p, defaultCountry)) + '</strong></div>' +
        '<button type="button" class="scb-btn scb-btn-primary scb-btn-sm scb-buy-btn" id="scb-sticky-buy-btn" data-slug="' + esc(p.slug) + '" data-country="' + esc(defaultCountry) + '">Buy Now</button>' +
      '</div>'
    );
  }

  function renderHowItWorksPage() {
    return (
      '<section class="scb-section">' +
        '<div class="scb-container" style="max-width:920px;">' +
          '<div class="scb-eyebrow">Simple Online Marketplace</div>' +
          '<h1 style="margin-bottom:14px;">How Purchasing Works</h1>' +
          '<p style="color:var(--scb-muted);font-size:1.05rem;margin-bottom:28px;">Study with Czech Bridge is built as a direct online service marketplace operated by HJ Global Solutions s.r.o. You do not need to wait for sales calls before purchasing support.</p>' +
          '<div style="display:flex;flex-direction:column;gap:16px;">' +
            '<div class="scb-step-card"><div class="scb-step-num">01</div><h3>Browse Country-Specific Services</h3><p style="color:var(--scb-muted);margin:6px 0 0;">Pick Czech Republic, Poland, Hungary, Lithuania, or Latvia to see transparent EUR pricing and programme-dependent requirements.</p></div>' +
            '<div class="scb-step-card"><div class="scb-step-num">02</div><h3>Inspect Scope &amp; Requirements</h3><p style="color:var(--scb-muted);margin:6px 0 0;">Every service details exactly what our Brno specialists deliver, what documents you must provide, and what third-party university/embassy fees are excluded.</p></div>' +
            '<div class="scb-step-card"><div class="scb-step-num">03</div><h3>Pay Online via Stripe Checkout</h3><p style="color:var(--scb-muted);margin:6px 0 0;">Pay safely as a guest on Stripe’s encrypted checkout page—no mandatory account creation required beforehand.</p></div>' +
            '<div class="scb-step-card"><div class="scb-step-num">04</div><h3>Submit Documents &amp; Track Progress</h3><p style="color:var(--scb-muted);margin:6px 0 0;">Once Stripe confirms payment via webhook, receive your Order Reference and upload your scans directly on your Order Status &amp; Onboarding portal.</p></div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderSupportPage() {
    var st = STATE.settings;
    return (
      '<section class="scb-section">' +
        '<div class="scb-container scb-support-grid">' +
          '<div>' +
            '<div class="scb-eyebrow">Student Support Desk</div>' +
            '<h1 style="margin-bottom:12px;">Contact &amp; Support</h1>' +
            '<p style="color:var(--scb-muted);margin-bottom:20px;">Questions about an existing order, document onboarding, or choosing the right service? Send us a direct inquiry below.</p>' +
            '<div style="background:var(--scb-bg-alt);border:1px solid var(--scb-line);border-radius:12px;padding:18px;font-size:0.9rem;color:var(--scb-muted);">' +
              '<p style="margin:0 0 8px;"><strong>Legal Operator:</strong> ' + esc(st.legalOperator) + '</p>' +
              '<p style="margin:0 0 8px;"><strong>Address:</strong> ' + esc(st.registeredAddress || 'Křenová, 602 00 Brno-střed') + '</p>' +
              '<p style="margin:0 0 8px;"><strong>Support Email:</strong> ' + esc(st.supportEmail) + '</p>' +
              '<p style="margin:0;"><strong>Phone / WhatsApp:</strong> <a href="tel:' + esc(String(st.whatsapp || '+420 608147604').replace(/[^\d+]/g, '')) + '">' + esc(st.whatsapp || '+420 608147604') + '</a></p>' +
            '</div>' +
          '</div>' +
          '<form id="scb-support-form" style="background:#fff;border:1px solid var(--scb-line);border-radius:14px;padding:22px;">' +
            '<div id="scb-support-msg"></div>' +
            '<div class="scb-form-group"><label for="sup-name">Full Name *</label><input type="text" id="sup-name" required></div>' +
            '<div class="scb-form-group"><label for="sup-email">Email Address *</label><input type="email" id="sup-email" required></div>' +
            '<div class="scb-form-group"><label for="sup-ref">Order Reference (Optional)</label><input type="text" id="sup-ref" placeholder="e.g. SCB-2026-A1B2C3"></div>' +
            '<div class="scb-form-group"><label for="sup-msg">Message *</label><textarea id="sup-msg" rows="4" required></textarea></div>' +
            '<button type="submit" class="scb-btn scb-btn-primary" style="width:100%;">Send Support Message</button>' +
          '</form>' +
        '</div>' +
      '</section>'
    );
  }

  function renderOrderPages() {
    var params = new URLSearchParams(window.location.search);
    var ref = params.get('ref') || '';
    var token = params.get('token') || '';

    if (STATE.routeType === 'payment-cancelled') {
      return (
        '<section class="scb-section"><div class="scb-container" style="max-width:640px;">' +
          '<div class="scb-alert warn"><strong>Checkout Cancelled</strong><br>No payment was captured. You can return to our services anytime when ready.</div>' +
          '<div style="display:flex;gap:12px;"><a href="/services" class="scb-btn scb-btn-primary">Return to Services</a><a href="/support" class="scb-btn scb-btn-outline">Contact Support</a></div>' +
        '</div></section>'
      );
    }

    var heading =
      STATE.routeType === 'payment-success'
        ? 'Payment Return &amp; Verification'
        : 'Order Status &amp; Service Onboarding';

    return (
      '<section class="scb-section">' +
        '<div class="scb-container" style="max-width:820px;">' +
          '<div class="scb-eyebrow">Verified Order Portal</div>' +
          '<h1 style="margin-bottom:10px;">' + heading + '</h1>' +
          (STATE.routeType === 'payment-success'
            ? '<p style="color:var(--scb-muted);margin-bottom:20px;">Thank you for completing checkout on Stripe. Orders are marked <strong>Paid</strong> strictly upon verified Stripe webhook confirmation. Look up your order below to confirm status and start document onboarding.</p>'
            : '<p style="color:var(--scb-muted);margin-bottom:20px;">Enter your Order Reference and checkout email address to view your payment verification status and upload onboarding documents.</p>') +
          '<form id="scb-order-lookup-form" class="scb-order-lookup-form">' +
            '<div class="scb-form-group" style="margin:0;"><label for="ord-ref-inp">Order Reference *</label><input type="text" id="ord-ref-inp" required value="' + esc(ref) + '" placeholder="SCB-2026-XXXXXX"></div>' +
            '<div class="scb-form-group" style="margin:0;"><label for="ord-email-inp">Checkout Email ' + (token ? '(Verified by Link)' : '*') + '</label><input type="email" id="ord-email-inp" ' + (token ? '' : 'required') + ' placeholder="you@example.com"></div>' +
            '<button type="submit" class="scb-btn scb-btn-navy scb-order-lookup-btn">Check Order</button>' +
          '</form>' +
          '<div id="scb-order-result"></div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderLegalPage() {
    var slug = STATE.legalSlug || 'terms';
    var policies = STATE.settings.legalPolicies || {};
    var titles = {
      terms: 'Terms and Conditions',
      privacy: 'Privacy Policy (GDPR)',
      refund: 'Refund and Cancellation Policy',
      cookie: 'Cookie Policy',
      'service-delivery': 'Service Delivery Policy',
    };
    var mapKey = {
      terms: 'terms',
      privacy: 'privacy',
      refund: 'refund',
      cookie: 'cookie',
      'service-delivery': 'serviceDelivery',
    };
    var text = policies[mapKey[slug]] || policies.terms || '';

    return (
      '<section class="scb-section">' +
        '<div class="scb-container" style="max-width:820px;">' +
          '<div class="scb-eyebrow">Legal &amp; Consumer Information</div>' +
          '<h1 style="margin-bottom:14px;">' + esc(titles[slug] || 'Legal Policy') + '</h1>' +
          '<p style="font-size:0.86rem;color:var(--scb-subtle);margin-bottom:22px;">Operator: ' + esc(STATE.settings.legalOperator) + ' &middot; ' + esc(STATE.settings.registeredAddress) + '</p>' +
          '<div style="background:#fff;border:1px solid var(--scb-line);border-radius:12px;padding:24px;white-space:pre-line;line-height:1.75;color:var(--scb-ink);">' + esc(text) + '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderModalsHtml() {
    return (
      '<div class="scb-modal-backdrop" id="scb-quick-view-modal">' +
        '<div class="scb-modal-dialog" role="dialog" aria-modal="true">' +
          '<div class="scb-modal-header">' +
            '<div><div class="scb-meta-line" id="qv-category"></div><h2 id="qv-title" style="font-size:1.3rem;"></h2></div>' +
            '<button type="button" class="scb-modal-close" id="qv-close" aria-label="Close details">&times;</button>' +
          '</div>' +
          '<div class="scb-tabs" id="qv-tabs"></div>' +
          '<div class="scb-modal-body" id="qv-body"></div>' +
          '<div class="scb-modal-footer">' +
            '<div><div class="scb-price-eur scb-mono" id="qv-price"></div><div style="font-size:0.75rem;color:var(--scb-subtle);">Payments are securely processed by Stripe.</div></div>' +
            '<div style="display:flex;gap:8px;align-items:center;">' +
              '<a href="#" id="qv-full-link" class="scb-btn scb-btn-outline scb-btn-sm">Full Service Page</a>' +
              '<button type="button" id="qv-buy-btn" class="scb-btn scb-btn-primary">Buy Now</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="scb-modal-backdrop" id="scb-checkout-modal">' +
        '<div class="scb-modal-dialog" style="max-width:540px;" role="dialog" aria-modal="true">' +
          '<div class="scb-modal-header">' +
            '<div><div class="scb-meta-line">Pre-Checkout Order Summary</div><h2 id="co-title" style="font-size:1.25rem;"></h2></div>' +
            '<button type="button" class="scb-modal-close" id="co-close" aria-label="Close checkout">&times;</button>' +
          '</div>' +
          '<form class="scb-modal-body" id="scb-checkout-form">' +
            '<div id="co-summary" style="background:var(--scb-bg-alt);border:1px solid var(--scb-line);border-radius:10px;padding:12px 14px;margin-bottom:14px;font-size:0.9rem;"></div>' +
            '<div id="co-notice"></div>' +
            '<div class="scb-form-group"><label for="co-country">Destination Country *</label><select id="co-country" required></select></div>' +
            '<div class="scb-form-group"><label for="co-name">Full Name (as in passport) *</label><input type="text" id="co-name" required minlength="2" placeholder="Your full name"></div>' +
            '<div class="scb-form-group"><label for="co-email">Email Address *</label><input type="email" id="co-email" required placeholder="you@example.com"></div>' +
            '<div class="scb-form-group"><label for="co-phone">Phone / WhatsApp (Optional)</label><input type="tel" id="co-phone" placeholder="+420 ..."></div>' +
            '<label class="scb-consent-box">' +
              '<input type="checkbox" id="co-eu-consent" required>' +
              '<span>I agree to the <a href="/legal/terms" target="_blank" style="text-decoration:underline;">Terms &amp; Conditions</a> and <a href="/legal/refund" target="_blank" style="text-decoration:underline;">Refund Policy</a>. I request immediate commencement of service delivery and acknowledge that statutory withdrawal rights end once active performance begins.</span>' +
            '</label>' +
            '<button type="submit" class="scb-btn scb-btn-primary" id="co-submit-btn" style="width:100%;">Continue to Secure Payment</button>' +
            '<p style="text-align:center;font-size:0.78rem;color:var(--scb-subtle);margin:10px 0 0;">Payments are securely processed by Stripe. Third-party university, translation, and embassy fees are separate.</p>' +
          '</form>' +
        '</div>' +
      '</div>' +

      '<div class="scb-cookie-banner" id="scb-cookie-banner">' +
        '<div style="font-weight:700;color:var(--scb-navy);margin-bottom:6px;">Cookie &amp; Privacy Preferences</div>' +
        '<p style="font-size:0.84rem;color:var(--scb-muted);margin:0 0 12px;">' + esc(STATE.settings.cookieConsentText || 'We use essential cookies for checkout security and optional anonymized analytics cookies.') + '</p>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">' +
          '<button type="button" id="scb-cookie-essential" class="scb-btn scb-btn-outline scb-btn-sm">Essential Only</button>' +
          '<button type="button" id="scb-cookie-accept" class="scb-btn scb-btn-primary scb-btn-sm">Accept Analytics</button>' +
        '</div>' +
      '</div>'
    );
  }

  function renderMainContent() {
    switch (STATE.routeType) {
      case 'country':
        return renderCountryPage();
      case 'services':
        return renderAllServicesPage(false);
      case 'packages':
        return renderAllServicesPage(true);
      case 'service':
        return renderServiceDetailPage();
      case 'how-it-works':
        return renderHowItWorksPage();
      case 'support':
        return renderSupportPage();
      case 'payment-success':
      case 'payment-cancelled':
      case 'order-status':
        return renderOrderPages();
      case 'legal':
        return renderLegalPage();
      default:
        return renderHomePage();
    }
  }

  function initHeaderBehaviors() {
    var header = document.getElementById('scb-site-header');
    if (!header) return;

    var megaBtn = document.getElementById('scb-mega-btn');
    var megaMenu = document.getElementById('scb-mega-menu');
    var megaWrap = document.getElementById('scb-mega-trigger-wrap');
    var mobileDrawer = document.getElementById('scb-mobile-drawer');
    var closeTimer = null;

    var megaOpenedByHoverAt = 0;

    function openMega(byHover) {
      if (!megaMenu || !megaBtn) return;
      if (closeTimer) clearTimeout(closeTimer);
      if (byHover) megaOpenedByHoverAt = Date.now();
      megaMenu.classList.add('open');
      megaMenu.setAttribute('aria-hidden', 'false');
      megaBtn.setAttribute('aria-expanded', 'true');
      header.classList.remove('over-hero');
      header.classList.add('scrolled');
    }

    function closeMega() {
      if (!megaMenu || !megaBtn) return;
      megaMenu.classList.remove('open');
      megaMenu.setAttribute('aria-hidden', 'true');
      megaBtn.setAttribute('aria-expanded', 'false');
      syncHeaderState();
    }

    if (megaBtn && megaMenu) {
      megaBtn.addEventListener('click', function (e) {
        e.preventDefault();
        if (megaMenu.classList.contains('open')) {
          if (Date.now() - megaOpenedByHoverAt < 350) return;
          closeMega();
        } else {
          openMega(false);
        }
      });

      if (megaWrap) {
        megaWrap.addEventListener('mouseenter', function () { openMega(true); });
        megaWrap.addEventListener('mouseleave', function () {
          closeTimer = setTimeout(closeMega, 180);
        });
      }
      megaMenu.addEventListener('mouseenter', function () {
        if (closeTimer) clearTimeout(closeTimer);
      });
      megaMenu.addEventListener('mouseleave', function () {
        closeTimer = setTimeout(closeMega, 180);
      });

      var onDocClick = function (e) {
        if (megaMenu.classList.contains('open') && !header.contains(e.target)) {
          closeMega();
        }
      };
      var onKeyDown = function (e) {
        if (e.key === 'Escape' && megaMenu.classList.contains('open')) {
          closeMega();
        }
      };
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onKeyDown);
      cleanupFns.push(function () {
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onKeyDown);
      });
    }

    var navRow = document.getElementById('scb-nav-row');
    var searchDrawer = document.getElementById('scb-search-drawer');
    var searchToggleBtn = document.getElementById('scb-search-toggle-btn');

    function syncAdaptiveNav() {
      if (!header || !navRow) return;
      header.classList.remove('nav-collapsed', 'nav-two-row', 'search-compact');
      var vw = window.innerWidth || document.documentElement.clientWidth || 1280;
      var brandEl = navRow.querySelector('.scb-brand');
      var linksEl = document.getElementById('scb-nav-links');
      var actionsEl = document.getElementById('scb-nav-actions');

      if (vw < 1024) {
        header.classList.add('search-compact', 'nav-collapsed');
        if (megaMenu && megaMenu.classList.contains('open')) closeMega();
        return;
      }

      if (vw < 1440) {
        header.classList.add('search-compact');
      }

      var navStyle = window.getComputedStyle(navRow);
      var padX = (parseFloat(navStyle.paddingLeft) || 0) + (parseFloat(navStyle.paddingRight) || 0);
      var availW = Math.max(0, navRow.clientWidth - padX);
      var brandW = brandEl ? brandEl.getBoundingClientRect().width : 0;
      var linksW = linksEl ? linksEl.scrollWidth : 0;
      var actionsW = actionsEl ? actionsEl.getBoundingClientRect().width : 0;
      var minGapBuffer = 20;

      if (brandW + linksW + actionsW + minGapBuffer > availW) {
        if (!header.classList.contains('search-compact')) {
          header.classList.add('search-compact');
          actionsW = actionsEl ? actionsEl.getBoundingClientRect().width : 0;
        }
        if (brandW + linksW + actionsW + minGapBuffer > availW) {
          header.classList.add('nav-two-row');
          if (linksEl && linksEl.scrollWidth > availW + 2) {
            header.classList.remove('nav-two-row');
            header.classList.add('nav-collapsed');
          }
        }
      }

      if (!header.classList.contains('nav-collapsed') && mobileDrawer && mobileDrawer.classList.contains('open')) {
        mobileDrawer.classList.remove('open');
        mobileDrawer.setAttribute('aria-hidden', 'true');
        var mb = document.getElementById('scb-mobile-menu-btn');
        if (mb) mb.setAttribute('aria-expanded', 'false');
      }
    }

    syncAdaptiveNav();
    window.addEventListener('resize', syncAdaptiveNav, { passive: true });
    cleanupFns.push(function () { window.removeEventListener('resize', syncAdaptiveNav); });
    if (typeof window.ResizeObserver !== 'undefined') {
      var navRo = new window.ResizeObserver(syncAdaptiveNav);
      navRo.observe(navRow);
      cleanupFns.push(function () { navRo.disconnect(); });
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(syncAdaptiveNav).catch(function () {});
    }

    var ticking = false;

    function syncHeaderState() {
      var y = window.scrollY || 0;
      var isHome = STATE.routeType === 'home';
      var megaOpen = megaMenu && megaMenu.classList.contains('open');
      var drawerOpen = mobileDrawer && mobileDrawer.classList.contains('open');
      var searchOpen = searchDrawer && searchDrawer.classList.contains('open');

      if (isHome && y < 48 && !megaOpen && !drawerOpen && !searchOpen) {
        header.classList.add('over-hero');
        header.classList.remove('scrolled');
      } else {
        header.classList.remove('over-hero');
        header.classList.add('scrolled');
      }
      header.classList.remove('is-hidden');
    }

    var onScroll = function () {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(function () {
          syncHeaderState();
          ticking = false;
        });
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    cleanupFns.push(function () { window.removeEventListener('scroll', onScroll); });
    syncHeaderState();

    if (searchToggleBtn && searchDrawer) {
      var closeSearchDrawer = function () {
        searchDrawer.classList.remove('open');
        searchDrawer.setAttribute('aria-hidden', 'true');
        searchToggleBtn.setAttribute('aria-expanded', 'false');
        syncHeaderState();
      };
      searchToggleBtn.addEventListener('click', function () {
        if (mobileDrawer && mobileDrawer.classList.contains('open')) {
          mobileDrawer.classList.remove('open');
          mobileDrawer.setAttribute('aria-hidden', 'true');
          var mb = document.getElementById('scb-mobile-menu-btn');
          if (mb) mb.setAttribute('aria-expanded', 'false');
        }
        var isOpen = searchDrawer.classList.toggle('open');
        searchDrawer.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
        searchToggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        syncHeaderState();
        if (isOpen) {
          var popInp = document.getElementById('scb-popover-search-input');
          if (popInp) setTimeout(function () { popInp.focus(); }, 40);
        }
      });
      var searchCloseBtn = document.getElementById('scb-search-close-btn');
      if (searchCloseBtn) searchCloseBtn.addEventListener('click', closeSearchDrawer);
      var onSearchOutsideClick = function (e) {
        if (searchDrawer.classList.contains('open') && !header.contains(e.target)) {
          closeSearchDrawer();
        }
      };
      var onSearchEsc = function (e) {
        if (e.key === 'Escape' && searchDrawer.classList.contains('open')) {
          closeSearchDrawer();
        }
      };
      document.addEventListener('click', onSearchOutsideClick);
      document.addEventListener('keydown', onSearchEsc);
      cleanupFns.push(function () {
        document.removeEventListener('click', onSearchOutsideClick);
        document.removeEventListener('keydown', onSearchEsc);
      });
    }

    // Active section ScrollSpy on homepage
    if (STATE.routeType === 'home' && typeof IntersectionObserver !== 'undefined') {
      var trackedSections = ['lifestyle', 'destinations', 'popular-services', 'how-it-works'];
      var sectionObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            var id = entry.target.id;
            header.querySelectorAll('.scb-nav-link').forEach(function (lnk) {
              var href = lnk.getAttribute('data-nav-href') || '';
              if (id === 'lifestyle' && href.indexOf('#lifestyle') !== -1) lnk.classList.add('active');
              else if (id === 'destinations' && lnk.id === 'scb-mega-btn') lnk.classList.add('active');
              else if (id === 'popular-services' && href === '/services') lnk.classList.add('active');
              else if (id === 'how-it-works' && (href === '/how-it-works' || href.indexOf('#how-it-works') !== -1)) lnk.classList.add('active');
              else if (href) lnk.classList.remove('active');
            });
          });
        },
        { rootMargin: '-40% 0px -45% 0px', threshold: 0.05 }
      );
      trackedSections.forEach(function (sid) {
        var el = document.getElementById(sid);
        if (el) sectionObserver.observe(el);
      });
      cleanupFns.push(function () { sectionObserver.disconnect(); });
    }
  }

  function initRotatingKeywords() {
    if (rotatingTimer) {
      clearInterval(rotatingTimer);
      rotatingTimer = null;
    }
    var el = document.getElementById('scb-rotator-word');
    if (!el || STATE.routeType !== 'home') return;

    var lp = getLandingConfig();
    var keywords = (lp.hero && Array.isArray(lp.hero.rotatingKeywords) && lp.hero.rotatingKeywords.length)
      ? lp.hero.rotatingKeywords
      : ['Opportunity', 'Freedom', 'European Lifestyle', 'Affordable Education'];
    if (keywords.length < 2) return;

    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;

    var speed = Math.max(1200, Math.min(8000, Number((lp.hero && lp.hero.keywordSpeedMs) || 2600)));
    var idx = 0;

    rotatingTimer = setInterval(function () {
      if (!document.getElementById('scb-rotator-word')) return;
      el.classList.add('is-leaving');
      setTimeout(function () {
        idx = (idx + 1) % keywords.length;
        el.textContent = keywords[idx];
        el.classList.remove('is-leaving');
        el.classList.add('is-entering');
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            el.classList.remove('is-entering');
          });
        });
      }, 280);
    }, speed);
  }

  function initMotionEngine() {
    if (STATE.routeType !== 'home') return;
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var lowPower = navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2;
    if (reduceMotion || lowPower || typeof gsap === 'undefined') return;

    try {
      if (typeof ScrollTrigger !== 'undefined') {
        gsap.registerPlugin(ScrollTrigger);
      }

      gsap.from('.scb-hero-stagger', {
        y: 22,
        opacity: 0,
        duration: 0.85,
        stagger: 0.09,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });

      if (typeof ScrollTrigger !== 'undefined') {
        gsap.utils.toArray('.scb-reveal-chapter').forEach(function (card) {
          gsap.from(card, {
            y: 34,
            opacity: 0,
            duration: 0.75,
            ease: 'power2.out',
            immediateRender: false,
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: card,
              start: 'top 86%',
              once: true,
            },
          });
        });

        var bentoCards = gsap.utils.toArray('.scb-bento-item');
        if (bentoCards.length) {
          gsap.from(bentoCards, {
            y: 26,
            opacity: 0,
            duration: 0.65,
            stagger: { amount: 0.45 },
            ease: 'power2.out',
            immediateRender: false,
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: '#opportunity-wall',
              start: 'top 82%',
              once: true,
            },
          });
        }

        var storyLines = gsap.utils.toArray('.scb-story-line');
        if (storyLines.length) {
          gsap.from(storyLines, {
            y: 20,
            opacity: 0,
            duration: 0.65,
            stagger: 0.14,
            ease: 'power2.out',
            immediateRender: false,
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: '#storytelling',
              start: 'top 78%',
              once: true,
            },
          });
        }

        var lineEl = document.getElementById('scb-steps-line');
        if (lineEl) {
          gsap.from(lineEl, {
            scaleX: 0,
            duration: 1.0,
            ease: 'power2.out',
            immediateRender: false,
            scrollTrigger: {
              trigger: '#how-it-works',
              start: 'top 80%',
              once: true,
            },
          });
        }
      }

      // Subtle magnetic hover on desktop CTAs
      if (window.matchMedia('(pointer: fine)').matches) {
        document.querySelectorAll('.scb-magnetic-cta').forEach(function (btn) {
          btn.addEventListener('mousemove', function (e) {
            var rect = btn.getBoundingClientRect();
            var dx = (e.clientX - (rect.left + rect.width / 2)) * 0.12;
            var dy = (e.clientY - (rect.top + rect.height / 2)) * 0.14;
            gsap.to(btn, { x: dx, y: dy, duration: 0.25, ease: 'power2.out' });
          });
          btn.addEventListener('mouseleave', function () {
            gsap.to(btn, { x: 0, y: 0, duration: 0.35, ease: 'power2.out' });
          });
        });
      }
    } catch {
      // Fail safely without hiding content
    }
  }

  function renderApp() {
    while (cleanupFns.length) {
      try { cleanupFns.pop()(); } catch {}
    }

    applyBrandPalette();
    document.body.classList.toggle('is-home-landing', STATE.routeType === 'home');
    document.body.classList.toggle('has-preview-bar', STATE.isPreviewMode);

    var root = document.getElementById('scb-app');
    root.innerHTML =
      renderPreviewBanner() +
      renderHeader() +
      '<main>' + renderMainContent() + '</main>' +
      renderFooter() +
      renderModalsHtml();

    bindGlobalEvents();
    initHeaderBehaviors();
    initRotatingKeywords();
    initMotionEngine();
    checkCookieBanner();

    if (STATE.routeType === 'country') {
      trackEvent('country_select', { countrySlug: STATE.activeCountrySlug });
    } else if (STATE.routeType === 'service') {
      trackEvent('service_detail_view', { productSlug: STATE.activeProductSlug });
    }
    if (STATE.routeType === 'payment-success' || STATE.routeType === 'order-status') {
      autoLookupOrderIfTokenPresent();
    }
    if (STATE.highlightedServiceSlug && (STATE.routeType === 'services' || STATE.routeType === 'packages')) {
      var targetCard = document.getElementById('service-card-' + STATE.highlightedServiceSlug);
      if (targetCard) {
        setTimeout(function () {
          targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 80);
      }
    }
  }

  function refreshProductGridOnly() {
    var grid = document.getElementById('scb-product-grid');
    if (!grid) return;
    var countryScope = STATE.routeType === 'country' ? STATE.activeCountrySlug : STATE.filterCountry;
    var list = getFilteredProducts(countryScope).filter(function (p) {
      return STATE.routeType === 'packages' ? p.categoryId === 'cat_complete-service-packages' : true;
    });
    if (STATE.routeType === 'home' && !STATE.searchQuery && STATE.filterCategory === 'all' && STATE.filterCountry === 'all') {
      list = list.filter(function (p) { return p.featured; }).slice(0, 6);
    }
    grid.innerHTML = list.length
      ? list.map(function (p) { return renderProductCard(p, countryScope); }).join('')
      : '<div style="grid-column:1/-1;padding:32px;text-align:center;color:var(--scb-muted);border:1px dashed var(--scb-line-strong);border-radius:12px;">No services match your current filters.</div>';
  }

  function openQuickView(slug) {
    var p = STATE.products.find(function (item) {
      return item.slug === slug;
    });
    if (!p) return;
    STATE.activeModalProduct = p;
    STATE.activeModalTab = 'overview';
    trackEvent('product_view', { productSlug: p.slug, categorySlug: p.categoryId });

    var countryScope = STATE.routeType === 'country' ? STATE.activeCountrySlug : STATE.filterCountry !== 'all' ? STATE.filterCountry : 'czech-republic';
    var effectivePrice = getEffectivePrice(p, countryScope);
    document.getElementById('qv-category').textContent = p.categoryName || 'Student Service';
    document.getElementById('qv-title').textContent = p.name;
    document.getElementById('qv-price').innerHTML = renderPriceHtml(p, countryScope);
    document.getElementById('qv-full-link').setAttribute('href', '/services/' + p.slug);

    var buyBtn = document.getElementById('qv-buy-btn');
    buyBtn.disabled = false;
    buyBtn.textContent = STATE.routeType === 'home' ? 'Select & Buy on Services Page' : 'Buy Now — ' + fmtPrice(effectivePrice);
    buyBtn.setAttribute('data-slug', p.slug);
    buyBtn.setAttribute('data-country', countryScope);

    var tabs = [
      ['overview', 'Overview'],
      ['included', "What's Included"],
      ['requirements', 'Requirements'],
      ['process', 'Process'],
      ['time', 'Processing Time'],
      ['important', 'Important Info'],
      ['refund', 'Refund Policy'],
    ];
    document.getElementById('qv-tabs').innerHTML = tabs
      .map(function (t, i) {
        return '<button type="button" class="scb-tab-btn ' + (i === 0 ? 'active' : '') + '" data-tab="' + t[0] + '">' + esc(t[1]) + '</button>';
      })
      .join('');
    document.getElementById('qv-body').innerHTML = renderProductTabsContent(p, 'overview');
    document.getElementById('scb-quick-view-modal').classList.add('open');
  }

  function directBuyService(slug, countrySlug, triggerBtn) {
    var p = STATE.products.find(function (item) {
      return item.slug === slug;
    });
    if (!p) return;
    var resolvedCountry = countrySlug && countrySlug !== 'all' ? countrySlug : p.countrySlugs[0] || 'czech-republic';
    trackEvent('buy_now_click', { productSlug: p.slug, countrySlug: resolvedCountry });

    var originalLabel = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = 'Opening Payment...';
    }

    fetch('/api/checkout/direct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: p.id,
        countrySlug: resolvedCountry,
      }),
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res.ok && res.checkoutUrl) {
          window.location.href = res.checkoutUrl;
          return;
        }
        if (triggerBtn) {
          triggerBtn.disabled = false;
          triggerBtn.textContent = originalLabel || 'Buy Now';
        }
        openCheckoutModal(slug, resolvedCountry, res.message || '');
      })
      .catch(function () {
        if (triggerBtn) {
          triggerBtn.disabled = false;
          triggerBtn.textContent = originalLabel || 'Buy Now';
        }
        openCheckoutModal(slug, resolvedCountry, 'Unable to reach checkout endpoint. Please try again or request a payment link below.');
      });
  }

  function openCheckoutModal(slug, countrySlug, fallbackReason) {
    var p = STATE.products.find(function (item) {
      return item.slug === slug;
    });
    if (!p) return;
    STATE.checkoutProduct = p;
    STATE.checkoutCountrySlug = countrySlug && countrySlug !== 'all' ? countrySlug : p.countrySlugs[0] || 'czech-republic';
    trackEvent('buy_now_click', { productSlug: p.slug, countrySlug: STATE.checkoutCountrySlug });

    document.getElementById('co-title').textContent = p.name;
    var noticeEl = document.getElementById('co-notice');
    if (fallbackReason) {
      noticeEl.innerHTML =
        '<div class="scb-alert warn" style="margin-bottom:12px;">' +
          esc(fallbackReason) +
          ' Enter your contact details below to request a direct Stripe Payment Link by email.' +
        '</div>';
    } else {
      noticeEl.innerHTML = '';
    }

    var countrySelect = document.getElementById('co-country');
    countrySelect.innerHTML = STATE.countries
      .filter(function (c) { return p.countrySlugs.length === 0 || p.countrySlugs.indexOf(c.slug) !== -1; })
      .map(function (c) {
        return '<option value="' + esc(c.slug) + '" ' + (c.slug === STATE.checkoutCountrySlug ? 'selected' : '') + '>' + esc(c.flag + ' ' + c.name) + '</option>';
      })
      .join('');

    updateCheckoutSummary();
    document.getElementById('scb-checkout-modal').classList.add('open');
  }

  function updateCheckoutSummary() {
    var p = STATE.checkoutProduct;
    if (!p) return;
    var cSlug = document.getElementById('co-country').value;
    var c = getCountryBySlug(cSlug);
    var purchasable = isPurchasableForCountry(p, cSlug);
    var effectivePrice = getEffectivePrice(p, cSlug);
    var submitBtn = document.getElementById('co-submit-btn');
    submitBtn.disabled = false;
    submitBtn.textContent = purchasable ? 'Continue to Stripe Payment Link' : 'Request Instant Stripe Payment Link';

    document.getElementById('co-summary').innerHTML =
      '<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;"><span>Service</span><strong>' + esc(p.name) + '</strong></div>' +
      '<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;"><span>Destination</span><strong>' + esc(c ? c.flag + ' ' + c.name : cSlug) + '</strong></div>' +
      '<div style="display:flex;justify-content:space-between;gap:10px;"><span>Service Fee</span><strong>' + renderPriceHtml(p, cSlug) + ' <span class="scb-mono" style="display:none;">' + fmtPrice(effectivePrice) + '</span></strong></div>';
  }

  function lookupOrder(orderRef, email, token) {
    var out = document.getElementById('scb-order-result');
    if (!out) return;
    out.innerHTML = '<div style="padding:18px;color:var(--scb-muted);">Verifying order status...</div>';

    fetch('/api/orders/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderRef: orderRef, email: email, token: token }),
    })
      .then(function (r) {
        return r.json().then(function (d) { return { status: r.status, data: d }; });
      })
      .then(function (res) {
        if (!res.data.ok) {
          out.innerHTML = '<div class="scb-alert err">' + esc(res.data.message || 'Order not found.') + '</div>';
          return;
        }
        var o = res.data.order;
        var entries = res.data.onboardingEntries || [];
        var isPaid = o.paymentStatus === 'Paid';
        var bannerClass = isPaid ? 'ok' : o.paymentStatus === 'Payment Failed' || o.paymentStatus === 'Refunded' ? 'err' : 'warn';

        out.innerHTML =
          '<div class="scb-alert ' + bannerClass + '">' +
            '<strong>Payment Status: ' + esc(o.paymentStatus) + '</strong> &middot; Delivery Status: <strong>' + esc(o.deliveryStatus) + '</strong><br>' +
            (isPaid
              ? 'Your Stripe payment is verified. Upload your onboarding documents below so our Brno team can begin work.'
              : 'If you just completed Stripe Checkout, webhook verification may take a few seconds. Refresh shortly or contact support with your Order Reference.') +
          '</div>' +
          '<div style="background:#fff;border:1px solid var(--scb-line);border-radius:12px;padding:18px;margin-bottom:18px;">' +
            '<h3 style="margin-bottom:10px;">Order Summary</h3>' +
            '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:10px;font-size:0.9rem;">' +
              '<div><span style="color:var(--scb-subtle);">Order Ref:</span><br><strong class="scb-mono">' + esc(o.orderRef) + '</strong></div>' +
              '<div><span style="color:var(--scb-subtle);">Service:</span><br><strong>' + esc(o.productName) + '</strong></div>' +
              '<div><span style="color:var(--scb-subtle);">Destination:</span><br><strong>' + esc(o.countryName) + '</strong></div>' +
              '<div><span style="color:var(--scb-subtle);">Amount:</span><br><strong class="scb-mono">' + fmtPrice(o.amountEur) + '</strong></div>' +
            '</div>' +
            (o.onboardingInstructions ? '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--scb-line);font-size:0.88rem;color:var(--scb-muted);"><strong>Onboarding Instructions:</strong> ' + esc(o.onboardingInstructions) + '</div>' : '') +
          '</div>' +
          (isPaid || o.paymentStatus === 'Payment Verification Pending'
            ? '<form id="scb-onboarding-form" style="background:#fff;border:1px solid var(--scb-line);border-radius:12px;padding:18px;margin-bottom:18px;">' +
                '<h3 style="margin-bottom:10px;">Post-Purchase Document &amp; Note Onboarding</h3>' +
                '<div id="onb-msg"></div>' +
                '<div class="scb-form-group"><label for="onb-note">Notes / Preferred Universities or Timeline</label><textarea id="onb-note" rows="3" placeholder="Add context, preferred universities, or intake..."></textarea></div>' +
                '<div class="scb-form-group"><label for="onb-file">Upload Document (PDF, JPG, PNG, DOC/DOCX &middot; max 8 MB)</label><input type="file" id="onb-file" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"></div>' +
                '<button type="submit" class="scb-btn scb-btn-primary">Submit Onboarding Information</button>' +
              '</form>'
            : '') +
          (entries.length
            ? '<div style="background:#fff;border:1px solid var(--scb-line);border-radius:12px;padding:18px;"><h3>Submitted Onboarding Records</h3><ul style="padding-left:18px;margin:10px 0 0;">' +
                entries.map(function (e) {
                  return '<li><strong>' + esc(e.entryType === 'document' ? e.fileName : 'Note') + '</strong>' + (e.noteText ? ' — ' + esc(e.noteText) : '') + ' <span style="color:var(--scb-subtle);font-size:0.8rem;">(' + esc(new Date(e.createdAt).toLocaleString()) + ')</span></li>';
                }).join('') +
              '</ul></div>'
            : '');

        var onbForm = document.getElementById('scb-onboarding-form');
        if (onbForm) {
          onbForm.addEventListener('submit', function (ev) {
            ev.preventDefault();
            var fileInput = document.getElementById('onb-file');
            var noteVal = document.getElementById('onb-note').value.trim();
            var msgEl = document.getElementById('onb-msg');

            function sendPayload(fileMeta) {
              fetch('/api/orders/' + encodeURIComponent(o.orderRef) + '/onboarding', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(
                  Object.assign(
                    {
                      token: token,
                      email: email || o.customerEmail,
                      noteText: noteVal,
                    },
                    fileMeta || {}
                  )
                ),
              })
                .then(function (r) { return r.json(); })
                .then(function (res2) {
                  if (!res2.ok) {
                    msgEl.innerHTML = '<div class="scb-alert err">' + esc(res2.message || 'Upload failed.') + '</div>';
                    return;
                  }
                  lookupOrder(o.orderRef, email || o.customerEmail, token);
                });
            }

            if (fileInput && fileInput.files && fileInput.files[0]) {
              var f = fileInput.files[0];
              var reader = new FileReader();
              reader.onload = function () {
                sendPayload({
                  fileName: f.name,
                  mimeType: f.type,
                  base64Content: String(reader.result || ''),
                });
              };
              reader.readAsDataURL(f);
            } else {
              sendPayload(null);
            }
          });
        }
      });
  }

  function autoLookupOrderIfTokenPresent() {
    var params = new URLSearchParams(window.location.search);
    var ref = params.get('ref');
    var token = params.get('token');
    if (ref && token) {
      lookupOrder(ref, '', token);
    }
  }

  function checkCookieBanner() {
    var banner = document.getElementById('scb-cookie-banner');
    if (!banner || getConsentStatus()) return;
    var showBanner = function () {
      if (!getConsentStatus() && window.scrollY > 120) {
        banner.classList.add('open');
        window.removeEventListener('scroll', showBanner);
      }
    };
    if (window.scrollY > 120) {
      banner.classList.add('open');
    } else {
      window.addEventListener('scroll', showBanner, { passive: true });
      cleanupFns.push(function () { window.removeEventListener('scroll', showBanner); });
    }
  }

  function bindGlobalEvents() {
    var mobileBtn = document.getElementById('scb-mobile-menu-btn');
    var mobileDrawer = document.getElementById('scb-mobile-drawer');
    var searchDrawerEl = document.getElementById('scb-search-drawer');
    var searchToggleEl = document.getElementById('scb-search-toggle-btn');

    function executeCatalogSearch(qVal) {
      var q = String(qVal || '').trim();
      STATE.searchQuery = q;
      ['scb-header-search-input', 'scb-popover-search-input', 'scb-drawer-search-input'].forEach(function (id) {
        var inp = document.getElementById(id);
        if (inp && inp.value !== q) inp.value = q;
      });
      if (searchDrawerEl && searchDrawerEl.classList.contains('open')) {
        searchDrawerEl.classList.remove('open');
        searchDrawerEl.setAttribute('aria-hidden', 'true');
        if (searchToggleEl) searchToggleEl.setAttribute('aria-expanded', 'false');
      }
      if (mobileDrawer && mobileDrawer.classList.contains('open')) {
        mobileDrawer.classList.remove('open');
        mobileDrawer.setAttribute('aria-hidden', 'true');
        if (mobileBtn) mobileBtn.setAttribute('aria-expanded', 'false');
      }
      if (document.getElementById('scb-catalog-search')) {
        document.getElementById('scb-catalog-search').value = q;
        refreshProductGridOnly();
        var el = document.getElementById('scb-product-grid');
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      } else {
        window.location.href = '/services?q=' + encodeURIComponent(q);
      }
    }

    function closeMobileDrawer(returnFocus) {
      if (!mobileDrawer || !mobileBtn) return;
      mobileDrawer.classList.remove('open');
      mobileDrawer.setAttribute('aria-hidden', 'true');
      mobileBtn.setAttribute('aria-expanded', 'false');
      var header = document.getElementById('scb-site-header');
      if (header && STATE.routeType === 'home' && window.scrollY < 48) {
        header.classList.add('over-hero');
        header.classList.remove('scrolled');
      }
      if (returnFocus) mobileBtn.focus();
    }

    if (mobileBtn && mobileDrawer) {
      mobileBtn.addEventListener('click', function () {
        if (searchDrawerEl && searchDrawerEl.classList.contains('open')) {
          searchDrawerEl.classList.remove('open');
          searchDrawerEl.setAttribute('aria-hidden', 'true');
          if (searchToggleEl) searchToggleEl.setAttribute('aria-expanded', 'false');
        }
        var open = mobileDrawer.classList.toggle('open');
        mobileDrawer.setAttribute('aria-hidden', open ? 'false' : 'true');
        mobileBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        var header = document.getElementById('scb-site-header');
        if (header) {
          if (open) {
            header.classList.remove('over-hero');
            header.classList.add('scrolled');
          } else if (STATE.routeType === 'home' && window.scrollY < 48) {
            header.classList.add('over-hero');
            header.classList.remove('scrolled');
          }
        }
      });

      var drawerDestToggle = document.getElementById('scb-drawer-dest-toggle');
      var drawerDestPanel = document.getElementById('scb-drawer-dest-panel');
      if (drawerDestToggle && drawerDestPanel) {
        drawerDestToggle.addEventListener('click', function () {
          var expanded = drawerDestToggle.getAttribute('aria-expanded') === 'true';
          drawerDestToggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
          drawerDestPanel.hidden = expanded;
        });
      }

      mobileDrawer.querySelectorAll('a').forEach(function (a) {
        a.addEventListener('click', function () {
          closeMobileDrawer(false);
        });
      });

      var onDrawerKeyDown = function (e) {
        if (e.key === 'Escape' && mobileDrawer.classList.contains('open')) {
          closeMobileDrawer(true);
        }
      };
      var onDrawerOutsideClick = function (e) {
        var headerEl = document.getElementById('scb-site-header');
        if (mobileDrawer.classList.contains('open') && headerEl && !headerEl.contains(e.target)) {
          closeMobileDrawer(false);
        }
      };
      document.addEventListener('keydown', onDrawerKeyDown);
      document.addEventListener('click', onDrawerOutsideClick);
      cleanupFns.push(function () {
        document.removeEventListener('keydown', onDrawerKeyDown);
        document.removeEventListener('click', onDrawerOutsideClick);
      });
    }

    var headerSearchForm = document.getElementById('scb-header-search-form');
    if (headerSearchForm) {
      headerSearchForm.addEventListener('submit', function (e) {
        e.preventDefault();
        executeCatalogSearch(document.getElementById('scb-header-search-input').value);
      });
    }
    var popoverSearchForm = document.getElementById('scb-popover-search-form');
    if (popoverSearchForm) {
      popoverSearchForm.addEventListener('submit', function (e) {
        e.preventDefault();
        executeCatalogSearch(document.getElementById('scb-popover-search-input').value);
      });
    }
    var drawerSearchForm = document.getElementById('scb-drawer-search-form');
    if (drawerSearchForm) {
      drawerSearchForm.addEventListener('submit', function (e) {
        e.preventDefault();
        executeCatalogSearch(document.getElementById('scb-drawer-search-input').value);
      });
    }

    var searchInp = document.getElementById('scb-catalog-search');
    if (searchInp) {
      searchInp.addEventListener('input', function () {
        STATE.searchQuery = this.value;
        refreshProductGridOnly();
      });
    }

    var countrySel = document.getElementById('scb-catalog-country');
    if (countrySel) {
      countrySel.addEventListener('change', function () {
        STATE.filterCountry = this.value;
        trackEvent('country_select', { countrySlug: this.value });
        refreshProductGridOnly();
      });
    }

    var catSel = document.getElementById('scb-catalog-category');
    if (catSel) {
      catSel.addEventListener('change', function () {
        STATE.filterCategory = this.value;
        refreshProductGridOnly();
      });
    }

    document.getElementById('scb-app').addEventListener('click', function (e) {
      var target = e.target;
      var qvBtn = target.closest('.scb-quick-view-btn');
      if (qvBtn) {
        openQuickView(qvBtn.getAttribute('data-slug'));
        return;
      }

      var buyBtn = target.closest('.scb-buy-btn') || target.closest('#qv-buy-btn');
      if (buyBtn && !buyBtn.disabled) {
        var slug = buyBtn.getAttribute('data-slug');
        var cSlug = buyBtn.getAttribute('data-country') || 'czech-republic';
        var detailSelect = document.getElementById('scb-detail-country');
        if (detailSelect && buyBtn.id === 'scb-detail-buy-btn') cSlug = detailSelect.value;

        if (STATE.routeType === 'home' && buyBtn.id === 'qv-buy-btn') {
          window.location.href = '/services?service=' + encodeURIComponent(slug) + '&country=' + encodeURIComponent(cSlug);
          return;
        }
        directBuyService(slug, cSlug, buyBtn);
        return;
      }

      var faqBtn = target.closest('.scb-faq-btn');
      if (faqBtn) {
        var isOpen = faqBtn.parentElement.classList.toggle('open');
        faqBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      }
    });

    var pageTabs = document.getElementById('scb-page-tabs');
    if (pageTabs) {
      pageTabs.addEventListener('click', function (e) {
        var btn = e.target.closest('.scb-tab-btn');
        if (!btn) return;
        pageTabs.querySelectorAll('.scb-tab-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        var p = STATE.products.find(function (x) { return x.slug === STATE.activeProductSlug; });
        if (p) {
          document.getElementById('scb-page-tab-content').innerHTML = renderProductTabsContent(p, btn.getAttribute('data-tab'));
        }
      });
    }

    var detailCountry = document.getElementById('scb-detail-country');
    if (detailCountry) {
      detailCountry.addEventListener('change', function () {
        var p = STATE.products.find(function (x) { return x.slug === STATE.activeProductSlug; });
        var btn = document.getElementById('scb-detail-buy-btn');
        var priceEl = document.getElementById('scb-detail-price');
        var stickyPriceEl = document.getElementById('scb-sticky-detail-price');
        var stickyBtn = document.getElementById('scb-sticky-buy-btn');
        if (p && btn) {
          var ok = isPurchasableForCountry(p, this.value);
          var eff = getEffectivePrice(p, this.value);
          btn.disabled = false;
          btn.setAttribute('data-country', this.value);
          btn.textContent = ok ? 'Buy Now — ' + fmtPrice(eff) : 'Buy / Payment Link — ' + fmtPrice(eff);
          if (priceEl) priceEl.innerHTML = renderPriceHtml(p, this.value);
          if (stickyPriceEl) stickyPriceEl.textContent = fmtPrice(eff);
          if (stickyBtn) stickyBtn.setAttribute('data-country', this.value);
        }
      });
    }

    var qvTabs = document.getElementById('qv-tabs');
    if (qvTabs) {
      qvTabs.addEventListener('click', function (e) {
        var btn = e.target.closest('.scb-tab-btn');
        if (!btn || !STATE.activeModalProduct) return;
        qvTabs.querySelectorAll('.scb-tab-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        document.getElementById('qv-body').innerHTML = renderProductTabsContent(
          STATE.activeModalProduct,
          btn.getAttribute('data-tab')
        );
      });
    }

    var qvClose = document.getElementById('qv-close');
    if (qvClose) {
      qvClose.addEventListener('click', function () {
        document.getElementById('scb-quick-view-modal').classList.remove('open');
      });
    }

    var coClose = document.getElementById('co-close');
    if (coClose) {
      coClose.addEventListener('click', function () {
        document.getElementById('scb-checkout-modal').classList.remove('open');
      });
    }

    var coCountry = document.getElementById('co-country');
    if (coCountry) coCountry.addEventListener('change', updateCheckoutSummary);

    var coForm = document.getElementById('scb-checkout-form');
    if (coForm) {
      coForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!STATE.checkoutProduct) return;
        var btn = document.getElementById('co-submit-btn');
        var notice = document.getElementById('co-notice');
        var countryVal = document.getElementById('co-country').value;
        var nameVal = document.getElementById('co-name').value.trim();
        var emailVal = document.getElementById('co-email').value.trim();
        var phoneVal = document.getElementById('co-phone').value.trim();

        if (!isPurchasableForCountry(STATE.checkoutProduct, countryVal)) {
          btn.disabled = true;
          btn.textContent = 'Sending Payment Link Request...';
          var effFee = getEffectivePrice(STATE.checkoutProduct, countryVal);
          fetch('/api/support/request-payment-link', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: nameVal,
              email: emailVal,
              countrySlug: countryVal,
              productId: STATE.checkoutProduct.id,
              productSlug: STATE.checkoutProduct.slug,
              message:
                'Direct Stripe Payment Link request for service: ' +
                STATE.checkoutProduct.name +
                ' (EUR ' +
                effFee +
                '). Phone: ' +
                (phoneVal || 'N/A'),
            }),
          })
            .then(function (r) { return r.json(); })
            .then(function (res) {
              notice.innerHTML =
                '<div class="scb-alert ' + (res.ok ? 'ok' : 'err') + '">' +
                esc(
                  res.ok
                    ? res.message || ('Payment link request sent to sales@hj-global-solutions.eu! Our team will send your direct Stripe Payment Link to ' + emailVal + '.')
                    : res.message || 'Unable to send request.'
                ) +
                '</div>';
              btn.disabled = false;
              btn.textContent = 'Request Instant Stripe Payment Link';
            })
            .catch(function () {
              notice.innerHTML = '<div class="scb-alert err">Network error sending request. Please try again.</div>';
              btn.disabled = false;
              btn.textContent = 'Request Instant Stripe Payment Link';
            });
          return;
        }

        btn.disabled = true;
        btn.textContent = 'Redirecting to Stripe...';
        notice.innerHTML = '';

        fetch('/api/checkout/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: STATE.checkoutProduct.id,
            countrySlug: countryVal,
            customerName: nameVal,
            customerEmail: emailVal,
            customerPhone: phoneVal,
            euWithdrawalConsent: document.getElementById('co-eu-consent').checked,
          }),
        })
          .then(function (r) { return r.json(); })
          .then(function (res) {
            if (!res.ok) {
              notice.innerHTML = '<div class="scb-alert err">' + esc(res.message || 'Unable to start checkout.') + '</div>';
              btn.disabled = false;
              btn.textContent = 'Continue to Stripe Payment Link';
              return;
            }
            window.location.href = res.checkoutUrl;
          })
          .catch(function () {
            notice.innerHTML = '<div class="scb-alert err">Network error starting checkout. Please try again.</div>';
            btn.disabled = false;
            btn.textContent = 'Continue to Stripe Payment Link';
          });
      });
    }

    var supportForm = document.getElementById('scb-support-form');
    if (supportForm) {
      supportForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var msgBox = document.getElementById('scb-support-msg');
        fetch('/api/support/inquiry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: document.getElementById('sup-name').value.trim(),
            email: document.getElementById('sup-email').value.trim(),
            orderRef: document.getElementById('sup-ref').value.trim(),
            message: document.getElementById('sup-msg').value.trim(),
          }),
        })
          .then(function (r) { return r.json(); })
          .then(function (res) {
            msgBox.innerHTML = '<div class="scb-alert ' + (res.ok ? 'ok' : 'err') + '">' + esc(res.message) + '</div>';
            if (res.ok) supportForm.reset();
          });
      });
    }

    var orderLookupForm = document.getElementById('scb-order-lookup-form');
    if (orderLookupForm) {
      orderLookupForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var params = new URLSearchParams(window.location.search);
        lookupOrder(
          document.getElementById('ord-ref-inp').value.trim(),
          document.getElementById('ord-email-inp').value.trim(),
          params.get('token') || ''
        );
      });
    }

    var cookieAccept = document.getElementById('scb-cookie-accept');
    var cookieEssential = document.getElementById('scb-cookie-essential');
    var openCookiePrefs = document.getElementById('scb-open-cookie-prefs');

    if (cookieAccept) {
      cookieAccept.addEventListener('click', function () {
        localStorage.setItem(COOKIE_KEY, 'accepted');
        document.getElementById('scb-cookie-banner').classList.remove('open');
      });
    }
    if (cookieEssential) {
      cookieEssential.addEventListener('click', function () {
        localStorage.setItem(COOKIE_KEY, 'essential');
        document.getElementById('scb-cookie-banner').classList.remove('open');
      });
    }
    if (openCookiePrefs) {
      openCookiePrefs.addEventListener('click', function () {
        document.getElementById('scb-cookie-banner').classList.add('open');
      });
    }
  }

  renderApp();
})();
