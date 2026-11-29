/*
 * Talabia on the web (1.7.132): the same page as the desktop app, in any browser, a phone too.
 *
 * The desktop app's page talks to its main process through window.desktop (preload.js). Here window.desktop is made in
 * the page itself, from the very same modules the main process runs (workspace, store, catalog, cloud, auth: bundled
 * below by tools/build-web.js, unchanged), over a small file system kept in the browser (memory, saved to IndexedDB).
 * So a branch, its revision rule, the sync with Supabase, the roles and permissions are the desktop's, line for line:
 * what is added to those modules or to the page later is in the web version on its next build.
 *
 * Not on the web (yet): the AI services (their keys are encrypted on the desktop; رشيد answers from the record here),
 * the internet sources, printers (the browser's own print dialog instead), brands added or removed (the desktop does it).
 */
(function () {
  'use strict';
  var CFG = /*CONFIG*/{}/*/CONFIG*/;
  var ROOT = '/talabia';

  /* ---------- the browser's file system: every file in memory, each change saved to IndexedDB a moment later ---------- */
  var FILES = new Map(), DIRS = new Set(['/']), DIRTY = new Set(), FDS = {}, fdNext = 3, flushTimer = null, DB = null;
  var norm = function (p) { p = String(p).replace(/\\/g, '/').replace(/\/+/g, '/'); return p.length > 1 ? p.replace(/\/$/, '') : p; };
  var parentOf = function (p) { var i = p.lastIndexOf('/'); return i <= 0 ? '/' : p.slice(0, i); };
  function markDirs(p) { var d = parentOf(p); while (d && !DIRS.has(d)) { DIRS.add(d); d = parentOf(d); } }
  function touch(p) { DIRTY.add(p); if (!flushTimer) flushTimer = setTimeout(flush, 250); }
  function isDir(p) { if (DIRS.has(p)) return true; var pre = p + '/'; for (var k of FILES.keys()) if (k.indexOf(pre) === 0) return true; return false; }
  function enoent(p) { var e = new Error('ENOENT: no such file or directory, ' + p); e.code = 'ENOENT'; return e; }
  var fs = {
    existsSync: function (p) { p = norm(p); return FILES.has(p) || isDir(p); },
    readFileSync: function (p) { p = norm(p); if (!FILES.has(p)) throw enoent(p); return FILES.get(p).text; },
    writeFileSync: function (p, data) {
      if (typeof p === 'number') { var f = FDS[p]; if (!f) throw new Error('bad fd'); f.text += String(data); return; }
      p = norm(p); markDirs(p); FILES.set(p, { text: String(data), mtimeMs: Date.now() }); touch(p);
    },
    openSync: function (p) { var fd = fdNext++; FDS[fd] = { path: norm(p), text: '' }; return fd; },
    fsyncSync: function () {},
    closeSync: function (fd) { var f = FDS[fd]; if (!f) return; delete FDS[fd]; fs.writeFileSync(f.path, f.text); },
    mkdirSync: function (p) { p = norm(p); DIRS.add(p); markDirs(p + '/x'); },
    readdirSync: function (p) {
      p = norm(p); if (!isDir(p)) throw enoent(p);
      var pre = p === '/' ? '/' : p + '/', out = new Set();
      FILES.forEach(function (_v, k) { if (k.indexOf(pre) === 0) out.add(k.slice(pre.length).split('/')[0]); });
      DIRS.forEach(function (k) { if (k !== p && k.indexOf(pre) === 0) out.add(k.slice(pre.length).split('/')[0]); });
      return Array.from(out).sort();
    },
    statSync: function (p) {
      p = norm(p); var f = FILES.get(p);
      if (f) return { mtimeMs: f.mtimeMs, size: new TextEncoder().encode(f.text).length, isDirectory: function () { return false; }, isFile: function () { return true; } };
      if (isDir(p)) return { mtimeMs: 0, size: 0, isDirectory: function () { return true; }, isFile: function () { return false; } };
      throw enoent(p);
    },
    copyFileSync: function (a, b) { a = norm(a); if (!FILES.has(a)) throw enoent(a); fs.writeFileSync(b, FILES.get(a).text); },
    unlinkSync: function (p) { p = norm(p); if (!FILES.has(p)) throw enoent(p); FILES.delete(p); touch(p); },
    renameSync: function (a, b) {
      a = norm(a); b = norm(b);
      if (FILES.has(a)) { var f = FILES.get(a); FILES.delete(a); touch(a); markDirs(b); FILES.set(b, { text: f.text, mtimeMs: Date.now() }); touch(b); return; }
      if (!isDir(a)) throw enoent(a);
      var pre = a + '/', moves = [];
      FILES.forEach(function (_v, k) { if (k.indexOf(pre) === 0) moves.push(k); });
      moves.forEach(function (k) { var v = FILES.get(k), to = b + k.slice(a.length); FILES.delete(k); touch(k); markDirs(to); FILES.set(to, v); touch(to); });
      DIRS.forEach(function (k) { if (k === a || k.indexOf(pre) === 0) { DIRS.delete(k); DIRS.add(b + k.slice(a.length)); } });
      DIRS.add(b);
    },
    rmSync: function (p) {
      p = norm(p); var pre = p + '/';
      if (FILES.has(p)) { FILES.delete(p); touch(p); }
      Array.from(FILES.keys()).forEach(function (k) { if (k.indexOf(pre) === 0) { FILES.delete(k); touch(k); } });
      Array.from(DIRS).forEach(function (k) { if (k === p || k.indexOf(pre) === 0) DIRS.delete(k); });
    }
  };
  var path = {
    sep: '/',
    join: function () { return norm(Array.prototype.slice.call(arguments).filter(function (x) { return x !== ''; }).join('/')); },
    dirname: function (p) { return parentOf(norm(p)); },
    basename: function (p, ext) { var b = norm(p).split('/').pop(); return ext && b.slice(-ext.length) === ext ? b.slice(0, -ext.length) : b; },
    extname: function (p) { var b = norm(p).split('/').pop(), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; },
    resolve: function () { return path.join.apply(null, arguments); }
  };
  var Buffer = { byteLength: function (s) { return new TextEncoder().encode(String(s)).length; } };

  function idb() {
    if (DB) return Promise.resolve(DB);
    return new Promise(function (res, rej) {
      var r = indexedDB.open('talabia-web', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('files'); };
      r.onsuccess = function () { DB = r.result; res(DB); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function loadAll() {
    return idb().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction('files', 'readonly'), st = tx.objectStore('files'), req = st.openCursor();
        req.onsuccess = function () { var c = req.result; if (c) { FILES.set(c.key, c.value); markDirs(c.key); c.continue(); } else res(); };
        req.onerror = function () { res(); };
      });
    }).catch(function () { /* private mode: memory only, the cloud is the record */ });
  }
  function flush() {
    flushTimer = null; if (!DIRTY.size) return Promise.resolve();
    var keys = Array.from(DIRTY); DIRTY.clear();
    return idb().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction('files', 'readwrite'), st = tx.objectStore('files');
        keys.forEach(function (k) { if (FILES.has(k)) st.put(FILES.get(k), k); else st.delete(k); });
        tx.oncomplete = res; tx.onerror = res; tx.onabort = res;
      });
    }).catch(function () {});
  }
  addEventListener('pagehide', function () { flush(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(); });

  /* ---------- the desktop's own modules, unchanged (tools/build-web.js puts them here) ---------- */
  var SRC = {};
  /*MODULES*/
  var CACHE = {};
  function req(name) {
    if (name === 'fs') return fs; if (name === 'path') return path;
    var k = name.replace(/^\.\//, '').replace(/\.js$/, '');
    if (CACHE[k]) return CACHE[k].exports;
    if (!SRC[k]) throw new Error('not in the web build: ' + name);
    var module = { exports: {} }; CACHE[k] = module;
    SRC[k](module, module.exports, req, Buffer);
    return module.exports;
  }

  /* ---------- what main.js does, here ---------- */
  var safeStorage = { isEncryptionAvailable: function () { return true; }, encryptString: function (s) { return 'W1:' + s; }, decryptString: function (b) { return String(b).replace(/^W1:/, ''); } };
  var ws, catalogs, auth, cloud, listeners = [], shown = [];
  var COMPANY_KEY = 'talabia.web.company';
  function company() {
    var c = null; try { c = JSON.parse(localStorage.getItem(COMPANY_KEY) || 'null'); } catch (e) { c = null; }
    var d = CFG.company || {};
    return { company: c && c.company || d.company || 'Cake Village', brands: customBrands(), paused: c && Array.isArray(c.paused) ? c.paused : (d.paused || []), deleted: [] };
  }
  var CUSTOM_KEY = COMPANY_KEY + '.brands';
  function customBrands() { try { var l = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); return Array.isArray(l) ? l.filter(function (b) { return b && /^[a-z0-9]{2,40}$/.test(String(b.key)); }) : []; } catch (e) { return []; } }
  function keepCustomBrands(s) {
    if (!s || !Array.isArray(s.brands)) return;
    var built = (CFG.brands || []).map(function (b) { return b.key; });
    var l = s.brands.filter(function (b) { return b && b.custom && !b.deleted && /^[a-z0-9]{2,40}$/.test(String(b.key)) && built.indexOf(b.key) < 0; })
      .map(function (b) { return { key: b.key, wordmark: String(b.wordmark || b.key).slice(0, 60), look: b.look || (built[0] || ''), branch: String(b.wordmark || b.key).slice(0, 60) }; });
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(l)); } catch (e) {}
  }
  function saveCompany(c) { try { localStorage.setItem(COMPANY_KEY, JSON.stringify({ company: c.company, paused: c.paused })); } catch (e) {} }
  var isAdmin = function () { if (!cloud || !cloud.enabled) return true; var a = ws.access(); return !!(a && a.role === 'admin'); };
  var canDo = function (perm) { if (isAdmin()) return true; var a = ws.access(); return !!(a && a.perms && a.perms[perm] === true); };
  var NOT_ADMIN = { ok: false, error: 'هذا الإجراء للمدير فقط' }, NO_PERM = { ok: false, error: 'ليست لديك صلاحية لهذا الإجراء — راجع المالك' };
  var DESKTOP_ONLY = { ok: false, error: 'هذا الإجراء من نسخة الكمبيوتر' };
  var ADMIN_OPS = {
    users: ['talabia_admin_users', function () { return {}; }],
    create: ['talabia_admin_create_user', function (o) { return { p_email: String(o.email || ''), p_password: String(o.password || ''), p_role: o.role === 'admin' ? 'admin' : 'staff', p_branches: (o.branches || []).filter(ws.validId) }; }],
    access: ['talabia_admin_set_access', function (o) { return { p_user: String(o.user || ''), p_role: o.role === 'admin' ? 'admin' : 'staff', p_branches: (o.branches || []).filter(ws.validId) }; }],
    password: ['talabia_admin_set_password', function (o) { return { p_user: String(o.user || ''), p_password: String(o.password || '') }; }],
    remove: ['talabia_admin_remove', function (o) { return { p_user: String(o.user || ''), p_delete_account: o.deleteAccount === true }; }],
    createMember: ['talabia_admin_create_member', function (o) { return { p_email: String(o.email || ''), p_password: String(o.password || ''), p_role_id: o.roleId ? String(o.roleId) : null, p_branches: (o.branches || []).filter(ws.validId), p_name: o.name ? String(o.name).trim().slice(0, 60) || null : null }; }],
    setMember: ['talabia_admin_set_member', function (o) { return { p_user: String(o.user || ''), p_role_id: o.roleId ? String(o.roleId) : null, p_branches: (o.branches || []).filter(ws.validId), p_name: o.name ? String(o.name).trim().slice(0, 60) || null : null }; }],
    setActive: ['talabia_admin_set_active', function (o) { return { p_user: String(o.user || ''), p_active: o.active !== false }; }],
    roles: ['talabia_admin_roles', function () { return {}; }],
    saveRole: ['talabia_admin_save_role', function (o) { return { p_id: o.id ? String(o.id) : null, p_name: String(o.name || ''), p_perms: (o.perms && typeof o.perms === 'object') ? o.perms : {} }; }],
    deleteRole: ['talabia_admin_delete_role', function (o) { return { p_id: String(o.id || '') }; }],
    activity: ['talabia_admin_activity', function (o) { return { p_limit: Math.min(1000, Math.max(1, +o.limit || 300)), p_email: o.email ? String(o.email) : null }; }],
    clearActivity: ['talabia_admin_clear_activity', function () { return {}; }]
  };
  var ADMIN_PERM = { users: 'usr.view', createMember: 'usr.add', setMember: 'usr.edit', setActive: 'usr.stop', password: 'usr.pass', remove: 'usr.delete',
    roles: ['role.view', 'usr.add', 'usr.edit'], saveRole: ['role.add', 'role.edit'], deleteRole: 'role.delete', activity: 'log.view' };
  var UMBRELLA = { usr: 'admin.users', role: 'admin.roles', log: 'admin.log' };
  function mayAdmin(op) {
    if (isAdmin()) return true; var a = ws.access(), need = ADMIN_PERM[op];
    if (!a || !a.perms || !need) return false;
    return [].concat(need).some(function (p) { return a.perms[p] === true || a.perms[UMBRELLA[p.split('.')[0]]] === true; });
  }
  var cloudCfg = Object.assign({ mode: 'cloud', url: '', anonKey: '', pollSeconds: 60 }, CFG.cloud || {});
  function cloudSettings() { return { mode: cloudCfg.mode, url: cloudCfg.url || '', hasKey: !!cloudCfg.anonKey, keyHint: cloudCfg.anonKey ? cloudCfg.anonKey.slice(0, 6) + '…' + cloudCfg.anonKey.slice(-4) : '', auth: auth.state(), web: true }; }
  function netFetch(url, opts) {
    return fetch(url, opts).catch(function (e) {
      var why = (e && e.message) || String(e);
      throw new Error(/abort|timeout/i.test(why) ? 'انتهت مهلة الاتّصال بالخادم' : 'تعذّر الوصول إلى الخادم (' + why + ')');
    });
  }

  /* ---------- رشيد's services on the web (phase 2): the desktop's ai.js, its requests relayed by the shop's Supabase
     function talabia-ai (supabase/functions/talabia-ai), which adds the keys. No key is in this page or this browser:
     each service the function has a key for gets a stand-in key here, and the stand-in never leaves (the relay drops it). */
  var RELAY_HOSTS = { 'generativelanguage.googleapis.com': 'gemini', 'api.groq.com': 'groq', 'openrouter.ai': 'openrouter', 'models.github.ai': 'github', 'api.openai.com': 'openai' };
  var ai = null, relayed = [], relayAt = 0, deltas = [];
  var RELAY_LOG = window.__talabiaRelayLog = [];     // each relayed request: the service, the path, its status, how long (no content)
  var relayUrl = function () { return String(cloudCfg.url || '').replace(/\/+$/, '') + '/functions/v1/talabia-ai'; };
  function aiFetch(url, init) {
    init = init || {};
    var host = ''; try { host = new URL(url).host; } catch (e) { host = ''; }
    var p = RELAY_HOSTS[host];
    if (!p) return Promise.reject(new Error('not on the web'));
    return auth.token().then(function (tok) {
      if (!tok) throw new Error('سجّل الدخول أوّلاً');
      var h = {}; Object.keys(init.headers || {}).forEach(function (k) { if (!/^(authorization|x-api-key)$/i.test(k)) h[k] = init.headers[k]; });
      var t0 = Date.now(), path = url.replace(/^https:\/\/[^/]+/, '').split('?')[0];
      var note = function (st) { RELAY_LOG.push({ at: new Date().toISOString().slice(11, 19), p: p, path: path, status: st, ms: Date.now() - t0 }); if (RELAY_LOG.length > 40) RELAY_LOG.shift(); };
      return fetch(relayUrl(), { method: 'POST', signal: init.signal, headers: { apikey: cloudCfg.anonKey, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: p, url: url, method: init.method || 'GET', headers: h, body: init.body == null ? null : String(init.body) }) })
        .then(function (r) { note(r.status); return r; }, function (e) { note('fail: ' + String(e && e.name || e)); throw e; });
    });
  }
  /** Which services the relay holds a key for (asked again after five minutes): a stand-in key for each, here only. */
  function relayCheck(force) {
    if (!ai || (!force && Date.now() - relayAt < 300000)) return Promise.resolve(relayed);
    relayAt = Date.now();
    return auth.token().then(function (tok) {
      if (!tok) { relayAt = 0; return []; }          // not signed in yet: asked again once he is
      return fetch(relayUrl(), { headers: { apikey: cloudCfg.anonKey, Authorization: 'Bearer ' + tok } })
        .then(function (r) { return r.ok ? r.json() : null; }, function () { return null; })
        .then(function (j) { return j && Array.isArray(j.providers) ? j.providers.filter(function (p) { return /^(gemini|groq|openrouter|github|openai)$/.test(p); }) : []; });
    }).then(function (list) {
      var was = relayed.join(',');
      relayed = list;
      // the page read رشيد's state before; it reads it again now that it changed (the same call the page itself makes)
      if (was !== list.join(',')) setTimeout(function () { try { if (window.S && typeof window.aiLoadState === 'function') { window.S.aiState = null; window.aiLoadState(); } } catch (e) {} }, 0);
      ['gemini', 'groq', 'openrouter', 'github', 'openai'].forEach(function (p) {
        var f = ROOT + '/ai/ai-key-' + p + '.bin';
        if (list.indexOf(p) >= 0) { if (!fs.existsSync(f)) fs.writeFileSync(f, safeStorage.encryptString('relay-' + p + '-standin')); }
        else if (fs.existsSync(f)) fs.unlinkSync(f);
      });
      return list;
    }, function () { return relayed; });
  }
  var aiOff = { enabled: false, web: true, services: [], providers: [] };
  function aiCall(fn) { return function (o) { return READY.then(function () { return relayCheck(); }).then(function () {
    if (!relayed.length) return { ok: false, error: 'off' };
    return fn(o || {}).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; }); }); }; }

  var READY = loadAll().then(function () {
    // 1.7.485: the brands added on the desktop (kept from the cloud's structure) join the built-in ones before the branches,
    // the catalogues and the sync start, as on the desktop (main.js adds company.json's brands to BRANDS at its start)
    var BRANDS = (CFG.brands || []).slice();
    customBrands().forEach(function (c) { if (BRANDS.some(function (b) { return b.key === c.key; })) return; var base = BRANDS.filter(function (b) { return b.key === c.look; })[0] || BRANDS[0]; if (!base) return;
      BRANDS.push(Object.assign(JSON.parse(JSON.stringify(base)), { key: c.key, wordmark: c.wordmark, productName: c.wordmark, branch: c.branch, custom: true, look: base.key })); });
    ws = req('./workspace').makeWorkspace({ root: ROOT, brands: BRANDS, legacyRoot: null });
    catalogs = req('./catalog').makeCatalogs({ root: ROOT, brands: BRANDS });
    auth = req('./auth').makeAuth({ url: cloudCfg.url, key: cloudCfg.anonKey, file: ROOT + '/cloud-session.bin', safeStorage: safeStorage, fetchImpl: netFetch });
    var logStore = { load: function () { try { var q = JSON.parse(fs.readFileSync(ROOT + '/activity-queue.json')); return Array.isArray(q) ? q : []; } catch (e) { return []; } },
      save: function (q) { try { fs.writeFileSync(ROOT + '/activity-queue.json', JSON.stringify(q)); } catch (e) {} } };
    cloud = req('./cloud').makeCloud({ url: cloudCfg.url, key: cloudCfg.anonKey, ws: ws, brands: BRANDS, auth: auth, fetchImpl: netFetch, logStore: logStore, catalogs: catalogs,
      onUpdate: function (u) { flush(); if (u && u.structure) keepCustomBrands(u.structure); if (u && u.status === 'ok' && !relayed.length) relayCheck(); listeners.forEach(function (cb) { try { cb(u); } catch (e) {} }); } });
    // through the relay a service has 40 s to answer (the desktop's 90 s would leave "رشيد يكتب…" standing far too long)
    if (SRC.ai) ai = req('./ai').makeAi({ file: ROOT + '/ai/ai-key.bin', safeStorage: safeStorage, Anthropic: null, fetchImpl: aiFetch, timeoutMs: 40000 });
    return true;
  });
  // the first sync once the page is up, then on a steady beat (as the desktop does after did-finish-load)
  var started = false;
  function startCloud() { if (started) return; started = true; READY.then(function () { cloud.start((cloudCfg.pollSeconds || 60) * 1000); }); }
  if (document.readyState === 'complete') setTimeout(startCloud, 0); else addEventListener('load', function () { setTimeout(startCloud, 0); });
  // back on the page after a while (a phone wakes): sync at once
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && started) READY.then(function () { cloud.sync(); }); });

  /* the web's own updates: is version.json newer than this page? */
  var updWatch = [], updReady = null, updAt = 0;
  var newer = function (a, b) { var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (var i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
  function updCheck(force) {
    if (!force && Date.now() - updAt < 600000) return Promise.resolve({ current: CFG.version, ready: updReady });
    updAt = Date.now();
    return fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.version && newer(j.version, CFG.version) && !(updReady && updReady.version === j.version)) {
        updReady = { version: j.version }; updWatch.forEach(function (cb) { try { cb({ current: CFG.version, ready: updReady }); } catch (e) {} });
      }
      return { current: CFG.version, ready: updReady };
    }, function () { return { current: CFG.version, ready: updReady }; });
  }
  setInterval(function () { updCheck(); }, 600000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') updCheck(); });

  var wrap = function (fn) { return function () { var a = arguments; return READY.then(function () { try { return fn.apply(null, a); } catch (e) { return { ok: false, error: String(e && e.message || e) }; } }); }; };
  var andSync = function (r) { if (r && r.ok) { cloud.soon(); flush(); } return r; };

  function download(name, text, type) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function pickFile() {
    return new Promise(function (res) {
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = function () { var f = inp.files && inp.files[0]; if (!f) return res(null); f.text().then(function (t) { res({ name: f.name, text: t }); }, function () { res(null); }); };
      addEventListener('focus', function once() { removeEventListener('focus', once); setTimeout(function () { if (!inp.files || !inp.files.length) res(null); }, 800); });
      inp.click();
    });
  }
  /** A finished document (the page made it): printed from a hidden frame, the browser's own dialog (and its Save as PDF). */
  function printDoc(html) {
    return new Promise(function (res) {
      var f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;left:-9999px';
      document.body.appendChild(f);
      var d = f.contentDocument; d.open(); d.write(html); d.close();
      setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {} setTimeout(function () { f.remove(); res({ ok: true, printed: true }); }, 1500); }, 350);
    });
  }

  var D = {
    branches: true, web: true,
    state: wrap(function () { return Object.assign(ws.state(), { pinned: true, version: CFG.version, notes: CFG.notes || null, web: true }); }),
    load: wrap(function (id) { return Object.assign(ws.load(id), { pinned: true }); }),
    save: wrap(function (data, id, baseRev) { return andSync(ws.save(id, data, baseRev)); }),
    cloudState: wrap(function () { return cloud.view(); }),
    cloudSettings: wrap(function () { return cloudSettings(); }),
    cloudTest: wrap(function () { return cloud.sync().then(function (v) { return v.status === 'ok' ? { ok: true, rows: null } : { ok: false, reason: v.status, error: v.error }; }); }),
    cloudConfigure: wrap(function () { return DESKTOP_ONLY; }),
    signIn: wrap(function (email, password) { return auth.signIn(email, password).then(function (r) { if (r.ok) cloud.sync(); return Object.assign(r, { settings: cloudSettings() }); }); }),
    signOut: wrap(function () {
      return Promise.race([cloud.sync(), new Promise(function (r) { setTimeout(r, 6000); })]).catch(function () {}).then(function () {
        cloud.clearLog(); return auth.signOut(); }).then(function () { ws.setAccess(null); cloud.sync(); return { ok: true, settings: cloudSettings() }; });
    }),
    admin: wrap(function (op, o) {
      if (!mayAdmin(op)) return NOT_ADMIN; var d = ADMIN_OPS[op]; if (!d) return { ok: false, error: 'bad op' };
      var args = d[1](o || {}); if (/^talabia_(people|roles|org)_/.test(d[0]) && !('p_token' in args)) args.p_token = null;   // 1.7.480: as the desktop
      return cloud.rpc(d[0], args).then(function (r) { if (r.ok && !/^(users|roles|activity)$/.test(op)) cloud.soon(500); return r; });
    }),
    /* 1.7.450 (owner): the HR screens' server functions (platform_*), as the signed-in account — the database checks
       every permission and scope itself, exactly as it does for the desktop app. */
    moduleRpc: wrap(function (fn, args) {
      if (!/^platform_[a-z_]{2,40}$/.test(String(fn || ''))) return { ok: false, code: 'invalid' };
      return cloud.rpc(fn, args || {}).then(function (r) {
        return r && r.ok ? r.data : { ok: false, code: 'server', message: String(r && r.error || '') };
      });
    }),
    logActivity: wrap(function (items) { return cloud.log(items); }),
    cloudSync: wrap(function () { return cloud.sync(); }),
    cloudResolve: wrap(function (id, which) { return cloud.resolve(id, which === 'cloud' ? 'cloud' : 'local'); }),
    onCloud: function (cb) { listeners.push(cb); },
    addBranch: wrap(function (o) { return canDo('branches.add') ? andSync(ws.add(o || {})) : NO_PERM; }),
    renameBranch: wrap(function (id, name) { return canDo('branches.edit') ? andSync(ws.rename(id, name)) : NO_PERM; }),
    setCurrent: wrap(function (id) { var r = ws.setCurrent(id); flush(); return r; }),
    catalogLoad: wrap(function (brand) { return catalogs.load(brand); }),
    catalogSave: wrap(function (brand, data, baseRev) {
      var a = ws.access(), can = canDo('items.edit') || canDo('recipes.edit') || !!(a && a.perms == null);
      if (!can) return NO_PERM; var r = catalogs.save(brand, data, baseRev); if (r && r.ok) { cloud.soon(); flush(); } return r;
    }),
    removeBranch: wrap(function (id) { return isAdmin() ? andSync(ws.remove(id)) : NOT_ADMIN; }),
    restoreBranch: wrap(function (id) { return isAdmin() ? andSync(ws.restore(id)) : NOT_ADMIN; }),
    pauseBranch: wrap(function (id, on) { return isAdmin() ? ws.setPaused(id, !!on) : NOT_ADMIN; }),
    branchTrash: wrap(function () { return { ok: true, list: ws.trashList() }; }),
    restoreBrand: wrap(function () { return DESKTOP_ONLY; }),
    pauseBrand: wrap(function (key, on) {
      if (!isAdmin()) return NOT_ADMIN; var c = company(), B = CFG.brands || [];
      if (!B.some(function (b) { return b.key === key; })) return { ok: false, error: 'unknown brand' };
      c.paused = c.paused.filter(function (k) { return k !== key; }).concat(on ? [key] : []); saveCompany(c); return { ok: true, paused: c.paused.slice() };
    }),
    branchStats: wrap(function () { return ws.stats(); }),
    legacyAdopt: wrap(function (id) { return ws.legacyAdopt(id); }),
    legacyDismiss: wrap(function (id) { return ws.legacyDismiss(id); }),
    exportFile: wrap(function (data, hint) {
      if (!canDo('data.export')) return { ok: false, error: 'ليست لديك صلاحية تصدير نسخة' };
      var tag = /^[a-z0-9-]{1,48}$/.test(hint || '') ? hint + '-' : '', name = 'daftar-' + tag + new Date().toISOString().slice(0, 10) + '.json';
      download(name, JSON.stringify(data, null, 2)); return { ok: true, path: name };
    }),
    importFile: wrap(function () {
      if (!canDo('data.import')) return { ok: false, error: 'ليست لديك صلاحية استيراد نسخة' };
      return pickFile().then(function (f) {
        if (!f) return { ok: false, cancelled: true };
        try { return { ok: true, data: JSON.parse(f.text.replace(/^﻿/, '').trim()), path: f.name }; } catch (e) { return { ok: false, error: 'الملف ليس نسخةً احتياطية صالحة (تعذّرت قراءته)' }; }
      });
    }),
    docOut: function (html, how, name) {
      if (how === 'pdf' || how === 'save') { return printDoc(html); }
      return printDoc(html);
    },
    printers: function () { return Promise.resolve({ ok: true, list: [], web: true }); },
    painted: function () { setTimeout(function () { shown.splice(0).forEach(function (cb) { try { cb(); } catch (e) {} }); }, 0); },
    onShown: function (cb) { shown.push(cb); },
    reveal: function () { return Promise.resolve(DESKTOP_ONLY); },
    reloadPage: function () { flush().then(function () { location.reload(); }); return Promise.resolve({ ok: true }); },
    brandsSync: function () { return company(); },
    addBrand: function () { return Promise.resolve(DESKTOP_ONLY); },
    removeBrand: function () { return Promise.resolve(DESKTOP_ONLY); },
    setCompany: wrap(function (name) { if (!isAdmin()) return NOT_ADMIN; var n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80); if (!n) return { ok: false, error: 'اكتب اسم الشركة' }; var c = company(); c.company = n; saveCompany(c); return { ok: true, company: n }; }),
    restartApp: function () { flush().then(function () { location.reload(); }); return Promise.resolve({ ok: true }); },
    // رشيد with the AI services, through the relay (no key here; the services' order and models are this browser's own)
    aiState: function () { return READY.then(function () { return relayCheck(); }).then(function () { return ai && relayed.length ? Object.assign(ai.state(), { web: true, relayed: relayed.slice() }) : aiOff; }, function () { return aiOff; }); },
    // the whole answer at once through the relay (no streaming): a stream passing a relay can be held back to its end
    aiStep: aiCall(function (o) { return ai.step(o, {}); }),
    aiChat: aiCall(function (o) { return ai.chat(o, {}); }),
    aiAsk: aiCall(function (o) { return ai.ask(o); }),
    aiRead: aiCall(function (o) { return ai.read(Object.assign({}, o, { native: false })); }),
    // a newer build of the web version (1.7.139): version.json beside the page, asked every 10 minutes and when the
    // page comes back to the front; حدّث الآن takes the new files (the service worker first) and reloads
    onUpdate: function (cb) { updWatch.push(cb); updCheck(); },
    updateState: function () { return Promise.resolve({ current: CFG.version, ready: updReady }); },
    checkUpdate: function () { return updCheck(true); },
    installUpdate: function () {
      var sw = navigator.serviceWorker && navigator.serviceWorker.getRegistration ? navigator.serviceWorker.getRegistration().then(function (r) { return r && r.update(); }).catch(function () {}) : Promise.resolve();
      return sw.then(function () { return flush(); }).then(function () { location.reload(); return { ok: true }; });
    },
    onAiDelta: function (cb) { deltas.push(cb); }
  };
  window.desktop = Object.freeze(D);

  /* ---------- the phone keeps it on its home screen; a new build replaces the old one by itself (sw.js) ---------- */
  if ('serviceWorker' in navigator && /^https:|^http:\/\/(localhost|127\.0\.0\.1)/.test(location.href)) {
    addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
})();
