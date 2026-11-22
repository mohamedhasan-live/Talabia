/* The expiry module inside Talabia: its storage and identity come from the Talabia page around it, over postMessage.
   The web bridge underneath keeps the Excel exports and file handling. */
(function () {
  "use strict";
  var q = new URLSearchParams(location.search);
  try {
    if (q.get("lang")) localStorage.setItem("morsad.lang", q.get("lang"));
    if (q.get("theme")) localStorage.setItem("morsad.theme", q.get("theme"));
    localStorage.removeItem("morsad.cfg");            // always on this bridge, never a cloud of its own
  } catch (e) {}
  var seq = 0, wait = {};
  function call(m, a) { return new Promise(function (res) { var id = ++seq; wait[id] = res; window.parent.postMessage({ tal: 1, id: id, m: m, a: a }, "*"); }); }
  window.addEventListener("message", function (e) {
    if (e.source !== window.parent || !e.data || e.data.talr !== 1) return;
    var w = wait[e.data.id]; if (w) { delete wait[e.data.id]; w(e.data.v); }
  });
  var base = window.morsadHost || {};
  var host = {};
  ["exportAlertsXlsx", "exportLogXlsx", "openFile"].forEach(function (k) { if (base[k]) host[k] = base[k].bind(base); });
  host.kind = "talabia";
  host.info = function () { return call("info").then(function (v) { window.TALABIA_IDENTITY = v.identity; return v.info; }); };
  host.load = function () { return call("load"); };
  host.save = function (s) { return call("save", s); };
  host.clear = function () { return Promise.resolve({ ok: false }); };
  host.docOut = function (html, how, name, opts) { return call("docOut", { html: html, how: how, name: name, opts: opts }); };
  host.rpc = function (fn, args) { return call("rpc", { fn: fn, args: args }); };
  host.fn = function (name, body) { return call("fn", { name: name, body: body }); };
  window.morsadHost = host;

  /* Talabia's look (1.7.281): its colours, corners and font replace this page's own, as Talabia's theme stands now */
  var MAP = { bg: ["--ground"], surface: ["--surface"], "surface-2": ["--surface-2", "--sunken"], ink: ["--ink"], "ink-2": ["--ink-2"], "ink-3": ["--ink-3"],
    line: ["--line"], "line-strong": ["--line-strong"], accent: ["--plum"], "on-accent": ["--plum-ink"], "accent-soft": ["--plum-soft"], "accent-line": ["--plum-line"],
    "accent-ink": ["--gold"], r: ["--r-card"], shadow: ["--shadow"] };
  function applyLook(t) {
    if (!t || !t.vars) return; var css = "";
    Object.keys(MAP).forEach(function (k) { var v = t.vars[k]; if (v && /^[#\w\s(),.%-]+$/.test(v)) MAP[k].forEach(function (n) { css += n + ":" + v + " !important;"; }); });
    if (t.font && /^[\w\s",'-]+$/.test(t.font)) css += "--display:" + t.font + " !important;--body:" + t.font + " !important;";
    /* 1.7.288 (owner's screenshot: a green page inside a plum one): the ground is the colour Talabia's page really paints, with its gradient if the theme has one */
    var g = t.vars["bg-grad"], grad = g && g !== "none" && /^[#\w\s(),.%-]+$/.test(g) ? "background-image:" + g + "!important;background-attachment:fixed!important;" : "background-image:none!important;";
    var el = document.getElementById("talabia-look"); if (!el) { el = document.createElement("style"); el.id = "talabia-look"; (document.head || document.documentElement).appendChild(el); }
    el.textContent = ":root,:root[data-theme]{" + css + "}body{background-color:var(--ground)!important;" + grad + "}" +
      /* 1.7.282: Talabia's reading size, and nothing of the original app's own storage, sign-in or accounts (they are Talabia's) */
      "body{zoom:1.1}" +
      /* 1.7.284 (owner: the edges): Talabia's page already has its margin; this page adds none of its own beside it */
      "body>main{padding-inline:0!important}.topbar{display:none!important}.topbar .tabs{padding-inline:0!important}.topbar{background:var(--ground)!important;backdrop-filter:none!important;z-index:30!important;border-bottom:1px solid var(--line)!important}" +
      "#card-storage,#card-backup,#card-security,#card-about,.tab[data-view=\"admin\"]{display:none!important}" +
      /* 1.7.295 (owner): its products are Talabia's items; its settings live in Talabia's settings (a page of their own there) */
      (q.get("only") ? ".tab{display:none!important}" : ".tab[data-view=\"products\"],.tab[data-view=\"settings\"]{display:none!important}");
    document.documentElement.setAttribute("data-theme", t.dark ? "dark" : "light");
  }
  call("theme").then(applyLook);
  /* 1.7.294 (owner: this page's own tab bar): its tabs are listed in Talabia's side menu and path instead; the bar is hidden (look) */
  var navSent = "";
  function sendNav() {
    var tabs = Array.prototype.filter.call(document.querySelectorAll(".tab[data-view]"), function (b) { return !b.hidden && getComputedStyle(b).display !== "none"; }).map(function (b) {
      var c = b.querySelector(".count"), lab = (b.textContent || "").replace(c ? c.textContent : "", "").replace(/\s+/g, " ").trim();
      return { v: b.getAttribute("data-view"), label: lab, count: c ? (c.textContent || "").trim() : "", on: b.getAttribute("aria-selected") === "true" || b.classList.contains("active") };
    });
    var s = JSON.stringify({ tabs: tabs }); if (s === navSent) return; navSent = s;
    window.parent.postMessage({ tal: 1, id: 0, m: "nav", a: s }, "*");
  }
  new MutationObserver(function () { clearTimeout(sendNav.t); sendNav.t = setTimeout(sendNav, 80); }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-selected", "class", "hidden"], characterData: true });
  setTimeout(sendNav, 400);
  window.addEventListener("message", function (e) { if (e.source !== window.parent || !e.data || typeof e.data.talview !== "string") return; window.__talOnlyStop = true; var b = document.querySelector('.tab[data-view="' + e.data.talview.replace(/[^\w-]/g, "") + '"]'); if (b) b.click(); });
  // 1.7.288: Talabia's look changes (another brand, day or night) reach this page as they happen; the page is never rebuilt for it
  window.addEventListener("message", function (e) { if (e.source === window.parent && e.data && e.data.talLook === 1) applyLook(e.data.look); });
  // 1.7.295: the settings page inside Talabia's settings opens on its settings
  var only = (q.get("only") || "").replace(/[^a-z]/g, "");
  /* the tracker may draw its first tab after the page loads (and select it again): keep pressing the wanted tab until it stays selected */
  if (only) { var sTry = 0, sOk = 0, sGo = setInterval(function () { var b = document.querySelector('.tab[data-view="' + only + '"]');
    if (window.__talOnlyStop) { clearInterval(sGo); return; }
    if (b && b.getAttribute("aria-selected") === "true") { if (++sOk >= 4) clearInterval(sGo); return; }
    sOk = 0; if (b) b.click(); if (++sTry > 80) clearInterval(sGo); }, 150); }
  // the HR screen: the same page showing only its staff, documents and obligations
  if (q.get("hr") === "1") {
    var st = document.createElement("style");
    st.textContent = '.tab:not([data-view="hr"]):not([data-view="docs"]):not([data-view="obl"]):not([data-view="settings"]){display:none!important}';
    (document.head || document.documentElement).appendChild(st);
    var tries = 0, go = setInterval(function () { var t = document.querySelector('.tab[data-view="hr"]'); if ((t && !t.hidden) || ++tries > 80) { clearInterval(go); if (t && !t.hidden) t.click(); } }, 150);
  }

  /* Talabia's wording rules on what this page shows: no long dash, no guillemets, and a count agrees with its noun.
     Only the text on screen changes; no figure or formula. */
  if (q.get("lang") === "en") return;
  var W = { "صنف": ["صنف واحد", "صنفان", "أصناف", "صنفاً", "لا أصناف"], "منتج": ["منتج واحد", "منتجان", "منتجات", "منتجاً", "لا منتجات"], "سجل": ["سجل واحد", "سجلان", "سجلات", "سجلاً", "لا سجلات"], "يوم": ["يوم واحد", "يومان", "أيام", "يوماً", "لا أيام"], "مادة": ["مادة واحدة", "مادتان", "مواد", "مادةً", "لا مواد"] };
  var RE = /(^|[^\d.,\/:])(\d+) (صنف|منتج|سجل|يوم|مادة)(?![ء-ي\dً-ْ])/g;
  function fix(s) {
    return s.replace(/\s*—\s*/g, "، ").replace(/[«»]/g, "").replace(RE, function (m, p, n, w) { n = +n; var f = W[w]; return p + (n === 0 ? f[4] : n === 1 ? f[0] : n === 2 ? f[1] : n <= 10 ? n + " " + f[2] : n + " " + f[3]); });
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { var p = root.parentNode; if (p && /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName)) return; if (/[—«»]|\d (صنف|منتج|سجل|يوم|مادة)/.test(root.nodeValue)) { var v = fix(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v; } return; }
    if (root.nodeType !== 1 || /^(SCRIPT|STYLE|TEXTAREA|INPUT)$/.test(root.nodeName)) return;
    for (var c = root.firstChild; c; c = c.nextSibling) walk(c);
  }
  function start() {
    walk(document.body);
    new MutationObserver(function (L) { L.forEach(function (m) { if (m.type === "characterData") walk(m.target); else m.addedNodes.forEach(walk); }); }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
