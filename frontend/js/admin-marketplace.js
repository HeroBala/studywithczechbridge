/* Study with Czech Bridge — Enterprise SaaS Admin Control Center
   Handles: Auth Gate, Sidebar/Theme/Shortcuts/Search/Notification Shell,
   Real-Time Overview & SVG Charts, Product Catalog & 7-Step Wizard,
   Bulk Product Config (Reorder + CSV), Stripe Payment Links, Orders & Refunds,
   CRM Customer 360 Drawer, Landing Page Studio Split-Preview + Versions,
   Media Library, Roles/Staff, SMTP, Security, Backups & Audit Logs. */
(function () {
  var state = {
    overview: null,
    overviewRange: "all",
    overviewFrom: "",
    overviewTo: "",
    revenueSeriesMode: "daily",
    products: [],
    countries: [],
    categories: [],
    orders: [],
    customers: [],
    inquiries: [],
    mediaFiles: [],
    staffUsers: [],
    staffRoles: [],
    activity: null,
    notifications: [],
    unreadCount: 0,
    settings: null,
    auditLogs: [],
    studio: { live: null, draft: null, hasDraftChanges: false, versions: [], seo: null, featuredProductIds: [], featuredCountrySlugs: [] },
    wizardStep: 1,
    wizardDraft: null,
    productFilter: { q: "", category: "", country: "", showArchived: false },
    productConfig: { q: "", category: "", country: "", status: "active", drafts: {}, newRows: [], dirtyIds: {}, expandedCountryRow: "" },
    stripeFilter: { q: "", status: "all", country: "" },
    orderFilter: { q: "", paymentStatus: "", deliveryStatus: "", countrySlug: "" },
    customerFilter: { q: "", countrySlug: "", tag: "" },
    dirtyTabs: {},
    dirtySaveFn: null,
    currentTab: "mkt-overview",
    notifTimer: null,
    session: null
  };

  var TAB_CATALOG = [
    { tab: "mkt-overview", group: "Overview", label: "Dashboard" },
    { tab: "mkt-activity", group: "Overview", label: "Activity Feed" },
    { tab: "mkt-notifications", group: "Overview", label: "Notifications" },
    { tab: "mkt-products", group: "Marketplace", label: "All Products" },
    { tab: "mkt-add-product", group: "Marketplace", label: "Add New Product" },
    { tab: "mkt-categories", group: "Marketplace", label: "Product Categories" },
    { tab: "mkt-countries", group: "Marketplace", label: "Study Destinations" },
    { tab: "packages", group: "Marketplace", label: "Packages & Pricing" },
    { tab: "mkt-product-config", group: "Marketplace", label: "Bulk Config & Order" },
    { tab: "mkt-stripe", group: "Marketplace", label: "Stripe Payment Links" },
    { tab: "mkt-orders", group: "Sales & Customers", label: "Orders" },
    { tab: "mkt-payments", group: "Sales & Customers", label: "Payments" },
    { tab: "mkt-customers", group: "Sales & Customers", label: "Customers" },
    { tab: "applications", group: "Sales & Customers", label: "Applications" },
    { tab: "mkt-student-profiles", group: "Sales & Customers", label: "Student Profiles" },
    { tab: "mkt-onboarding", group: "Sales & Customers", label: "Onboarding" },
    { tab: "mkt-studio", group: "Website Management", label: "Landing Page Studio" },
    { tab: "mkt-nav", group: "Website Management", label: "Navigation Management" },
    { tab: "mkt-content", group: "Website Management", label: "Website Content" },
    { tab: "mkt-media", group: "Website Management", label: "Media Library" },
    { tab: "testimonials", group: "Website Management", label: "Video Testimonials" },
    { tab: "unidb", group: "Website Management", label: "Universities Database" },
    { tab: "mkt-legal", group: "Website Management", label: "Legal Pages" },
    { tab: "mkt-seo", group: "Website Management", label: "SEO Settings" },
    { tab: "counselor", group: "Operations", label: "Counselor Workspace" },
    { tab: "taskboard", group: "Operations", label: "Task Board" },
    { tab: "journey", group: "Operations", label: "Student Roadmaps" },
    { tab: "superdocs", group: "Operations", label: "Document Management" },
    { tab: "messages", group: "Operations", label: "Contact Messages" },
    { tab: "email", group: "Operations", label: "Email Management" },
    { tab: "ops", group: "Finance", label: "Revenue Overview" },
    { tab: "mkt-transactions", group: "Finance", label: "Transactions" },
    { tab: "mkt-refunds", group: "Finance", label: "Refund Records" },
    { tab: "mkt-reports", group: "Finance", label: "Financial Reports" },
    { tab: "extract", group: "Finance", label: "Data Export" },
    { tab: "mkt-settings", group: "Settings", label: "General Settings" },
    { tab: "mkt-roles", group: "Settings", label: "Users & Roles" },
    { tab: "users", group: "Settings", label: "Directory & Vault" },
    { tab: "mkt-payment-settings", group: "Settings", label: "Payment Settings" },
    { tab: "mkt-smtp", group: "Settings", label: "Email & SMTP" },
    { tab: "mkt-security", group: "Settings", label: "Security" },
    { tab: "mkt-backups", group: "Settings", label: "Database & Backups" },
    { tab: "mkt-audit", group: "Settings", label: "Audit Logs" }
  ];

  var DEFAULT_SHORTCUTS = ["mkt-overview", "mkt-products", "mkt-stripe", "mkt-orders", "mkt-customers", "mkt-studio"];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    return isNaN(d.getTime()) ? String(iso) : d.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  }

  function fmtEur(n) {
    return "€" + Number(n || 0).toFixed(2);
  }

  function showToast(msg, isError) {
    var container = document.getElementById("toast-container");
    if (!container) return;
    var el = document.createElement("div");
    el.style.cssText =
      "padding:0.75rem 1rem;border-radius:8px;font-size:0.84rem;font-weight:700;box-shadow:0 12px 28px rgba(15,23,42,0.2);color:#fff;max-width:360px;background:" +
      (isError ? "#dc2626" : "#059669");
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3800);
  }

  function skeletonHtml(rows) {
    var bars = [];
    for (var i = 0; i < (rows || 4); i++) {
      bars.push('<div class="acc-skeleton-bar" style="width:' + (95 - i * 10) + '%;"></div>');
    }
    return '<div class="acc-skeleton py-3">' + bars.join("") + "</div>";
  }

  function getAuthToken() {
    var mem = typeof getMemoryAdminSession === "function" ? getMemoryAdminSession() : null;
    if (mem && mem.token) return Promise.resolve(mem.token);
    if (typeof fbInit === "function") {
      return fbInit()
        .then(function (fb) {
          if (fb && fb.auth && fb.auth.currentUser) return fb.auth.currentUser.getIdToken(false);
          var s = typeof getSession === "function" ? getSession() : null;
          return s && s.token ? s.token : "";
        })
        .catch(function () {
          var s = typeof getSession === "function" ? getSession() : null;
          return s && s.token ? s.token : "";
        });
    }
    var s = typeof getSession === "function" ? getSession() : null;
    return Promise.resolve(s && s.token ? s.token : "");
  }

  function adminFetch(url, options) {
    var opts = options || {};
    return getAuthToken().then(function (token) {
      var headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
      if (token) headers.Authorization = "Bearer " + token;
      return fetch(url, Object.assign({}, opts, { headers: headers })).then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok || data.ok === false) {
            throw new Error(data.message || "Request failed (HTTP " + res.status + ")");
          }
          return data;
        });
      });
    });
  }

  function downloadWithAuth(url, fallbackFilename) {
    return getAuthToken().then(function (token) {
      var headers = {};
      if (token) headers.Authorization = "Bearer " + token;
      return fetch(url, { headers: headers }).then(function (res) {
        if (!res.ok) throw new Error("Download failed (HTTP " + res.status + ")");
        return res.blob().then(function (blob) {
          var objUrl = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = objUrl;
          a.download = fallbackFilename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(objUrl); }, 20000);
        });
      });
    });
  }

  function readFileAsBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || "")); };
      reader.onerror = function () { reject(new Error("Could not read selected file")); };
      reader.readAsDataURL(file);
    });
  }

  function uploadSiteAsset(file) {
    return readFileAsBase64(file).then(function (base64Content) {
      return adminFetch("/api/admin/upload-asset", {
        method: "POST",
        body: JSON.stringify({ fileName: file.name, mimeType: file.type, base64Content: base64Content })
      });
    });
  }

  function statusPill(label, variant) {
    var colors = {
      green: "background:var(--acc-green-soft);color:var(--acc-green);border:1px solid var(--acc-green-border);",
      amber: "background:var(--acc-amber-soft);color:var(--acc-amber);border:1px solid var(--acc-amber-border);",
      red: "background:var(--acc-red-soft);color:var(--acc-red);border:1px solid var(--acc-red-border);",
      blue: "background:var(--acc-primary-soft);color:var(--acc-primary);border:1px solid var(--acc-border);",
      slate: "background:var(--acc-surface-2);color:var(--acc-text-muted);border:1px solid var(--acc-border);"
    };
    return '<span style="display:inline-flex;align-items:center;padding:0.14rem 0.52rem;border-radius:999px;font-size:0.73rem;font-weight:700;white-space:nowrap;' +
      (colors[variant] || colors.slate) + '">' + esc(label) + "</span>";
  }

  function paymentBadge(st) {
    if (st === "Paid") return statusPill(st, "green");
    if (st === "Awaiting Payment" || st === "Payment Verification Pending") return statusPill(st, "amber");
    if (st === "Payment Failed" || st === "Refunded") return statusPill(st, "red");
    return statusPill(st || "—", "slate");
  }

  function deliveryBadge(st) {
    if (st === "Completed") return statusPill(st, "green");
    if (st === "Onboarding Ready" || st === "In Progress") return statusPill(st, "blue");
    if (st === "Documents Requested" || st === "On Hold") return statusPill(st, "amber");
    if (st === "Cancelled / Refunded") return statusPill(st, "red");
    return statusPill(st || "—", "slate");
  }

  function openConfirmModal(title, message, confirmLabel, onConfirm) {
    var modal = document.getElementById("acc-confirm-modal");
    if (!modal) return;
    modal.innerHTML =
      '<div class="modal" style="width:min(460px,100%);">' +
        '<button type="button" class="modal-close" id="acc-cm-close">✕</button>' +
        '<h3 style="margin:0 0 0.5rem;">' + esc(title) + "</h3>" +
        '<p class="muted" style="margin:0 0 1.2rem;font-size:0.86rem;">' + esc(message) + "</p>" +
        '<div style="display:flex;justify-content:flex-end;gap:0.5rem;">' +
          '<button type="button" class="btn btn-outline btn-sm" id="acc-cm-cancel">Cancel</button>' +
          '<button type="button" class="btn btn-danger btn-sm" id="acc-cm-ok">' + esc(confirmLabel || "Confirm") + "</button>" +
        "</div>" +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("acc-cm-close").addEventListener("click", close);
    document.getElementById("acc-cm-cancel").addEventListener("click", close);
    document.getElementById("acc-cm-ok").addEventListener("click", function () {
      close();
      if (typeof onConfirm === "function") onConfirm();
    });
  }

  function markDirty(tabName, isDirty, saveFn) {
    if (isDirty) {
      state.dirtyTabs[tabName] = true;
      state.dirtySaveFn = saveFn || state.dirtySaveFn;
    } else {
      delete state.dirtyTabs[tabName];
      if (!Object.keys(state.dirtyTabs).length) state.dirtySaveFn = null;
    }
    var bar = document.getElementById("acc-unsaved-bar");
    if (bar) {
      if (state.dirtyTabs[state.currentTab]) bar.classList.remove("hidden");
      else bar.classList.add("hidden");
    }
  }

  function clearDirty(tabName) {
    markDirty(tabName || state.currentTab, false);
  }

  function loadCatalogPrerequisites() {
    return Promise.all([
      adminFetch("/api/admin/countries"),
      adminFetch("/api/admin/categories"),
      adminFetch("/api/admin/products")
    ]).then(function (results) {
      state.countries = results[0].countries || [];
      state.categories = results[1].categories || [];
      state.products = results[2].products || [];
    });
  }

  /* ============================================================
     SHELL UX CONTROLS (Sidebar, Theme, Shortcuts, Search, Notifications, Password)
     ============================================================ */
  function getStoredShortcuts() {
    try {
      var raw = localStorage.getItem("scb_acc_shortcuts");
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch (e) {}
    return DEFAULT_SHORTCUTS.slice();
  }

  function saveStoredShortcuts(list) {
    try { localStorage.setItem("scb_acc_shortcuts", JSON.stringify(list)); } catch (e) {}
  }

  function renderPinnedShortcuts() {
    var listEl = document.getElementById("acc-shortcuts-list");
    if (!listEl) return;
    var items = getStoredShortcuts();
    listEl.innerHTML = items.map(function (tabKey) {
      var meta = TAB_CATALOG.find(function (t) { return t.tab === tabKey; });
      if (!meta) return "";
      var activeCls = state.currentTab === tabKey ? " active" : "";
      return '<button type="button" class="acc-nav-item' + activeCls + '" data-shortcut-tab="' + esc(tabKey) + '">' +
        '<span class="acc-nav-icon">★</span><span class="acc-nav-label">' + esc(meta.label) + "</span></button>";
    }).join("");
    listEl.querySelectorAll("[data-shortcut-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (typeof switchTab === "function") switchTab(btn.getAttribute("data-shortcut-tab"));
      });
    });
  }

  function openShortcutsModal() {
    var modal = document.getElementById("acc-shortcuts-modal");
    if (!modal) return;
    var current = getStoredShortcuts();
    modal.innerHTML =
      '<div class="modal" style="width:min(540px,100%);">' +
        '<button type="button" class="modal-close" id="acc-sc-close">✕</button>' +
        '<h3 style="margin:0 0 0.35rem;">Customize Pinned Shortcuts</h3>' +
        '<p class="muted" style="margin:0 0 0.85rem;font-size:0.84rem;">Select up to 8 sidebar views to pin at the top of your navigation.</p>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0.4rem;max-height:320px;overflow-y:auto;padding:0.25rem;">' +
          TAB_CATALOG.map(function (t) {
            var chk = current.indexOf(t.tab) !== -1 ? " checked" : "";
            return '<label style="display:flex;align-items:center;gap:0.45rem;font-size:0.82rem;padding:0.35rem;border:1px solid var(--acc-border);border-radius:6px;">' +
              '<input type="checkbox" class="acc-sc-chk" value="' + esc(t.tab) + '"' + chk + ' style="width:auto;"> ' +
              '<span>' + esc(t.label) + ' <span class="muted" style="font-size:0.72rem;">(' + esc(t.group) + ")</span></span></label>";
          }).join("") +
        "</div>" +
        '<div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:1rem;">' +
          '<button type="button" class="btn btn-outline btn-sm" id="acc-sc-cancel">Cancel</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="acc-sc-save">Save Shortcuts</button>' +
        "</div>" +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("acc-sc-close").addEventListener("click", close);
    document.getElementById("acc-sc-cancel").addEventListener("click", close);
    document.getElementById("acc-sc-save").addEventListener("click", function () {
      var picked = [];
      modal.querySelectorAll(".acc-sc-chk:checked").forEach(function (c) {
        if (picked.length < 8) picked.push(c.value);
      });
      saveStoredShortcuts(picked);
      renderPinnedShortcuts();
      close();
      showToast("Pinned shortcuts updated.");
    });
  }

  function applyTheme(dark) {
    if (dark) document.documentElement.classList.add("dark");
    else document.documentElement.classList.remove("dark");
    var btn = document.getElementById("acc-theme-toggle");
    if (btn) btn.textContent = dark ? "☀️" : "🌙";
    try { localStorage.setItem("scb_acc_theme", dark ? "dark" : "light"); } catch (e) {}
  }

  function closeAllPopovers() {
    ["acc-quick-actions-popover", "acc-notif-popover", "acc-profile-popover"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.classList.add("hidden");
    });
  }

  function openGlobalSearchModal() {
    var modal = document.getElementById("acc-search-modal");
    if (!modal) return;
    modal.innerHTML =
      '<div class="modal" style="width:min(640px,100%);">' +
        '<div style="display:flex;align-items:center;gap:0.6rem;margin-bottom:0.75rem;">' +
          '<input type="text" id="acc-gs-input" placeholder="Search sections, products, orders (SCB-...), customers, countries..." style="flex:1;font-size:0.95rem;" autofocus>' +
          '<button type="button" class="btn btn-outline btn-sm" id="acc-gs-close">Esc</button>' +
        "</div>" +
        '<div id="acc-gs-results" style="max-height:380px;overflow-y:auto;display:grid;gap:0.35rem;"></div>' +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("acc-gs-close").addEventListener("click", close);
    modal.addEventListener("click", function (ev) { if (ev.target === modal) close(); });

    var inp = document.getElementById("acc-gs-input");
    var resEl = document.getElementById("acc-gs-results");

    function renderResults(q) {
      var clean = (q || "").trim().toLowerCase();
      var rows = [];
      TAB_CATALOG.forEach(function (t) {
        if (!clean || t.label.toLowerCase().indexOf(clean) !== -1 || t.group.toLowerCase().indexOf(clean) !== -1) {
          rows.push({ kind: "Section", title: t.label, sub: t.group, tab: t.tab });
        }
      });
      state.products.forEach(function (p) {
        if (clean && (p.name + " " + p.slug).toLowerCase().indexOf(clean) !== -1) {
          rows.push({ kind: "Product", title: p.name, sub: fmtEur(p.priceEur) + " · " + (p.published ? "Published" : "Draft"), tab: "mkt-products", productId: p.id });
        }
      });
      state.orders.forEach(function (o) {
        if (clean && (o.orderRef + " " + o.customerName + " " + o.customerEmail + " " + o.productName).toLowerCase().indexOf(clean) !== -1) {
          rows.push({ kind: "Order", title: o.orderRef + " — " + (o.customerName || o.customerEmail), sub: o.productName + " · " + o.paymentStatus, tab: "mkt-orders", orderRef: o.orderRef });
        }
      });
      state.customers.forEach(function (c) {
        if (clean && (c.fullName + " " + c.email).toLowerCase().indexOf(clean) !== -1) {
          rows.push({ kind: "Customer", title: c.fullName || c.email, sub: c.email + " · " + c.ordersCount + " orders", tab: "mkt-customers", customerId: c.id });
        }
      });
      state.countries.forEach(function (c) {
        if (clean && (c.name + " " + c.slug).toLowerCase().indexOf(clean) !== -1) {
          rows.push({ kind: "Country", title: c.flag + " " + c.name, sub: "Study Destination", tab: "mkt-countries" });
        }
      });

      rows = rows.slice(0, 18);
      if (!rows.length) {
        resEl.innerHTML = '<div class="muted py-3 center">No matching records or sections found.</div>';
        return;
      }
      resEl.innerHTML = rows.map(function (r, idx) {
        return '<button type="button" class="acc-menu-item" data-gs-idx="' + idx + '" style="border:1px solid var(--acc-border);padding:0.55rem 0.75rem;">' +
          '<div><strong>' + esc(r.title) + '</strong><div class="muted" style="font-size:0.75rem;">' + esc(r.sub) + "</div></div>" +
          statusPill(r.kind, r.kind === "Order" ? "green" : r.kind === "Product" ? "blue" : "slate") +
        "</button>";
      }).join("");

      resEl.querySelectorAll("[data-gs-idx]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var item = rows[Number(btn.getAttribute("data-gs-idx"))];
          close();
          if (item && typeof switchTab === "function") switchTab(item.tab);
          if (item && item.customerId) {
            setTimeout(function () { openCustomerDrawer(item.customerId); }, 250);
          } else if (item && item.orderRef) {
            setTimeout(function () { openOrderModal(item.orderRef); }, 250);
          } else if (item && item.productId) {
            var prod = state.products.find(function (x) { return x.id === item.productId; });
            if (prod) setTimeout(function () { openProductModal(prod); }, 250);
          }
        });
      });
    }

    renderResults("");
    inp.addEventListener("input", function () { renderResults(inp.value); });
    setTimeout(function () { inp.focus(); }, 30);

    // Background hydrate search cache if empty
    if (!state.products.length || !state.orders.length || !state.customers.length) {
      Promise.all([
        state.products.length ? Promise.resolve() : loadCatalogPrerequisites(),
        state.orders.length ? Promise.resolve() : adminFetch("/api/admin/orders").then(function (r) { state.orders = r.orders || []; }),
        state.customers.length ? Promise.resolve() : adminFetch("/api/admin/customers").then(function (r) { state.customers = r.customers || []; })
      ]).then(function () {
        if (document.getElementById("acc-gs-input")) renderResults(document.getElementById("acc-gs-input").value);
      }).catch(function () {});
    }
  }

  function pollNotifications() {
    if (!state.session) return Promise.resolve();
    return adminFetch("/api/admin/notifications?limit=40")
      .then(function (data) {
        state.notifications = data.notifications || [];
        state.unreadCount = Number(data.unreadCount || 0);
        var badge = document.getElementById("acc-notif-badge");
        var legacyBadge = document.getElementById("alerts-count-badge");
        if (badge) {
          badge.textContent = String(state.unreadCount);
          if (state.unreadCount > 0) badge.classList.remove("hidden");
          else badge.classList.add("hidden");
        }
        if (legacyBadge) legacyBadge.textContent = String(state.unreadCount);
        renderNotifPopover();
      })
      .catch(function () {});
  }

  function renderNotifPopover() {
    var listEl = document.getElementById("acc-notif-popover-list");
    if (!listEl) return;
    if (!state.notifications.length) {
      listEl.innerHTML = '<div class="muted center py-3" style="font-size:0.8rem;">No notifications yet.</div>';
      return;
    }
    listEl.innerHTML = state.notifications.slice(0, 12).map(function (n) {
      var dot = n.read ? "" : '<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--acc-primary);margin-right:4px;"></span>';
      return '<div data-ntf-id="' + esc(n.id) + '" data-ntf-tab="' + esc(n.linkTab || "mkt-overview") + '" style="padding:0.5rem 0.55rem;border-radius:7px;border:1px solid var(--acc-border);cursor:pointer;background:' + (n.read ? "transparent" : "var(--acc-primary-soft)") + ';">' +
        '<div style="font-size:0.79rem;font-weight:700;">' + dot + esc(n.title) + "</div>" +
        '<div class="muted" style="font-size:0.74rem;">' + esc(n.message) + "</div>" +
        '<div class="muted" style="font-size:0.69rem;margin-top:0.15rem;">' + fmtDate(n.createdAt) + "</div>" +
      "</div>";
    }).join("");

    listEl.querySelectorAll("[data-ntf-id]").forEach(function (row) {
      row.addEventListener("click", function () {
        var id = row.getAttribute("data-ntf-id");
        var tab = row.getAttribute("data-ntf-tab");
        adminFetch("/api/admin/notifications/" + encodeURIComponent(id) + "/read", { method: "POST" })
          .then(function () { return pollNotifications(); })
          .catch(function () {});
        closeAllPopovers();
        if (tab && typeof switchTab === "function") switchTab(tab);
      });
    });
  }

  function openChangePasswordModal() {
    var modal = document.getElementById("acc-password-modal");
    if (!modal) return;
    modal.innerHTML =
      '<div class="modal" style="width:min(440px,100%);">' +
        '<button type="button" class="modal-close" id="acc-pw-close">✕</button>' +
        '<h3 style="margin:0 0 0.4rem;">Change Administrator Password</h3>' +
        '<p class="muted" style="margin:0 0 0.9rem;font-size:0.83rem;">Update your password for this Control Center account.</p>' +
        '<form id="acc-pw-form">' +
          '<div class="field"><label>Current Password</label><input type="password" id="acc-pw-cur" required></div>' +
          '<div class="field"><label>New Password (min 6 characters)</label><input type="password" id="acc-pw-new" minlength="6" required></div>' +
          '<div class="field"><label>Confirm New Password</label><input type="password" id="acc-pw-conf" minlength="6" required></div>' +
          '<div style="display:flex;justify-content:flex-end;gap:0.5rem;">' +
            '<button type="button" class="btn btn-outline btn-sm" id="acc-pw-cancel">Cancel</button>' +
            '<button type="submit" class="btn btn-primary btn-sm">Update Password</button>' +
          "</div>" +
        "</form>" +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("acc-pw-close").addEventListener("click", close);
    document.getElementById("acc-pw-cancel").addEventListener("click", close);
    document.getElementById("acc-pw-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var cur = document.getElementById("acc-pw-cur").value;
      var nw = document.getElementById("acc-pw-new").value;
      var conf = document.getElementById("acc-pw-conf").value;
      if (nw !== conf) { showToast("New passwords do not match.", true); return; }
      adminFetch("/api/admin/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword: cur, newPassword: nw })
      }).then(function (r) {
        showToast(r.message || "Password updated.");
        close();
      }).catch(function (err) {
        showToast(err.message, true);
      });
    });
  }

  function initShellControls() {
    var shell = document.getElementById("admin-console-shell");
    try {
      if (localStorage.getItem("scb_acc_sidebar_collapsed") === "1" && shell) {
        shell.classList.add("sidebar-collapsed");
      }
      applyTheme(localStorage.getItem("scb_acc_theme") === "dark");
    } catch (e) {}

    var collapseBtn = document.getElementById("acc-sidebar-toggle");
    if (collapseBtn && shell) {
      collapseBtn.addEventListener("click", function () {
        shell.classList.toggle("sidebar-collapsed");
        try {
          localStorage.setItem("scb_acc_sidebar_collapsed", shell.classList.contains("sidebar-collapsed") ? "1" : "0");
        } catch (e) {}
      });
    }

    var mobileBtn = document.getElementById("acc-mobile-menu-btn");
    if (mobileBtn && shell) {
      mobileBtn.addEventListener("click", function () {
        shell.classList.toggle("mobile-nav-open");
      });
    }

    document.querySelectorAll(".acc-nav-group-title").forEach(function (titleBtn) {
      titleBtn.addEventListener("click", function () {
        var grp = titleBtn.closest(".acc-nav-group");
        if (grp) grp.classList.toggle("is-collapsed");
      });
    });

    var themeBtn = document.getElementById("acc-theme-toggle");
    if (themeBtn) {
      themeBtn.addEventListener("click", function () {
        applyTheme(!document.documentElement.classList.contains("dark"));
      });
    }

    var scEdit = document.getElementById("acc-shortcuts-edit-btn");
    if (scEdit) scEdit.addEventListener("click", openShortcutsModal);
    renderPinnedShortcuts();

    var gsBtn = document.getElementById("acc-global-search-btn");
    if (gsBtn) gsBtn.addEventListener("click", openGlobalSearchModal);

    document.addEventListener("keydown", function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        openGlobalSearchModal();
      } else if (ev.key === "Escape") {
        closeAllPopovers();
        var sm = document.getElementById("acc-search-modal");
        if (sm && sm.classList.contains("show")) { sm.classList.remove("show"); sm.innerHTML = ""; }
      }
    });

    function bindPopover(btnId, popId) {
      var btn = document.getElementById(btnId);
      var pop = document.getElementById(popId);
      if (!btn || !pop) return;
      btn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var wasHidden = pop.classList.contains("hidden");
        closeAllPopovers();
        if (wasHidden) pop.classList.remove("hidden");
      });
    }
    bindPopover("acc-quick-actions-btn", "acc-quick-actions-popover");
    bindPopover("acc-notif-btn", "acc-notif-popover");
    bindPopover("acc-profile-btn", "acc-profile-popover");

    document.addEventListener("click", function (ev) {
      if (!ev.target.closest || !ev.target.closest(".acc-popover-wrap")) {
        closeAllPopovers();
      }
    });

    var qaBindings = [
      ["qa-add-product", function () { if (typeof switchTab === "function") switchTab("mkt-add-product"); }],
      ["qa-manual-order", function () { openManualOrderModal(); }],
      ["qa-payment-links", function () { if (typeof switchTab === "function") switchTab("mkt-stripe"); }],
      ["qa-landing-studio", function () { if (typeof switchTab === "function") switchTab("mkt-studio"); }],
      ["qa-export-backup", function () { downloadWithAuth("/api/admin/backup/export.json", "scb-backup.json").catch(function (e) { showToast(e.message, true); }); }]
    ];
    qaBindings.forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.addEventListener("click", function () { closeAllPopovers(); pair[1](); });
    });

    var markAllBtn = document.getElementById("acc-notif-mark-all");
    if (markAllBtn) {
      markAllBtn.addEventListener("click", function () {
        adminFetch("/api/admin/notifications/read-all", { method: "POST" })
          .then(function () { return pollNotifications(); })
          .catch(function (e) { showToast(e.message, true); });
      });
    }

    var pwBtn = document.getElementById("acc-change-pw-btn");
    if (pwBtn) pwBtn.addEventListener("click", function () { closeAllPopovers(); openChangePasswordModal(); });

    var discardBtn = document.getElementById("acc-unsaved-discard");
    if (discardBtn) {
      discardBtn.addEventListener("click", function () {
        clearDirty(state.currentTab);
        if (window.AdminMarketplace) window.AdminMarketplace.loadTab(state.currentTab);
      });
    }
    var saveBannerBtn = document.getElementById("acc-unsaved-save");
    if (saveBannerBtn) {
      saveBannerBtn.addEventListener("click", function () {
        if (typeof state.dirtySaveFn === "function") state.dirtySaveFn();
      });
    }
  }

  /* ============================================================
     1. OVERVIEW & PURE-SVG INTERACTIVE CHARTS
     ============================================================ */
  function buildRevenueLineSvg(series) {
    if (!series || !series.length) return '<div class="muted py-3 center">No revenue points in this range.</div>';
    var w = 520;
    var h = 165;
    var padL = 44;
    var padR = 14;
    var padT = 16;
    var padB = 28;
    var maxVal = Math.max.apply(null, series.map(function (s) { return Number(s.revenueEur || 0); }).concat([10]));
    var innerW = w - padL - padR;
    var innerH = h - padT - padB;
    var stepX = series.length > 1 ? innerW / (series.length - 1) : innerW;
    var pts = series.map(function (s, idx) {
      var x = padL + idx * stepX;
      var y = padT + innerH - (Number(s.revenueEur || 0) / maxVal) * innerH;
      return { x: x, y: y, label: s.label, val: Number(s.revenueEur || 0), count: s.count || 0 };
    });
    var pathD = pts.map(function (p, i) { return (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ");
    var areaD = pathD + " L" + pts[pts.length - 1].x.toFixed(1) + "," + (padT + innerH) + " L" + pts[0].x.toFixed(1) + "," + (padT + innerH) + " Z";
    var labels = pts.filter(function (_p, idx) {
      return series.length <= 8 || idx === 0 || idx === Math.floor(series.length / 2) || idx === series.length - 1;
    }).map(function (p) {
      return '<text x="' + p.x.toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle" font-size="10" fill="#64748b">' + esc(p.label) + "</text>";
    }).join("");
    var dots = pts.map(function (p) {
      return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3.5" fill="#1d4ed8"><title>' + esc(p.label) + ": EUR " + p.val.toFixed(2) + " (" + p.count + " orders)</title></circle>";
    }).join("");

    return '<svg viewBox="0 0 ' + w + " " + h + '" style="width:100%;height:auto;display:block;">' +
      '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + innerH) + '" stroke="#e2e8f0" />' +
      '<line x1="' + padL + '" y1="' + (padT + innerH) + '" x2="' + (w - padR) + '" y2="' + (padT + innerH) + '" stroke="#e2e8f0" />' +
      '<text x="' + (padL - 6) + '" y="' + (padT + 8) + '" text-anchor="end" font-size="10" fill="#64748b">€' + Math.round(maxVal) + "</text>" +
      '<text x="' + (padL - 6) + '" y="' + (padT + innerH) + '" text-anchor="end" font-size="10" fill="#64748b">€0</text>' +
      '<path d="' + areaD + '" fill="rgba(29,78,216,0.12)" />' +
      '<path d="' + pathD + '" fill="none" stroke="#1d4ed8" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />' +
      dots + labels +
    "</svg>";
  }

  function buildColumnSvg(series, color) {
    if (!series || !series.length) return '<div class="muted py-3 center">No records yet.</div>';
    var w = 440;
    var h = 150;
    var padL = 28;
    var padB = 26;
    var padT = 14;
    var maxC = Math.max.apply(null, series.map(function (s) { return Number(s.count || 0); }).concat([1]));
    var innerW = w - padL - 12;
    var innerH = h - padT - padB;
    var bw = Math.max(14, (innerW / series.length) * 0.6);
    var gap = innerW / series.length;
    var bars = series.map(function (s, idx) {
      var val = Number(s.count || 0);
      var bh = (val / maxC) * innerH;
      var x = padL + idx * gap + (gap - bw) / 2;
      var y = padT + innerH - bh;
      return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, bh).toFixed(1) + '" rx="4" fill="' + (color || "#059669") + '"><title>' + esc(s.label) + ": " + val + "</title></rect>" +
        '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle" font-size="10" fill="#64748b">' + esc(String(s.label).slice(-5)) + "</text>" +
        '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + Math.max(11, y - 4).toFixed(1) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#334155">' + val + "</text>";
    }).join("");
    return '<svg viewBox="0 0 ' + w + " " + h + '" style="width:100%;height:auto;display:block;">' + bars + "</svg>";
  }

  function buildHorizontalBarsHtml(rows, labelKey, valKey, isMoney) {
    if (!rows || !rows.length) return '<div class="muted py-2" style="font-size:0.82rem;">No completed records in this date window.</div>';
    var maxV = Math.max.apply(null, rows.map(function (r) { return Number(r[valKey] || 0); }).concat([1]));
    return rows.slice(0, 7).map(function (r) {
      var val = Number(r[valKey] || 0);
      var pct = Math.max(4, Math.round((val / maxV) * 100));
      var rightText = isMoney ? fmtEur(val) + " (" + (r.count || 0) + ")" : String(val);
      return '<div class="acc-bar-row">' +
        '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + esc(r[labelKey]) + '">' + esc(r[labelKey]) + "</span>" +
        '<div class="acc-bar-track"><div class="acc-bar-fill" style="width:' + pct + '%;"></div></div>' +
        '<strong class="acc-num" style="font-size:0.78rem;">' + esc(rightText) + "</strong>" +
      "</div>";
    }).join("");
  }

  function loadOverview() {
    var el = document.getElementById("panel-mkt-overview");
    if (!el) return;
    el.innerHTML = skeletonHtml(6);
    var url = "/api/admin/overview?range=" + encodeURIComponent(state.overviewRange);
    if (state.overviewRange === "custom" && state.overviewFrom) {
      url += "&from=" + encodeURIComponent(state.overviewFrom) + "&to=" + encodeURIComponent(state.overviewTo || "");
    }
    adminFetch(url)
      .then(function (data) {
        state.overview = data;
        renderOverview();
      })
      .catch(function (err) {
        el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>";
      });
  }

  function renderOverview() {
    var el = document.getElementById("panel-mkt-overview");
    var data = state.overview;
    if (!el || !data) return;
    var m = data.metrics || {};
    var missing = data.missingStripeProducts || [];
    var byCountry = data.salesByCountry || [];
    var byService = data.salesByService || [];
    var recent = data.recentOrders || [];
    var charts = data.charts || {};
    var perf = charts.paymentPerformance || { paid: 0, pending: 0, failed: 0, refunded: 0, successRatePct: 100 };
    var activeSeries = state.revenueSeriesMode === "monthly"
      ? (charts.monthlyRevenue || [])
      : state.revenueSeriesMode === "weekly"
        ? (charts.weeklyRevenue || [])
        : (charts.dailyRevenue || []);

    var alertHtml = missing.length
      ? '<div class="notice" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.65rem;background:var(--acc-amber-soft);border:1px solid var(--acc-amber-border);color:var(--acc-amber);">' +
          '<div><strong>' + missing.length + ' published service(s) missing Stripe Payment Links</strong>' +
            '<div style="font-size:0.8rem;opacity:0.9;">' + missing.slice(0, 6).map(function (p) { return esc(p.name); }).join(" · ") + (missing.length > 6 ? " +" + (missing.length - 6) + " more" : "") + "</div>" +
          "</div>" +
          '<button type="button" class="btn btn-primary btn-sm" id="ov-fix-links-btn">Configure Stripe Links →</button>' +
        "</div>"
      : '<div class="notice success show">All active published services have valid Stripe Payment Links configured.</div>';

    var kpis = [
      ["Total Revenue (All-Time)", fmtEur(m.totalRevenueEur), "Verified Stripe & paid orders"],
      ["Revenue This Month", fmtEur(m.revenueThisMonthEur), "Current UTC calendar month"],
      ["Successful Payments", String(m.verifiedSalesCount || 0), "Verified paid in selected range"],
      ["Pending Payments", String(m.pendingPaymentsCount || 0), "Awaiting or verification pending"],
      ["Total Customers", String(m.totalCustomersCount || 0), "Unified buyer CRM"],
      ["New Customers", String(m.newCustomersCount || 0), "Joined in selected range"],
      ["Active Applications", String(m.activeApplicationsCount || 0), "Paid & awaiting completion"],
      ["Published Products", String(m.publishedProductsCount || 0), "Live in public catalog"],
      ["Draft Products", String(m.draftProductsCount || 0), "Unpublished or inactive"],
      ["Missing Payment Links", String(m.missingStripeLinksCount || 0), "Needs Stripe URL setup"],
      ["Pending Tasks", String(m.pendingTasksCount || 0), "Open operations tasks"],
      ["Unread Messages", String(m.unreadMessagesCount || 0), "New customer inquiries"]
    ];

    el.innerHTML =
      '<div class="acc-page-head">' +
        '<div><h2>Business Overview &amp; Live Analytics</h2><p>Real-time SQLite ledger metrics across orders, Stripe checkouts, CRM customers, and operations.</p></div>' +
        '<div style="display:flex;gap:0.45rem;flex-wrap:wrap;align-items:center;">' +
          '<select id="ov-date-range" style="width:auto;">' +
            '<option value="all"' + (state.overviewRange === "all" ? " selected" : "") + '>All Time</option>' +
            '<option value="today"' + (state.overviewRange === "today" ? " selected" : "") + '>Today</option>' +
            '<option value="7d"' + (state.overviewRange === "7d" ? " selected" : "") + '>Last 7 Days</option>' +
            '<option value="month"' + (state.overviewRange === "month" ? " selected" : "") + '>This Month</option>' +
            '<option value="last_month"' + (state.overviewRange === "last_month" ? " selected" : "") + '>Last Month</option>' +
            '<option value="year"' + (state.overviewRange === "year" ? " selected" : "") + '>This Year</option>' +
            '<option value="custom"' + (state.overviewRange === "custom" ? " selected" : "") + '>Custom Range</option>' +
          "</select>" +
          (state.overviewRange === "custom"
            ? '<input type="date" id="ov-from" value="' + esc(state.overviewFrom) + '" style="width:auto;"><input type="date" id="ov-to" value="' + esc(state.overviewTo) + '" style="width:auto;"><button type="button" class="btn btn-primary btn-xs" id="ov-apply-custom">Apply</button>'
            : "") +
          '<button type="button" class="btn btn-outline btn-sm" id="ov-refresh-btn">↻ Refresh</button>' +
        "</div>" +
      "</div>" +
      alertHtml +
      '<div class="acc-kpi-grid">' +
        kpis.map(function (k) {
          return '<div class="acc-kpi-card"><span class="acc-kpi-label">' + esc(k[0]) + '</span><strong class="acc-kpi-value">' + esc(k[1]) + '</strong><span class="acc-kpi-sub">' + esc(k[2]) + "</span></div>";
        }).join("") +
      "</div>" +
      '<div class="acc-charts-grid">' +
        '<div class="acc-chart-card">' +
          '<div class="acc-chart-head"><h3>Revenue Trend (EUR)</h3><div style="display:flex;gap:0.25rem;">' +
            '<button type="button" class="btn btn-xs ' + (state.revenueSeriesMode === "daily" ? "btn-primary" : "btn-outline") + '" data-rev-mode="daily">Daily</button>' +
            '<button type="button" class="btn btn-xs ' + (state.revenueSeriesMode === "weekly" ? "btn-primary" : "btn-outline") + '" data-rev-mode="weekly">Weekly</button>' +
            '<button type="button" class="btn btn-xs ' + (state.revenueSeriesMode === "monthly" ? "btn-primary" : "btn-outline") + '" data-rev-mode="monthly">Monthly</button>' +
          "</div></div>" +
          buildRevenueLineSvg(activeSeries) +
        "</div>" +
        '<div class="acc-chart-card"><div class="acc-chart-head"><h3>Customer Acquisition (6 Months)</h3></div>' + buildColumnSvg(charts.customerAcquisition || [], "#059669") + "</div>" +
        '<div class="acc-chart-card"><div class="acc-chart-head"><h3>Revenue by Study Destination</h3></div>' + buildHorizontalBarsHtml(byCountry, "countryName", "revenueEur", true) + "</div>" +
        '<div class="acc-chart-card"><div class="acc-chart-head"><h3>Best-Selling Services</h3></div>' + buildHorizontalBarsHtml(byService, "productName", "revenueEur", true) + "</div>" +
        '<div class="acc-chart-card"><div class="acc-chart-head"><h3>Order Delivery Status</h3></div>' + buildHorizontalBarsHtml(charts.orderStatusBreakdown || [], "status", "count", false) + "</div>" +
        '<div class="acc-chart-card"><div class="acc-chart-head"><h3>Payment Performance</h3><strong>' + esc(perf.successRatePct) + '% Success</strong></div>' +
          buildHorizontalBarsHtml([
            { label: "Paid / Verified", count: perf.paid || 0 },
            { label: "Pending", count: perf.pending || 0 },
            { label: "Failed", count: perf.failed || 0 },
            { label: "Refunded", count: perf.refunded || 0 }
          ], "label", "count", false) +
        "</div>" +
      "</div>" +
      '<div class="panel" style="margin-bottom:0;">' +
        '<div class="acc-chart-head"><h3>Recent Orders</h3><button type="button" class="btn btn-outline btn-xs" id="ov-all-orders-btn">View All Orders →</button></div>' +
        '<div class="table-wrap"><table class="data"><thead><tr><th>Order Ref</th><th>Customer</th><th>Service</th><th>Country</th><th>Amount</th><th>Payment</th><th>Delivery</th><th>Date</th></tr></thead><tbody>' +
          (recent.length ? recent.map(function (o) {
            return '<tr><td class="acc-mono"><strong>' + esc(o.orderRef) + "</strong></td><td>" + esc(o.customerName || o.customerEmail) + "</td><td>" + esc(o.productName) + "</td><td>" + esc(o.countryName) + '</td><td class="acc-num"><strong>' + fmtEur(o.amountEur) + "</strong></td><td>" + paymentBadge(o.paymentStatus) + "</td><td>" + deliveryBadge(o.deliveryStatus) + "</td><td>" + fmtDate(o.createdAt) + "</td></tr>";
          }).join("") : '<tr><td colspan="8" class="muted center py-3">No orders in selected date range.</td></tr>') +
        "</tbody></table></div>" +
      "</div>";

    var fixBtn = document.getElementById("ov-fix-links-btn");
    if (fixBtn) fixBtn.addEventListener("click", function () { if (typeof switchTab === "function") switchTab("mkt-stripe"); });
    var allOrdersBtn = document.getElementById("ov-all-orders-btn");
    if (allOrdersBtn) allOrdersBtn.addEventListener("click", function () { if (typeof switchTab === "function") switchTab("mkt-orders"); });
    document.getElementById("ov-refresh-btn").addEventListener("click", loadOverview);
    document.getElementById("ov-date-range").addEventListener("change", function (e) {
      state.overviewRange = e.target.value;
      if (state.overviewRange !== "custom") loadOverview();
      else renderOverview();
    });
    var applyCustom = document.getElementById("ov-apply-custom");
    if (applyCustom) {
      applyCustom.addEventListener("click", function () {
        state.overviewFrom = document.getElementById("ov-from").value;
        state.overviewTo = document.getElementById("ov-to").value;
        loadOverview();
      });
    }
    el.querySelectorAll("[data-rev-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.revenueSeriesMode = btn.getAttribute("data-rev-mode");
        renderOverview();
      });
    });
  }

  /* ============================================================
     2. ACTIVITY FEED & NOTIFICATIONS CENTER
     ============================================================ */
  function loadActivityTab() {
    var el = document.getElementById("panel-mkt-activity");
    if (!el) return;
    el.innerHTML = skeletonHtml(5);
    adminFetch("/api/admin/activity?limit=100")
      .then(function (data) {
        state.activity = data;
        var feed = data.feed || [];
        var webhooks = data.webhooks || [];
        el.innerHTML =
          '<div class="acc-page-head"><div><h2>Real-Time Activity Feed</h2><p>Chronological stream of staff edits, orders, support requests, and Stripe webhooks.</p></div>' +
          '<button type="button" class="btn btn-outline btn-sm" id="act-refresh">↻ Refresh</button></div>' +
          '<div class="grid-2">' +
            '<div class="panel" style="margin:0;"><h3 style="margin-top:0;">Unified Event Stream</h3><div class="table-wrap"><table class="data"><thead><tr><th>Type</th><th>Event</th><th>Actor</th><th>Time</th></tr></thead><tbody>' +
              (feed.length ? feed.map(function (f) {
                return "<tr><td>" + statusPill(f.kind, f.kind === "webhook" ? "amber" : f.kind === "order" ? "green" : "blue") + "</td><td><strong>" + esc(f.title) + '</strong><div class="muted" style="font-size:0.75rem;">' + esc(f.detail) + "</div></td><td>" + esc(f.actor) + "</td><td>" + fmtDate(f.createdAt) + "</td></tr>";
              }).join("") : '<tr><td colspan="4" class="muted center py-3">No recent activity.</td></tr>') +
            "</tbody></table></div></div>" +
            '<div class="panel" style="margin:0;"><h3 style="margin-top:0;">Stripe Webhook Events</h3><div class="table-wrap"><table class="data"><thead><tr><th>Event</th><th>Status</th><th>Summary</th><th>Processed</th></tr></thead><tbody>' +
              (webhooks.length ? webhooks.map(function (w) {
                return '<tr><td class="acc-mono">' + esc(w.eventType) + "</td><td>" + statusPill(w.status, "green") + "</td><td>" + esc(w.payloadSummary) + "</td><td>" + fmtDate(w.processedAt) + "</td></tr>";
              }).join("") : '<tr><td colspan="4" class="muted center py-3">No webhook events received yet.</td></tr>') +
            "</tbody></table></div></div>" +
          "</div>";
        document.getElementById("act-refresh").addEventListener("click", loadActivityTab);
      })
      .catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function loadNotificationsTab() {
    var el = document.getElementById("panel-mkt-notifications");
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    pollNotifications().then(function () {
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Notification Center (' + state.unreadCount + ' Unread)</h2><p>Operational alerts for orders, Stripe payments, refunds, and customer requests.</p></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="ntf-page-mark-all">Mark All Read</button></div>' +
        '<div class="table-wrap"><table class="data"><thead><tr><th>Severity</th><th>Title &amp; Message</th><th>Created</th><th>Action</th></tr></thead><tbody>' +
          (state.notifications.length ? state.notifications.map(function (n) {
            return "<tr><td>" + statusPill(n.type, n.severity === "error" ? "red" : n.severity === "warning" ? "amber" : n.severity === "success" ? "green" : "blue") +
              "</td><td><strong>" + esc(n.title) + '</strong><div class="muted" style="font-size:0.78rem;">' + esc(n.message) + "</div></td><td>" + fmtDate(n.createdAt) + "</td>" +
              '<td><div style="display:flex;gap:0.35rem;">' +
                '<button type="button" class="btn btn-outline btn-xs ntf-open" data-tab="' + esc(n.linkTab || "mkt-overview") + '" data-id="' + esc(n.id) + '">Open</button>' +
                (n.read ? "" : '<button type="button" class="btn btn-outline btn-xs ntf-read" data-id="' + esc(n.id) + '">Mark Read</button>') +
              "</div></td></tr>";
          }).join("") : '<tr><td colspan="4" class="muted center py-3">No notifications recorded.</td></tr>') +
        "</tbody></table></div>";
      document.getElementById("ntf-page-mark-all").addEventListener("click", function () {
        adminFetch("/api/admin/notifications/read-all", { method: "POST" }).then(loadNotificationsTab);
      });
      el.querySelectorAll(".ntf-read").forEach(function (b) {
        b.addEventListener("click", function () {
          adminFetch("/api/admin/notifications/" + encodeURIComponent(b.getAttribute("data-id")) + "/read", { method: "POST" }).then(loadNotificationsTab);
        });
      });
      el.querySelectorAll(".ntf-open").forEach(function (b) {
        b.addEventListener("click", function () {
          adminFetch("/api/admin/notifications/" + encodeURIComponent(b.getAttribute("data-id")) + "/read", { method: "POST" }).catch(function () {});
          if (typeof switchTab === "function") switchTab(b.getAttribute("data-tab"));
        });
      });
    });
  }

  /* ============================================================
     3. PRODUCTS CATALOG, MODAL, & 7-STEP PRODUCT CREATION WIZARD
     ============================================================ */
  function loadProductsTab() {
    var el = document.getElementById("panel-mkt-products");
    if (!el) return;
    el.innerHTML = skeletonHtml(5);
    loadCatalogPrerequisites()
      .then(renderProductsTab)
      .catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function renderProductsTab() {
    var el = document.getElementById("panel-mkt-products");
    if (!el) return;
    var pf = state.productFilter;
    var list = state.products.filter(function (p) {
      if (!pf.showArchived && p.archived) return false;
      if (pf.category && p.categoryId !== pf.category) return false;
      if (pf.country && p.countrySlugs.indexOf(pf.country) === -1) return false;
      if (pf.q && (p.name + " " + p.shortDesc + " " + p.slug).toLowerCase().indexOf(pf.q.toLowerCase()) === -1) return false;
      return true;
    });

    el.innerHTML =
      '<div class="acc-page-head">' +
        '<div><h2>All Service Products (' + list.length + ')</h2><p>Manage service deliverables, pricing, discount tiers, country overrides, and live publication status.</p></div>' +
        '<div style="display:flex;gap:0.45rem;flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-outline btn-sm" id="prod-open-wizard">✦ 7-Step Creation Wizard</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="prod-quick-add">+ Quick Add Product</button>' +
        "</div>" +
      "</div>" +
      '<div class="acc-filter-bar">' +
        '<input type="text" id="prod-f-q" placeholder="Search services..." value="' + esc(pf.q) + '" style="min-width:210px;">' +
        '<select id="prod-f-cat"><option value="">All Categories</option>' +
          state.categories.map(function (c) { return '<option value="' + esc(c.id) + '"' + (pf.category === c.id ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") +
        "</select>" +
        '<select id="prod-f-cty"><option value="">All Countries</option>' +
          state.countries.map(function (c) { return '<option value="' + esc(c.slug) + '"' + (pf.country === c.slug ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") +
        "</select>" +
        '<label style="display:flex;align-items:center;gap:0.35rem;font-size:0.8rem;"><input type="checkbox" id="prod-f-arch"' + (pf.showArchived ? " checked" : "") + ' style="width:auto;"> Show Archived</label>' +
      "</div>" +
      '<div class="table-wrap"><table class="data"><thead><tr><th>Order</th><th>Service</th><th>Category</th><th>Price (EUR)</th><th>Stripe Link</th><th>Countries</th><th>Status</th><th style="text-align:right;">Actions</th></tr></thead><tbody>' +
        (list.length ? list.map(function (p) {
          var cat = state.categories.find(function (c) { return c.id === p.categoryId; });
          var priceHtml = p.discountPriceEur != null
            ? '<span style="text-decoration:line-through;opacity:0.55;">' + fmtEur(p.priceEur) + "</span> <strong>" + fmtEur(p.discountPriceEur) + "</strong>"
            : "<strong>" + fmtEur(p.priceEur) + "</strong>";
          return "<tr>" +
            '<td class="acc-num muted">#' + esc(p.sortOrder != null ? p.sortOrder : 100) + "</td>" +
            '<td><strong>' + esc(p.name) + '</strong>' + (p.badgeLabel ? " " + statusPill(p.badgeLabel, "blue") : "") + '<div class="muted" style="font-size:0.75rem;">' + esc(p.shortDesc) + "</div></td>" +
            "<td>" + esc(cat ? cat.name : p.categoryId) + "</td>" +
            '<td class="acc-num">' + priceHtml + "</td>" +
            "<td>" + (p.stripeLinkValid ? statusPill("Configured", "green") : statusPill("Missing Link", "amber")) + "</td>" +
            '<td style="font-size:0.76rem;">' + esc((p.countrySlugs || []).join(", ")) + "</td>" +
            "<td>" + (p.archived ? statusPill("Archived", "slate") : p.active && p.published ? statusPill("Published", "green") : statusPill("Draft", "amber")) + "</td>" +
            '<td style="text-align:right;white-space:nowrap;">' +
              '<a href="/services/' + esc(p.slug) + '" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-xs">Preview ↗</a> ' +
              (!p.archived ? '<button type="button" class="btn btn-outline btn-xs prod-pub" data-id="' + esc(p.id) + '" data-pub="' + (p.published ? "0" : "1") + '">' + (p.published ? "Unpublish" : "Publish") + "</button> " : "") +
              '<button type="button" class="btn btn-outline btn-xs prod-edit" data-id="' + esc(p.id) + '">Edit</button> ' +
              '<button type="button" class="btn btn-outline btn-xs prod-dup" data-id="' + esc(p.id) + '">Duplicate</button> ' +
              '<button type="button" class="btn btn-outline btn-xs prod-arch" data-id="' + esc(p.id) + '" data-arch="' + (p.archived ? "0" : "1") + '">' + (p.archived ? "Restore" : "Archive") + "</button> " +
              '<button type="button" class="btn btn-danger btn-xs prod-del" data-id="' + esc(p.id) + '">Delete</button>' +
            "</td></tr>";
        }).join("") : '<tr><td colspan="8" class="muted center py-3">No matching service products.</td></tr>') +
      "</tbody></table></div>";

    document.getElementById("prod-open-wizard").addEventListener("click", function () { if (typeof switchTab === "function") switchTab("mkt-add-product"); });
    document.getElementById("prod-quick-add").addEventListener("click", function () { openProductModal(null); });
    document.getElementById("prod-f-q").addEventListener("input", function (e) { pf.q = e.target.value; renderProductsTab(); });
    document.getElementById("prod-f-cat").addEventListener("change", function (e) { pf.category = e.target.value; renderProductsTab(); });
    document.getElementById("prod-f-cty").addEventListener("change", function (e) { pf.country = e.target.value; renderProductsTab(); });
    document.getElementById("prod-f-arch").addEventListener("change", function (e) { pf.showArchived = e.target.checked; renderProductsTab(); });

    el.querySelectorAll(".prod-edit").forEach(function (b) {
      b.addEventListener("click", function () {
        var prod = state.products.find(function (x) { return x.id === b.getAttribute("data-id"); });
        if (prod) openProductModal(prod);
      });
    });
    el.querySelectorAll(".prod-pub").forEach(function (b) {
      b.addEventListener("click", function () {
        var prod = state.products.find(function (x) { return x.id === b.getAttribute("data-id"); });
        if (!prod) return;
        var nextPub = b.getAttribute("data-pub") === "1";
        adminFetch("/api/admin/products", {
          method: "POST",
          body: JSON.stringify({
            id: prod.id,
            name: prod.name,
            priceEur: prod.priceEur,
            discountPriceEur: prod.discountPriceEur,
            categoryId: prod.categoryId,
            published: nextPub,
            active: nextPub ? true : prod.active
          })
        }).then(function () { showToast(nextPub ? "Service published live." : "Service moved to Draft."); loadProductsTab(); })
          .catch(function (err) { showToast(err.message, true); });
      });
    });
    el.querySelectorAll(".prod-dup").forEach(function (b) {
      b.addEventListener("click", function () {
        adminFetch("/api/admin/products/" + encodeURIComponent(b.getAttribute("data-id")) + "/duplicate", { method: "POST" })
          .then(function () { showToast("Product duplicated."); loadProductsTab(); })
          .catch(function (err) { showToast(err.message, true); });
      });
    });
    el.querySelectorAll(".prod-arch").forEach(function (b) {
      b.addEventListener("click", function () {
        var arch = b.getAttribute("data-arch") === "1";
        adminFetch("/api/admin/products/" + encodeURIComponent(b.getAttribute("data-id")) + "/archive", {
          method: "POST",
          body: JSON.stringify({ archived: arch })
        }).then(function () { showToast(arch ? "Product archived." : "Product restored."); loadProductsTab(); })
          .catch(function (err) { showToast(err.message, true); });
      });
    });
    el.querySelectorAll(".prod-del").forEach(function (b) {
      b.addEventListener("click", function () {
        var pid = b.getAttribute("data-id");
        var prod = state.products.find(function (x) { return x.id === pid; });
        openConfirmModal(
          "Delete Service Product",
          "Permanently delete \"" + (prod ? prod.name : pid) + "\"? Services with existing orders cannot be deleted and should be archived instead.",
          "Delete Permanently",
          function () {
            adminFetch("/api/admin/products/" + encodeURIComponent(pid), { method: "DELETE" })
              .then(function () { showToast("Service product deleted."); loadProductsTab(); })
              .catch(function (err) { showToast(err.message, true); });
          }
        );
      });
    });
  }

  function openProductModal(prod) {
    var modal = document.getElementById("mkt-product-modal");
    if (!modal) return;
    var p = prod || {
      id: "", name: "", slug: "", shortDesc: "", fullDesc: "", priceEur: 145, discountPriceEur: null, countryPrices: {},
      categoryId: (state.categories[0] && state.categories[0].id) || "cat_profile-assessment",
      countrySlugs: state.countries.map(function (c) { return c.slug; }),
      imageUrl: "", stripePaymentLink: "", countryPaymentLinks: {}, processingTime: "5-7 business days",
      badgeLabel: "", deliverables: [], requirements: [], processSteps: [], exclusions: "", refundPolicy: "",
      faqs: [], onboardingInstructions: "", sortOrder: 100, active: true, published: true, featured: false
    };

    var countryChecks = state.countries.map(function (c) {
      var chk = (p.countrySlugs || []).indexOf(c.slug) !== -1 ? " checked" : "";
      var cPrice = p.countryPrices && p.countryPrices[c.slug] != null ? p.countryPrices[c.slug] : "";
      var cLink = p.countryPaymentLinks && p.countryPaymentLinks[c.slug] ? p.countryPaymentLinks[c.slug] : "";
      return '<div style="display:grid;grid-template-columns:170px 120px 1fr;align-items:center;gap:0.45rem;padding:0.25rem 0;">' +
        '<label style="display:flex;align-items:center;gap:0.35rem;font-size:0.8rem;margin:0;"><input type="checkbox" class="pm-cty-chk" value="' + esc(c.slug) + '"' + chk + ' style="width:auto;"> ' + esc(c.name) + "</label>" +
        '<input type="number" step="0.01" class="pm-cty-price" data-cslug="' + esc(c.slug) + '" value="' + esc(cPrice) + '" placeholder="Price €" style="padding:0.25rem 0.45rem;font-size:0.78rem;">' +
        '<input type="url" class="pm-cty-link" data-cslug="' + esc(c.slug) + '" value="' + esc(cLink) + '" placeholder="Optional country Stripe URL (https://buy.stripe.com/...)" style="padding:0.25rem 0.45rem;font-size:0.78rem;">' +
      "</div>";
    }).join("");

    modal.innerHTML =
      '<div class="modal" style="width:min(860px,100%);">' +
        '<button type="button" class="modal-close" id="pm-close">✕</button>' +
        '<h3 style="margin:0 0 0.85rem;">' + (p.id ? "Edit Service Product" : "Create Service Product") + "</h3>" +
        '<form id="pm-form">' +
          '<div class="form-row">' +
            '<div class="field"><label>Product Name *</label><input type="text" id="pm-name" value="' + esc(p.name) + '" required></div>' +
            '<div class="field"><label>URL Slug</label><input type="text" id="pm-slug" value="' + esc(p.slug) + '" placeholder="auto-generated-from-name"></div>' +
            '<div class="field"><label>Category</label><select id="pm-cat">' +
              state.categories.map(function (c) { return '<option value="' + esc(c.id) + '"' + (p.categoryId === c.id ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") +
            "</select></div>" +
          "</div>" +
          '<div class="form-row">' +
            '<div class="field"><label>Regular Price (EUR) *</label><input type="number" step="0.01" id="pm-price" value="' + esc(p.priceEur) + '" required></div>' +
            '<div class="field"><label>Discount Price (EUR, optional)</label><input type="number" step="0.01" id="pm-disc" value="' + esc(p.discountPriceEur != null ? p.discountPriceEur : "") + '" placeholder="Leave blank if none"></div>' +
            '<div class="field"><label>Badge</label><select id="pm-badge">' +
              ["", "Popular", "Recommended", "Best Value", "New Service"].map(function (b) { return '<option value="' + esc(b) + '"' + (p.badgeLabel === b ? " selected" : "") + ">" + (b || "None") + "</option>"; }).join("") +
            "</select></div>" +
            '<div class="field"><label>Display Order</label><input type="number" id="pm-sort" value="' + esc(p.sortOrder != null ? p.sortOrder : 100) + '"></div>' +
          "</div>" +
          '<div class="form-row">' +
            '<div class="field"><label>Default Stripe Payment Link</label><input type="url" id="pm-stripe" value="' + esc(p.stripePaymentLink) + '" placeholder="https://buy.stripe.com/..."></div>' +
            '<div class="field"><label>Processing Time</label><input type="text" id="pm-proc" value="' + esc(p.processingTime) + '"></div>' +
          "</div>" +
          '<div class="field"><label>Short Summary</label><input type="text" id="pm-short" value="' + esc(p.shortDesc) + '"></div>' +
          '<div class="field"><label>Full Description</label><textarea id="pm-full" rows="3">' + esc(p.fullDesc) + "</textarea></div>" +
          '<div class="form-row">' +
            '<div class="field"><label>Deliverables (one per line)</label><textarea id="pm-deliv" rows="3">' + esc((p.deliverables || []).join("\n")) + "</textarea></div>" +
            '<div class="field"><label>Requirements (one per line)</label><textarea id="pm-req" rows="3">' + esc((p.requirements || []).join("\n")) + "</textarea></div>" +
          "</div>" +
          '<div class="field"><label>Countries, Price Overrides &amp; Per-Country Stripe Links</label><div style="max-height:190px;overflow-y:auto;border:1px solid var(--acc-border);border-radius:7px;padding:0.5rem;">' + countryChecks + "</div></div>" +
          '<div style="display:flex;gap:1.25rem;flex-wrap:wrap;margin-bottom:0.85rem;font-size:0.84rem;">' +
            '<label><input type="checkbox" id="pm-active"' + (p.active ? " checked" : "") + ' style="width:auto;"> Active</label>' +
            '<label><input type="checkbox" id="pm-pub"' + (p.published ? " checked" : "") + ' style="width:auto;"> Published on Storefront</label>' +
            '<label><input type="checkbox" id="pm-feat"' + (p.featured ? " checked" : "") + ' style="width:auto;"> Featured</label>' +
            '<label><input type="checkbox" id="pm-allow-low" style="width:auto;"> Admin Min-Price Override</label>' +
          "</div>" +
          '<div style="display:flex;justify-content:flex-end;gap:0.5rem;">' +
            '<button type="button" class="btn btn-outline btn-sm" id="pm-cancel">Cancel</button>' +
            '<button type="submit" class="btn btn-primary btn-sm">Save Product</button>' +
          "</div>" +
        "</form>" +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("pm-close").addEventListener("click", close);
    document.getElementById("pm-cancel").addEventListener("click", close);
    document.getElementById("pm-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var countrySlugs = [];
      modal.querySelectorAll(".pm-cty-chk:checked").forEach(function (c) { countrySlugs.push(c.value); });
      var countryPrices = {};
      modal.querySelectorAll(".pm-cty-price").forEach(function (inp) {
        if (inp.value !== "") countryPrices[inp.getAttribute("data-cslug")] = Number(inp.value);
      });
      var countryPaymentLinks = {};
      modal.querySelectorAll(".pm-cty-link").forEach(function (inp) {
        var val = inp.value.trim();
        if (val) countryPaymentLinks[inp.getAttribute("data-cslug")] = val;
      });
      var discRaw = document.getElementById("pm-disc").value.trim();
      var sortRaw = Number(document.getElementById("pm-sort").value);
      var payload = {
        id: p.id || undefined,
        name: document.getElementById("pm-name").value.trim(),
        slug: document.getElementById("pm-slug").value.trim() || undefined,
        categoryId: document.getElementById("pm-cat").value,
        priceEur: Number(document.getElementById("pm-price").value),
        discountPriceEur: discRaw === "" ? null : Number(discRaw),
        countryPrices: countryPrices,
        badgeLabel: document.getElementById("pm-badge").value,
        sortOrder: isFinite(sortRaw) ? sortRaw : 100,
        stripePaymentLink: document.getElementById("pm-stripe").value.trim(),
        countryPaymentLinks: countryPaymentLinks,
        processingTime: document.getElementById("pm-proc").value.trim(),
        shortDesc: document.getElementById("pm-short").value.trim(),
        fullDesc: document.getElementById("pm-full").value.trim(),
        deliverables: document.getElementById("pm-deliv").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
        requirements: document.getElementById("pm-req").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
        countrySlugs: countrySlugs,
        active: document.getElementById("pm-active").checked,
        published: document.getElementById("pm-pub").checked,
        featured: document.getElementById("pm-feat").checked,
        allowBelowMinPrice: document.getElementById("pm-allow-low").checked
      };
      adminFetch("/api/admin/products", { method: "POST", body: JSON.stringify(payload) })
        .then(function () { showToast("Service product saved."); close(); loadProductsTab(); })
        .catch(function (err) { showToast(err.message, true); });
    });
  }

  function loadAddProductWizard() {
    var el = document.getElementById("panel-mkt-add-product");
    if (!el) return;
    if (!state.countries.length || !state.categories.length) {
      el.innerHTML = skeletonHtml(4);
      loadCatalogPrerequisites().then(loadAddProductWizard).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
      return;
    }
    if (!state.wizardDraft) {
      state.wizardDraft = {
        name: "", slug: "", categoryId: (state.categories[0] && state.categories[0].id) || "cat_profile-assessment",
        shortDesc: "", fullDesc: "", priceEur: 145, discountPriceEur: "", countrySlugs: ["czech-republic"],
        countryPrices: {}, deliverables: "", requirements: "", processSteps: "", processingTime: "5-7 business days",
        exclusions: "", refundPolicy: "", onboardingInstructions: "", stripePaymentLink: "", badgeLabel: "", imageUrl: "",
        active: true, published: true, featured: false
      };
      state.wizardStep = 1;
    }

    var steps = ["1. Basics", "2. Pricing", "3. Countries", "4. Deliverables", "5. Stripe Link", "6. FAQ & Policy", "7. Review & Publish"];
    var d = state.wizardDraft;

    function syncStepFromDom() {
      var g = function (id) { var n = document.getElementById(id); return n ? n.value : null; };
      if (state.wizardStep === 1) {
        d.name = g("wz-name") != null ? g("wz-name") : d.name;
        d.slug = g("wz-slug") != null ? g("wz-slug") : d.slug;
        d.categoryId = g("wz-cat") || d.categoryId;
        d.shortDesc = g("wz-short") != null ? g("wz-short") : d.shortDesc;
        d.fullDesc = g("wz-full") != null ? g("wz-full") : d.fullDesc;
      } else if (state.wizardStep === 2) {
        d.priceEur = Number(g("wz-price") || d.priceEur);
        d.discountPriceEur = g("wz-disc") != null ? g("wz-disc") : d.discountPriceEur;
        d.badgeLabel = g("wz-badge") != null ? g("wz-badge") : d.badgeLabel;
        d.processingTime = g("wz-proc") != null ? g("wz-proc") : d.processingTime;
      } else if (state.wizardStep === 3) {
        var picked = [];
        el.querySelectorAll(".wz-cty:checked").forEach(function (c) { picked.push(c.value); });
        d.countrySlugs = picked;
        var cp = {};
        el.querySelectorAll(".wz-cty-price").forEach(function (inp) {
          if (inp.value !== "") cp[inp.getAttribute("data-cslug")] = Number(inp.value);
        });
        d.countryPrices = cp;
      } else if (state.wizardStep === 4) {
        d.deliverables = g("wz-deliv") != null ? g("wz-deliv") : d.deliverables;
        d.requirements = g("wz-req") != null ? g("wz-req") : d.requirements;
        d.processSteps = g("wz-steps") != null ? g("wz-steps") : d.processSteps;
      } else if (state.wizardStep === 5) {
        d.stripePaymentLink = g("wz-stripe") != null ? g("wz-stripe") : d.stripePaymentLink;
        d.imageUrl = g("wz-img") != null ? g("wz-img") : d.imageUrl;
      } else if (state.wizardStep === 6) {
        d.exclusions = g("wz-excl") != null ? g("wz-excl") : d.exclusions;
        d.refundPolicy = g("wz-refund") != null ? g("wz-refund") : d.refundPolicy;
        d.onboardingInstructions = g("wz-onboard") != null ? g("wz-onboard") : d.onboardingInstructions;
      } else if (state.wizardStep === 7) {
        var pub = document.getElementById("wz-pub");
        var feat = document.getElementById("wz-feat");
        if (pub) d.published = pub.checked;
        if (feat) d.featured = feat.checked;
      }
    }

    var bodyHtml = "";
    if (state.wizardStep === 1) {
      bodyHtml =
        '<div class="form-row"><div class="field"><label>Service Title *</label><input type="text" id="wz-name" value="' + esc(d.name) + '" placeholder="e.g. Czech University Recognition & Apostille"></div>' +
        '<div class="field"><label>URL Slug</label><input type="text" id="wz-slug" value="' + esc(d.slug) + '" placeholder="auto-from-title"></div>' +
        '<div class="field"><label>Category</label><select id="wz-cat">' + state.categories.map(function (c) { return '<option value="' + esc(c.id) + '"' + (d.categoryId === c.id ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") + "</select></div></div>" +
        '<div class="field"><label>Short Marketing Pitch</label><input type="text" id="wz-short" value="' + esc(d.shortDesc) + '"></div>' +
        '<div class="field"><label>Detailed Service Overview</label><textarea id="wz-full" rows="4">' + esc(d.fullDesc) + "</textarea></div>";
    } else if (state.wizardStep === 2) {
      bodyHtml =
        '<div class="form-row"><div class="field"><label>Regular Price (EUR) *</label><input type="number" step="0.01" id="wz-price" value="' + esc(d.priceEur) + '"></div>' +
        '<div class="field"><label>Promotional Discount Price (EUR)</label><input type="number" step="0.01" id="wz-disc" value="' + esc(d.discountPriceEur) + '"></div>' +
        '<div class="field"><label>Highlight Badge</label><select id="wz-badge">' + ["", "Popular", "Recommended", "Best Value", "New Service"].map(function (b) { return '<option value="' + esc(b) + '"' + (d.badgeLabel === b ? " selected" : "") + ">" + (b || "None") + "</option>"; }).join("") + "</select></div></div>" +
        '<div class="field"><label>Standard Processing Timeframe</label><input type="text" id="wz-proc" value="' + esc(d.processingTime) + '"></div>';
    } else if (state.wizardStep === 3) {
      bodyHtml = '<p class="muted" style="font-size:0.84rem;">Select available study destinations and optional country-specific EUR overrides.</p>' +
        state.countries.map(function (c) {
          var chk = d.countrySlugs.indexOf(c.slug) !== -1 ? " checked" : "";
          var cp = d.countryPrices[c.slug] != null ? d.countryPrices[c.slug] : "";
          return '<div style="display:flex;align-items:center;justify-content:space-between;padding:0.4rem 0;border-bottom:1px solid var(--acc-border);">' +
            '<label style="display:flex;align-items:center;gap:0.45rem;margin:0;"><input type="checkbox" class="wz-cty" value="' + esc(c.slug) + '"' + chk + ' style="width:auto;"> ' + esc(c.flag + " " + c.name) + "</label>" +
            '<input type="number" step="0.01" class="wz-cty-price" data-cslug="' + esc(c.slug) + '" value="' + esc(cp) + '" placeholder="Override EUR" style="width:150px;">' +
          "</div>";
        }).join("");
    } else if (state.wizardStep === 4) {
      bodyHtml =
        '<div class="field"><label>Included Deliverables (one per line)</label><textarea id="wz-deliv" rows="4">' + esc(d.deliverables) + "</textarea></div>" +
        '<div class="field"><label>Student Requirements (one per line)</label><textarea id="wz-req" rows="4">' + esc(d.requirements) + "</textarea></div>" +
        '<div class="field"><label>Onboarding Step Sequence (one per line)</label><textarea id="wz-steps" rows="3">' + esc(d.processSteps) + "</textarea></div>";
    } else if (state.wizardStep === 5) {
      bodyHtml =
        '<div class="field"><label>Stripe Payment Link (https://buy.stripe.com/...)</label><input type="url" id="wz-stripe" value="' + esc(d.stripePaymentLink) + '" placeholder="https://buy.stripe.com/..."></div>' +
        '<div class="field"><label>Product Card Image URL</label><div style="display:flex;gap:0.5rem;"><input type="text" id="wz-img" value="' + esc(d.imageUrl) + '" style="flex:1;"><input type="file" id="wz-img-upload" accept="image/png,image/jpeg,image/webp" style="width:auto;"></div></div>';
    } else if (state.wizardStep === 6) {
      bodyHtml =
        '<div class="field"><label>Exclusions</label><textarea id="wz-excl" rows="2">' + esc(d.exclusions) + "</textarea></div>" +
        '<div class="field"><label>Refund Policy Note</label><textarea id="wz-refund" rows="2">' + esc(d.refundPolicy) + "</textarea></div>" +
        '<div class="field"><label>Post-Purchase Onboarding Instructions</label><textarea id="wz-onboard" rows="3">' + esc(d.onboardingInstructions) + "</textarea></div>";
    } else {
      bodyHtml =
        '<div class="panel" style="background:var(--acc-surface-2);">' +
          '<h4 style="margin-top:0;">Ready to Create: ' + esc(d.name || "(Untitled Service)") + "</h4>" +
          '<dl class="kv"><dt>Regular Price</dt><dd>' + fmtEur(d.priceEur) + "</dd>" +
          "<dt>Discount Price</dt><dd>" + (d.discountPriceEur ? fmtEur(d.discountPriceEur) : "None") + "</dd>" +
          "<dt>Countries</dt><dd>" + esc(d.countrySlugs.join(", ")) + "</dd>" +
          "<dt>Stripe Link</dt><dd>" + esc(d.stripePaymentLink || "Not configured yet (saves as Draft-ready)") + "</dd></dl>" +
          '<div style="display:flex;gap:1.25rem;margin-top:0.85rem;">' +
            '<label><input type="checkbox" id="wz-pub"' + (d.published ? " checked" : "") + ' style="width:auto;"> Publish Immediately</label>' +
            '<label><input type="checkbox" id="wz-feat"' + (d.featured ? " checked" : "") + ' style="width:auto;"> Feature on Homepage</label>' +
          "</div>" +
        "</div>";
    }

    el.innerHTML =
      '<div class="acc-page-head"><div><h2>Add New Service Product Wizard</h2><p>Step-by-step product builder with validation, pricing rules, and Stripe checkout setup.</p></div></div>' +
      '<div class="acc-wizard-steps">' +
        steps.map(function (lbl, idx) {
          return '<button type="button" class="acc-wizard-step' + (state.wizardStep === idx + 1 ? " active" : "") + '" data-wz-go="' + (idx + 1) + '">' + esc(lbl) + "</button>";
        }).join("") +
      "</div>" +
      '<div class="panel">' + bodyHtml + "</div>" +
      '<div style="display:flex;justify-content:space-between;align-items:center;">' +
        '<button type="button" class="btn btn-outline btn-sm" id="wz-prev"' + (state.wizardStep === 1 ? " disabled" : "") + ">← Previous</button>" +
        '<div style="display:flex;gap:0.5rem;">' +
          '<button type="button" class="btn btn-outline btn-sm" id="wz-reset">Reset</button>' +
          (state.wizardStep < 7
            ? '<button type="button" class="btn btn-primary btn-sm" id="wz-next">Next Step →</button>'
            : '<button type="button" class="btn btn-emerald btn-sm" id="wz-finish">Create Service Product ✓</button>') +
        "</div>" +
      "</div>";

    el.querySelectorAll("[data-wz-go]").forEach(function (b) {
      b.addEventListener("click", function () { syncStepFromDom(); state.wizardStep = Number(b.getAttribute("data-wz-go")); loadAddProductWizard(); });
    });
    document.getElementById("wz-prev").addEventListener("click", function () { syncStepFromDom(); if (state.wizardStep > 1) { state.wizardStep -= 1; loadAddProductWizard(); } });
    document.getElementById("wz-reset").addEventListener("click", function () { state.wizardDraft = null; state.wizardStep = 1; loadAddProductWizard(); });
    var nextBtn = document.getElementById("wz-next");
    if (nextBtn) nextBtn.addEventListener("click", function () { syncStepFromDom(); state.wizardStep += 1; loadAddProductWizard(); });
    var imgUp = document.getElementById("wz-img-upload");
    if (imgUp) {
      imgUp.addEventListener("change", function (e) {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        uploadSiteAsset(f).then(function (r) {
          d.imageUrl = r.url;
          var inp = document.getElementById("wz-img");
          if (inp) inp.value = r.url;
          showToast("Image uploaded.");
        }).catch(function (err) { showToast(err.message, true); });
      });
    }
    var finBtn = document.getElementById("wz-finish");
    if (finBtn) {
      finBtn.addEventListener("click", function () {
        syncStepFromDom();
        if (!d.name || !d.name.trim()) { showToast("Service title is required (Step 1).", true); return; }
        adminFetch("/api/admin/products", {
          method: "POST",
          body: JSON.stringify({
            name: d.name.trim(),
            slug: d.slug.trim() || undefined,
            categoryId: d.categoryId,
            shortDesc: d.shortDesc,
            fullDesc: d.fullDesc,
            priceEur: Number(d.priceEur),
            discountPriceEur: d.discountPriceEur === "" ? null : Number(d.discountPriceEur),
            countryPrices: d.countryPrices,
            countrySlugs: d.countrySlugs,
            deliverables: String(d.deliverables).split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
            requirements: String(d.requirements).split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
            processSteps: String(d.processSteps).split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
            processingTime: d.processingTime,
            exclusions: d.exclusions,
            refundPolicy: d.refundPolicy,
            onboardingInstructions: d.onboardingInstructions,
            stripePaymentLink: d.stripePaymentLink.trim(),
            badgeLabel: d.badgeLabel,
            imageUrl: d.imageUrl,
            active: true,
            published: d.published,
            featured: d.featured
          })
        }).then(function () {
          showToast("New service product created!");
          state.wizardDraft = null;
          state.wizardStep = 1;
          if (typeof switchTab === "function") switchTab("mkt-products");
        }).catch(function (err) { showToast(err.message, true); });
      });
    }
  }

  /* ============================================================
     4. CATEGORIES & STUDY DESTINATIONS (COUNTRIES)
     ============================================================ */
  function loadCategoriesTab() {
    var el = document.getElementById("panel-mkt-categories");
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    adminFetch("/api/admin/categories").then(function (data) {
      state.categories = data.categories || [];
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Product Categories</h2><p>Group international education services for clean storefront navigation and search filtering.</p></div></div>' +
        '<form id="cat-add-form" class="acc-filter-bar">' +
          '<input type="text" id="cat-name" placeholder="Category Name" required>' +
          '<input type="text" id="cat-desc" placeholder="Short description" style="flex:1;min-width:200px;">' +
          '<input type="number" id="cat-order" value="10" style="width:85px;">' +
          '<button type="submit" class="btn btn-primary btn-sm">+ Add Category</button>' +
        "</form>" +
        '<div class="table-wrap"><table class="data"><thead><tr><th>Order</th><th>Name</th><th>Slug</th><th>Description</th><th>Active</th><th style="text-align:right;">Actions</th></tr></thead><tbody>' +
          state.categories.map(function (c) {
            return '<tr><td class="acc-num">' + c.sortOrder + "</td><td><strong>" + esc(c.name) + '</strong></td><td class="acc-mono">' + esc(c.slug) + "</td><td>" + esc(c.description) + "</td><td>" +
              statusPill(c.active ? "Active" : "Hidden", c.active ? "green" : "slate") + '</td><td style="text-align:right;"><button type="button" class="btn btn-danger btn-xs cat-del" data-id="' + esc(c.id) + '">Delete</button></td></tr>';
          }).join("") +
        "</tbody></table></div>";
      document.getElementById("cat-add-form").addEventListener("submit", function (e) {
        e.preventDefault();
        adminFetch("/api/admin/categories", {
          method: "POST",
          body: JSON.stringify({ name: document.getElementById("cat-name").value.trim(), description: document.getElementById("cat-desc").value.trim(), sortOrder: Number(document.getElementById("cat-order").value || 10), active: true })
        }).then(function () { showToast("Category saved."); loadCategoriesTab(); }).catch(function (err) { showToast(err.message, true); });
      });
      el.querySelectorAll(".cat-del").forEach(function (b) {
        b.addEventListener("click", function () {
          openConfirmModal("Delete Category", "Delete this product category?", "Delete", function () {
            adminFetch("/api/admin/categories/" + encodeURIComponent(b.getAttribute("data-id")), { method: "DELETE" })
              .then(function () { showToast("Category deleted."); loadCategoriesTab(); })
              .catch(function (err) { showToast(err.message, true); });
          });
        });
      });
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function loadCountriesTab() {
    var el = document.getElementById("panel-mkt-countries");
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    adminFetch("/api/admin/countries").then(function (data) {
      state.countries = data.countries || [];
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Study Destinations (' + state.countries.length + ')</h2><p>Manage European study destination pages, requirements, tuition &amp; visa notes, and SEO overrides.</p></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="cty-add-btn">+ Add Country</button></div>' +
        '<div class="table-wrap"><table class="data"><thead><tr><th>Order</th><th>Country</th><th>Slug</th><th>Deadlines</th><th>Status</th><th style="text-align:right;">Actions</th></tr></thead><tbody>' +
          state.countries.map(function (c) {
            return '<tr><td class="acc-num">' + c.sortOrder + "</td><td><strong>" + esc(c.flag + " " + c.name) + '</strong><div class="muted" style="font-size:0.75rem;">' + esc(c.shortIntro) + '</div></td><td class="acc-mono">/study/' + esc(c.slug) + "</td><td>" + esc(c.deadlines) + "</td><td>" +
              statusPill(c.active ? "Active" : "Hidden", c.active ? "green" : "slate") + (c.featured ? " " + statusPill("Featured", "blue") : "") +
              '</td><td style="text-align:right;white-space:nowrap;"><button type="button" class="btn btn-outline btn-xs cty-edit" data-slug="' + esc(c.slug) + '">Edit</button> <button type="button" class="btn btn-danger btn-xs cty-del" data-slug="' + esc(c.slug) + '">Delete</button></td></tr>';
          }).join("") +
        "</tbody></table></div>";
      document.getElementById("cty-add-btn").addEventListener("click", function () { openCountryModal(null); });
      el.querySelectorAll(".cty-edit").forEach(function (b) {
        b.addEventListener("click", function () {
          var c = state.countries.find(function (x) { return x.slug === b.getAttribute("data-slug"); });
          if (c) openCountryModal(c);
        });
      });
      el.querySelectorAll(".cty-del").forEach(function (b) {
        b.addEventListener("click", function () {
          var slug = b.getAttribute("data-slug");
          openConfirmModal("Delete Country", "Remove destination '" + slug + "'?", "Delete", function () {
            adminFetch("/api/admin/countries/" + encodeURIComponent(slug), { method: "DELETE" })
              .then(function () { showToast("Country deleted."); loadCountriesTab(); })
              .catch(function (err) { showToast(err.message, true); });
          });
        });
      });
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function openCountryModal(country) {
    var modal = document.getElementById("mkt-country-modal");
    if (!modal) return;
    var c = country || { slug: "", name: "", flag: "🇪🇺", bannerUrl: "", shortIntro: "", requirements: [], studyOpportunities: [], tuitionInfo: "", visaInfo: "", deadlines: "", seoTitle: "", seoDescription: "", sortOrder: 10, active: true, featured: false };
    modal.innerHTML =
      '<div class="modal" style="width:min(740px,100%);">' +
        '<button type="button" class="modal-close" id="cm-close">✕</button>' +
        '<h3 style="margin:0 0 0.85rem;">' + (c.slug ? "Edit Country: " + esc(c.name) : "Add Study Destination") + "</h3>" +
        '<form id="cm-form">' +
          '<div class="form-row"><div class="field"><label>Name *</label><input type="text" id="cm-name" value="' + esc(c.name) + '" required></div>' +
          '<div class="field"><label>Slug</label><input type="text" id="cm-slug" value="' + esc(c.slug) + '"></div>' +
          '<div class="field"><label>Flag Emoji</label><input type="text" id="cm-flag" value="' + esc(c.flag) + '"></div>' +
          '<div class="field"><label>Order</label><input type="number" id="cm-order" value="' + esc(c.sortOrder) + '"></div></div>' +
          '<div class="field"><label>Banner Image URL</label><input type="text" id="cm-banner" value="' + esc(c.bannerUrl) + '"></div>' +
          '<div class="field"><label>Short Introduction</label><textarea id="cm-intro" rows="2">' + esc(c.shortIntro) + "</textarea></div>" +
          '<div class="form-row"><div class="field"><label>Requirements (one per line)</label><textarea id="cm-req" rows="3">' + esc((c.requirements || []).join("\n")) + "</textarea></div>" +
          '<div class="field"><label>Study Opportunities (one per line)</label><textarea id="cm-opp" rows="3">' + esc((c.studyOpportunities || []).join("\n")) + "</textarea></div></div>" +
          '<div class="form-row"><div class="field"><label>Tuition Fees Info</label><input type="text" id="cm-tuition" value="' + esc(c.tuitionInfo || "") + '"></div>' +
          '<div class="field"><label>Visa Information</label><input type="text" id="cm-visa" value="' + esc(c.visaInfo || "") + '"></div>' +
          '<div class="field"><label>Application Deadlines</label><input type="text" id="cm-dead" value="' + esc(c.deadlines || "") + '"></div></div>' +
          '<div class="form-row"><div class="field"><label>SEO Title</label><input type="text" id="cm-seot" value="' + esc(c.seoTitle || "") + '"></div>' +
          '<div class="field"><label>SEO Description</label><input type="text" id="cm-seod" value="' + esc(c.seoDescription || "") + '"></div></div>' +
          '<div style="display:flex;gap:1rem;margin-bottom:0.85rem;"><label><input type="checkbox" id="cm-active"' + (c.active ? " checked" : "") + ' style="width:auto;"> Active</label>' +
          '<label><input type="checkbox" id="cm-feat"' + (c.featured ? " checked" : "") + ' style="width:auto;"> Featured on Home</label></div>' +
          '<div style="display:flex;justify-content:flex-end;gap:0.5rem;"><button type="button" class="btn btn-outline btn-sm" id="cm-cancel">Cancel</button><button type="submit" class="btn btn-primary btn-sm">Save Country</button></div>' +
        "</form>" +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("cm-close").addEventListener("click", close);
    document.getElementById("cm-cancel").addEventListener("click", close);
    document.getElementById("cm-form").addEventListener("submit", function (e) {
      e.preventDefault();
      adminFetch("/api/admin/countries", {
        method: "POST",
        body: JSON.stringify({
          name: document.getElementById("cm-name").value.trim(),
          slug: document.getElementById("cm-slug").value.trim() || undefined,
          flag: document.getElementById("cm-flag").value.trim(),
          sortOrder: Number(document.getElementById("cm-order").value || 10),
          bannerUrl: document.getElementById("cm-banner").value.trim(),
          shortIntro: document.getElementById("cm-intro").value.trim(),
          requirements: document.getElementById("cm-req").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
          studyOpportunities: document.getElementById("cm-opp").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
          tuitionInfo: document.getElementById("cm-tuition").value.trim(),
          visaInfo: document.getElementById("cm-visa").value.trim(),
          deadlines: document.getElementById("cm-dead").value.trim(),
          seoTitle: document.getElementById("cm-seot").value.trim(),
          seoDescription: document.getElementById("cm-seod").value.trim(),
          active: document.getElementById("cm-active").checked,
          featured: document.getElementById("cm-feat").checked
        })
      }).then(function () { showToast("Study destination saved."); close(); loadCountriesTab(); })
        .catch(function (err) { showToast(err.message, true); });
    });
  }

  /* ============================================================
     5. BULK PRODUCT CONFIG (DRAG REORDER + CSV EXPORT/IMPORT + INLINE EDIT)
     ============================================================ */
  function loadProductConfigTab() {
    var el = document.getElementById("panel-mkt-product-config");
    if (!el) return;
    el.innerHTML = skeletonHtml(5);
    loadCatalogPrerequisites().then(function () {
      state.productConfig.drafts = {};
      state.productConfig.dirtyIds = {};
      state.products.forEach(function (p) {
        state.productConfig.drafts[p.id] = {
          id: p.id, name: p.name, slug: p.slug, priceEur: p.priceEur, discountPriceEur: p.discountPriceEur != null ? p.discountPriceEur : "",
          categoryId: p.categoryId, processingTime: p.processingTime, badgeLabel: p.badgeLabel || "",
          stripePaymentLink: p.stripePaymentLink || "", active: Boolean(p.active), published: Boolean(p.published),
          featured: Boolean(p.featured), sortOrder: Number(p.sortOrder || 100), countrySlugs: (p.countrySlugs || []).slice()
        };
      });
      renderProductConfigTab();
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function renderProductConfigTab() {
    var el = document.getElementById("panel-mkt-product-config");
    if (!el) return;
    var cfg = state.productConfig;
    var dirtyCount = Object.keys(cfg.dirtyIds).length;
    var rows = state.products.filter(function (p) {
      var d = cfg.drafts[p.id];
      if (!d) return false;
      if (cfg.status === "active" && (!d.active || !d.published)) return false;
      if (cfg.status === "draft" && d.active && d.published) return false;
      if (cfg.q && (d.name + " " + d.slug).toLowerCase().indexOf(cfg.q.toLowerCase()) === -1) return false;
      return true;
    });

    el.innerHTML =
      '<div class="acc-page-head">' +
        '<div><h2>Bulk Product Configurator &amp; Ordering</h2><p>Drag rows to reorder storefront display, edit pricing/discount tiers inline, or import/export CSV.</p></div>' +
        '<div style="display:flex;gap:0.45rem;flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-outline btn-sm" id="pc-export-csv">⬇ Export CSV</button>' +
          '<button type="button" class="btn btn-outline btn-sm" id="pc-import-csv">⬆ Import CSV</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="pc-save-all">💾 Save Bulk Changes (' + dirtyCount + ")</button>" +
        "</div>" +
      "</div>" +
      '<div class="acc-filter-bar">' +
        '<input type="text" id="pc-q" placeholder="Filter services..." value="' + esc(cfg.q) + '" style="min-width:220px;">' +
        '<select id="pc-status"><option value="all"' + (cfg.status === "all" ? " selected" : "") + '>All</option><option value="active"' + (cfg.status === "active" ? " selected" : "") + '>Published &amp; Active</option><option value="draft"' + (cfg.status === "draft" ? " selected" : "") + '>Drafts</option></select>' +
      "</div>" +
      '<div class="table-wrap"><table class="data"><thead><tr><th style="width:34px;"></th><th>Service Name</th><th>Category</th><th>Price €</th><th>Discount €</th><th>Badge</th><th>Published</th><th>Featured</th></tr></thead><tbody id="pc-tbody">' +
        rows.map(function (p) {
          var d = cfg.drafts[p.id];
          return '<tr draggable="true" data-pc-id="' + esc(p.id) + '">' +
            '<td><span class="acc-drag-handle" title="Drag to reorder">⋮⋮</span></td>' +
            '<td><input type="text" class="pc-inp" data-field="name" value="' + esc(d.name) + '"></td>' +
            '<td><select class="pc-inp" data-field="categoryId">' + state.categories.map(function (c) { return '<option value="' + esc(c.id) + '"' + (d.categoryId === c.id ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") + "</select></td>" +
            '<td><input type="number" step="0.01" class="pc-inp" data-field="priceEur" value="' + esc(d.priceEur) + '" style="width:92px;"></td>' +
            '<td><input type="number" step="0.01" class="pc-inp" data-field="discountPriceEur" value="' + esc(d.discountPriceEur) + '" placeholder="—" style="width:88px;"></td>' +
            '<td><select class="pc-inp" data-field="badgeLabel">' + ["", "Popular", "Recommended", "Best Value", "New Service"].map(function (b) { return '<option value="' + esc(b) + '"' + (d.badgeLabel === b ? " selected" : "") + ">" + (b || "—") + "</option>"; }).join("") + "</select></td>" +
            '<td class="center"><input type="checkbox" class="pc-chk" data-field="published"' + (d.published ? " checked" : "") + ' style="width:auto;"></td>' +
            '<td class="center"><input type="checkbox" class="pc-chk" data-field="featured"' + (d.featured ? " checked" : "") + ' style="width:auto;"></td>' +
          "</tr>";
        }).join("") +
      "</tbody></table></div>";

    document.getElementById("pc-q").addEventListener("input", function (e) { cfg.q = e.target.value; renderProductConfigTab(); });
    document.getElementById("pc-status").addEventListener("change", function (e) { cfg.status = e.target.value; renderProductConfigTab(); });
    document.getElementById("pc-export-csv").addEventListener("click", function () {
      downloadWithAuth("/api/admin/products/export.csv", "products-catalog.csv").catch(function (e) { showToast(e.message, true); });
    });
    document.getElementById("pc-import-csv").addEventListener("click", openCsvImportModal);

    function saveBulkProducts() {
      var dirtyIds = Object.keys(cfg.dirtyIds);
      if (!dirtyIds.length) { showToast("No product edits to save."); return; }
      var items = dirtyIds.map(function (id) {
        var d = cfg.drafts[id];
        return Object.assign({}, d, { discountPriceEur: d.discountPriceEur === "" ? null : Number(d.discountPriceEur) });
      });
      adminFetch("/api/admin/products/bulk-update", { method: "POST", body: JSON.stringify({ items: items }) })
        .then(function (r) {
          clearDirty("mkt-product-config");
          showToast("Updated " + r.updatedCount + " product(s).");
          loadProductConfigTab();
        })
        .catch(function (err) { showToast(err.message, true); });
    }
    document.getElementById("pc-save-all").addEventListener("click", saveBulkProducts);

    el.querySelectorAll("tr[data-pc-id]").forEach(function (tr) {
      var pid = tr.getAttribute("data-pc-id");
      tr.querySelectorAll(".pc-inp").forEach(function (inp) {
        inp.addEventListener("change", function () {
          var f = inp.getAttribute("data-field");
          cfg.drafts[pid][f] = f === "priceEur" ? Number(inp.value) : inp.value;
          cfg.dirtyIds[pid] = true;
          markDirty("mkt-product-config", true, saveBulkProducts);
          document.getElementById("pc-save-all").textContent = "💾 Save Bulk Changes (" + Object.keys(cfg.dirtyIds).length + ")";
        });
      });
      tr.querySelectorAll(".pc-chk").forEach(function (chk) {
        chk.addEventListener("change", function () {
          var f = chk.getAttribute("data-field");
          cfg.drafts[pid][f] = chk.checked;
          cfg.dirtyIds[pid] = true;
          markDirty("mkt-product-config", true, saveBulkProducts);
          document.getElementById("pc-save-all").textContent = "💾 Save Bulk Changes (" + Object.keys(cfg.dirtyIds).length + ")";
        });
      });

      tr.addEventListener("dragstart", function (e) { e.dataTransfer.setData("text/plain", pid); });
      tr.addEventListener("dragover", function (e) { e.preventDefault(); });
      tr.addEventListener("drop", function (e) {
        e.preventDefault();
        var fromId = e.dataTransfer.getData("text/plain");
        if (!fromId || fromId === pid) return;
        var fromIdx = state.products.findIndex(function (x) { return x.id === fromId; });
        var toIdx = state.products.findIndex(function (x) { return x.id === pid; });
        if (fromIdx === -1 || toIdx === -1) return;
        var moved = state.products.splice(fromIdx, 1)[0];
        state.products.splice(toIdx, 0, moved);
        var orderedIds = state.products.map(function (x) { return x.id; });
        renderProductConfigTab();
        adminFetch("/api/admin/products/reorder", { method: "POST", body: JSON.stringify({ orderedIds: orderedIds }) })
          .then(function () { showToast("Display order saved."); })
          .catch(function (err) { showToast(err.message, true); });
      });
    });
  }

  function openCsvImportModal() {
    var modal = document.getElementById("acc-csv-import-modal");
    if (!modal) return;
    modal.innerHTML =
      '<div class="modal" style="width:min(640px,100%);">' +
        '<button type="button" class="modal-close" id="csv-close">✕</button>' +
        '<h3 style="margin:0 0 0.45rem;">Import Products from CSV</h3>' +
        '<p class="muted" style="margin:0 0 0.75rem;font-size:0.82rem;">Select a CSV exported from Bulk Config or paste CSV rows with header <code>name,priceEur,...</code>.</p>' +
        '<div class="field"><input type="file" id="csv-file-inp" accept=".csv,text/csv"></div>' +
        '<div class="field"><textarea id="csv-text-inp" rows="7" placeholder="name,priceEur,categoryId,processingTime&#10;Czech Express Check,145,cat_profile-assessment,48 hours"></textarea></div>' +
        '<div style="display:flex;justify-content:flex-end;gap:0.5rem;"><button type="button" class="btn btn-outline btn-sm" id="csv-cancel">Cancel</button><button type="button" class="btn btn-primary btn-sm" id="csv-run">Import Products</button></div>' +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("csv-close").addEventListener("click", close);
    document.getElementById("csv-cancel").addEventListener("click", close);
    document.getElementById("csv-file-inp").addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () { document.getElementById("csv-text-inp").value = String(rd.result || ""); };
      rd.readAsText(f);
    });
    document.getElementById("csv-run").addEventListener("click", function () {
      var csvText = document.getElementById("csv-text-inp").value.trim();
      adminFetch("/api/admin/products/import-csv", { method: "POST", body: JSON.stringify({ csvText: csvText }) })
        .then(function (r) { showToast("Imported " + r.importedCount + " product(s)."); close(); loadProductConfigTab(); })
        .catch(function (err) { showToast(err.message, true); });
    });
  }

  /* ============================================================
     6. STRIPE PAYMENT LINKS CENTER
     ============================================================ */
  function loadStripeTab() {
    var el = document.getElementById("panel-mkt-stripe");
    if (!el) return;
    el.innerHTML = skeletonHtml(5);
    loadCatalogPrerequisites().then(renderStripeTab).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function renderStripeTab() {
    var el = document.getElementById("panel-mkt-stripe");
    if (!el) return;
    var sf = state.stripeFilter;
    var list = state.products.filter(function (p) {
      if (p.archived) return false;
      var hasCountry = Object.keys(p.countryPaymentLinks || {}).some(function (k) { return Boolean(p.countryPaymentLinks[k]); });
      if (sf.status === "missing" && (p.stripeLinkValid || hasCountry)) return false;
      if (sf.status === "configured" && !p.stripeLinkValid && !hasCountry) return false;
      if (sf.q && (p.name + " " + p.stripePaymentLink).toLowerCase().indexOf(sf.q.toLowerCase()) === -1) return false;
      return true;
    });

    el.innerHTML =
      '<div class="acc-page-head">' +
        '<div><h2>Stripe Payment Links Configuration</h2><p>Manage default <code>https://buy.stripe.com/...</code> checkout URLs and per-country overrides across all services.</p></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="st-bulk-save">💾 Save All Modified Links</button>' +
      "</div>" +
      '<div class="acc-filter-bar">' +
        '<input type="text" id="st-f-q" placeholder="Filter by service or URL..." value="' + esc(sf.q) + '" style="min-width:220px;">' +
        '<select id="st-f-status"><option value="all"' + (sf.status === "all" ? " selected" : "") + '>All Services</option><option value="configured"' + (sf.status === "configured" ? " selected" : "") + '>Configured</option><option value="missing"' + (sf.status === "missing" ? " selected" : "") + '>Missing Links</option></select>' +
      "</div>" +
      '<div class="table-wrap"><table class="data"><thead><tr><th>Service &amp; Price</th><th>Status</th><th>Default Stripe Payment Link</th><th>Country Overrides</th><th>Test / Copy</th><th>Active</th><th>Published</th></tr></thead><tbody>' +
        list.map(function (p) {
          var stBadge = p.stripeLinkValid
            ? (p.priceVerified ? statusPill("Verified", "green") : statusPill("Configured", "blue"))
            : statusPill("Missing Link", "amber");
          var overrideCount = Object.keys(p.countryPaymentLinks || {}).filter(function (k) { return Boolean(p.countryPaymentLinks[k]); }).length;
          return '<tr data-st-pid="' + esc(p.id) + '">' +
            '<td><strong>' + esc(p.name) + '</strong><div class="muted acc-num" style="font-size:0.76rem;">' + fmtEur(p.priceEur) + "</div></td>" +
            "<td>" + stBadge + "</td>" +
            '<td><input type="url" class="st-link-inp" value="' + esc(p.stripePaymentLink || "") + '" placeholder="https://buy.stripe.com/..." style="min-width:260px;"></td>' +
            '<td><button type="button" class="btn btn-outline btn-xs st-cty-btn" data-id="' + esc(p.id) + '">' + (overrideCount ? overrideCount + " Override(s)" : "Set Overrides") + "</button></td>" +
            '<td style="white-space:nowrap;">' +
              '<button type="button" class="btn btn-outline btn-xs st-copy" data-url="' + esc(p.stripePaymentLink || "") + '">Copy</button> ' +
              (p.stripePaymentLink ? '<a class="btn btn-outline btn-xs" href="' + esc(p.stripePaymentLink) + '" target="_blank" rel="noopener noreferrer">Test ↗</a>' : "") +
            "</td>" +
            '<td class="center"><input type="checkbox" class="st-act-chk"' + (p.active ? " checked" : "") + ' style="width:auto;"></td>' +
            '<td class="center"><input type="checkbox" class="st-pub-chk"' + (p.published ? " checked" : "") + ' style="width:auto;"></td>' +
          "</tr>";
        }).join("") +
      "</tbody></table></div>";

    document.getElementById("st-f-q").addEventListener("input", function (e) { sf.q = e.target.value; renderStripeTab(); });
    document.getElementById("st-f-status").addEventListener("change", function (e) { sf.status = e.target.value; renderStripeTab(); });
    el.querySelectorAll(".st-cty-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        var prod = state.products.find(function (x) { return x.id === b.getAttribute("data-id"); });
        if (!prod) return;
        var modal = document.getElementById("mkt-product-modal");
        if (!modal) return;
        var rowsHtml = state.countries.map(function (c) {
          var val = (prod.countryPaymentLinks && prod.countryPaymentLinks[c.slug]) || "";
          return '<div style="display:grid;grid-template-columns:160px 1fr;gap:0.5rem;align-items:center;margin-bottom:0.45rem;">' +
            '<strong style="font-size:0.82rem;">' + esc(c.name) + '</strong>' +
            '<input type="url" class="stl-cty-inp" data-cslug="' + esc(c.slug) + '" value="' + esc(val) + '" placeholder="https://buy.stripe.com/..." />' +
          "</div>";
        }).join("");
        modal.innerHTML =
          '<div class="modal" style="width:min(620px,100%);">' +
            '<button type="button" class="modal-close" id="stl-close">✕</button>' +
            '<h3 style="margin:0 0 0.4rem;">Country Stripe Overrides</h3>' +
            '<p class="muted" style="font-size:0.82rem;margin:0 0 0.85rem;">Set optional country-specific Stripe Payment Links for <strong>' + esc(prod.name) + "</strong>.</p>" +
            '<div style="max-height:55vh;overflow-y:auto;">' + rowsHtml + "</div>" +
            '<div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:0.85rem;">' +
              '<button type="button" class="btn btn-outline btn-sm" id="stl-cancel">Cancel</button>' +
              '<button type="button" class="btn btn-primary btn-sm" id="stl-save">Save Country Links</button>' +
            "</div>" +
          "</div>";
        modal.classList.add("show");
        function closeStl() { modal.classList.remove("show"); modal.innerHTML = ""; }
        document.getElementById("stl-close").addEventListener("click", closeStl);
        document.getElementById("stl-cancel").addEventListener("click", closeStl);
        document.getElementById("stl-save").addEventListener("click", function () {
          var nextLinks = {};
          modal.querySelectorAll(".stl-cty-inp").forEach(function (inp) {
            var v = inp.value.trim();
            if (v) nextLinks[inp.getAttribute("data-cslug")] = v;
          });
          adminFetch("/api/admin/products/" + encodeURIComponent(prod.id) + "/stripe-link", {
            method: "POST",
            body: JSON.stringify({
              stripePaymentLink: prod.stripePaymentLink || "",
              countryPaymentLinks: nextLinks,
              active: Boolean(prod.active)
            })
          }).then(function () { showToast("Country Stripe links updated."); closeStl(); loadStripeTab(); })
            .catch(function (err) { showToast(err.message, true); });
        });
      });
    });
    el.querySelectorAll(".st-copy").forEach(function (b) {
      b.addEventListener("click", function () {
        var row = b.closest("tr");
        var val = row ? row.querySelector(".st-link-inp").value.trim() : b.getAttribute("data-url");
        if (!val) { showToast("No link to copy.", true); return; }
        if (navigator.clipboard) navigator.clipboard.writeText(val).then(function () { showToast("Stripe link copied."); });
      });
    });

    function saveAllLinks() {
      var items = [];
      el.querySelectorAll("tr[data-st-pid]").forEach(function (tr) {
        var pid = tr.getAttribute("data-st-pid");
        var orig = state.products.find(function (x) { return x.id === pid; });
        var url = tr.querySelector(".st-link-inp").value.trim();
        var act = tr.querySelector(".st-act-chk").checked;
        var pub = tr.querySelector(".st-pub-chk").checked;
        if (orig && (url !== (orig.stripePaymentLink || "") || act !== Boolean(orig.active) || pub !== Boolean(orig.published))) {
          items.push({ productId: pid, stripePaymentLink: url, countryPaymentLinks: orig.countryPaymentLinks || {}, active: act, published: pub });
        }
      });
      if (!items.length) { showToast("No modified payment links to save."); return; }
      adminFetch("/api/admin/products/bulk-stripe-links", { method: "POST", body: JSON.stringify({ items: items }) })
        .then(function (r) { showToast("Saved " + r.updatedCount + " Stripe link(s)."); loadStripeTab(); })
        .catch(function (err) { showToast(err.message, true); });
    }
    document.getElementById("st-bulk-save").addEventListener("click", saveAllLinks);
  }

  /* ============================================================
     7. ORDERS, PAYMENTS, REFUNDS, STUDENT PROFILES & ONBOARDING
     ============================================================ */
  function loadOrdersTab(mode) {
    var targetId = mode === "payments" ? "panel-mkt-payments" : mode === "refunds" ? "panel-mkt-refunds" : mode === "transactions" ? "panel-mkt-transactions" : mode === "onboarding" ? "panel-mkt-onboarding" : "panel-mkt-orders";
    var el = document.getElementById(targetId);
    if (!el) return;
    el.innerHTML = skeletonHtml(5);
    Promise.all([
      adminFetch("/api/admin/orders"),
      state.products.length ? Promise.resolve() : loadCatalogPrerequisites()
    ]).then(function (results) {
      state.orders = results[0].orders || [];
      renderOrdersPanel(targetId, mode || "orders");
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function renderOrdersPanel(targetId, mode) {
    var el = document.getElementById(targetId);
    if (!el) return;
    var of = state.orderFilter;
    var rows = state.orders.filter(function (o) {
      if (mode === "refunds" && o.paymentStatus !== "Refunded") return false;
      if (mode === "payments" && o.paymentStatus !== "Paid" && o.paymentStatus !== "Awaiting Payment" && o.paymentStatus !== "Payment Verification Pending" && o.paymentStatus !== "Payment Failed") return false;
      if (of.paymentStatus && o.paymentStatus !== of.paymentStatus) return false;
      if (of.deliveryStatus && o.deliveryStatus !== of.deliveryStatus) return false;
      if (of.countrySlug && o.countrySlug !== of.countrySlug) return false;
      if (of.q && (o.orderRef + " " + o.customerName + " " + o.customerEmail + " " + o.productName).toLowerCase().indexOf(of.q.toLowerCase()) === -1) return false;
      return true;
    });

    var titles = {
      orders: ["Orders Management", "Review customer checkouts, assign staff, update fulfillment stages, or create manual orders."],
      payments: ["Payments Ledger", "Monitor paid, pending verification, and failed checkout attempts."],
      transactions: ["Financial Transactions", "Verified EUR payment ledger including Stripe session IDs and receipts."],
      refunds: ["Refund Records", "Audit refunded orders, refund timestamps, and administrative reasons."],
      onboarding: ["Service Onboarding Tracker", "Track active paid orders through EU consent, documents received, and onboarding completion."]
    };
    var hdr = titles[mode] || titles.orders;

    el.innerHTML =
      '<div class="acc-page-head">' +
        '<div><h2>' + hdr[0] + " (" + rows.length + ")</h2><p>" + hdr[1] + "</p></div>" +
        '<div style="display:flex;gap:0.45rem;flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-outline btn-sm" id="' + targetId + '-exp">⬇ Export Orders CSV</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="' + targetId + '-add">+ Manual Order</button>' +
        "</div>" +
      "</div>" +
      '<div class="acc-filter-bar">' +
        '<input type="text" id="' + targetId + '-q" placeholder="Search order ref, student, service..." value="' + esc(of.q) + '" style="min-width:220px;">' +
        '<select id="' + targetId + '-pay"><option value="">All Payment Statuses</option>' +
          ["Paid", "Awaiting Payment", "Payment Verification Pending", "Payment Failed", "Refunded"].map(function (s) { return '<option value="' + esc(s) + '"' + (of.paymentStatus === s ? " selected" : "") + ">" + esc(s) + "</option>"; }).join("") +
        "</select>" +
        '<select id="' + targetId + '-del"><option value="">All Delivery Statuses</option>' +
          ["Pending Payment", "Onboarding Ready", "Documents Requested", "In Progress", "Completed", "On Hold", "Cancelled / Refunded"].map(function (s) { return '<option value="' + esc(s) + '"' + (of.deliveryStatus === s ? " selected" : "") + ">" + esc(s) + "</option>"; }).join("") +
        "</select>" +
      "</div>" +
      '<div class="table-wrap"><table class="data"><thead><tr><th>Order Ref</th><th>Customer</th><th>Service &amp; Country</th><th>Amount</th><th>Payment</th><th>Delivery</th><th>Created</th><th style="text-align:right;">Actions</th></tr></thead><tbody>' +
        (rows.length ? rows.map(function (o) {
          return '<tr><td class="acc-mono"><strong>' + esc(o.orderRef) + "</strong></td>" +
            '<td><strong>' + esc(o.customerName || "Guest") + '</strong><div class="muted" style="font-size:0.75rem;">' + esc(o.customerEmail) + "</div></td>" +
            "<td>" + esc(o.productName) + '<div class="muted" style="font-size:0.75rem;">' + esc(o.countryName) + "</div></td>" +
            '<td class="acc-num"><strong>' + fmtEur(o.amountEur) + "</strong></td>" +
            "<td>" + paymentBadge(o.paymentStatus) + "</td><td>" + deliveryBadge(o.deliveryStatus) + "</td><td>" + fmtDate(o.createdAt) + "</td>" +
            '<td style="text-align:right;white-space:nowrap;">' +
              '<button type="button" class="btn btn-outline btn-xs ord-open" data-ref="' + esc(o.orderRef) + '">Manage</button> ' +
              (o.paymentStatus !== "Refunded" ? '<button type="button" class="btn btn-danger btn-xs ord-refund" data-ref="' + esc(o.orderRef) + '">Refund</button>' : "") +
            "</td></tr>";
        }).join("") : '<tr><td colspan="8" class="muted center py-3">No matching records.</td></tr>') +
      "</tbody></table></div>";

    document.getElementById(targetId + "-exp").addEventListener("click", function () {
      downloadWithAuth("/api/admin/orders/export.csv", "orders-export.csv").catch(function (e) { showToast(e.message, true); });
    });
    document.getElementById(targetId + "-add").addEventListener("click", openManualOrderModal);
    document.getElementById(targetId + "-q").addEventListener("input", function (e) { of.q = e.target.value; renderOrdersPanel(targetId, mode); });
    document.getElementById(targetId + "-pay").addEventListener("change", function (e) { of.paymentStatus = e.target.value; renderOrdersPanel(targetId, mode); });
    document.getElementById(targetId + "-del").addEventListener("change", function (e) { of.deliveryStatus = e.target.value; renderOrdersPanel(targetId, mode); });
    el.querySelectorAll(".ord-open").forEach(function (b) { b.addEventListener("click", function () { openOrderModal(b.getAttribute("data-ref")); }); });
    el.querySelectorAll(".ord-refund").forEach(function (b) { b.addEventListener("click", function () { openRefundModal(b.getAttribute("data-ref")); }); });
  }

  function openManualOrderModal() {
    var modal = document.getElementById("acc-manual-order-modal");
    if (!modal) return;
    if (!state.products.length) {
      loadCatalogPrerequisites().then(openManualOrderModal).catch(function (e) { showToast(e.message, true); });
      return;
    }
    modal.innerHTML =
      '<div class="modal" style="width:min(580px,100%);">' +
        '<button type="button" class="modal-close" id="mo-close">✕</button>' +
        '<h3 style="margin:0 0 0.75rem;">Create Manual Order</h3>' +
        '<form id="mo-form">' +
          '<div class="form-row"><div class="field"><label>Customer Full Name *</label><input type="text" id="mo-name" required></div>' +
          '<div class="field"><label>Customer Email *</label><input type="email" id="mo-email" required></div></div>' +
          '<div class="form-row"><div class="field"><label>Phone</label><input type="text" id="mo-phone"></div>' +
          '<div class="field"><label>Amount Override (EUR, optional)</label><input type="number" step="0.01" id="mo-amt" placeholder="Auto from service"></div></div>' +
          '<div class="form-row"><div class="field"><label>Service Product *</label><select id="mo-prod">' +
            state.products.filter(function (p) { return !p.archived; }).map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + " (" + fmtEur(p.priceEur) + ")</option>"; }).join("") +
          '</select></div><div class="field"><label>Study Destination *</label><select id="mo-cty">' +
            state.countries.map(function (c) { return '<option value="' + esc(c.slug) + '">' + esc(c.name) + "</option>"; }).join("") +
          "</select></div></div>" +
          '<div class="form-row"><div class="field"><label>Payment Status</label><select id="mo-pay"><option value="Paid">Paid</option><option value="Awaiting Payment">Awaiting Payment</option></select></div>' +
          '<div class="field"><label>Delivery Status</label><select id="mo-del"><option value="Onboarding Ready">Onboarding Ready</option><option value="Pending Payment">Pending Payment</option><option value="In Progress">In Progress</option></select></div></div>' +
          '<div class="field"><label>Notes</label><textarea id="mo-notes" rows="2"></textarea></div>' +
          '<div style="display:flex;justify-content:flex-end;gap:0.5rem;"><button type="button" class="btn btn-outline btn-sm" id="mo-cancel">Cancel</button><button type="submit" class="btn btn-primary btn-sm">Create Order</button></div>' +
        "</form>" +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("mo-close").addEventListener("click", close);
    document.getElementById("mo-cancel").addEventListener("click", close);
    document.getElementById("mo-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var amtRaw = document.getElementById("mo-amt").value.trim();
      adminFetch("/api/admin/orders", {
        method: "POST",
        body: JSON.stringify({
          customerName: document.getElementById("mo-name").value.trim(),
          customerEmail: document.getElementById("mo-email").value.trim(),
          customerPhone: document.getElementById("mo-phone").value.trim(),
          amountEur: amtRaw ? Number(amtRaw) : undefined,
          productId: document.getElementById("mo-prod").value,
          countrySlug: document.getElementById("mo-cty").value,
          paymentStatus: document.getElementById("mo-pay").value,
          deliveryStatus: document.getElementById("mo-del").value,
          notes: document.getElementById("mo-notes").value.trim()
        })
      }).then(function (r) { showToast("Order " + r.order.orderRef + " created."); close(); loadOrdersTab("orders"); })
        .catch(function (err) { showToast(err.message, true); });
    });
  }

  function openRefundModal(orderRef) {
    var modal = document.getElementById("acc-refund-modal");
    if (!modal) return;
    modal.innerHTML =
      '<div class="modal" style="width:min(460px,100%);">' +
        '<button type="button" class="modal-close" id="rf-close">✕</button>' +
        '<h3 style="margin:0 0 0.4rem;">Process Order Refund</h3>' +
        '<p class="muted" style="margin:0 0 0.85rem;font-size:0.84rem;">Mark <strong>' + esc(orderRef) + "</strong> as Refunded and log reason in the audit ledger.</p>" +
        '<form id="rf-form"><div class="field"><label>Refund Reason *</label><textarea id="rf-reason" rows="3" required placeholder="e.g. Customer withdrew before document processing"></textarea></div>' +
        '<div style="display:flex;justify-content:flex-end;gap:0.5rem;"><button type="button" class="btn btn-outline btn-sm" id="rf-cancel">Cancel</button><button type="submit" class="btn btn-danger btn-sm">Confirm Refund</button></div></form>' +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("rf-close").addEventListener("click", close);
    document.getElementById("rf-cancel").addEventListener("click", close);
    document.getElementById("rf-form").addEventListener("submit", function (e) {
      e.preventDefault();
      adminFetch("/api/admin/orders/" + encodeURIComponent(orderRef) + "/refund", {
        method: "POST",
        body: JSON.stringify({ reason: document.getElementById("rf-reason").value.trim() })
      }).then(function () { showToast("Order " + orderRef + " refunded."); close(); loadOrdersTab(state.currentTab === "mkt-refunds" ? "refunds" : "orders"); })
        .catch(function (err) { showToast(err.message, true); });
    });
  }

  function openOrderModal(orderRef) {
    var modal = document.getElementById("mkt-order-modal");
    if (!modal) return;
    modal.innerHTML = '<div class="modal">' + skeletonHtml(4) + "</div>";
    modal.classList.add("show");
    adminFetch("/api/admin/orders/" + encodeURIComponent(orderRef) + "/onboarding")
      .then(function (data) {
        var o = data.order;
        var entries = data.entries || [];
        modal.innerHTML =
          '<div class="modal" style="width:min(740px,100%);">' +
            '<button type="button" class="modal-close" id="om-close">✕</button>' +
            '<h3 style="margin:0 0 0.75rem;">Order ' + esc(o.orderRef) + " — " + esc(o.productName) + "</h3>" +
            '<dl class="kv" style="margin-bottom:1rem;">' +
              "<dt>Customer</dt><dd>" + esc(o.customerName) + " (" + esc(o.customerEmail) + ")</dd>" +
              "<dt>Destination</dt><dd>" + esc(o.countryName) + "</dd>" +
              "<dt>Amount</dt><dd>" + fmtEur(o.amountEur) + "</dd>" +
              "<dt>Stripe Session</dt><dd class=\"acc-mono\">" + esc(o.stripeSessionId || o.stripePaymentLinkUsed || "—") + "</dd>" +
              "<dt>EU Consent</dt><dd>" + (o.euWithdrawalConsent ? "Confirmed (" + fmtDate(o.euConsentTimestamp) + ")" : "Pending") + "</dd>" +
            "</dl>" +
            '<form id="om-form">' +
              '<div class="form-row">' +
                '<div class="field"><label>Payment Status</label><select id="om-pay">' + ["Paid", "Awaiting Payment", "Payment Verification Pending", "Payment Failed", "Refunded"].map(function (s) { return '<option value="' + esc(s) + '"' + (o.paymentStatus === s ? " selected" : "") + ">" + esc(s) + "</option>"; }).join("") + "</select></div>" +
                '<div class="field"><label>Delivery Status</label><select id="om-del">' + ["Pending Payment", "Onboarding Ready", "Documents Requested", "In Progress", "Completed", "On Hold", "Cancelled / Refunded"].map(function (s) { return '<option value="' + esc(s) + '"' + (o.deliveryStatus === s ? " selected" : "") + ">" + esc(s) + "</option>"; }).join("") + "</select></div>" +
                '<div class="field"><label>Assigned Staff</label><input type="text" id="om-staff" value="' + esc(o.assignedStaff || "") + '"></div>' +
              "</div>" +
              '<div class="field"><label>Internal Notes</label><textarea id="om-notes" rows="2">' + esc(o.internalNotes || "") + "</textarea></div>" +
              '<label style="display:flex;align-items:center;gap:0.4rem;font-size:0.82rem;margin-bottom:0.85rem;"><input type="checkbox" id="om-email" style="width:auto;"> Send confirmation email update</label>' +
              '<div style="display:flex;justify-content:flex-end;gap:0.5rem;"><button type="button" class="btn btn-outline btn-sm" id="om-cancel">Close</button><button type="submit" class="btn btn-primary btn-sm">Update Order</button></div>' +
            "</form>" +
            '<h4 style="margin:1.1rem 0 0.45rem;">Submitted Onboarding Notes &amp; Documents (' + entries.length + ")</h4>" +
            (entries.length ? '<ul class="doc-list">' + entries.map(function (e) {
              return "<li><span>" + esc(e.entryType === "document" ? "📎 " + e.fileName : "📝 " + e.noteText) + ' <span class="muted">(' + fmtDate(e.createdAt) + ")</span></span>" +
                (e.entryType === "document" ? '<button type="button" class="btn btn-outline btn-xs om-dl" data-doc="' + esc(e.id) + '" data-fn="' + esc(e.fileName) + '">Download</button>' : "") + "</li>";
            }).join("") + "</ul>" : '<div class="muted" style="font-size:0.82rem;">No onboarding uploads recorded yet.</div>') +
          "</div>";
        function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
        document.getElementById("om-close").addEventListener("click", close);
        document.getElementById("om-cancel").addEventListener("click", close);
        document.getElementById("om-form").addEventListener("submit", function (ev) {
          ev.preventDefault();
          adminFetch("/api/admin/orders/" + encodeURIComponent(o.orderRef), {
            method: "PATCH",
            body: JSON.stringify({
              paymentStatus: document.getElementById("om-pay").value,
              deliveryStatus: document.getElementById("om-del").value,
              assignedStaff: document.getElementById("om-staff").value.trim(),
              internalNotes: document.getElementById("om-notes").value.trim(),
              sendConfirmationEmail: document.getElementById("om-email").checked
            })
          }).then(function () { showToast("Order updated."); close(); loadOrdersTab("orders"); })
            .catch(function (err) { showToast(err.message, true); });
        });
        modal.querySelectorAll(".om-dl").forEach(function (b) {
          b.addEventListener("click", function () {
            downloadWithAuth("/api/admin/orders/" + encodeURIComponent(o.orderRef) + "/documents/" + encodeURIComponent(b.getAttribute("data-doc")), b.getAttribute("data-fn") || "document")
              .catch(function (err) { showToast(err.message, true); });
          });
        });
      })
      .catch(function (err) {
        modal.innerHTML = '<div class="modal"><div class="notice error show">' + esc(err.message) + '</div><button type="button" class="btn btn-outline btn-sm" id="om-err-c">Close</button></div>';
        document.getElementById("om-err-c").addEventListener("click", function () { modal.classList.remove("show"); });
      });
  }

  /* ============================================================
     8. CUSTOMERS CRM & CUSTOMER 360 SLIDE-OVER DRAWER
     ============================================================ */
  function loadCustomersTab(isStudentProfiles) {
    var targetId = isStudentProfiles ? "panel-mkt-student-profiles" : "panel-mkt-customers";
    var el = document.getElementById(targetId);
    if (!el) return;
    el.innerHTML = skeletonHtml(5);
    adminFetch("/api/admin/customers")
      .then(function (data) {
        state.customers = data.customers || [];
        renderCustomersPanel(targetId, isStudentProfiles);
      })
      .catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function renderCustomersPanel(targetId, isStudentProfiles) {
    var el = document.getElementById(targetId);
    if (!el) return;
    var cf = state.customerFilter;
    var rows = state.customers.filter(function (c) {
      if (cf.q && (c.fullName + " " + c.email + " " + c.phone + " " + c.countrySlug).toLowerCase().indexOf(cf.q.toLowerCase()) === -1) return false;
      return true;
    });
    el.innerHTML =
      '<div class="acc-page-head">' +
        '<div><h2>' + (isStudentProfiles ? "Student Profiles" : "Customers CRM") + " (" + rows.length + ")</h2><p>Click any customer to open the Customer 360 drawer with order history, documents, and communication log.</p></div>" +
      "</div>" +
      '<div class="acc-filter-bar"><input type="text" id="' + targetId + '-q" placeholder="Search name, email, phone..." value="' + esc(cf.q) + '" style="min-width:240px;"></div>' +
      '<div class="table-wrap"><table class="data"><thead><tr><th>Name</th><th>Email &amp; Phone</th><th>Country</th><th>Orders</th><th>Lifetime Spend</th><th>Last Order</th><th style="text-align:right;">Profile</th></tr></thead><tbody>' +
        (rows.length ? rows.map(function (c) {
          return "<tr><td><strong>" + esc(c.fullName || c.email) + "</strong></td><td>" + esc(c.email) + '<div class="muted" style="font-size:0.75rem;">' + esc(c.phone || "—") + "</div></td><td>" + esc(c.countrySlug || "—") +
            '</td><td class="acc-num">' + c.ordersCount + '</td><td class="acc-num"><strong>' + fmtEur(c.totalSpentEur) + "</strong></td><td>" + fmtDate(c.lastOrderAt) +
            '</td><td style="text-align:right;"><button type="button" class="btn btn-primary btn-xs crm-open-360" data-cid="' + esc(c.id) + '">Customer 360 →</button></td></tr>';
        }).join("") : '<tr><td colspan="7" class="muted center py-3">No customer profiles match your filter.</td></tr>') +
      "</tbody></table></div>";
    document.getElementById(targetId + "-q").addEventListener("input", function (e) { cf.q = e.target.value; renderCustomersPanel(targetId, isStudentProfiles); });
    el.querySelectorAll(".crm-open-360").forEach(function (b) {
      b.addEventListener("click", function () { openCustomerDrawer(b.getAttribute("data-cid")); });
    });
  }

  function openCustomerDrawer(customerId) {
    var drawerBack = document.getElementById("acc-customer-drawer");
    if (!drawerBack) return;
    drawerBack.innerHTML = '<div class="acc-drawer">' + skeletonHtml(5) + "</div>";
    drawerBack.classList.add("show");
    adminFetch("/api/admin/customers/" + encodeURIComponent(customerId))
      .then(function (data) {
        var c = data.customer;
        var orders = data.orders || [];
        var comms = data.communications || [];
        var docs = data.onboardingDocuments || [];
        drawerBack.innerHTML =
          '<div class="acc-drawer">' +
            '<div style="display:flex;justify-content:space-between;align-items:flex-start;">' +
              '<div><h3 style="margin:0;">' + esc(c.fullName || c.email) + '</h3><div class="muted" style="font-size:0.82rem;">' + esc(c.email) + (c.phone ? " · " + esc(c.phone) : "") + "</div></div>" +
              '<button type="button" class="btn btn-outline btn-xs" id="crm-drawer-close">✕ Close</button>' +
            "</div>" +
            '<div class="acc-kpi-grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:0;">' +
              '<div class="acc-kpi-card"><span class="acc-kpi-label">Orders</span><strong class="acc-kpi-value">' + c.ordersCount + "</strong></div>" +
              '<div class="acc-kpi-card"><span class="acc-kpi-label">Total Spent</span><strong class="acc-kpi-value">' + fmtEur(c.totalSpentEur) + "</strong></div>" +
              '<div class="acc-kpi-card"><span class="acc-kpi-label">Country</span><strong class="acc-kpi-value" style="font-size:0.95rem;">' + esc(c.countrySlug || "—") + "</strong></div>" +
            "</div>" +
            '<div class="panel" style="margin:0;"><h4 style="margin:0 0 0.5rem;">Orders (' + orders.length + ")</h4>" +
              (orders.length ? orders.map(function (o) {
                return '<div style="display:flex;justify-content:space-between;align-items:center;padding:0.4rem 0;border-bottom:1px solid var(--acc-border);font-size:0.8rem;">' +
                  '<div><strong class="acc-mono">' + esc(o.orderRef) + "</strong> — " + esc(o.productName) + "</div>" +
                  '<div style="display:flex;gap:0.35rem;align-items:center;">' + paymentBadge(o.paymentStatus) + ' <button type="button" class="btn btn-outline btn-xs crm-ord-btn" data-ref="' + esc(o.orderRef) + '">Open</button></div></div>';
              }).join("") : '<div class="muted" style="font-size:0.8rem;">No orders yet.</div>') +
            "</div>" +
            '<div class="panel" style="margin:0;"><h4 style="margin:0 0 0.5rem;">Onboarding Documents (' + docs.length + ")</h4>" +
              (docs.length ? '<ul class="doc-list">' + docs.map(function (d) {
                return "<li><span>" + esc(d.fileName || d.noteText || "Entry") + "</span>" +
                  (d.entryType === "document" ? '<button type="button" class="btn btn-outline btn-xs crm-doc-dl" data-ref="' + esc(d.orderRef) + '" data-id="' + esc(d.id) + '" data-fn="' + esc(d.fileName) + '">Download</button>' : "") + "</li>";
              }).join("") + "</ul>" : '<div class="muted" style="font-size:0.8rem;">No onboarding files uploaded.</div>') +
            "</div>" +
            '<div class="panel" style="margin:0;"><h4 style="margin:0 0 0.5rem;">Add Communication / Staff Note</h4>' +
              '<form id="crm-comm-form">' +
                '<div class="form-row"><div class="field"><label>Channel</label><select id="crm-c-chan"><option value="note">Internal Note</option><option value="email">Email to Customer</option><option value="whatsapp">WhatsApp Log</option></select></div>' +
                '<div class="field"><label>Subject</label><input type="text" id="crm-c-subj" placeholder="Optional subject"></div></div>' +
                '<div class="field"><textarea id="crm-c-msg" rows="2" required placeholder="Log call, guidance update, or send customer email..."></textarea></div>' +
                '<label style="display:flex;align-items:center;gap:0.4rem;font-size:0.8rem;margin-bottom:0.5rem;"><input type="checkbox" id="crm-c-send" style="width:auto;"> Also dispatch email via configured SMTP</label>' +
                '<button type="submit" class="btn btn-primary btn-sm">Save Entry</button>' +
              "</form>" +
              '<div style="margin-top:0.85rem;display:grid;gap:0.45rem;">' +
                comms.map(function (cm) {
                  return '<div style="padding:0.45rem 0.6rem;border-radius:7px;background:var(--acc-surface-2);font-size:0.79rem;">' +
                    '<div style="display:flex;justify-content:space-between;"><strong>' + esc(cm.channel.toUpperCase()) + (cm.subject ? " · " + esc(cm.subject) : "") + '</strong><span class="muted">' + fmtDate(cm.createdAt) + "</span></div>" +
                    '<div style="margin-top:0.2rem;">' + esc(cm.message) + "</div></div>";
                }).join("") +
              "</div>" +
            "</div>" +
          "</div>";

        function close() { drawerBack.classList.remove("show"); drawerBack.innerHTML = ""; }
        document.getElementById("crm-drawer-close").addEventListener("click", close);
        drawerBack.addEventListener("click", function (ev) { if (ev.target === drawerBack) close(); });
        drawerBack.querySelectorAll(".crm-ord-btn").forEach(function (b) {
          b.addEventListener("click", function () { openOrderModal(b.getAttribute("data-ref")); });
        });
        drawerBack.querySelectorAll(".crm-doc-dl").forEach(function (b) {
          b.addEventListener("click", function () {
            downloadWithAuth("/api/admin/orders/" + encodeURIComponent(b.getAttribute("data-ref")) + "/documents/" + encodeURIComponent(b.getAttribute("data-id")), b.getAttribute("data-fn") || "document")
              .catch(function (err) { showToast(err.message, true); });
          });
        });
        document.getElementById("crm-comm-form").addEventListener("submit", function (ev) {
          ev.preventDefault();
          adminFetch("/api/admin/customers/" + encodeURIComponent(c.id) + "/communications", {
            method: "POST",
            body: JSON.stringify({
              channel: document.getElementById("crm-c-chan").value,
              subject: document.getElementById("crm-c-subj").value.trim(),
              message: document.getElementById("crm-c-msg").value.trim(),
              sendEmail: document.getElementById("crm-c-send").checked
            })
          }).then(function () { showToast("Communication logged."); openCustomerDrawer(c.id); })
            .catch(function (err) { showToast(err.message, true); });
        });
      })
      .catch(function (err) {
        drawerBack.innerHTML = '<div class="acc-drawer"><div class="notice error show">' + esc(err.message) + '</div><button type="button" class="btn btn-outline btn-sm" id="crm-err-c">Close</button></div>';
        document.getElementById("crm-err-c").addEventListener("click", function () { drawerBack.classList.remove("show"); });
      });
  }

  /* ============================================================
     9. LANDING PAGE STUDIO (SPLIT PREVIEW + VERSION RESTORE), NAV, CONTENT, MEDIA, LEGAL, SEO
     ============================================================ */
  function loadStudioTab() {
    var el = document.getElementById("panel-mkt-studio");
    if (!el) return;
    el.innerHTML = skeletonHtml(5);
    adminFetch("/api/admin/landing-studio")
      .then(function (data) {
        state.studio = data;
        renderStudioTab();
      })
      .catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function renderStudioTab() {
    var el = document.getElementById("panel-mkt-studio");
    if (!el || !state.studio || !state.studio.draft) return;
    var lp = state.studio.draft;
    var hero = lp.hero || {};
    var story = lp.storytelling || {};
    var closeCta = lp.closingCta || {};
    var versions = state.studio.versions || [];

    function collectStudioDraft() {
      var next = JSON.parse(JSON.stringify(state.studio.draft));
      next.hero.headline = document.getElementById("st-hero-head").value;
      next.hero.subtitle = document.getElementById("st-hero-sub").value;
      next.hero.primaryCtaLabel = document.getElementById("st-hero-p-lbl").value;
      next.hero.backgroundImageUrl = document.getElementById("st-hero-img").value;
      next.hero.backgroundVideoUrl = document.getElementById("st-hero-vid").value;
      next.hero.rotatingKeywords = document.getElementById("st-hero-kw").value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      next.storytelling.statements = document.getElementById("st-story-lines").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
      next.storytelling.finalHeadline = document.getElementById("st-story-final").value;
      next.closingCta.headline = document.getElementById("st-close-head").value;
      next.closingCta.subtitle = document.getElementById("st-close-sub").value;
      return next;
    }

    el.innerHTML =
      '<div class="acc-page-head">' +
        '<div><h2>Landing Page Studio' + (state.studio.hasDraftChanges ? " " + statusPill("Unpublished Draft", "amber") : " " + statusPill("Live Synced", "green")) + '</h2><p>Edit hero cinema, storytelling copy, and CTAs with live side-by-side preview and version restore.</p></div>' +
        '<div style="display:flex;gap:0.45rem;flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-outline btn-sm" id="st-reset">Discard Draft</button>' +
          '<button type="button" class="btn btn-outline btn-sm" id="st-save-draft">Save Draft</button>' +
          '<button type="button" class="btn btn-emerald btn-sm" id="st-publish">Publish Live ✓</button>' +
        "</div>" +
      "</div>" +
      '<div class="acc-studio-split">' +
        '<div style="display:grid;gap:1rem;">' +
          '<div class="panel" style="margin:0;"><h3 style="margin-top:0;">Hero Cinema &amp; Kinetic Copy</h3>' +
            '<div class="field"><label>Hero Headline</label><input type="text" id="st-hero-head" value="' + esc(hero.headline || "") + '"></div>' +
            '<div class="field"><label>Hero Subtitle</label><textarea id="st-hero-sub" rows="2">' + esc(hero.subtitle || "") + "</textarea></div>" +
            '<div class="form-row"><div class="field"><label>Primary CTA Label</label><input type="text" id="st-hero-p-lbl" value="' + esc(hero.primaryCtaLabel || "") + '"></div>' +
            '<div class="field"><label>Rotating Keywords (comma-separated)</label><input type="text" id="st-hero-kw" value="' + esc((hero.rotatingKeywords || []).join(", ")) + '"></div></div>' +
            '<div class="form-row"><div class="field"><label>Background Photo URL</label><input type="text" id="st-hero-img" value="' + esc(hero.backgroundImageUrl || "") + '"></div>' +
            '<div class="field"><label>Background Video URL (MP4)</label><input type="text" id="st-hero-vid" value="' + esc(hero.backgroundVideoUrl || "") + '"></div></div>' +
          "</div>" +
          '<div class="panel" style="margin:0;"><h3 style="margin-top:0;">Storytelling &amp; Closing Banner</h3>' +
            '<div class="field"><label>Storytelling Statements (one per line)</label><textarea id="st-story-lines" rows="3">' + esc((story.statements || []).join("\n")) + "</textarea></div>" +
            '<div class="field"><label>Storytelling Final Headline</label><input type="text" id="st-story-final" value="' + esc(story.finalHeadline || "") + '"></div>' +
            '<div class="form-row"><div class="field"><label>Closing Headline</label><input type="text" id="st-close-head" value="' + esc(closeCta.headline || "") + '"></div>' +
            '<div class="field"><label>Closing Subtitle</label><input type="text" id="st-close-sub" value="' + esc(closeCta.subtitle || "") + '"></div></div>' +
          "</div>" +
          '<div class="panel" style="margin:0;"><h3 style="margin-top:0;">Saved Versions (' + versions.length + ")</h3>" +
            (versions.length ? '<div style="display:grid;gap:0.4rem;">' + versions.slice(0, 8).map(function (v) {
              return '<div style="display:flex;justify-content:space-between;align-items:center;padding:0.4rem 0.55rem;border:1px solid var(--acc-border);border-radius:7px;font-size:0.8rem;">' +
                '<div><strong>' + esc(v.label) + '</strong><div class="muted" style="font-size:0.72rem;">' + esc(v.createdBy) + " · " + fmtDate(v.createdAt) + "</div></div>" +
                '<button type="button" class="btn btn-outline btn-xs st-restore" data-vid="' + esc(v.id) + '">Restore Draft</button></div>';
            }).join("") + "</div>" : '<div class="muted" style="font-size:0.82rem;">Publish or create a snapshot to build version history.</div>') +
          "</div>" +
        "</div>" +
        '<div class="acc-studio-preview-pane">' +
          '<div class="acc-studio-preview-bar"><span>Live Storefront Preview (?preview=1)</span><button type="button" class="btn btn-outline btn-xs" id="st-reload-iframe">↻ Reload Preview</button></div>' +
          '<iframe id="st-preview-iframe" class="acc-studio-iframe" src="/?preview=1" title="Landing Page Preview"></iframe>' +
        "</div>" +
      "</div>";

    function reloadIframe() {
      var f = document.getElementById("st-preview-iframe");
      if (f) f.src = "/?preview=1&t=" + Date.now();
    }
    document.getElementById("st-reload-iframe").addEventListener("click", reloadIframe);
    document.getElementById("st-save-draft").addEventListener("click", function () {
      adminFetch("/api/admin/landing-studio/draft", { method: "PUT", body: JSON.stringify({ landingPage: collectStudioDraft() }) })
        .then(function () { showToast("Draft saved."); clearDirty("mkt-studio"); state.studio.hasDraftChanges = true; reloadIframe(); })
        .catch(function (err) { showToast(err.message, true); });
    });
    document.getElementById("st-publish").addEventListener("click", function () {
      adminFetch("/api/admin/landing-studio/publish", { method: "POST", body: JSON.stringify({ landingPage: collectStudioDraft() }) })
        .then(function () { showToast("Landing page published live!"); clearDirty("mkt-studio"); loadStudioTab(); })
        .catch(function (err) { showToast(err.message, true); });
    });
    document.getElementById("st-reset").addEventListener("click", function () {
      openConfirmModal("Discard Draft", "Reset landing page draft to currently published live version?", "Discard", function () {
        adminFetch("/api/admin/landing-studio/reset-draft", { method: "POST" }).then(function () { clearDirty("mkt-studio"); loadStudioTab(); showToast("Draft reset."); });
      });
    });
    el.querySelectorAll(".st-restore").forEach(function (b) {
      b.addEventListener("click", function () {
        adminFetch("/api/admin/landing-studio/restore/" + encodeURIComponent(b.getAttribute("data-vid")), { method: "POST", body: JSON.stringify({ publishImmediately: false }) })
          .then(function () { showToast("Version restored into draft."); loadStudioTab(); })
          .catch(function (err) { showToast(err.message, true); });
      });
    });
  }

  function loadNavTab() {
    var el = document.getElementById("panel-mkt-nav");
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    adminFetch("/api/admin/landing-studio").then(function (data) {
      var lp = data.draft || data.live;
      var nav = lp.navigation || { ctaLabel: "Explore Services", ctaHref: "/services", hideOnScrollDown: true, items: [] };
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Navigation Management</h2><p>Control public top navigation items, visibility, mega-menu flags, and primary CTA button.</p></div>' +
        '<button type="button" class="btn btn-emerald btn-sm" id="nav-save-pub">Save &amp; Publish Navigation</button></div>' +
        '<div class="panel"><div class="form-row">' +
          '<div class="field"><label>Primary CTA Label</label><input type="text" id="nav-cta-lbl" value="' + esc(nav.ctaLabel || "") + '"></div>' +
          '<div class="field"><label>Primary CTA Link</label><input type="text" id="nav-cta-href" value="' + esc(nav.ctaHref || "") + '"></div>' +
        '</div><label><input type="checkbox" id="nav-hide"' + (nav.hideOnScrollDown ? " checked" : "") + ' style="width:auto;"> Hide header smoothly when scrolling down</label></div>' +
        '<div class="table-wrap"><table class="data"><thead><tr><th>Label</th><th>URL / Anchor</th><th>Mega Menu</th><th>Visible</th></tr></thead><tbody>' +
          (nav.items || []).map(function (it, idx) {
            return '<tr data-nav-idx="' + idx + '"><td><input type="text" class="nav-lbl" value="' + esc(it.label) + '"></td><td><input type="text" class="nav-href" value="' + esc(it.href) + '"></td>' +
              '<td class="center"><input type="checkbox" class="nav-mega"' + (it.hasMegaMenu ? " checked" : "") + ' style="width:auto;"></td>' +
              '<td class="center"><input type="checkbox" class="nav-vis"' + (it.visible !== false ? " checked" : "") + ' style="width:auto;"></td></tr>';
          }).join("") +
        "</tbody></table></div>";
      document.getElementById("nav-save-pub").addEventListener("click", function () {
        var next = JSON.parse(JSON.stringify(lp));
        next.navigation.ctaLabel = document.getElementById("nav-cta-lbl").value.trim();
        next.navigation.ctaHref = document.getElementById("nav-cta-href").value.trim();
        next.navigation.hideOnScrollDown = document.getElementById("nav-hide").checked;
        next.navigation.items = (nav.items || []).map(function (orig, idx) {
          var tr = el.querySelector('tr[data-nav-idx="' + idx + '"]');
          return Object.assign({}, orig, {
            label: tr.querySelector(".nav-lbl").value.trim(),
            href: tr.querySelector(".nav-href").value.trim(),
            hasMegaMenu: tr.querySelector(".nav-mega").checked,
            visible: tr.querySelector(".nav-vis").checked
          });
        });
        adminFetch("/api/admin/landing-studio/publish", { method: "POST", body: JSON.stringify({ landingPage: next }) })
          .then(function () { showToast("Public navigation published."); })
          .catch(function (err) { showToast(err.message, true); });
      });
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function loadContentTab() {
    var el = document.getElementById("panel-mkt-content");
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    adminFetch("/api/admin/settings").then(function (data) {
      var s = data.settings;
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Website Content &amp; Storefront Copy</h2><p>Edit global announcement bar, homepage headline, footer copy, and cookie notice without touching source code.</p></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="cnt-save">Save Content Settings</button></div>' +
        '<div class="panel">' +
          '<div class="field"><label>Homepage Headline</label><input type="text" id="cnt-head" value="' + esc(s.homepageHeadline || "") + '"></div>' +
          '<div class="field"><label>Homepage Subheadline</label><textarea id="cnt-sub" rows="2">' + esc(s.homepageSubheadline || "") + "</textarea></div>" +
          '<div class="field"><label>Top Announcement Banner (optional)</label><input type="text" id="cnt-ann" value="' + esc(s.announcementBanner || "") + '"></div>' +
          '<div class="field"><label>Footer Company Summary</label><textarea id="cnt-foot" rows="2">' + esc(s.footerText || "") + "</textarea></div>" +
          '<div class="field"><label>Cookie Consent Banner Text</label><textarea id="cnt-cookie" rows="2">' + esc(s.cookieConsentText || "") + "</textarea></div>" +
        "</div>";
      document.getElementById("cnt-save").addEventListener("click", function () {
        adminFetch("/api/admin/settings", {
          method: "PUT",
          body: JSON.stringify({
            homepageHeadline: document.getElementById("cnt-head").value,
            homepageSubheadline: document.getElementById("cnt-sub").value,
            announcementBanner: document.getElementById("cnt-ann").value,
            footerText: document.getElementById("cnt-foot").value,
            cookieConsentText: document.getElementById("cnt-cookie").value
          })
        }).then(function () { showToast("Website content updated."); }).catch(function (err) { showToast(err.message, true); });
      });
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function loadMediaTab() {
    var el = document.getElementById("panel-mkt-media");
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    adminFetch("/api/admin/media").then(function (data) {
      state.mediaFiles = data.files || [];
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Media Library (' + state.mediaFiles.length + ')</h2><p>Upload, inspect, copy URLs, or remove images and videos hosted in <code>/uploads/site/</code>.</p></div>' +
        '<label class="btn btn-primary btn-sm" style="cursor:pointer;">+ Upload Media File<input type="file" id="med-upload-inp" accept="image/*,video/mp4,video/webm" style="display:none;"></label></div>' +
        '<div class="acc-media-grid">' +
          (state.mediaFiles.length ? state.mediaFiles.map(function (f) {
            var isVid = /\.(mp4|webm)$/i.test(f.fileName);
            var preview = isVid ? '<div class="muted acc-mono">VIDEO ASSET</div>' : '<img src="' + esc(f.url) + '" alt="' + esc(f.fileName) + '" loading="lazy">';
            return '<div class="acc-media-card"><div class="acc-media-thumb">' + preview + '</div><div class="acc-media-body"><strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(f.fileName) + '</strong>' +
              '<span class="muted">' + Math.round(f.sizeBytes / 1024) + " KB · " + fmtDate(f.createdAt) + "</span>" +
              '<div style="display:flex;gap:0.35rem;"><button type="button" class="btn btn-outline btn-xs med-copy" data-url="' + esc(f.url) + '">Copy URL</button><button type="button" class="btn btn-danger btn-xs med-del" data-fn="' + esc(f.fileName) + '">Delete</button></div></div></div>';
          }).join("") : '<div class="muted py-3">No uploaded site media assets yet.</div>') +
        "</div>";

      document.getElementById("med-upload-inp").addEventListener("change", function (e) {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        uploadSiteAsset(f).then(function () { showToast("Media uploaded."); loadMediaTab(); }).catch(function (err) { showToast(err.message, true); });
      });
      el.querySelectorAll(".med-copy").forEach(function (b) {
        b.addEventListener("click", function () {
          if (navigator.clipboard) navigator.clipboard.writeText(b.getAttribute("data-url")).then(function () { showToast("Media URL copied."); });
        });
      });
      el.querySelectorAll(".med-del").forEach(function (b) {
        b.addEventListener("click", function () {
          var fn = b.getAttribute("data-fn");
          openConfirmModal("Delete Media Asset", "Permanently remove '" + fn + "'?", "Delete", function () {
            adminFetch("/api/admin/media/" + encodeURIComponent(fn), { method: "DELETE" })
              .then(function () { showToast("Media deleted."); loadMediaTab(); })
              .catch(function (err) { showToast(err.message, true); });
          });
        });
      });
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function loadLegalOrSeoTab(mode) {
    var targetId = mode === "seo" ? "panel-mkt-seo" : "panel-mkt-legal";
    var el = document.getElementById(targetId);
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    adminFetch("/api/admin/settings").then(function (data) {
      var s = data.settings;
      if (mode === "seo") {
        var seo = s.seo || {};
        el.innerHTML =
          '<div class="acc-page-head"><div><h2>SEO &amp; Metadata Settings</h2><p>Control default meta title, description, canonical base URL, and analytics defaults.</p></div>' +
          '<button type="button" class="btn btn-primary btn-sm" id="seo-save">Save SEO Settings</button></div>' +
          '<div class="panel">' +
            '<div class="field"><label>Default Meta Title</label><input type="text" id="seo-title" value="' + esc(seo.defaultTitle || "") + '"></div>' +
            '<div class="field"><label>Default Meta Description</label><textarea id="seo-desc" rows="3">' + esc(seo.defaultDescription || "") + "</textarea></div>" +
            '<div class="field"><label>Canonical Base URL</label><input type="url" id="seo-canon" value="' + esc(seo.canonicalBaseUrl || "") + '"></div>' +
            '<label><input type="checkbox" id="seo-an"' + (s.analyticsEnabledByDefault ? " checked" : "") + ' style="width:auto;"> Enable consent-ready storefront analytics tracking</label>' +
          "</div>";
        document.getElementById("seo-save").addEventListener("click", function () {
          adminFetch("/api/admin/settings", {
            method: "PUT",
            body: JSON.stringify({
              seo: { defaultTitle: document.getElementById("seo-title").value.trim(), defaultDescription: document.getElementById("seo-desc").value.trim(), canonicalBaseUrl: document.getElementById("seo-canon").value.trim() },
              analyticsEnabledByDefault: document.getElementById("seo-an").checked
            })
          }).then(function () { showToast("SEO settings saved."); }).catch(function (err) { showToast(err.message, true); });
        });
      } else {
        var lp = s.legalPolicies || {};
        el.innerHTML =
          '<div class="acc-page-head"><div><h2>Legal &amp; EU Compliance Pages</h2><p>Manage Terms, Privacy, Refund, Cookie, and Service Delivery disclosures linked in footer.</p></div>' +
          '<button type="button" class="btn btn-primary btn-sm" id="leg-save">Save Legal Policies</button></div>' +
          '<div class="panel">' +
            '<div class="field"><label>Terms &amp; Conditions (/legal/terms)</label><textarea id="leg-terms" rows="4">' + esc(lp.terms || "") + "</textarea></div>" +
            '<div class="field"><label>Privacy Policy (/legal/privacy)</label><textarea id="leg-priv" rows="4">' + esc(lp.privacy || "") + "</textarea></div>" +
            '<div class="field"><label>Refund Policy (/legal/refund)</label><textarea id="leg-ref" rows="4">' + esc(lp.refund || "") + "</textarea></div>" +
            '<div class="field"><label>Cookie Policy (/legal/cookie)</label><textarea id="leg-cook" rows="3">' + esc(lp.cookie || "") + "</textarea></div>" +
            '<div class="field"><label>Service Delivery Policy (/legal/service-delivery)</label><textarea id="leg-del" rows="3">' + esc(lp.serviceDelivery || "") + "</textarea></div>" +
          "</div>";
        document.getElementById("leg-save").addEventListener("click", function () {
          adminFetch("/api/admin/settings", {
            method: "PUT",
            body: JSON.stringify({
              legalPolicies: {
                terms: document.getElementById("leg-terms").value,
                privacy: document.getElementById("leg-priv").value,
                refund: document.getElementById("leg-ref").value,
                cookie: document.getElementById("leg-cook").value,
                serviceDelivery: document.getElementById("leg-del").value
              }
            })
          }).then(function () { showToast("Legal policies saved."); }).catch(function (err) { showToast(err.message, true); });
        });
      }
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  /* ============================================================
     10. FINANCE REPORTS, SETTINGS, ROLES/STAFF, PAYMENT, SMTP, SECURITY, BACKUPS & AUDIT
     ============================================================ */
  function loadReportsTab() {
    var el = document.getElementById("panel-mkt-reports");
    if (!el) return;
    el.innerHTML =
      '<div class="acc-page-head"><div><h2>Financial Reports &amp; Exports</h2><p>Download sanitized CSV accounting reports and inspect verified ledger summaries.</p></div></div>' +
      '<div class="grid-3">' +
        '<div class="panel"><h3>Orders Financial Ledger</h3><p class="muted" style="font-size:0.82rem;">Every order with EUR total, customer email, payment status, and Stripe session ID.</p><button type="button" class="btn btn-primary btn-sm" id="rep-orders">⬇ Export Orders CSV</button></div>' +
        '<div class="panel"><h3>Service Catalog Matrix</h3><p class="muted" style="font-size:0.82rem;">Complete product catalog with pricing, discount tiers, and Stripe link audit.</p><button type="button" class="btn btn-primary btn-sm" id="rep-prods">⬇ Export Products CSV</button></div>' +
        '<div class="panel"><h3>Full Database Snapshot</h3><p class="muted" style="font-size:0.82rem;">JSON archive of catalog, orders, customers, staff accounts, and settings.</p><button type="button" class="btn btn-outline btn-sm" id="rep-json">⬇ Export JSON Backup</button></div>' +
      "</div>";
    document.getElementById("rep-orders").addEventListener("click", function () { downloadWithAuth("/api/admin/orders/export.csv", "orders-export.csv").catch(function (e) { showToast(e.message, true); }); });
    document.getElementById("rep-prods").addEventListener("click", function () { downloadWithAuth("/api/admin/products/export.csv", "products-catalog.csv").catch(function (e) { showToast(e.message, true); }); });
    document.getElementById("rep-json").addEventListener("click", function () { downloadWithAuth("/api/admin/backup/export.json", "scb-backup.json").catch(function (e) { showToast(e.message, true); }); });
  }

  function loadSettingsTab() {
    var el = document.getElementById("panel-mkt-settings");
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    adminFetch("/api/admin/settings").then(function (data) {
      var s = data.settings;
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>General Company Settings</h2><p>Corporate entity details for HJ Global Solutions s.r.o., brand identity, and support channels.</p></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="gen-save">Save General Settings</button></div>' +
        '<div class="panel">' +
          '<div class="form-row"><div class="field"><label>Brand / Store Name</label><input type="text" id="gs-comp" value="' + esc(s.companyName || "") + '"></div>' +
          '<div class="field"><label>Legal Operator</label><input type="text" id="gs-op" value="' + esc(s.legalOperator || "") + '"></div></div>' +
          '<div class="form-row"><div class="field"><label>Company Registration (IČO)</label><input type="text" id="gs-reg" value="' + esc(s.companyRegistrationNumber || "") + '"></div>' +
          '<div class="field"><label>VAT ID (DIČ)</label><input type="text" id="gs-vat" value="' + esc(s.companyVatId || "") + '"></div></div>' +
          '<div class="field"><label>Registered Address</label><input type="text" id="gs-addr" value="' + esc(s.registeredAddress || "") + '"></div>' +
          '<div class="form-row"><div class="field"><label>Support Email</label><input type="email" id="gs-sup" value="' + esc(s.supportEmail || "") + '"></div>' +
          '<div class="field"><label>Admissions Email</label><input type="email" id="gs-adm" value="' + esc(s.admissionsEmail || "") + '"></div>' +
          '<div class="field"><label>Sales &amp; Payment Links Email</label><input type="email" id="gs-sales" value="' + esc(s.salesEmail || "sales@hj-global-solutions.eu") + '"></div>' +
          '<div class="field"><label>Phone / WhatsApp Number</label><input type="text" id="gs-wa" value="' + esc(s.whatsapp || "") + '"></div></div>' +
        "</div>";
      document.getElementById("gen-save").addEventListener("click", function () {
        adminFetch("/api/admin/settings", {
          method: "PUT",
          body: JSON.stringify({
            companyName: document.getElementById("gs-comp").value.trim(),
            legalOperator: document.getElementById("gs-op").value.trim(),
            companyRegistrationNumber: document.getElementById("gs-reg").value.trim(),
            companyVatId: document.getElementById("gs-vat").value.trim(),
            registeredAddress: document.getElementById("gs-addr").value.trim(),
            supportEmail: document.getElementById("gs-sup").value.trim(),
            admissionsEmail: document.getElementById("gs-adm").value.trim(),
            salesEmail: document.getElementById("gs-sales").value.trim(),
            whatsapp: document.getElementById("gs-wa").value.trim()
          })
        }).then(function () { showToast("General settings saved."); }).catch(function (err) { showToast(err.message, true); });
      });
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function loadRolesTab() {
    var el = document.getElementById("panel-mkt-roles");
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    adminFetch("/api/admin/staff-users").then(function (data) {
      state.staffUsers = data.users || [];
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Users &amp; Role-Based Access Control</h2><p>Manage staff accounts across Super Admin, Admin, Finance Manager, Counselor, Content Manager, and Support Staff roles.</p></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="rl-add-staff">+ Add Staff User</button></div>' +
        '<div class="table-wrap"><table class="data"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last Login</th><th style="text-align:right;">Actions</th></tr></thead><tbody>' +
          (state.staffUsers.length ? state.staffUsers.map(function (u) {
            return "<tr><td><strong>" + esc(u.fullName) + "</strong></td><td>" + esc(u.email) + "</td><td>" + statusPill(u.role, "blue") + "</td><td>" + statusPill(u.active ? "Active" : "Suspended", u.active ? "green" : "red") + "</td><td>" + fmtDate(u.lastLoginAt) +
              '</td><td style="text-align:right;"><button type="button" class="btn btn-outline btn-xs rl-edit" data-id="' + esc(u.id) + '">Edit</button> <button type="button" class="btn btn-danger btn-xs rl-del" data-id="' + esc(u.id) + '">Remove</button></td></tr>';
          }).join("") : '<tr><td colspan="6" class="muted center py-3">No secondary staff users added yet.</td></tr>') +
        "</tbody></table></div>";
      document.getElementById("rl-add-staff").addEventListener("click", function () { openStaffModal(null); });
      el.querySelectorAll(".rl-edit").forEach(function (b) {
        b.addEventListener("click", function () {
          var u = state.staffUsers.find(function (x) { return x.id === b.getAttribute("data-id"); });
          if (u) openStaffModal(u);
        });
      });
      el.querySelectorAll(".rl-del").forEach(function (b) {
        b.addEventListener("click", function () {
          openConfirmModal("Delete Staff User", "Revoke access for this staff user?", "Remove", function () {
            adminFetch("/api/admin/staff-users/" + encodeURIComponent(b.getAttribute("data-id")), { method: "DELETE" })
              .then(function () { showToast("Staff user removed."); loadRolesTab(); })
              .catch(function (err) { showToast(err.message, true); });
          });
        });
      });
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function openStaffModal(user) {
    var modal = document.getElementById("acc-staff-modal");
    if (!modal) return;
    var u = user || { id: "", fullName: "", email: "", role: "support_staff", active: true };
    modal.innerHTML =
      '<div class="modal" style="width:min(480px,100%);">' +
        '<button type="button" class="modal-close" id="sf-close">✕</button>' +
        '<h3 style="margin:0 0 0.75rem;">' + (u.id ? "Edit Staff User" : "Create Staff User") + "</h3>" +
        '<form id="sf-form">' +
          '<div class="field"><label>Full Name *</label><input type="text" id="sf-name" value="' + esc(u.fullName) + '" required></div>' +
          '<div class="field"><label>Corporate Email *</label><input type="email" id="sf-email" value="' + esc(u.email) + '" required></div>' +
          '<div class="form-row"><div class="field"><label>Role</label><select id="sf-role">' +
            ["super_admin", "admin", "finance_manager", "counselor", "content_manager", "support_staff"].map(function (r) {
              return '<option value="' + r + '"' + (u.role === r ? " selected" : "") + ">" + r + "</option>";
            }).join("") +
          '</select></div><div class="field"><label>' + (u.id ? "New Password (optional)" : "Password *") + '</label><input type="password" id="sf-pw"' + (u.id ? "" : " required") + ' minlength="6"></div></div>' +
          '<label style="display:flex;align-items:center;gap:0.4rem;margin-bottom:0.85rem;"><input type="checkbox" id="sf-act"' + (u.active ? " checked" : "") + ' style="width:auto;"> Account Active</label>' +
          '<div style="display:flex;justify-content:flex-end;gap:0.5rem;"><button type="button" class="btn btn-outline btn-sm" id="sf-cancel">Cancel</button><button type="submit" class="btn btn-primary btn-sm">Save Staff Account</button></div>' +
        "</form>" +
      "</div>";
    modal.classList.add("show");
    function close() { modal.classList.remove("show"); modal.innerHTML = ""; }
    document.getElementById("sf-close").addEventListener("click", close);
    document.getElementById("sf-cancel").addEventListener("click", close);
    document.getElementById("sf-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var pw = document.getElementById("sf-pw").value;
      adminFetch("/api/admin/staff-users", {
        method: "POST",
        body: JSON.stringify({
          id: u.id || undefined,
          fullName: document.getElementById("sf-name").value.trim(),
          email: document.getElementById("sf-email").value.trim(),
          role: document.getElementById("sf-role").value,
          active: document.getElementById("sf-act").checked,
          password: pw || undefined
        })
      }).then(function () { showToast("Staff user saved."); close(); loadRolesTab(); })
        .catch(function (err) { showToast(err.message, true); });
    });
  }

  function loadPaymentSettingsTab() {
    var el = document.getElementById("panel-mkt-payment-settings");
    if (!el) return;
    el.innerHTML = skeletonHtml(3);
    adminFetch("/api/admin/settings").then(function (data) {
      var s = data.settings;
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Payment Rules &amp; Stripe Governance</h2><p>Control global EUR floor enforcement and admin override permissions.</p></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="ps-save">Save Payment Settings</button></div>' +
        '<div class="panel">' +
          '<div class="form-row"><div class="field"><label>Minimum Service Price Floor (EUR)</label><input type="number" id="ps-min" value="' + esc(s.minServicePriceEur || 115) + '"></div>' +
          '<div class="field"><label>Stripe Webhook Path</label><input type="text" value="/api/stripe/webhook" readonly></div></div>' +
          '<label><input type="checkbox" id="ps-ovr"' + (s.allowAdminMinPriceOverride ? " checked" : "") + ' style="width:auto;"> Allow super-admin per-product minimum price override when saving products</label>' +
          '<div class="mt-2"><button type="button" class="btn btn-outline btn-sm" id="ps-go-links">Open Stripe Payment Links Table →</button></div>' +
        "</div>";
      document.getElementById("ps-go-links").addEventListener("click", function () { if (typeof switchTab === "function") switchTab("mkt-stripe"); });
      document.getElementById("ps-save").addEventListener("click", function () {
        adminFetch("/api/admin/settings", {
          method: "PUT",
          body: JSON.stringify({ minServicePriceEur: Number(document.getElementById("ps-min").value || 115), allowAdminMinPriceOverride: document.getElementById("ps-ovr").checked })
        }).then(function () { showToast("Payment rules saved."); }).catch(function (err) { showToast(err.message, true); });
      });
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function loadSmtpTab() {
    var el = document.getElementById("panel-mkt-smtp");
    if (!el) return;
    el.innerHTML = skeletonHtml(4);
    adminFetch("/api/email-config").then(function (data) {
      var cfg = data.config || {};
      var logs = data.logs || [];
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Email &amp; SMTP Server Configuration</h2><p>Configure outgoing mail transport, admin alert recipients, and test SMTP delivery.</p></div>' +
        '<button type="button" class="btn btn-outline btn-sm" id="sm-test">🧪 Send Test Email</button></div>' +
        '<form id="sm-form" class="panel">' +
          '<div class="form-row"><div class="field"><label>SMTP Host</label><input type="text" id="sm-host" value="' + esc(cfg.host || "") + '"></div>' +
          '<div class="field"><label>SMTP Port</label><input type="number" id="sm-port" value="' + esc(cfg.port || 587) + '"></div></div>' +
          '<div class="form-row"><div class="field"><label>SMTP User</label><input type="text" id="sm-user" value="' + esc(cfg.user || "") + '"></div>' +
          '<div class="field"><label>SMTP Password</label><input type="password" id="sm-pass" placeholder="Leave blank to keep existing"></div></div>' +
          '<div class="form-row"><div class="field"><label>From Name</label><input type="text" id="sm-fname" value="' + esc(cfg.fromName || "") + '"></div>' +
          '<div class="field"><label>From Email</label><input type="email" id="sm-femail" value="' + esc(cfg.fromEmail || "") + '"></div>' +
          '<div class="field"><label>Admin Alert Recipient</label><input type="email" id="sm-aemail" value="' + esc(cfg.adminEmail || "") + '"></div></div>' +
          '<label style="display:block;margin-bottom:0.85rem;"><input type="checkbox" id="sm-sec"' + (cfg.secure ? " checked" : "") + ' style="width:auto;"> Enforce SSL/TLS</label>' +
          '<button type="submit" class="btn btn-primary btn-sm">Save SMTP Settings</button>' +
        "</form>" +
        '<div class="panel" style="margin-bottom:0;"><h3 style="margin-top:0;">Recent Dispatch Logs (' + logs.length + ")</h3>" +
          '<div class="table-wrap"><table class="data"><thead><tr><th>Recipient</th><th>Subject</th><th>Status</th><th>Time</th></tr></thead><tbody>' +
            (logs.length ? logs.map(function (l) {
              var statusText = l.statusMessage || l.status || (l.sentReal ? "Sent" : "Logged");
              var statusTone = l.sentReal ? "green" : "amber";
              return "<tr><td>" + esc(l.to) + "</td><td>" + esc(l.subject) + "</td><td>" + statusPill(statusText, statusTone) + "</td><td>" + fmtDate(l.timestamp) + "</td></tr>";
            }).join("") : '<tr><td colspan="4" class="muted center py-3">No recent emails logged.</td></tr>') +
          "</tbody></table></div></div>";
      document.getElementById("sm-form").addEventListener("submit", function (e) {
        e.preventDefault();
        var body = {
          host: document.getElementById("sm-host").value.trim(),
          port: Number(document.getElementById("sm-port").value || 587),
          user: document.getElementById("sm-user").value.trim(),
          fromName: document.getElementById("sm-fname").value.trim(),
          fromEmail: document.getElementById("sm-femail").value.trim(),
          adminEmail: document.getElementById("sm-aemail").value.trim(),
          secure: document.getElementById("sm-sec").checked
        };
        var pw = document.getElementById("sm-pass").value;
        if (pw) body.pass = pw;
        adminFetch("/api/email-config", { method: "POST", body: JSON.stringify(body) })
          .then(function () { showToast("SMTP configuration saved."); loadSmtpTab(); })
          .catch(function (err) { showToast(err.message, true); });
      });
      document.getElementById("sm-test").addEventListener("click", function () {
        var target = document.getElementById("sm-aemail").value.trim();
        adminFetch("/api/test-email", { method: "POST", body: JSON.stringify({ recipient: target }) })
          .then(function () { showToast("Test email dispatched."); loadSmtpTab(); })
          .catch(function (err) { showToast(err.message, true); });
      });
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  function loadSecurityTab() {
    var el = document.getElementById("panel-mkt-security");
    if (!el) return;
    var s = state.session || {};
    el.innerHTML =
      '<div class="acc-page-head"><div><h2>Security &amp; Session Controls</h2><p>Manage administrator credentials, HMAC token sessions, and rate-limiting protections.</p></div></div>' +
      '<div class="grid-2">' +
        '<div class="panel"><h3 style="margin-top:0;">Active Session</h3><dl class="kv">' +
          "<dt>Signed-In Account</dt><dd>" + esc(s.email || "—") + "</dd>" +
          "<dt>Assigned Role</dt><dd>" + esc(s.role || "super_admin") + "</dd>" +
          "<dt>Auth Mechanism</dt><dd>scrypt + HMAC-SHA256 Bearer Session</dd>" +
          "<dt>Brute-Force Shield</dt><dd>Active (sliding lock on failed attempts)</dd>" +
        '</dl><div class="mt-2"><button type="button" class="btn btn-primary btn-sm" id="sec-pw-btn">Change Password</button></div></div>' +
        '<div class="panel"><h3 style="margin-top:0;">Audit Trail</h3><p class="muted" style="font-size:0.84rem;">Every administrative change, refund, role assignment, and backup restore is immutably logged.</p>' +
        '<button type="button" class="btn btn-outline btn-sm" id="sec-audit-btn">Open Full Audit Logs →</button></div>' +
      "</div>";
    document.getElementById("sec-pw-btn").addEventListener("click", openChangePasswordModal);
    document.getElementById("sec-audit-btn").addEventListener("click", function () { if (typeof switchTab === "function") switchTab("mkt-audit"); });
  }

  function loadBackupsTab() {
    var el = document.getElementById("panel-mkt-backups");
    if (!el) return;
    el.innerHTML =
      '<div class="acc-page-head"><div><h2>Database Backups &amp; Snapshot Restore</h2><p>Export a full SQLite JSON snapshot or safely restore from a previous backup archive.</p></div></div>' +
      '<div class="grid-2">' +
        '<div class="panel"><h3 style="margin-top:0;">Export Complete Database Snapshot</h3><p class="muted" style="font-size:0.84rem;">Downloads countries, categories, products, orders, CRM customers, staff roles, settings, and version snapshots.</p>' +
        '<button type="button" class="btn btn-primary btn-sm" id="bk-export">⬇ Download JSON Snapshot</button></div>' +
        '<div class="panel"><h3 style="margin-top:0;">Restore from Snapshot JSON</h3><p class="muted" style="font-size:0.84rem;">Upload a verified <code>scb-backup-*.json</code> file to restore catalog, orders, and configuration.</p>' +
        '<div class="field"><input type="file" id="bk-file" accept=".json,application/json"></div>' +
        '<button type="button" class="btn btn-danger btn-sm" id="bk-restore" disabled>Restore Snapshot</button></div>' +
      "</div>";
    var loadedSnapshot = null;
    document.getElementById("bk-export").addEventListener("click", function () {
      downloadWithAuth("/api/admin/backup/export.json", "scb-backup-" + new Date().toISOString().slice(0, 10) + ".json")
        .then(function () { showToast("Database snapshot exported."); })
        .catch(function (err) { showToast(err.message, true); });
    });
    document.getElementById("bk-file").addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          loadedSnapshot = JSON.parse(String(rd.result || "{}"));
          document.getElementById("bk-restore").disabled = false;
          showToast("Snapshot file validated and ready.");
        } catch (err) {
          showToast("Invalid JSON backup file.", true);
        }
      };
      rd.readAsText(f);
    });
    document.getElementById("bk-restore").addEventListener("click", function () {
      if (!loadedSnapshot) return;
      openConfirmModal("Restore Database Snapshot", "Overwrite current catalog and order tables with this backup snapshot?", "Restore Now", function () {
        adminFetch("/api/admin/backup/restore", { method: "POST", body: JSON.stringify({ snapshot: loadedSnapshot }) })
          .then(function () { showToast("Snapshot restored successfully."); })
          .catch(function (err) { showToast(err.message, true); });
      });
    });
  }

  function loadAuditTab() {
    var el = document.getElementById("panel-mkt-audit");
    if (!el) return;
    el.innerHTML = skeletonHtml(5);
    adminFetch("/api/admin/audit-logs").then(function (data) {
      state.auditLogs = data.logs || [];
      el.innerHTML =
        '<div class="acc-page-head"><div><h2>Security &amp; Administrative Audit Logs</h2><p>Immutable log of actions across catalog, orders, Stripe links, staff roles, and backups.</p></div></div>' +
        '<div class="table-wrap"><table class="data"><thead><tr><th>Timestamp</th><th>Actor</th><th>Role</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead><tbody>' +
          (state.auditLogs.length ? state.auditLogs.map(function (l) {
            return "<tr><td>" + fmtDate(l.createdAt) + "</td><td>" + esc(l.actorEmail) + "</td><td>" + statusPill(l.actorRole, "slate") + '</td><td class="acc-mono">' + esc(l.action) + "</td><td>" + esc(l.entityType + ":" + l.entityId) + '</td><td class="acc-mono" style="font-size:0.74rem;">' + esc(JSON.stringify(l.details || {})) + "</td></tr>";
          }).join("") : '<tr><td colspan="6" class="muted center py-3">No audit logs recorded yet.</td></tr>') +
        "</tbody></table></div>";
    }).catch(function (err) { el.innerHTML = '<div class="notice error show">' + esc(err.message) + "</div>"; });
  }

  /* ============================================================
     11. OVERVIEW STATS SYNC & STANDALONE ADMIN AUTH GATE
     ============================================================ */
  function refreshOverviewStats() {
    return adminFetch("/api/admin/overview")
      .then(function (data) {
        var m = data.metrics || {};
        var sUsers = document.getElementById("s-users");
        var sApps = document.getElementById("s-apps");
        var sDocs = document.getElementById("s-docs");
        var sMsgs = document.getElementById("s-msgs");
        var l1 = document.getElementById("s-lbl-1");
        var l2 = document.getElementById("s-lbl-2");
        var l3 = document.getElementById("s-lbl-3");
        var l4 = document.getElementById("s-lbl-4");
        if (l1) l1.textContent = "Active Services";
        if (l2) l2.textContent = "Missing Links";
        if (l3) l3.textContent = "Total Orders";
        if (l4) l4.textContent = "Revenue (EUR)";
        if (sUsers) sUsers.textContent = String(m.activeProductsCount || 0);
        if (sApps) sApps.textContent = String(m.missingStripeLinksCount || 0);
        if (sDocs) sDocs.textContent = String(m.totalOrdersCount || 0);
        if (sMsgs) sMsgs.textContent = "€" + Number(m.verifiedRevenueEur || 0).toFixed(0);
      })
      .catch(function () {});
  }

  function initAdminAuthGate() {
    var gateEl = document.getElementById("admin-auth-gate");
    var shellEl = document.getElementById("admin-console-shell");
    var formEl = document.getElementById("admin-gate-form");
    var emailEl = document.getElementById("ag-email");
    var passEl = document.getElementById("ag-password");
    var confirmWrap = document.getElementById("ag-confirm-wrap");
    var confirmEl = document.getElementById("ag-password-confirm");
    var titleEl = document.getElementById("admin-gate-title");
    var subEl = document.getElementById("admin-gate-subtitle");
    var submitEl = document.getElementById("ag-submit");
    var noticeEl = document.getElementById("admin-gate-notice");
    var logoutBtn = document.getElementById("admin-gate-logout-btn");

    var authMode = "login";

    function showGateNotice(msg, isErr) {
      if (!noticeEl) return;
      noticeEl.className = "notice " + (isErr ? "error" : "success") + " show";
      noticeEl.textContent = msg;
    }

    function clearGateNotice() {
      if (!noticeEl) return;
      noticeEl.className = "notice";
      noticeEl.textContent = "";
    }

    function loadAuthStatus() {
      fetch("/api/admin/auth/status")
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (emailEl && data.defaultEmail) emailEl.value = data.defaultEmail;
          if (data.needsClaim) {
            authMode = "claim";
            if (titleEl) titleEl.textContent = "Activate Control Center Account";
            if (subEl) subEl.textContent = "First-run setup: set the administrator password for your corporate email.";
            if (confirmWrap) { confirmWrap.style.display = "block"; confirmWrap.classList.remove("hidden"); }
            if (confirmEl) confirmEl.required = true;
            if (submitEl) submitEl.textContent = "Activate & Open Control Center";
          } else {
            authMode = "login";
            if (titleEl) titleEl.textContent = "Administrator Sign In";
            if (subEl) subEl.textContent = "Sign in with your authorized corporate staff credentials to access the Control Center.";
            if (confirmWrap) { confirmWrap.style.display = "none"; confirmWrap.classList.add("hidden"); }
            if (confirmEl) confirmEl.required = false;
            if (submitEl) submitEl.textContent = "Sign In to Control Center";
          }
        })
        .catch(function () {});
    }

    if (logoutBtn) {
      logoutBtn.addEventListener("click", function () {
        getAuthToken().then(function (tok) {
          if (tok) {
            return fetch("/api/admin/auth/logout", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }
            }).catch(function () {});
          }
          return null;
        }).finally(function () {
          if (state.notifTimer) { clearInterval(state.notifTimer); state.notifTimer = null; }
          state.session = null;
          if (typeof setMemoryAdminSession === "function") setMemoryAdminSession(null);
          if (typeof window.resetAdminConsoleSession === "function") window.resetAdminConsoleSession();
          if (typeof fbInit === "function") {
            fbInit().then(function (fb) {
              if (fb && fb.auth && fb.auth.currentUser) return fb.auth.signOut();
              return null;
            }).catch(function () {});
          }
          if (typeof localStorage !== "undefined") localStorage.removeItem("cb_session");
          if (shellEl) shellEl.style.display = "none";
          if (gateEl) gateEl.style.display = "flex";
          if (passEl) passEl.value = "";
          if (confirmEl) confirmEl.value = "";
          clearGateNotice();
          loadAuthStatus();
        });
      });
    }

    if (formEl) {
      formEl.addEventListener("submit", function (ev) {
        ev.preventDefault();
        clearGateNotice();
        var email = emailEl ? emailEl.value.trim() : "";
        var password = passEl ? passEl.value : "";
        var confirmPass = confirmEl ? confirmEl.value : "";

        if (authMode === "claim" && password !== confirmPass) {
          showGateNotice("Passwords do not match. Please enter the same password twice.", true);
          return;
        }
        if (submitEl) {
          submitEl.disabled = true;
          submitEl.textContent = authMode === "claim" ? "Activating..." : "Signing in...";
        }

        var endpoint = authMode === "claim" ? "/api/admin/auth/claim" : "/api/admin/auth/login";
        fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email, password: password })
        })
          .then(function (res) {
            return res.json().then(function (data) {
              if (!res.ok || !data.ok) throw new Error(data.message || "Authentication failed.");
              return data;
            });
          })
          .then(function (data) {
            var adminSess = {
              token: data.token,
              email: data.user.email,
              role: data.user.role || "super_admin",
              fullName: data.user.fullName || data.user.email,
              authSource: "server"
            };
            if (typeof setMemoryAdminSession === "function") setMemoryAdminSession(adminSess);
            if (passEl) passEl.value = "";
            if (confirmEl) confirmEl.value = "";
            if (typeof window.initAdminConsoleWithSession === "function") {
              window.initAdminConsoleWithSession(adminSess);
            }
          })
          .catch(function (err) { showGateNotice(err.message || "Could not sign in.", true); })
          .finally(function () {
            if (submitEl) {
              submitEl.disabled = false;
              submitEl.textContent = authMode === "claim" ? "Activate & Open Control Center" : "Sign In to Control Center";
            }
          });
      });
    }

    initShellControls();

    var currentMem = typeof getMemoryAdminSession === "function" ? getMemoryAdminSession() : null;
    var currentLegacy = typeof getSession === "function" ? getSession() : null;
    if (currentMem && currentMem.token) {
      fetch("/api/admin/auth/me", {
        headers: { Authorization: "Bearer " + currentMem.token }
      })
        .then(function (r) {
          if (!r.ok) throw new Error("Session expired");
          return r.json();
        })
        .then(function (data) {
          if (!data || !data.ok || !data.user) throw new Error("Session invalid");
          var verifiedSess = {
            token: currentMem.token,
            email: data.user.email || currentMem.email,
            role: data.user.role || currentMem.role || "super_admin",
            fullName: data.user.fullName || currentMem.fullName || data.user.email,
            authSource: "server"
          };
          if (typeof setMemoryAdminSession === "function") setMemoryAdminSession(verifiedSess);
          if (typeof window.initAdminConsoleWithSession === "function") {
            window.initAdminConsoleWithSession(verifiedSess);
          }
        })
        .catch(function () {
          if (typeof setMemoryAdminSession === "function") setMemoryAdminSession(null);
          if (typeof window.resetAdminConsoleSession === "function") window.resetAdminConsoleSession();
          if (shellEl) shellEl.style.display = "none";
          if (gateEl) gateEl.style.display = "flex";
          loadAuthStatus();
        });
      return;
    }
    if (currentLegacy && currentLegacy.token) return;
    loadAuthStatus();
  }

  if (document.readyState !== "loading") initAdminAuthGate();
  else document.addEventListener("DOMContentLoaded", initAdminAuthGate);

  window.AdminControlCenter = {
    toast: showToast,
    confirm: openConfirmModal,
    onSessionReady: function (sess) {
      state.session = sess;
      renderPinnedShortcuts();
      pollNotifications();
      if (state.notifTimer) clearInterval(state.notifTimer);
      state.notifTimer = setInterval(pollNotifications, 30000);
    },
    canLeaveTab: function (fromTab, toTab) {
      if (fromTab === toTab || !state.dirtyTabs[fromTab]) return true;
      openConfirmModal(
        "Unsaved Changes",
        "You have unsaved edits in this workspace. Discard changes and leave?",
        "Discard & Leave",
        function () {
          clearDirty(fromTab);
          if (typeof switchTab === "function") switchTab(toTab);
        }
      );
      return false;
    },
    onTabSwitch: function (tabName, activeBtn) {
      state.currentTab = tabName;
      var shell = document.getElementById("admin-console-shell");
      if (shell) shell.classList.remove("mobile-nav-open");

      var bc = document.getElementById("acc-breadcrumbs");
      if (bc) {
        var meta = TAB_CATALOG.find(function (t) { return t.tab === tabName; });
        var grpLbl = (activeBtn && activeBtn.getAttribute("data-group-label")) || (meta && meta.group) || "Workspace";
        var pgLbl = (activeBtn && activeBtn.getAttribute("data-label")) || (meta && meta.label) || tabName;
        bc.innerHTML = "<span>" + esc(grpLbl) + "</span><span>/</span><strong>" + esc(pgLbl) + "</strong>";
      }

      if (activeBtn) {
        var parentGrp = activeBtn.closest(".acc-nav-group");
        if (parentGrp) parentGrp.classList.remove("is-collapsed");
      }
      renderPinnedShortcuts();
      var bar = document.getElementById("acc-unsaved-bar");
      if (bar) {
        if (state.dirtyTabs[tabName]) bar.classList.remove("hidden");
        else bar.classList.add("hidden");
      }
    }
  };

  window.AdminMarketplace = {
    refreshOverviewStats: refreshOverviewStats,
    loadTab: function (tabName) {
      if (tabName === "mkt-overview") loadOverview();
      else if (tabName === "mkt-activity") loadActivityTab();
      else if (tabName === "mkt-notifications") loadNotificationsTab();
      else if (tabName === "mkt-products") loadProductsTab();
      else if (tabName === "mkt-add-product") loadAddProductWizard();
      else if (tabName === "mkt-categories") loadCategoriesTab();
      else if (tabName === "mkt-countries") loadCountriesTab();
      else if (tabName === "mkt-product-config") loadProductConfigTab();
      else if (tabName === "mkt-stripe") loadStripeTab();
      else if (tabName === "mkt-orders") loadOrdersTab("orders");
      else if (tabName === "mkt-payments") loadOrdersTab("payments");
      else if (tabName === "mkt-customers") loadCustomersTab(false);
      else if (tabName === "mkt-student-profiles") loadCustomersTab(true);
      else if (tabName === "mkt-onboarding") loadOrdersTab("onboarding");
      else if (tabName === "mkt-studio") loadStudioTab();
      else if (tabName === "mkt-nav") loadNavTab();
      else if (tabName === "mkt-content") loadContentTab();
      else if (tabName === "mkt-media") loadMediaTab();
      else if (tabName === "mkt-legal") loadLegalOrSeoTab("legal");
      else if (tabName === "mkt-seo") loadLegalOrSeoTab("seo");
      else if (tabName === "mkt-transactions") loadOrdersTab("transactions");
      else if (tabName === "mkt-refunds") loadOrdersTab("refunds");
      else if (tabName === "mkt-reports") loadReportsTab();
      else if (tabName === "mkt-settings") loadSettingsTab();
      else if (tabName === "mkt-roles") loadRolesTab();
      else if (tabName === "mkt-payment-settings") loadPaymentSettingsTab();
      else if (tabName === "mkt-smtp") loadSmtpTab();
      else if (tabName === "mkt-security") loadSecurityTab();
      else if (tabName === "mkt-backups") loadBackupsTab();
      else if (tabName === "mkt-audit") loadAuditTab();
    }
  };
})();
