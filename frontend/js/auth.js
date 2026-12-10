/* Page guards + auth form handlers.
   Include on pages that need login state. */

function isStaffRole(role) {
  if (!role) return false;
  var r = String(role).toLowerCase().trim();
  return (
    r === "super_admin" ||
    r === "admin" ||
    r === "counselor" ||
    r === "councilor" ||
    r === "agent" ||
    r === "admission_officer" ||
    r === "officer" ||
    r === "finance_manager" ||
    r === "finance" ||
    r === "content_manager" ||
    r === "support_staff" ||
    r === "staff"
  );
}

var ADMIN_MEM_KEY = "scb_admin_mem_session";
var _memoryAdminSession = (function () {
  try {
    if (typeof sessionStorage !== "undefined") {
      var raw = sessionStorage.getItem(ADMIN_MEM_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.token) return parsed;
    }
  } catch (e) {}
  return null;
})();

function getMemoryAdminSession() {
  if (_memoryAdminSession && _memoryAdminSession.token) return _memoryAdminSession;
  try {
    if (typeof sessionStorage !== "undefined") {
      var raw = sessionStorage.getItem(ADMIN_MEM_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.token) {
        _memoryAdminSession = parsed;
        return _memoryAdminSession;
      }
    }
  } catch (e) {}
  return null;
}

function setMemoryAdminSession(s) {
  _memoryAdminSession = s && s.token ? s : null;
  try {
    if (typeof sessionStorage !== "undefined") {
      if (_memoryAdminSession) sessionStorage.setItem(ADMIN_MEM_KEY, JSON.stringify(_memoryAdminSession));
      else sessionStorage.removeItem(ADMIN_MEM_KEY);
    }
  } catch (e) {}
}

function requireLogin() {
  var s = getSession();
  if (!s || !s.token) {
    location.href = "login.html";
    return null;
  }
  return s;
}

function requireAdmin() {
  var mem = getMemoryAdminSession();
  if (mem && mem.token) {
    return mem;
  }
  var s = getSession();
  if (s && s.token) {
    if (!s.role || s.role === "user") {
      s.role = (typeof isKnownAdminEmail === "function" && isKnownAdminEmail(s.email)) ? "super_admin" : "admin";
      setSession(s);
    }
    var isStaff = isStaffRole(s.role) || (typeof isKnownAdminEmail === "function" && isKnownAdminEmail(s.email));
    if (!isStaff) {
      location.href = "dashboard.html";
      return null;
    }
    return s;
  }
  return null;
}

function showNotice(id, type, msg) {
  var el = document.getElementById(id);
  if (!el) return;
  el.className = "notice " + type + " show";
  el.textContent = msg;
}

function afterAuth(res) {
  var userRole = res.role || ((typeof isKnownAdminEmail === "function" && isKnownAdminEmail(res.email)) ? "super_admin" : "student");
  setSession({ token: res.token, role: userRole, fullName: res.fullName || res.email, email: res.email });
  var isStaff = isStaffRole(userRole) || (typeof isKnownAdminEmail === "function" && isKnownAdminEmail(res.email));
  location.href = isStaff ? "admin.html" : "dashboard.html";
}

/* Fetches a stored document (base64) and triggers download cleanly without window.open. */
function cbOpenDocument(docId) {
  return api("downloadDocument", { docId: docId }).then(function (res) {
    if (!res.base64) throw new Error("This file has no stored content.");
    var bin = atob(res.base64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var blob = new Blob([bytes], { type: res.mimeType || "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = res.fileName || "document";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  });
}
