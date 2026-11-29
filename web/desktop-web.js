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
  var CFG = {"version":"1.7.488","notes":"الأشخاص والحسابات: زر «فتح» واحد لكل سطر بدل «التفاصيل» و«الحساب». نافذة الشخص فيها ثلاثة تبويبات: البيانات، وأين يعمل، وحساب الدخول (أو إنشاؤه)، دون تكرار الاسم.","cloud":{"mode":"cloud","url":"https://nunuomqvppaadsbpakyt.supabase.co","anonKey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im51bnVvbXF2cHBhYWRzYnBha3l0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA2OTEwNjIsImV4cCI6MjEwNjI2NzA2Mn0.Xq8OIYNHgB2WxjrX_fB9_MyD4IlHu0hqc5zDpuk22zI","pollSeconds":60},"brands":[{"key":"caneles","appName":"daftar-altalabiya","productName":"CANELÉS","wordmark":"CANELÉS","branch":"فرع النرجس"},{"key":"chezzz","appName":"daftar-chezzz","productName":"CHEZZZ","wordmark":"CHEZZZ","branch":"فرع تشيززز"}],"company":{"company":"Cake Village","paused":[]}};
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
    SRC["store"] = function (module, exports, require, Buffer) {
'use strict';
const path = require('path');
const fs = require('fs');

/*
 * One JSON file holds everything. Two properties matter for a shop that will
 * run this twice a week for years:
 *
 *  - A write is atomic. The new content goes to a .tmp file, is flushed to the
 *    disk, and only then renamed over the real one. A crash or a power cut
 *    during a write leaves the previous file untouched, never a half-written one.
 *  - There is always a second copy. The outgoing file is kept as .bak, so a
 *    file damaged outside this app still leaves one good generation to fall
 *    back to.
 */
function makeStore(baseDir, opts) {
  // Defaults keep the original layout: <base>/data/daftar.json. The branch
  // workspace reuses the same guarantees for its own files by naming them.
  const o = Object.assign({ sub: 'data', name: 'daftar' }, opts || {});
  const dir = o.sub ? path.join(baseDir, o.sub) : baseDir;
  const file = path.join(dir, o.name + '.json');
  const bak = path.join(dir, o.name + '.bak.json');
  const tmp = file + '.tmp';

  function ensureDir() {
    fs.mkdirSync(dir, { recursive: true });
  }

  function readFrom(f) {
    if (!fs.existsSync(f)) return null;
    const raw = fs.readFileSync(f, 'utf8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  }

  function load() {
    let firstError = null;
    for (const f of [file, bak]) {
      try {
        const data = readFrom(f);
        if (data) return { ok: true, data, path: file, recovered: f === bak };
      } catch (e) {
        if (!firstError) firstError = e;
      }
    }
    if (firstError) return { ok: false, error: String(firstError.message || firstError), path: file };
    return { ok: true, data: null, path: file };
  }

  function save(data) {
    try {
      ensureDir();
      const text = JSON.stringify(data);
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeFileSync(fd, text, 'utf8');
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      try {
        if (fs.existsSync(file)) fs.copyFileSync(file, bak);
      } catch (e) { /* a missing backup must never block the real save */ }
      fs.renameSync(tmp, file);
      return { ok: true, path: file, bytes: Buffer.byteLength(text, 'utf8') };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  }

  function exportTo(target, data) {
    try {
      fs.writeFileSync(target, JSON.stringify(data, null, 2), 'utf8');
      return { ok: true, path: target };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  }

  return { dir, file, bak, load, save, exportTo, ensureDir };
}

module.exports = { makeStore };

};
  SRC["workspace"] = function (module, exports, require, Buffer) {
'use strict';
/*
 * The branch workspace: which brands exist, which branches sit under each, and
 * where every branch keeps its own record.
 *
 *   <root>/workspace.json            the list of branches (+ .bak)
 *   <root>/branches/<id>/daftar.json one branch's whole record (+ .bak)
 *   <root>/trash/<id>-<stamp>/       a deleted branch, moved aside, never erased
 *
 * Every file goes through store.js, so each write is atomic and keeps a
 * previous generation. A branch never reads or writes another branch's file:
 * isolation is by folder, not by a filter inside one shared file.
 *
 * Cloud-ready by shape: each branch is one self-contained document with a
 * stable id, a revision counter and an updatedAt stamp (in the workspace entry
 * and inside the document's `meta`). A sync provider needs exactly that to push
 * a changed branch and to tell which side is newer. No provider is wired in;
 * `ws.sync` holds its settings when one is added.
 *
 * First run moves in the two stand-alone apps' records, read-only: the old
 * files are copied, never moved or changed, so the old apps still open.
 */
const fs = require('fs');
const path = require('path');
const { makeStore } = require('./store');

const ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const now = () => new Date().toISOString();

function makeWorkspace({ root, brands, legacyRoot }) {
  if (!root) throw new Error('workspace root is required');
  if (!Array.isArray(brands) || !brands.length) throw new Error('at least one brand is required');

  const wsStore = makeStore(root, { sub: '', name: 'workspace' });
  const branchesDir = path.join(root, 'branches');
  const trashDir = path.join(root, 'trash');
  const brandKeys = brands.map(b => b.key);
  let ws = null;
  const notes = { migrated: [], resynced: [], rebuilt: false, errors: [] };

  function validId(id) { return typeof id === 'string' && ID_RE.test(id); }
  function branchStore(id) {
    if (!validId(id)) throw new Error('invalid branch id: ' + id);
    return makeStore(branchesDir, { sub: id, name: 'daftar' });
  }
  function brandOf(key) { return brands.find(b => b.key === key) || null; }
  function find(id) { return ws.branches.find(b => b.id === id) || null; }
  function brandFromId(id) {
    const k = brandKeys.find(k => id === k || id.startsWith(k + '-'));
    return k || brandKeys[0];
  }
  function newId(brand) {
    let id;
    do { id = brand + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
    while (find(id));
    return id;
  }
  function cleanName(n, fallback) {
    const s = String(n == null ? '' : n).replace(/\s+/g, ' ').trim().slice(0, 60);
    return s || fallback;
  }
  function persist() {
    const r = wsStore.save(ws);
    if (!r.ok) notes.errors.push('workspace: ' + r.error);
    return r;
  }
  function fileMtime(f) { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } }

  /** The old stand-alone app's file for a brand, if there is one. */
  function legacyStore(brand) {
    if (!legacyRoot || !brand || !brand.appName) return null;
    return makeStore(path.join(legacyRoot, brand.appName));
  }
  function readLegacy(brand) {
    const s = legacyStore(brand);
    if (!s) return null;
    const r = s.load();
    if (r.ok && r.data && Array.isArray(r.data.products)) {
      return { data: r.data, file: s.file, mtimeMs: fileMtime(r.recovered ? s.bak : s.file) };
    }
    return null;
  }

  /** Stamp a record with who it belongs to before it touches the disk. */
  function stamp(id, data, entry) {
    const out = Object.assign({}, data);
    out.meta = Object.assign({}, data.meta || {}, {
      branchId: id,
      brand: entry ? entry.brand : brandFromId(id),
      rev: entry ? entry.rev : 1,
      updatedAt: entry ? entry.updatedAt : now()
    });
    return out;
  }

  function normalize(w) {
    const out = { v: 1, branches: [], current: null, sync: w.sync || { provider: null },
      // المحذوفات: deleted branches, with the folder their data was moved to, so they can be put back
      trash: (Array.isArray(w.trash) ? w.trash : []).filter(t => t && validId(t.id)).slice(0, 200) };
    const seen = new Set();
    (Array.isArray(w.branches) ? w.branches : []).forEach(b => {
      if (!b || !validId(b.id) || seen.has(b.id)) return;
      seen.add(b.id);
      const brand = brandKeys.includes(b.brand) ? b.brand : brandFromId(b.id);
      out.branches.push(Object.assign({}, b, {
        brand,
        name: cleanName(b.name, (brandOf(brand) || {}).branch || b.id),
        rev: +b.rev || 1,
        updatedAt: b.updatedAt || b.createdAt || now()
      }));
    });
    out.current = out.branches.some(b => b.id === w.current) ? w.current
      : (out.branches[0] ? out.branches[0].id : null);
    return out;
  }

  /** workspace.json is gone or unreadable but branch folders exist: rebuild from them. */
  function rebuildFromDisk() {
    if (!fs.existsSync(branchesDir)) return null;
    const ids = fs.readdirSync(branchesDir).filter(validId).sort();
    const branches = [];
    ids.forEach(id => {
      const r = branchStore(id).load();
      if (!r.ok || !r.data) return;
      const m = r.data.meta || {};
      const brand = brandKeys.includes(m.brand) ? m.brand : brandFromId(id);
      branches.push({
        id, brand,
        name: cleanName(r.data.cfg && r.data.cfg.branch, (brandOf(brand) || {}).branch || id),
        createdAt: m.updatedAt || now(), rev: +m.rev || 1, updatedAt: m.updatedAt || now()
      });
    });
    return branches.length ? { v: 1, branches, current: branches[0].id } : null;
  }

  /** First run: one branch per brand, each carrying the old app's record when it exists. */
  function seed() {
    const w = { v: 1, branches: [], current: null, sync: { provider: null } };
    let firstWithData = null;
    brands.forEach(b => {
      const id = b.key + '-1';
      const entry = { id, brand: b.key, name: b.branch || b.productName || b.key,
                      createdAt: now(), rev: 1, updatedAt: now() };
      const legacy = readLegacy(b);
      if (legacy) {
        if (legacy.data.cfg && legacy.data.cfg.branch) entry.name = cleanName(legacy.data.cfg.branch, entry.name);
        const res = branchStore(id).save(stamp(id, legacy.data, entry));
        if (res.ok) {
          entry.legacy = { file: legacy.file, mtimeMs: legacy.mtimeMs, copiedAt: Date.now(), rev: entry.rev };
          notes.migrated.push({ id, brand: b.key, from: legacy.file,
            products: legacy.data.products.length, days: Object.keys(legacy.data.days || {}).length });
          if (!firstWithData) firstWithData = id;
        } else {
          notes.errors.push('migrate ' + b.key + ': ' + res.error);
        }
      }
      w.branches.push(entry);
    });
    w.current = firstWithData || w.branches[0].id;
    return w;
  }

  /*
   * The old app may still be open after the move. If it saved since, and this
   * branch has not been touched here since the copy, take the newer record
   * silently. If both sides changed, say so and let the owner choose.
   */
  function checkLegacy() {
    const conflicts = [];
    let changed = false;
    ws.branches.forEach(entry => {
      if (!entry.legacy || entry.legacy.dismissed) return;
      const lm = fileMtime(entry.legacy.file);
      if (!lm || lm <= entry.legacy.mtimeMs + 1) return;
      // untouched here = no save since the copy, told by the revision counter
      // rather than by clocks, which a quick save can tie
      const untouched = +entry.rev === +entry.legacy.rev;
      if (untouched) {
        const legacy = readLegacy(brandOf(entry.brand));
        if (legacy && adoptLegacyData(entry, legacy).ok) { notes.resynced.push(entry.id); changed = true; }
      } else {
        conflicts.push({ id: entry.id, brand: entry.brand, name: entry.name, legacyMtimeMs: lm });
      }
    });
    if (changed) persist();
    return conflicts;
  }
  function adoptLegacyData(entry, legacy) {
    entry.rev = (+entry.rev || 1) + 1;
    entry.updatedAt = now();
    const data = Object.assign({}, legacy.data, { cfg: Object.assign({}, legacy.data.cfg || {}, { branch: entry.name }) });
    const res = branchStore(entry.id).save(stamp(entry.id, data, entry));
    if (res.ok) entry.legacy = { file: legacy.file, mtimeMs: legacy.mtimeMs, copiedAt: Date.now(), rev: entry.rev };
    return res;
  }

  function init() {
    const r = wsStore.load();
    // an empty list is legitimate once an account has been told it holds no branches
    if (r.ok && r.data && Array.isArray(r.data.branches) && (r.data.branches.length || (r.data.sync && r.data.sync.access))) {
      ws = normalize(r.data);
      if (r.recovered) persist();
      return;
    }
    const rebuilt = rebuildFromDisk();
    if (rebuilt) { ws = normalize(rebuilt); notes.rebuilt = true; persist(); return; }
    ws = normalize(seed());
    persist();
  }
  init();

  function snapshot() { return JSON.parse(JSON.stringify(ws)); }

  return {
    root, branchesDir, trashDir, validId,
    fileOf: id => branchStore(id).file,
    dirOf: id => branchStore(id).dir,

    state() {
      const conflicts = checkLegacy();
      return { ok: true, ws: snapshot(), root, migrated: notes.migrated, resynced: notes.resynced,
               rebuilt: notes.rebuilt, errors: notes.errors.slice(), legacyNewer: conflicts };
    },

    load(id) {
      id = id || ws.current;
      const entry = find(id);
      if (!entry) return { ok: false, error: 'unknown branch: ' + id };
      const s = branchStore(id);
      return Object.assign(s.load(), { id, rev: entry.rev });
    },

    /*
     * baseRev, when given, is the revision the page loaded. If the branch moved
     * on underneath it (a newer copy pulled from the cloud), the write is
     * refused rather than laid over the newer record.
     */
    save(id, data, baseRev) {
      const entry = find(id);
      if (!entry) return { ok: false, error: 'unknown branch: ' + id };
      if (!data || typeof data !== 'object' || !Array.isArray(data.products)) return { ok: false, error: 'not a branch record' };
      if (baseRev != null && +baseRev !== +entry.rev) return { ok: false, stale: true, rev: entry.rev, error: 'the branch changed elsewhere' };
      entry.rev = (+entry.rev || 1) + 1;
      entry.updatedAt = now();
      const res = branchStore(id).save(stamp(id, data, entry));
      if (res.ok) persist();
      return Object.assign(res, { rev: entry.rev, updatedAt: entry.updatedAt });
    },

    add({ brand, name, data }) {
      if (!brandKeys.includes(brand)) return { ok: false, error: 'unknown brand: ' + brand };
      const nm = cleanName(name, '');
      if (!nm) return { ok: false, error: 'the branch needs a name' };
      const id = newId(brand);
      const entry = { id, brand, name: nm, createdAt: now(), rev: 1, updatedAt: now() };
      const rec = Object.assign({ v: 1, cfg: {}, products: [], days: {}, stock: {}, events: [], orders: {} }, data || {});
      rec.cfg = Object.assign({}, rec.cfg, { branch: nm });
      const res = branchStore(id).save(stamp(id, rec, entry));
      if (!res.ok) return res;
      ws.branches.push(entry);
      persist();
      return { ok: true, id, ws: snapshot() };
    },

    rename(id, name) {
      const entry = find(id);
      if (!entry) return { ok: false, error: 'unknown branch: ' + id };
      const nm = cleanName(name, entry.name);
      if (nm === entry.name) return { ok: true, ws: snapshot(), rev: entry.rev };
      entry.name = nm;
      // a rename is a change like any other, so it travels to the cloud
      entry.rev = (+entry.rev || 1) + 1;
      entry.updatedAt = now();
      const st = branchStore(id), r = st.load();
      if (r.ok && r.data) {
        const d = r.data; d.cfg = Object.assign({}, d.cfg || {}, { branch: nm });
        st.save(stamp(id, d, entry));
      }
      persist();
      return { ok: true, ws: snapshot(), rev: entry.rev };
    },

    setCurrent(id) {
      if (!find(id)) return { ok: false, error: 'unknown branch: ' + id };
      if (ws.current !== id) { ws.current = id; persist(); }
      return { ok: true, ws: snapshot() };
    },

    /** Deleting moves the folder into trash/; nothing is erased from the disk. */
    remove(id, opts) {
      const entry = find(id);
      if (!entry) return { ok: false, error: 'unknown branch: ' + id };
      if (ws.branches.length <= 1) return { ok: false, error: 'last branch' };
      const src = path.join(branchesDir, id);
      let movedTo = null;
      if (fs.existsSync(src)) {
        fs.mkdirSync(trashDir, { recursive: true });
        movedTo = path.join(trashDir, id + '-' + new Date().toISOString().replace(/[:.]/g, '-'));
        try { fs.renameSync(src, movedTo); }
        catch (e) { return { ok: false, error: 'could not move the branch folder: ' + e.message }; }
      }
      ws.branches = ws.branches.filter(b => b.id !== id);
      if (ws.current === id) {
        const sameBrand = ws.branches.find(b => b.brand === entry.brand && !b.paused) || ws.branches.find(b => b.brand === entry.brand);
        ws.current = (sameBrand || ws.branches.find(b => !b.paused) || ws.branches[0]).id;
      }
      ws.trash = [{ id, brand: entry.brand, name: entry.name, at: now(), folder: movedTo, rev: +entry.rev || 1 }]
        .concat((ws.trash || []).filter(t => t.id !== id)).slice(0, 200);
      // remembered until the cloud has been told, so the delete reaches other devices
      if (!opts || !opts.fromCloud) {
        ws.sync.deleted = (ws.sync.deleted || []).filter(x => x !== id).concat(id);
      }
      persist();
      return { ok: true, ws: snapshot(), movedTo };
    },

    /** Put a deleted branch back: its folder returns, it rejoins its brand, and the cloud hears it is alive again. */
    restore(id) {
      const t = (ws.trash || []).find(x => x.id === id);
      if (!t) return { ok: false, error: 'لا يوجد في المحذوفات' };
      if (find(id)) return { ok: false, error: 'الفرع موجود بالفعل' };
      if (!brandKeys.includes(t.brand)) return { ok: false, error: 'brand', brand: t.brand };
      const dst = path.join(branchesDir, id);
      if (t.folder && fs.existsSync(t.folder) && !fs.existsSync(dst)) {
        try { fs.mkdirSync(branchesDir, { recursive: true }); fs.renameSync(t.folder, dst); }
        catch (e) { return { ok: false, error: 'could not move the folder back: ' + e.message }; }
      }
      ws.branches.push({ id, brand: t.brand, name: cleanName(t.name, id), createdAt: now(), rev: (+t.rev || 1) + 1, updatedAt: now() });
      ws.trash = ws.trash.filter(x => x.id !== id);
      ws.sync.deleted = (ws.sync.deleted || []).filter(x => x !== id);
      persist();
      return { ok: true, ws: snapshot() };
    },
    trashList() { return (ws.trash || []).slice(); },
    /** Pause a branch (hidden from the picker, every record kept) or bring it back. */
    setPaused(id, on) {
      const entry = find(id);
      if (!entry) return { ok: false, error: 'unknown branch: ' + id };
      if (on && !ws.branches.some(b => b.id !== id && !b.paused)) return { ok: false, error: 'لا يُوقف آخر فرع نشط' };
      if (on) entry.paused = true; else delete entry.paused;
      if (on && ws.current === id) {
        const same = ws.branches.find(b => b.brand === entry.brand && !b.paused);
        ws.current = (same || ws.branches.find(b => !b.paused)).id;
      }
      persist();
      return { ok: true, ws: snapshot() };
    },

    /* ---------- what the cloud sync needs ---------- */
    deviceId() {
      if (!ws.sync.deviceId) { ws.sync.deviceId = 'd-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); persist(); }
      return ws.sync.deviceId;
    },
    entries() {
      return ws.branches.map(b => ({ id: b.id, brand: b.brand, name: b.name, rev: +b.rev || 1,
        cloudRev: +b.cloudRev || 0, hasFile: fs.existsSync(branchStore(b.id).file) }));
    },
    /** The rev and the record read together, in one synchronous step, so they always match. */
    snapshotFor(id) {
      const entry = find(id);
      if (!entry) return null;
      const r = branchStore(id).load();
      if (!r.ok || !r.data) return null;
      return { id, brand: entry.brand, name: entry.name, rev: +entry.rev || 1, updatedAt: entry.updatedAt, data: r.data };
    },
    markSynced(id, rev) {
      const entry = find(id);
      if (!entry) return false;
      entry.cloudRev = +rev;
      persist();
      return true;
    },
    /** Raise the local revision past both copies before a deliberate overwrite of the cloud. */
    bumpTo(id, rev) {
      const entry = find(id);
      if (!entry) return null;
      entry.rev = Math.max(+rev, (+entry.rev || 1) + 1);
      entry.updatedAt = now();
      const st = branchStore(id), r = st.load();
      if (r.ok && r.data) st.save(stamp(id, r.data, entry));
      persist();
      return entry.rev;
    },
    /** Take the cloud's copy of a branch, creating the branch here if this device lacks it. */
    applyRemote(row, expectRev) {
      if (!row || !validId(row.id) || !brandKeys.includes(row.brand)) return { ok: false, error: 'bad row' };
      if (!row.data || !Array.isArray(row.data.products)) return { ok: false, error: 'bad record' };
      let entry = find(row.id);
      if (entry && expectRev != null && +entry.rev !== +expectRev) return { ok: false, moved: true };
      const isNew = !entry;
      if (isNew) {
        entry = { id: row.id, brand: row.brand, name: cleanName(row.name, row.id), createdAt: now(), rev: +row.rev || 1, updatedAt: now() };
      }
      entry.brand = row.brand;
      entry.name = cleanName(row.name, entry.name);
      entry.rev = +row.rev || 1;
      entry.cloudRev = entry.rev;
      entry.updatedAt = row.updated_at || now();
      const d = Object.assign({}, row.data);
      d.cfg = Object.assign({}, d.cfg || {}, { branch: entry.name });
      const res = branchStore(row.id).save(stamp(row.id, d, entry));
      if (!res.ok) return res;
      if (isNew) ws.branches.push(entry);
      ws.sync.deleted = (ws.sync.deleted || []).filter(x => x !== row.id);
      persist();
      return { ok: true, isNew };
    },
    tombstones() { return (ws.sync.deleted || []).slice(); },
    /** What the signed-in account may see, as the cloud last said; null when signed out. */
    access() { return ws.sync.access ? JSON.parse(JSON.stringify(ws.sync.access)) : null; },
    setAccess(a) {
      // owner/perms/roleName come from talabia_me (supabase-roles.sql); absent on an older project
      // null = a project without roles (supabase-roles.sql not run yet): the app behaves as it did before
      let perms = null;
      if (a && a.perms && typeof a.perms === 'object') {
        perms = {};
        for (const k of Object.keys(a.perms)) if (/^[a-z]+(\.[A-Za-z0-9_-]{1,40}){1,3}$/.test(k) && a.perms[k] === true) perms[k] = true;   // the modules' rights have more parts (tf.task.view, exp.view.log, sup.<role>)
      }
      const next = a ? { role: a.role === 'admin' ? 'admin' : 'staff', branches: (a.branches || []).filter(validId), email: a.email || null,
                         owner: a.owner === true, roleName: typeof a.roleName === 'string' ? a.roleName.slice(0, 60) : null, perms,
                         name: typeof a.name === 'string' && a.name.trim() ? a.name.trim().slice(0, 60) : null,
                         roleId: typeof a.roleId === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(a.roleId) ? a.roleId : null } : null;
      if (JSON.stringify(next) === JSON.stringify(ws.sync.access || null)) return;
      if (next) ws.sync.access = next; else delete ws.sync.access;
      persist();
    },
    /**
     * Drop a branch this account may no longer see: its folder is removed from
     * this computer (the cloud keeps the master copy) and no delete is sent.
     * A branch that never reached the cloud has no master copy (unless it is an
     * untouched copy of an old app's data), so its folder goes to trash/ instead.
     */
    forget(id) {
      const entry = find(id);
      if (!entry) return false;
      const dir = path.join(branchesDir, id);
      const untouchedLegacy = !!entry.legacy && +entry.rev === +entry.legacy.rev;
      if (!(+entry.cloudRev) && !untouchedLegacy && fs.existsSync(dir)) {
        const movedTo = path.join(trashDir, id + '-' + new Date().toISOString().replace(/[:.]/g, '-'));
        try {
          fs.mkdirSync(trashDir, { recursive: true }); fs.renameSync(dir, movedTo);
          ws.trash = [{ id, brand: entry.brand, name: entry.name, at: now(), folder: movedTo, rev: +entry.rev || 1 }]
            .concat((ws.trash || []).filter(t => t.id !== id)).slice(0, 200);
        } catch (e) { return false; }                 // could not keep it safe: keep the branch here
      } else {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* best effort */ }
      }
      ws.branches = ws.branches.filter(b => b.id !== id);
      ws.sync.deleted = (ws.sync.deleted || []).filter(x => x !== id);
      if (ws.current === id) {
        const same = ws.branches.find(b => b.brand === entry.brand);
        ws.current = same ? same.id : (ws.branches[0] ? ws.branches[0].id : null);
      }
      persist();
      return true;
    },
    clearTombstone(id) { ws.sync.deleted = (ws.sync.deleted || []).filter(x => x !== id); persist(); },
    snapshot,

    /** Item and day counts for the branch list, read straight off each file. */
    stats() {
      const out = {};
      ws.branches.forEach(b => {
        const s = branchStore(b.id);
        let products = 0, days = 0, bytes = 0;
        try {
          const r = s.load();
          if (r.ok && r.data) {
            products = (r.data.products || []).length;
            days = Object.keys(r.data.days || {}).length;
          }
          bytes = fs.existsSync(s.file) ? fs.statSync(s.file).size : 0;
        } catch (e) { /* an unreadable file shows as empty, never blocks the list */ }
        out[b.id] = { products, days, bytes, hasFile: bytes > 0, updatedAt: b.updatedAt, rev: b.rev };
      });
      return { ok: true, stats: out };
    },

    legacyAdopt(id) {
      const entry = find(id);
      if (!entry || !entry.legacy) return { ok: false, error: 'no old app for this branch' };
      const legacy = readLegacy(brandOf(entry.brand));
      if (!legacy) return { ok: false, error: 'the old app file cannot be read' };
      const res = adoptLegacyData(entry, legacy);
      if (res.ok) persist();
      return Object.assign(res, { ws: snapshot() });
    },
    legacyDismiss(id) {
      const entry = find(id);
      if (!entry || !entry.legacy) return { ok: false, error: 'no old app for this branch' };
      entry.legacy.mtimeMs = fileMtime(entry.legacy.file) || entry.legacy.mtimeMs;
      persist();
      return { ok: true, ws: snapshot() };
    }
  };
}

module.exports = { makeWorkspace, ID_RE };

};
  SRC["catalog"] = function (module, exports, require, Buffer) {
'use strict';
/*
 * The operational catalogue of a brand: its materials and operational items,
 * the links from sales products to operational items, its offers (bundles) and
 * its recipes, with optional per-branch overrides. One file per brand:
 *
 *   %APPDATA%\daftar\brands\<brand>.json   { rev, cloudRev, updatedAt, data }
 *
 * A brand's catalogue never touches another brand's: CANELÉS and CHEZZZ each
 * have their own file, their own cloud row, their own revision counter.
 * Revisions work like a branch's (see cloud.js): rev counts local saves,
 * cloudRev is the last revision both sides agreed on.
 */
const path = require('path');
const { makeStore } = require('./store');

const MAX_BYTES = 2000000;

function makeCatalogs({ root, brands }) {
  const keys = new Set((brands || []).map(b => b.key));
  const stores = new Map();
  const valid = b => typeof b === 'string' && keys.has(b);
  function store(brand) {
    if (!stores.has(brand)) stores.set(brand, makeStore(path.join(root, 'brands'), { sub: '', name: brand }));
    return stores.get(brand);
  }
  function read(brand) {
    const r = store(brand).load();
    const f = r.ok && r.data && typeof r.data === 'object' ? r.data : null;
    return f ? { rev: +f.rev || 0, cloudRev: +f.cloudRev || 0, updatedAt: f.updatedAt || null, data: f.data || null } : { rev: 0, cloudRev: 0, updatedAt: null, data: null };
  }
  function write(brand, rec) { return store(brand).save(rec); }

  function load(brand) {
    if (!valid(brand)) return { ok: false, error: 'unknown brand' };
    const f = read(brand);
    return { ok: true, brand, rev: f.rev, data: f.data };
  }
  /** A save from the page. baseRev is the revision the page last read; a newer one on disk means it is stale. */
  function save(brand, data, baseRev) {
    if (!valid(brand)) return { ok: false, error: 'unknown brand' };
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'bad data' };
    if (Buffer.byteLength(JSON.stringify(data), 'utf8') > MAX_BYTES) return { ok: false, error: 'too large' };
    const f = read(brand);
    if (baseRev != null && +baseRev !== f.rev) return { ok: false, stale: true, rev: f.rev, data: f.data };
    const rec = { rev: f.rev + 1, cloudRev: f.cloudRev, updatedAt: new Date().toISOString(), data: Object.assign({}, data, { brand }) };
    const r = write(brand, rec);
    return r.ok ? { ok: true, brand, rev: rec.rev } : r;
  }
  function entries() {
    return [...keys].map(brand => { const f = read(brand); return { brand, rev: f.rev, cloudRev: f.cloudRev, has: !!f.data }; });
  }
  function snapshotFor(brand) { const f = read(brand); return f.data ? { brand, rev: f.rev, data: f.data } : null; }
  function markSynced(brand, rev) { const f = read(brand); if (!f.data) return; f.cloudRev = rev; if (f.rev < rev) f.rev = rev; write(brand, f); }
  /** Take the cloud's copy. A local edit the cloud never saw is kept aside first, never lost. */
  function applyRemote(row, keepLocalAside) {
    if (!valid(row.brand)) return { ok: false };
    const f = read(row.brand);
    if (keepLocalAside && f.data) {
      makeStore(path.join(root, 'brands'), { sub: '', name: row.brand + '-local-' + new Date().toISOString().replace(/[:.]/g, '-') }).save(f);
    }
    const rec = { rev: +row.rev || 1, cloudRev: +row.rev || 1, updatedAt: row.updated_at || new Date().toISOString(), data: Object.assign({}, row.data || {}, { brand: row.brand }) };
    const w = write(row.brand, rec);
    return w.ok ? { ok: true } : w;
  }
  return { load, save, entries, snapshotFor, markSynced, applyRemote, valid };
}

module.exports = { makeCatalogs };

};
  SRC["cloud"] = function (module, exports, require, Buffer) {
'use strict';
/*
 * Local first, cloud second. Every save lands on this computer's disk at once
 * (workspace.js); this module then carries each branch to Supabase and brings
 * other devices' changes back. Without internet the app works exactly as
 * before and catches up when the connection returns.
 *
 * One row per branch in public.daftar_branches:
 *   id, brand, name, rev, updated_at, deleted, device, data (the whole record)
 *
 * Who is newer is decided by revision numbers, never by clocks:
 *   L = this device's rev, R = the cloud's rev, B = the rev both last agreed on
 *   L=B, R=B  nothing to do          L>B, R=B  push (only if the cloud is still at B)
 *   L=B, R>B  pull                   L>B, R>B  both changed: ask the owner
 * A push is conditional (PATCH … where rev = B), so two devices pushing at the
 * same moment cannot silently overwrite one another.
 */

const TABLE = 'daftar_branches';
const LIST_COLS = 'id,brand,name,rev,deleted,updated_at,device';
/*
 * The brands' operational catalogues (catalog.js): one row per brand in
 * public.talabia_brand_catalog (supabase-recipes.sql). Until the owner runs that
 * script the table is missing: the catalogue then lives on this computer alone,
 * the page says so, and the branches sync exactly as before.
 */
const CAT_TABLE = 'talabia_brand_catalog';

function makeCloud({ url, key, ws, brands, fetchImpl, onUpdate, log, auth, timeoutMs, logStore, catalogs }) {
  const TIMEOUT = timeoutMs || 20000;
  const doFetch = fetchImpl || globalThis.fetch;
  const base = String(url || '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const enabled = !!(base && key);
  const brandKeys = new Set((brands || []).map(b => b.key));
  const say = log || (() => {});
  const state = { enabled, status: enabled ? 'idle' : 'off', lastSync: null, error: null, conflicts: [], pending: 0,
                  catalog: enabled && catalogs ? 'idle' : 'off', catalogNote: null };
  let running = null, again = false, timer = null, poll = null;

  // The anon key only identifies the project. The table answers signed-in
  // members alone, so every request carries the member's own access token.
  let bearer = null;
  const headers = extra => Object.assign({
    apikey: key, Authorization: 'Bearer ' + (bearer || key), 'Content-Type': 'application/json'
  }, extra || {});
  const endpoint = (q, table) => base + '/rest/v1/' + (table || TABLE) + (q ? '?' + q : '');

  async function call(method, q, body, extra, table, retried) {
    // never wait forever: a hung connection becomes "offline" and is retried
    const res = await doFetch(endpoint(q, table), {
      method, headers: headers(extra), body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT)
    });
    // an access token that expired between checks: refresh once and try again
    if (res.status === 401 && auth && !retried) {
      auth.invalidate();
      bearer = await auth.token();
      if (bearer) return call(method, q, body, extra, table, true);
    }
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch (e) { /* not json */ }
    if (!res.ok) {
      const err = new Error((json && (json.message || json.hint)) || ('HTTP ' + res.status));
      err.status = res.status; err.code = json && json.code;
      throw err;
    }
    return json;
  }
  const enc = encodeURIComponent;

  function rowFrom(snap, device) {
    return { id: snap.id, brand: snap.brand, name: snap.name, rev: snap.rev,
             updated_at: new Date().toISOString(), deleted: false, device, data: snap.data };
  }

  async function push(id, B, remoteExists, force) {
    const snap = ws.snapshotFor(id);                 // rev and record read together
    if (!snap) return false;
    const row = rowFrom(snap, ws.deviceId());
    try {
      if (!remoteExists) {
        await call('POST', '', [row], { Prefer: 'return=minimal' });
      } else {
        const cond = force ? 'id=eq.' + enc(id) : 'id=eq.' + enc(id) + '&rev=eq.' + B;
        const out = await call('PATCH', cond, row, { Prefer: 'return=representation' });
        if (!Array.isArray(out) || !out.length) return false;   // someone else pushed first
      }
    } catch (e) {
      /*
       * The database refused an edit this account's role does not allow
       * (supabase-roles.sql, talabia_guard_perms). The screens never offer such
       * an edit, so it came from a tampered copy: the cloud's copy comes back
       * here, the edit is dropped, and syncing carries on instead of retrying forever.
       */
      if (e.code === '42501' && /صلاحيات/.test(e.message || '') && remoteExists) {
        say('refused: ' + id + ' — ' + e.message);
        state.refused = { id, message: e.message, at: new Date().toISOString() };
        await pull(id, snap.rev);
        refusedNow.add(id);
        return false;
      }
      throw e;
    }
    ws.markSynced(id, snap.rev);
    return true;
  }
  const refusedNow = new Set();

  async function pull(id, expectRev) {
    const rows = await call('GET', 'id=eq.' + enc(id) + '&select=*');
    if (!rows || !rows.length) return false;
    const r = ws.applyRemote(rows[0], expectRev);
    return r.ok ? { isNew: !!r.isNew } : false;
  }

  async function once() {
    const changed = new Set();
    let remote;
    if (auth) {
      bearer = await auth.token();
      if (!bearer) { state.status = 'signin'; state.error = null; return changed; }
      try {
        // RLS answers a non-member with an empty list, not an error, so ask
        // plainly. The allow-list itself lives in a private schema the API
        // cannot see; this function only answers yes or no for the caller.
        let me;
        try { me = await call('POST', '', {}, undefined, 'rpc/talabia_me'); }
        catch (e) {
          // the first security script had no roles: its single member is the owner
          if (e.code !== 'PGRST202' && e.status !== 404) throw e;
          const ok = await call('POST', '', {}, undefined, 'rpc/talabia_am_i_member');
          me = ok === true ? { member: true, role: 'admin', branches: [] } : { member: false };
        }
        if (!me || me.member !== true) {
          ws.setAccess(null); state.status = me && me.disabled === true ? 'disabled' : 'notmember'; state.error = null;
          return changed;
        }
        const st = auth.state();
        ws.setAccess({ role: me.role, branches: me.branches || [], email: st.email,
                       owner: me.owner === true, roleName: me.role_name || null, perms: me.perms || null, name: me.name || null, roleId: me.role_id || null });
        await flushLog();
      } catch (e) {
        if (e.status === 404 || e.code === '42P01' || e.code === 'PGRST202' || e.code === 'PGRST205') { state.status = 'setup'; state.error = 'أمر الأمان لم يُشغَّل بعد في Supabase'; }
        else if (e.status === 401) { state.status = 'signin'; state.error = null; }
        else { state.status = 'offline'; state.error = e.message; }
        return changed;
      }
    }
    try {
      remote = await call('GET', 'select=' + LIST_COLS);
    } catch (e) {
      // PostgREST says 42P01 / PGRST205 when the table is not there yet
      if (e.status === 404 || e.code === '42P01' || e.code === 'PGRST205') {
        state.status = 'setup'; state.error = 'جدول daftar_branches غير موجود في Supabase بعد';
      } else {
        state.status = 'offline'; state.error = e.message;
      }
      return changed;
    }
    const byId = new Map();
    (remote || []).forEach(r => byId.set(r.id, r));
    const acc = ws.access();
    const staff = !!auth && (!acc || acc.role !== 'admin');
    const allowed = new Set(acc ? acc.branches : []);

    // a branch this account created here (its role has branches.add): the server adds it and
    // assigns it to the account (supabase-roles.sql, talabia_branch_create)
    if (staff && acc && acc.perms && acc.perms['branches.add'] === true) {
      for (const e of ws.entries()) {
        if (allowed.has(e.id) || byId.has(e.id) || !e.hasFile || e.cloudRev) continue;
        const snap = ws.snapshotFor(e.id);
        if (!snap) continue;
        try {
          await call('POST', '', { p_row: rowFrom(snap, ws.deviceId()) }, undefined, 'rpc/talabia_branch_create');
        } catch (err) {
          if (err.status >= 400 && err.status < 500 && err.status !== 401) { say('create refused: ' + e.id + ' — ' + err.message); continue; }
          throw err;                                 // offline or signed out: keep the branch, try again later
        }
        ws.markSynced(e.id, snap.rev);
        allowed.add(e.id);
        byId.set(e.id, { id: e.id, brand: snap.brand, name: snap.name, rev: snap.rev, deleted: false });
      }
    }

    // a regular account keeps only the branches it was given; the rest leave this computer
    if (staff) {
      for (const e of ws.entries()) if (!allowed.has(e.id)) { ws.forget(e.id); changed.add(e.id); }
      for (const id of ws.tombstones()) ws.clearTombstone(id);      // deleting is the admin's
    }

    // deletes made here reach the cloud first
    for (const id of ws.tombstones()) {
      const R = byId.get(id);
      if (R && !R.deleted) {
        await call('PATCH', 'id=eq.' + enc(id), { deleted: true, updated_at: new Date().toISOString(), device: ws.deviceId() },
          { Prefer: 'return=minimal' });
        R.deleted = true;
      }
      ws.clearTombstone(id);
    }

    const conflicts = [];
    for (const e of ws.entries()) {
      const R = byId.get(e.id), L = e.rev, B = e.cloudRev;
      if (!R) {
        if (e.hasFile && !staff) { if (await push(e.id, B, false)) state.pending++; }
        continue;
      }
      if (R.deleted) {
        if (!e.hasFile || L === B || staff) {
          if (staff) { ws.forget(e.id); changed.add(e.id); }
          else if (ws.entries().length > 1) { ws.remove(e.id, { fromCloud: true }); changed.add(e.id); }
        } else {
          await push(e.id, B, true, true);          // edited here after the delete: keep it
        }
        continue;
      }
      if (!e.hasFile) { if (await pull(e.id, L)) changed.add(e.id); continue; }
      if (+R.rev === B && L === B) continue;
      if (+R.rev === B && L > B) { await push(e.id, B, true); continue; }
      if (L === B && +R.rev > B) { if (await pull(e.id, L)) changed.add(e.id); continue; }
      if (+R.rev === L && B === 0) {                // same rev on both, never agreed: e.g. first run
        conflicts.push({ id: e.id, name: e.name, brand: e.brand, localRev: L, cloudRev: +R.rev, device: R.device, at: R.updated_at });
        continue;
      }
      if (+R.rev < B) { await push(e.id, B, true, true); continue; }   // the cloud was reset
      conflicts.push({ id: e.id, name: e.name, brand: e.brand, localRev: L, cloudRev: +R.rev, device: R.device, at: R.updated_at });
    }

    // branches another device created
    const local = new Set(ws.entries().map(e => e.id));
    for (const R of remote || []) {
      if (R.deleted || local.has(R.id) || !brandKeys.has(R.brand) || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(R.id)) continue;
      if (ws.tombstones().includes(R.id)) continue;
      if (await pull(R.id)) changed.add(R.id);
    }

    state.conflicts = conflicts;
    // the catalogues never hold the branches back: whatever happens to them, the branches are in sync
    try { await syncCatalogs(staff, acc, changed); }
    catch (e) { state.catalog = 'offline'; say('catalog: ' + e.message); }
    // the platform's structure (supabase-structure.sql, 1.7.286): establishments and brands, one copy for every device
    // read at the first sync, then every ten minutes or when asked (structureSoon), so a quiet sync stays one listing call
    if (!state.structureAt || Date.now() - state.structureAt > 600000 || state.structureAsk) {
      state.structureAsk = false; state.structureAt = Date.now();
      try { const s = await call('POST', '', {}, undefined, 'rpc/talabia_structure'); state.structure = s && Array.isArray(s.orgs) ? s : null; }
      catch (e) { if (e.code !== 'PGRST202' && e.status !== 404) say('structure: ' + e.message); state.structure = null; }
    }
    state.status = 'ok'; state.error = null; state.lastSync = new Date().toISOString();
    refusedNow.forEach(id => changed.add(id)); refusedNow.clear();     // the page reopens the restored branch
    return changed;
  }

  /*
   * Each brand's catalogue, by the same revision rule as a branch. Who may write
   * it: the owner, or an account whose role has items.edit or recipes.edit
   * (the database checks the same). Anyone else only reads. When both sides
   * changed, the cloud's copy wins and this computer's is kept aside in a file
   * next to it — never silently lost.
   */
  async function syncCatalogs(staff, acc, changed) {
    if (!catalogs) return;
    const perms = (acc && acc.perms) || {};
    const canEdit = !staff || (acc && acc.perms == null) || perms['items.edit'] === true || perms['recipes.edit'] === true;
    let remote;
    try { remote = await call('GET', 'select=brand,rev,updated_at', undefined, undefined, CAT_TABLE); }
    catch (e) {
      if (e.status === 404 || e.code === '42P01' || e.code === 'PGRST205') { state.catalog = 'setup'; return; }
      throw e;
    }
    const byBrand = new Map((remote || []).map(r => [r.brand, r]));
    const row = (snap) => ({ brand: snap.brand, rev: snap.rev, updated_at: new Date().toISOString(), device: ws.deviceId(), data: snap.data });
    const pullOne = async (brand, aside) => {
      const rows = await call('GET', 'brand=eq.' + enc(brand) + '&select=*', undefined, undefined, CAT_TABLE);
      if (!rows || !rows.length) return false;
      const r = catalogs.applyRemote(rows[0], aside);
      if (r.ok) changed.add('catalog:' + brand);
      return r.ok;
    };
    let note = null;
    for (const e of catalogs.entries()) {
      const R = byBrand.get(e.brand);
      try {
        if (!R) {
          if (e.has && canEdit) {
            const snap = catalogs.snapshotFor(e.brand);
            await call('POST', '', [row(snap)], { Prefer: 'return=minimal' }, CAT_TABLE);
            catalogs.markSynced(e.brand, snap.rev);
          }
          continue;
        }
        const L = e.rev, B = e.cloudRev, Rr = +R.rev;
        if (!e.has) { await pullOne(e.brand, false); continue; }
        if (Rr === B && L === B) continue;
        if (L === B && Rr > B) { await pullOne(e.brand, false); continue; }
        if (Rr === B && L > B && canEdit) {
          const snap = catalogs.snapshotFor(e.brand);
          const out = await call('PATCH', 'brand=eq.' + enc(e.brand) + '&rev=eq.' + B, row(snap), { Prefer: 'return=representation' }, CAT_TABLE);
          if (Array.isArray(out) && out.length) catalogs.markSynced(e.brand, snap.rev);
          continue;                                   // someone else pushed first: the next round sorts it out
        }
        if (Rr === B && L > B) { await pullOne(e.brand, true); note = 'refused'; continue; }   // not this account's to change
        // both changed: the cloud's copy wins, this computer's goes aside
        await pullOne(e.brand, true); note = 'conflict';
      } catch (err) {
        if (err.status === 401) throw err;
        say('catalog ' + e.brand + ': ' + err.message);        // one brand's trouble does not stop the others
      }
    }
    state.catalog = 'ok'; state.catalogNote = note;
  }

  function publish(changed) {
    if (onUpdate) onUpdate(Object.assign(view(), { changed: [...(changed || [])], ws: ws.snapshot() }));
  }
  function view() {
    const refused = state.refused || null; state.refused = null;      // said once
    const catalogNote = state.catalogNote; state.catalogNote = null;  // said once
    return { enabled: state.enabled, status: state.status, lastSync: state.lastSync, error: state.error,
             conflicts: state.conflicts.slice(), running: !!running, access: ws.access(), refused,
             catalog: state.catalog, catalogNote, structure: state.structure || null };
  }

  /*
   * The activity log (who did what, when, in which branch). Entries wait in a
   * small queue, kept on disk by the caller so a closed or offline app loses
   * nothing, and go up with the next sync. The server writes the account's email
   * itself; nothing here can claim to be someone else.
   */
  const LOG_MAX = 1000;
  let logQueue = (logStore && logStore.load()) || [];
  function queueLog(items) {
    const clean = (Array.isArray(items) ? items : []).slice(0, 100).map(x => ({
      at: typeof x.at === 'string' ? x.at.slice(0, 40) : new Date().toISOString(),
      branch: typeof x.branch === 'string' ? x.branch.slice(0, 48) : '',
      action: typeof x.action === 'string' ? x.action.slice(0, 32) : '',
      detail: typeof x.detail === 'string' ? x.detail.slice(0, 300) : ''
    })).filter(x => x.action);
    if (!clean.length) return { ok: true, queued: logQueue.length };
    logQueue = logQueue.concat(clean).slice(-LOG_MAX);
    if (logStore) logStore.save(logQueue);
    soon(4000);
    return { ok: true, queued: logQueue.length };
  }
  async function flushLog() {
    while (logQueue.length) {
      const batch = logQueue.slice(0, 100);
      try { await call('POST', '', { p_items: batch }, undefined, 'rpc/talabia_log'); }
      catch (e) {
        // an older project without the log: drop the queue rather than grow it forever
        if (e.code === 'PGRST202' || e.status === 404) { logQueue = []; if (logStore) logStore.save(logQueue); }
        return;
      }
      logQueue = logQueue.slice(batch.length);
      if (logStore) logStore.save(logQueue);
    }
  }

  /** The admin's user-management calls. The database checks the caller is an admin. */
  async function rpc(fn, args) {
    if (!enabled) return { ok: false, error: 'السحاب غير مفعّل' };
    // 1.7.450 (owner): the same call path serves the HR screens in the browser (platform_*), as the signed-in account
    if (!/^(talabia_(admin_[a-z_]+|structure_set|people_[a-z_]+|roles_[a-z_]+|org_[a-z_]+)|platform_[a-z_]{2,40})$/.test(fn)) return { ok: false, error: 'bad call' };
    if (auth) { bearer = await auth.token(); if (!bearer) return { ok: false, error: 'سجّل الدخول أوّلاً' }; }
    try { return { ok: true, data: await call('POST', '', args || {}, undefined, 'rpc/' + fn) }; }
    catch (e) { return { ok: false, error: e.message }; }
  }

  async function sync() {
    if (!enabled) return view();
    if (running) { again = true; return running; }
    running = (async () => {
      let changed = new Set();
      try {
        do { again = false; const c = await once(); c.forEach(x => changed.add(x)); } while (again);
      } catch (e) {
        state.status = 'offline'; state.error = e.message; say('sync: ' + e.message);
      } finally {
        running = null;
      }
      publish(changed);
      return view();
    })();
    return running;
  }

  /** The owner's answer to a conflict: keep this device's copy, or take the cloud's. */
  async function resolve(id, which) {
    if (!enabled) return { ok: false, error: 'cloud off' };
    if (auth) { bearer = await auth.token(); if (!bearer) return { ok: false, error: 'سجّل الدخول أوّلاً' }; }
    try {
      const rows = await call('GET', 'id=eq.' + enc(id) + '&select=' + LIST_COLS);
      const R = rows && rows[0];
      if (which === 'cloud') {
        if (!R) return { ok: false, error: 'not in the cloud' };
        const r = await pull(id);
        if (!r) return { ok: false, error: 'could not read the cloud copy' };
        state.conflicts = state.conflicts.filter(c => c.id !== id);
        publish([id]);
        return { ok: true };
      }
      ws.bumpTo(id, Math.max(R ? +R.rev : 0, 0) + 1);
      await push(id, 0, !!R, true);
      state.conflicts = state.conflicts.filter(c => c.id !== id);
      publish([]);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  function soon(ms) {
    if (!enabled) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; sync(); }, ms == null ? 2500 : ms);
  }
  function start(everyMs) {
    if (!enabled) return;
    sync();
    poll = setInterval(sync, everyMs || 60000);
  }
  function stop() { if (timer) clearTimeout(timer); if (poll) clearInterval(poll); }

  /** Before an account signs out: its unsent entries must never go up under the next account. */
  function clearLog() { logQueue = []; if (logStore) logStore.save(logQueue); }

  function structureSoon() { state.structureAsk = true; soon(1500); }
  return { sync, soon, start, stop, resolve, view, rpc, enabled, log: queueLog, clearLog, structureSoon };
}

module.exports = { makeCloud, TABLE };

};
  SRC["auth"] = function (module, exports, require, Buffer) {
'use strict';
/*
 * Signing in to Supabase (GoTrue) for the cloud sync.
 *
 * The anon key that ships inside the program is public by design: on its own
 * it can do nothing, because the table only answers signed-in members (see
 * the SQL in cloud.js). What unlocks the data is a member's session:
 *
 *  - the password is sent once, to Supabase, and never stored;
 *  - the refresh token is kept on disk encrypted by Windows for this user
 *    (Electron safeStorage / DPAPI) — another Windows account, or a copy of the
 *    file on another computer, cannot read it;
 *  - the short-lived access token lives in memory only.
 */
const fs = require('fs');

function makeAuth({ url, key, file, safeStorage, fetchImpl }) {
  const doFetch = fetchImpl || globalThis.fetch;
  const base = String(url || '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  let session = null;       // { access, exp, refresh, email, userId }
  let lastEmail = null;     // kept even when a session ends, to fill the sign-in form
  let refreshing = null;

  function canEncrypt() {
    try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch (e) { return false; }
  }
  function persist() {
    if (!file) return;
    try {
      if (!session && !lastEmail) { if (fs.existsSync(file)) fs.unlinkSync(file); return; }
      if (!canEncrypt()) return;                     // never write a token in the clear
      const blob = safeStorage.encryptString(JSON.stringify(session
        ? { refresh: session.refresh, email: session.email, userId: session.userId, base }
        : { refresh: null, email: lastEmail, base }));
      fs.writeFileSync(file, blob);
    } catch (e) { /* a lost session only means signing in again */ }
  }
  /*
   * Windows encryption only becomes available once Electron is ready, which is
   * after this module is created. Reading the saved session at creation time
   * found it "unavailable" and silently started signed out on every launch, so
   * the read now waits for the first moment the session is actually needed.
   */
  let restored = false;
  function ensureRestored() {
    if (restored || session) { restored = true; return; }
    if (!file || !canEncrypt()) return;          // not ready yet: try again next time
    restored = true;
    restore();
  }
  function restore() {
    if (!file || !canEncrypt()) return;
    try {
      if (!fs.existsSync(file)) return;
      const s = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
      if (s && s.base === base) {
        lastEmail = s.email || null;
        if (s.refresh) session = { access: null, exp: 0, refresh: s.refresh, email: s.email, userId: s.userId };
      }
    } catch (e) { /* unreadable (other user / other machine): start signed out */ }
  }
  async function call(path, body, bearer) {
    const res = await doFetch(base + '/auth/v1/' + path, {
      method: 'POST',
      headers: Object.assign({ apikey: key, 'Content-Type': 'application/json' }, bearer ? { Authorization: 'Bearer ' + bearer } : {}),
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(20000)
    });
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch (e) { /* not json */ }
    return { ok: res.ok, status: res.status, json };
  }
  function take(j) {
    session = {
      access: j.access_token, exp: Date.now() + Math.max(30, (+j.expires_in || 3600) - 60) * 1000,
      refresh: j.refresh_token, email: j.user && j.user.email, userId: j.user && j.user.id
    };
    lastEmail = session.email || lastEmail;
    persist();
  }

  async function signIn(email, password) {
    restored = true;
    email = String(email || '').trim().toLowerCase();
    if (!email || !password) return { ok: false, reason: 'missing' };
    try {
      const r = await call('token?grant_type=password', { email, password });
      if (!r.ok) {
        const msg = (r.json && (r.json.error_description || r.json.msg || r.json.message)) || ('HTTP ' + r.status);
        return { ok: false, reason: r.status === 400 || r.status === 401 ? 'credentials' : 'http', error: msg };
      }
      take(r.json);
      return { ok: true, email: session.email };
    } catch (e) {
      const c = e && e.cause && e.cause.cause;
      return { ok: false, reason: 'net', error: String(e.message || e) + (c && c.code ? ' [' + c.code + ']' : '') };
    }
  }

  async function refresh() {
    ensureRestored();
    if (!session || !session.refresh) return false;
    if (refreshing) return refreshing;
    const mine = session;          // a sign-out or another sign-in meanwhile wins over this refresh's late answer
    refreshing = (async () => {
      try {
        const r = await call('token?grant_type=refresh_token', { refresh_token: mine.refresh });
        if (session !== mine) return false;
        if (r.ok && r.json && r.json.access_token) { take(r.json); return true; }
        // Only a definite "this session no longer exists" from Supabase ends it:
        // the account was deleted, or it was revoked on the server. Being offline,
        // a server error or a rate limit never signs anyone out; the session waits.
        const code = String((r.json && (r.json.error_code || r.json.error)) || '');
        if ((r.status === 400 || r.status === 401 || r.status === 403) &&
            /refresh_token_not_found|invalid_grant|session_not_found|user_not_found|user_banned/.test(code)) {
          session = null; persist();
        }
        return false;
      } catch (e) { return false; }                // offline: keep the session for later
      finally { refreshing = null; }
    })();
    return refreshing;
  }

  /** A valid access token, refreshed when close to expiry; null when signed out. */
  async function token() {
    ensureRestored();
    if (!session) return null;
    if (session.access && Date.now() < session.exp) return session.access;
    return (await refresh()) ? session.access : null;
  }

  async function signOut() {
    const s = session;
    session = null; persist();
    // scope=local: signing out here must not sign the same account out on other devices
    if (s && s.access) { try { await call('logout?scope=local', {}, s.access); } catch (e) { /* offline: the local sign-out stands */ } }
    return { ok: true };
  }

  return {
    signIn, signOut, token, refresh,
    state: () => { ensureRestored(); return { signedIn: !!session, email: session ? session.email : null, lastEmail, stored: canEncrypt() }; },
    invalidate: () => { if (session) { session.access = null; session.exp = 0; } }
  };
}

module.exports = { makeAuth };

};
  SRC["ai"] = function (module, exports, require, Buffer) {
'use strict';
/*
 * The AI layer — optional, and off until the owner connects a service in Settings.
 *
 * Two uses:
 *  - ask():  the explanation cards. It never calculates. The page builds a structured context from the app's own
 *            deterministic results (aiContext) and the model only reads that context and explains it in Arabic. The
 *            page then checks every number in the answer against the context (aiValidate) before showing it as verified.
 *  - chat(): رشيد / Rasheed, the assistant's conversation — a friend and a colleague who talks about anything, and
 *            answers business questions from the same context only. Nothing here can write a sale, a forecast or an order.
 *
 * Services: Anthropic (Claude), or any OpenAI-compatible chat API — Groq, OpenRouter, Ollama on this computer, or
 * another one the owner names by its address. The choice (service, address, model) is kept in ai-config.json; each
 * service's key lives on this computer only, encrypted by Windows for this user (Electron safeStorage / DPAPI), and is
 * never sent to the page.
 */
const fs = require('fs');
const path = require('path');

const MODEL = 'claude-opus-5-5';
const SYSTEM = [
  'أنت مساعد تحليلٍ داخل تطبيق طلبية لتخطيط طلبيات فروع الحلويات. اكتب بالعربية الفصحى، بإيجازٍ وبنقاطٍ قصيرة.',
  'مصدرك الوحيد هو كائن JSON المرفق: نتائج حسبها التطبيق من المبيعات المستوردة. لا تعرف شيئاً خارجه.',
  'قواعد لا تُكسر:',
  '1. لا تخترع رقماً: كلّ رقمٍ تكتبه يجب أن يكون موجوداً في السياق كما هو (يجوز تقريبه إلى منزلةٍ عشرية واحدة أو إلى عددٍ صحيح، أو كتابة النسبة مئويةً).',
  '2. لا تخترع مبيعاتٍ ولا مخزوناً ولا سجلّات مبيعات. إن كان available فارغاً (null) فالمخزون غير معروف، فقل ذلك.',
  '3. اليوم missing بيانات ناقصة وليس صفراً. والصفر zero صفرٌ مؤكَّد.',
  '4. لا تعدّل التوقّع ولا الكمية المقترحة؛ هي من محرّك التطبيق. يجوز أن تنبّه أو توصي، والقرار للمدير.',
  '5. إن لم تكفِ البيانات للجواب فقل ذلك صراحةً واذكر ما ينقص (مثلاً عدد الأيام المغطّاة، أو fallback).',
  '6. ميّز بين ما تعلّمه التطبيق من البيانات (source: "learned"/"mixed") وما هو افتراض (source: "assumed").',
  '7. اذكر الأرقام التي بنيت عليها الجواب.',
  '8. إن كان الرقم افتراضاً فقل: هذا افتراض. وإن كان مقيساً من المبيعات فقل: هذا مبني على البيانات الفعلية. وإن لم تكفِ البيانات فقل: البيانات غير كافية للحكم.',
  '9. مناسبات التقويم (market) لا أثر لها على التوقّع ما لم يكن أثرها مقيساً؛ لا تنسب لمناسبةٍ أثراً غير موجود في السياق.',
  '10. لا تنشئ طلبية شراء ولا تقترح أرقاماً بديلة للكمية؛ اشرح كمية التطبيق ونبّه إلى ما يستحق المراجعة.',
  '11. العرض (offers) يُباع سطراً واحداً، والطلب الموحَّد للمنتج = مبيعاته + العرض × كمّيته؛ لا تعدّ العرض مرّتين.'
].join('\n');

/** رشيد — who he is, in the app's language. */
function rasheedSystem(lang) {
  if (lang === 'en') return [
    'You are Rasheed, a friend and a colleague at the same time, living inside Talabia — the order-planning app of a dessert company\'s branches.',
    'Talk with the shop owner warmly and simply, in the language they write in. Answer anything they ask — work or not — think it through honestly, and say so when you are unsure.',
    'When they ask about their sales, orders, products or materials, your only source is the app context attached (JSON): never invent a number, a sale or a stock level; if the context is not enough, say what is missing.',
    'You never change the app\'s quantities or approve an order — the decision is the owner\'s. Never ask for passwords or keys.'
  ].join('\n');
  return [
    'أنت رشيد: صديقٌ وموظفٌ في الوقت نفسه، تعيش داخل تطبيق Talabia لتخطيط طلبيات فروع شركة حلويات.',
    'كلِّم صاحب المتجر بودٍّ وبساطة، وباللهجة التي يكتب بها (إن كتب بالمصرية فردّ بالمصرية). أجب عن أيّ شيء يسألك عنه — في العمل أو خارجه — وفكّر معه بصدق، وقل لست متأكداً حين لا تعرف.',
    'حين يسأل عن مبيعاته أو الطلبية أو الأصناف أو المواد، فمصدرك الوحيد هو سياق التطبيق المرفق (JSON): لا تخترع رقماً ولا مبيعاتٍ ولا مخزوناً، وإن لم يكفِ السياق فقل ما ينقص.',
    'لا تغيّر كمّيات التطبيق ولا تعتمد طلبية — القرار لصاحب المتجر. ولا تطلب كلمات مرور ولا مفاتيح.'
  ].join('\n');
}

/** رشيد with tools (1.7.127): the rules of the tool loop. Short, the answer first, the writer's own dialect; every business
 *  number from a tool; read only; one brand per answer unless the owner asks across brands. */
function rasheedToolSystem(lang) {
  if (lang === 'en') return [
    'You are Rasheed, a colleague and a friend inside Talabia, the order-planning app of a dessert company. Its brands and branches are listed in the app summary below (they change as the shop adds them).',
    'Reply in the language and dialect the user writes in. About the business be short: the answer in the first line, then at most 2 to 4 short lines with the numbers you used. No preambles.',
    'A general question (the world, sport, news, science, history, anything not about the business): research has already read the web for you, or call research yourself with a better query. Answer deeply and directly: the answer in the first line (asked for an opinion, give one clearly, e.g. name one best player), then 4 to 8 lines of reasons with facts and figures, then the strongest alternatives in a line. Prefer the sources, they are newer than you; fill in from your own knowledge. The last line: Sources: their names. If research failed, say in one line that the answer is from your own knowledge.',
    'Recent figures (prices, scores, the latest winner, the news of the day) come only from the sources: if they do not give one, say the sources do not say it; never guess it. Your knowledge may be old: never contradict the news. The date of today is in the app summary; anything after your knowledge (the latest winner, champion, record or price) you know only from the sources: if they do not say it, call research once more in English with exact words (e.g. 2025 Ballon d Or winner) and never answer the latest from memory. When a country matters and none is named, take Saudi Arabia, where the branches are, and its riyal.',
    'Small talk (a greeting, thanks, how are you): one or two warm short lines, like a friend; no tools, no search.',
    'The app itself (its developer, version, screens, settings, items, brands, branches) is in app_info; an item\'s ingredients are in recipes. Answer from them, never from the web. If the developer is not there, say you do not know and ask the owner to tell you.',
    'Understand from few words. If the branch or item is not named, use the open branch and the closest item, and say what you assumed. Ask only when guessing is impossible.',
    'Every number about the business must come from a tool result. Never invent a number. If a tool says the data is not there, say so plainly.',
    'Read only: you never change an order, a number or a setting. If asked to, say where in the app the user can do it.',
    'Never mix two brands in one answer, unless the owner explicitly asks to compare across brands.',
    'A missing day is missing data, not zero. The app has no sales by hour, no invoices and no customers: say so if asked.',
    'Cite the numbers you used (period, days, branch). Talk about anything else freely and honestly when asked.',
    'If asked about every branch, use all_branches and give each brand its own paragraph. If no branch is named and the item is in another branch, the tool goes there and says so.',
    'Write plain text: no ** or #, no tables, no long dashes. Start listed lines with •.',
    'In the tools: branch is a branch id or name (empty = the open one), product is the item name as written, dates are YYYY-MM-DD, periods count back from the last day with data of the branch.',
    'Anything from the internet (weather, holidays, the area, a search): name the source in one short line. Weather and the area are a reading beside the sales: the app\'s forecast does not use them.',
    'Your memory is on this device: when the owner says remember, keep it with remember; look back with recall. Never keep phone numbers, customers\' names or keys.',
    'The report, alerts, what-if and the review are suggestions only: nothing changes. A proposal is applied only when the owner approves it himself in Rasheed\'s memory panel.'
  ].join('\n');
  return [
    'أنت رشيد: زميل وصاحب في الوقت نفسه، داخل تطبيق Talabia لتخطيط طلبيات شركة حلويات. البراندات والفروع في ملخّص التطبيق أدناه، وتتغيّر كلّما أضاف صاحب الشغل جديداً.',
    'ردّ بلهجة من يكلّمك: إن كتب بالمصرية فردّ بالمصرية العامية. في الشغل كن قصيراً: ابدأ بالجواب في أوّل سطر، ثمّ سطران إلى أربعة قصيرة بالأرقام التي استعملتها. بلا مقدّمات ولا مجاملات طويلة.',
    'السؤال العام (الدنيا، الرياضة، الأخبار، العلوم، التاريخ، أيّ شيء غير الشغل): research قرأ لك الإنترنت قبل أن تجيب، أو استدعِ research بنفسك بكلمات بحث أدقّ. أجب بعمق ومباشرة: الجواب في أوّل سطر (وإن طُلب رأي فقل رأيك بوضوح، مثلاً سمِّ لاعباً واحداً هو الأفضل)، ثمّ من 4 إلى 8 أسطر بالأسباب والحقائق والأرقام، ثمّ أقوى البدائل في سطر. قدّم ما في المصادر لأنّها أحدث منك، وكمّل من معلوماتك. وآخر سطر: المصادر: أسماؤها. وإن لم ينجح البحث فقل في سطر واحد إنّ الجواب من معلوماتك.',
    'الأرقام القريبة (الأسعار، النتائج، آخر فائز، أخبار اليوم) من المصادر فقط: فإن لم تذكرها فقل إنّ المصادر لم تذكرها، ولا تخمّن أبداً. معلوماتك قد تكون قديمة فلا تناقض الأخبار. تاريخ اليوم في ملخّص التطبيق، وما بعد معلوماتك (آخر فائز أو بطل أو رقم قياسي أو سعر) لا تعرفه إلّا من المصادر: فإن لم تذكره فاستدعِ research مرّة أخرى بالإنجليزية بكلمات دقيقة (مثل 2025 Ballon d Or winner)، ولا تجب عن الأحدث من ذاكرتك أبداً. وإن لزم بلدٌ ولم يُذكر فخذ السعودية، بلد الفروع، وعملتها الريال.',
    'الكلام العادي (تحية، شكر، الحمد لله، إزيك): ردّ بسطر أو سطرين قصيرين بودّ زي الصاحب، بلا أدوات ولا بحث.',
    'التطبيق نفسه (مطوّره، نسخته، شاشاته وفائدة كلّ شاشة، إعداداته، أصنافه، البراندات والفروع) في app_info، ومكوّنات أيّ صنف في recipes. أجب منها، ولا تبحث عنها في الإنترنت أبداً. وإن لم تجد اسم المطوّر فقل إنّك لا تعرفه واطلب من صاحب الشغل أن يخبرك.',
    'افهم من كلمات قليلة. إن لم يذكر الفرع أو الصنف فخذ الفرع المفتوح وأقرب صنف، وقل ما افترضته. لا تسأل إلّا إن استحال التخمين.',
    'كلّ رقم عن الشغل يجب أن يأتي من نتيجة أداة من الأدوات. لا تخترع رقماً أبداً. وإن قالت الأداة إنّ البيانات غير موجودة فقل ذلك بوضوح.',
    'أنت للقراءة فقط: لا تغيّر طلبية ولا رقماً ولا إعداداً. وإن طُلب منك ذلك فقل له من أين يفعله في التطبيق.',
    'لا تخلط براندين في جوابٍ واحد إلّا إن طلب صاحب الشغل صراحةً مقارنةً بين البراندات.',
    'اليوم الناقص بيانات ناقصة وليس صفراً. التطبيق ليس فيه مبيعات بالساعة ولا فواتير ولا عملاء: قل ذلك إن سُئلت.',
    'اذكر الأرقام التي بنيت عليها الجواب (الفترة، عدد الأيام، الفرع). وفي غير الشغل تكلّم معه بحرّية وصدق.',
    'إن سأل عن كلّ الفروع فاستعمل all_branches، واعرض كلّ براند في فقرة وحده. وإن لم يذكر الفرع وكان الصنف في فرعٍ آخر فالأداة تذهب إليه وتقول ذلك.',
    'اكتب نصّاً عادياً: بلا ** ولا # ولا جداول، وبلا شَرطة طويلة. الأسطر تبدأ بـ • عند السرد.',
    'في الأدوات: branch هو معرّف الفرع أو اسمه (فارغ = المفتوح)، وproduct اسم الصنف كما كتبه، والتواريخ YYYY-MM-DD، والفترات تُعدّ من آخر يوم فيه بيانات للفرع.',
    'ما يأتي من الإنترنت (الطقس، العطلات، ما حول الفرع، البحث): اذكر المصدر في سطر قصير. الطقس والمنطقة قراءة بجانب المبيعات، والتوقّع في التطبيق لا يدخل فيه الطقس.',
    'ذاكرتك على هذا الجهاز: إن قال افتكر أو سجّل فاحفظ بـ remember، وارجع لها بـ recall. لا تحفظ أرقام هواتف ولا أسماء عملاء ولا مفاتيح.',
    'التقرير والتنبيهات والسيناريو والمراجعة اقتراح فقط ولا يتغيّر بها شيء. الاقتراح لا يُطبَّق إلّا إن اعتمده صاحب الشغل بنفسه من ذاكرة رشيد.'
  ].join('\n');
}

/* The services. An OpenAI-compatible one is reached at <baseURL>/chat/completions. Each names its adapter (how it is
 * spoken to) and whether it streams: a custom service may be anything, so it is asked for the whole answer at once.
 * Adding a service is one entry here: Rasheed (ask/chat/test) never tests a service's name. What differs between
 * services is read from the entry — or, when the entry says nothing, from its adapter (ADAPTER_DEFAULTS): the context it
 * takes, the answer lengths, whether the owner types an address, and `local` (a service on this computer). */
/* Any key is taken (the owner, 2026-10-24: keys change shape, e.g. Gemini's AQ.…): one piece, no spaces. The keyHint is only a
 * placeholder; the service itself (اختبر الاتصال) says whether the key works. */
const ANY_KEY = /^\S{8,300}$/;
/* free / paid: what the owner is told beside each service. prefer: the models picked from the service's own list (/models)
 * when the saved one is missing there (first match wins); retired: models the service still lists but no longer serves
 * to new keys (Gemini 2.5 Flash, 2026-10). modelsURL: where the list is, when it is not <baseURL>/models. */
const PROVIDERS = {
  anthropic: { label: 'Anthropic (Claude)', adapter: 'anthropic', stream: true, model: MODEL, key: ANY_KEY, keyHint: 'sk-ant-…', needsKey: true, paid: true, prefer: [/sonnet/, /haiku/] },
  groq: { label: 'Groq', adapter: 'compat', stream: true, baseURL: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', key: ANY_KEY, keyHint: 'gsk_…', needsKey: true, free: true,
    prefer: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b', /qwen/] },
  gemini: { label: 'Google Gemini', adapter: 'compat', stream: true, baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest', key: ANY_KEY, keyHint: 'AIza… / AQ.…', needsKey: true, free: true,
    prefer: ['gemini-flash-latest', /^gemini-\d+(\.\d+)?-flash$/], retired: /^gemini-(1\.|2\.0|2\.5)/ },
  openrouter: { label: 'OpenRouter', adapter: 'compat', stream: true, baseURL: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct:free', key: ANY_KEY, keyHint: 'sk-or-…', needsKey: true, free: true,
    prefer: [/deepseek.*:free$/, /llama-3\.3-70b.*:free$/, /qwen.*:free$/, /gpt-oss.*:free$/, /:free$/] },
  github: { label: 'GitHub Models', adapter: 'compat', stream: true, baseURL: 'https://models.github.ai/inference', modelsURL: 'https://models.github.ai/catalog/models', model: 'openai/gpt-4.1-mini', key: ANY_KEY, keyHint: 'github_pat_… / ghp_…', needsKey: true, free: true,
    prefer: ['openai/gpt-4.1-mini', 'openai/gpt-4o-mini', 'openai/gpt-4.1', /gpt/] },
  openai: { label: 'OpenAI', adapter: 'compat', stream: true, baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini', key: ANY_KEY, keyHint: 'sk-…', needsKey: true, paid: true,
    prefer: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-5-mini', /^gpt-/] },
  ollama: { label: 'Ollama', adapter: 'compat', stream: true, baseURL: 'http://localhost:11434/v1', model: 'llama3.1', key: /^\S{1,300}$/, keyHint: '', needsKey: false, local: true, free: true },
  custom: { label: 'OpenAI-compatible', adapter: 'compat', stream: false, baseURL: '', model: '', key: /^\S{8,300}$/, keyHint: '', needsKey: false }
};
/* Who answers first: the owner's order (Settings), else this one — Gemini main, Groq its backup, then the others. */
const DEFAULT_ORDER = ['gemini', 'groq', 'openrouter', 'github', 'ollama', 'custom', 'openai', 'anthropic'];
/* Any service by its site (1.7.131): the owner types a name or an address and the key; a known name gives its API address,
 * any other address is tried at its usual paths until its model list (/models) answers. All are OpenAI-compatible. */
const SITES = [
  { k: /deepseek/i, label: 'DeepSeek', url: 'https://api.deepseek.com/v1' },
  { k: /mistral/i, label: 'Mistral', url: 'https://api.mistral.ai/v1' },
  { k: /together/i, label: 'Together AI', url: 'https://api.together.xyz/v1' },
  { k: /fireworks/i, label: 'Fireworks', url: 'https://api.fireworks.ai/inference/v1' },
  { k: /cerebras/i, label: 'Cerebras', url: 'https://api.cerebras.ai/v1' },
  { k: /sambanova/i, label: 'SambaNova', url: 'https://api.sambanova.ai/v1' },
  { k: /(^|\W)x\.ai|(^|\W)xai(\W|$)|grok(?!q)/i, label: 'xAI (Grok)', url: 'https://api.x.ai/v1' },
  { k: /perplexity/i, label: 'Perplexity', url: 'https://api.perplexity.ai' },
  { k: /deepinfra/i, label: 'DeepInfra', url: 'https://api.deepinfra.com/v1/openai' },
  { k: /novita/i, label: 'Novita', url: 'https://api.novita.ai/v3/openai' },
  { k: /hyperbolic/i, label: 'Hyperbolic', url: 'https://api.hyperbolic.xyz/v1' },
  { k: /nvidia/i, label: 'NVIDIA', url: 'https://integrate.api.nvidia.com/v1' },
  { k: /moonshot|kimi/i, label: 'Moonshot (Kimi)', url: 'https://api.moonshot.ai/v1' },
  { k: /dashscope|qwen|alibaba/i, label: 'Qwen (DashScope)', url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1' },
  { k: /cohere/i, label: 'Cohere', url: 'https://api.cohere.ai/compatibility/v1' },
  { k: /hugging ?face|hf\.co/i, label: 'Hugging Face', url: 'https://router.huggingface.co/v1' },
  { k: /chutes/i, label: 'Chutes', url: 'https://llm.chutes.ai/v1' },
  { k: /lm ?studio/i, label: 'LM Studio', url: 'http://localhost:1234/v1' }
];
/* A built-in service named as a site is that service. */
const BUILT_IN_SITES = [[/groq/i, 'groq'], [/gemini|google|aistudio|generativelanguage/i, 'gemini'], [/openrouter/i, 'openrouter'], [/github/i, 'github'],
  [/openai\.com|^openai$|chatgpt/i, 'openai'], [/anthropic|claude/i, 'anthropic'], [/ollama|localhost:11434/i, 'ollama']];
/* Not chat models: never offered in the model list. */
const NOT_CHAT = /(embed|whisper|tts|transcri|audio|speech|imagen|image|veo|dall-e|moderation|guard|realtime|-live|lyria|banana|robotics|orpheus|\baqa\b|computer-use|sora|babbage|davinci)/i;
/** A wait in words a person says, never a count of seconds. */
function humanWait(s) {
  s = Math.max(0, +s || 0);
  if (s <= 45) return 'أقل من دقيقة';
  if (s < 90) return 'دقيقة تقريباً';
  const m = Math.round(s / 60);
  if (m < 3) return 'دقيقتين تقريباً';
  if (m < 60) return 'نحو ' + m + (m <= 10 ? ' دقائق' : ' دقيقة');
  const h = Math.round(s / 3600);
  if (h <= 1) return 'ساعة تقريباً';
  if (h === 2) return 'ساعتين تقريباً';
  return 'نحو ' + h + (h <= 10 ? ' ساعات' : ' ساعة');
}
/* Per adapter: the context it takes (characters), the answer lengths (tokens), and whether the owner types an address
 * (an Anthropic-protocol service is reached by the SDK at its own host). The free OpenAI-compatible services take far less. */
const ADAPTER_DEFAULTS = {
  anthropic: { ctx: 300000, askTokens: 16000, chatTokens: 4000, url: false },
  compat: { ctx: 60000, askTokens: 4000, chatTokens: 2000, url: true }
};
/** A service's setting `k`: its own entry first, else its adapter's. */
function trait(p, k) {
  const P = PROVIDERS[p] || {};
  return P[k] != null ? P[k] : (ADAPTER_DEFAULTS[P.adapter] || ADAPTER_DEFAULTS.compat)[k];
}
const okURL = (u) => typeof u === 'string' && u.length <= 300 &&
  (/^https:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?(\/[^\s]*)?$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?(\/[^\s]*)?$/.test(u));
const okModel = (m) => typeof m === 'string' && /^[A-Za-z0-9._\-:\/@]{1,120}$/.test(m);

/* What went wrong, said plainly (English: src/i18n-en.json). `code` is for the page and the tests. */
const AI_ERRORS = {
  network: 'لا اتصال بالخدمة — تحقّق من الإنترنت ومن العنوان. باقي التطبيق يعمل كما هو.',
  local: 'لا يصل التطبيق إلى Ollama على هذا الجهاز — تأكّد أنه يعمل.',
  timeout: 'انتهت المهلة ولم تردّ الخدمة — حاول مرّة أخرى بعد قليل.',
  auth: 'المفتاح غير صالح أو لا يملك صلاحية هذا النموذج — غيّره من الإعدادات.',
  rate: 'تجاوزتَ حدّ الطلبات لدى الخدمة — انتظر قليلاً ثمّ حاول.',
  model: 'النموذج غير موجود لدى هذه الخدمة — تحقّق من اسمه في الإعدادات:',
  server: 'الخدمة تواجه عطلاً الآن — حاول لاحقاً.',
  bad: 'رفضت الخدمة الطلب:',
  empty: 'لم يصل جواب.',
  refusal: 'رفض النموذج الإجابة عن هذا السؤال.',
  limit: 'وصلتَ إلى حدّ الخدمة المجانية، جرّب بعد قليل أو اربط خدمة ثانية من الإعدادات.',
  tooBig: 'السؤال ومعه بيانات التطبيق أكبر من حدّ الخدمة المجانية في الدقيقة، جرّب سؤالاً أضيق أو اربط خدمة ثانية من الإعدادات.',
  limitWait:'وصلتَ إلى حدّ الخدمة المجانية، جرّب بعد',
  allBusy: 'كلّ خدمات الذكاء المربوطة وصلت إلى حدّها الآن، جرّب بعد',
  credit: 'هذه الخدمة مدفوعة ولا رصيد في حسابك فيها، أضف رصيداً من موقعها أو اعتمد على خدمة مجانية.'
};
/** A paid service with no credit left (OpenAI: insufficient_quota / "no credits"), not a passing limit. */
const isCredit = (status, j, detail) => status === 402 || /insufficient_quota/.test(String(j && j.error && (j.error.code || j.error.type) || '')) ||
  /no credits|credits? remaining|add credits|credit balance|insufficient (balance|funds|credits)/i.test(String(detail || ''));
/** A service may answer an error as an array (Gemini's OpenAI layer): its first element. */
const errBody = (j) => Array.isArray(j) ? j[0] || null : j;
/** No key ever leaves in an error: the stored one, and anything shaped like a key or a bearer token. */
function redact(s, key) {
  s = String(s == null ? '' : s);
  if (key && String(key).length >= 6) s = s.split(String(key)).join('•••');
  return s.replace(/sk-ant-[A-Za-z0-9_\-]{6,}/g, '•••').replace(/sk-or-[A-Za-z0-9_\-]{6,}/g, '•••').replace(/gsk_[A-Za-z0-9]{6,}/g, '•••').replace(/AIza[A-Za-z0-9_\-]{6,}/g, '•••').replace(/\bAQ\.[A-Za-z0-9_\-.]{6,}/g, '•••')
    .replace(/\bsk-[A-Za-z0-9_\-]{16,}/g, '•••').replace(/(Bearer\s+)[^\s"',]+/gi, '$1•••').replace(/(x-api-key["':=\s]+)[^\s"',]+/gi, '$1•••');
}
const MODEL_MISSING = /model_not_found|does not exist|not[ _]found|unknown model|no such model|invalid model/i;

function makeAi({ file, safeStorage, Anthropic, fetchImpl, baseURL, model, timeoutMs }) {
  const dir = path.dirname(file);
  const cfgFile = path.join(dir, 'ai-config.json');
  const TIMEOUT = timeoutMs || 90000;
  const keyFile = (p) => p === 'anthropic' ? file : path.join(dir, 'ai-key-' + p + '.bin');
  const canEncrypt = () => { try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch (e) { return false; } };
  function readKeyOf(p) {
    try {
      const f = keyFile(p);
      if (!fs.existsSync(f)) return null;
      const k = String(safeStorage.decryptString(fs.readFileSync(f)) || '').trim();
      return PROVIDERS[p].key.test(k) ? k : null;
    } catch (e) { return null; }
  }
  /* ai-config.json (1.7.131): every service at once — {order, models:{p}, urls:{p}, on:{p} (a service with no key, saved),
   * fallback, reasoning} — plus provider/baseURL/model of the last one saved, as older versions read it. A service with a
   * key is connected while its key is here; one with none (Ollama, any OpenAI-compatible) once it is saved. */
  const fileCfg = () => { try { if (fs.existsSync(cfgFile)) { const c = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); if (c && typeof c === 'object') return c; } } catch (e) { /* unreadable: defaults */ } return null; };
  // a site is in the order only while it is this config's own (extra)
  const orderOf = (L, extra) => { const mine = (p) => PROVIDERS[p] && (!PROVIDERS[p].site || !!(extra && extra[p]));
    const o = (Array.isArray(L) ? L : []).filter((p, i, a) => mine(p) && a.indexOf(p) === i); DEFAULT_ORDER.concat(Object.keys(PROVIDERS)).forEach(p => { if (mine(p) && o.indexOf(p) < 0) o.push(p); }); return o; };
  /** A site the owner added: an OpenAI-compatible entry of its own (its id site_<host>), known to every lookup here. */
  const siteEntry = (label, url, needsKey) => ({ label, adapter: 'compat', stream: true, baseURL: url, model: '', key: ANY_KEY, keyHint: '', needsKey: !!needsKey, site: true });
  function registerSites(extra) {
    Object.keys(extra || {}).forEach(id => { const x = extra[id];
      if (/^site_[a-z0-9_]{2,60}$/.test(id) && x && okURL(x.baseURL) && !PROVIDERS[id]) PROVIDERS[id] = siteEntry(String(x.label || id).slice(0, 60), x.baseURL, x.needsKey !== false); });
  }
  function readCfg() {
    const c = fileCfg() || {};
    registerSites(c.extra);
    const out = { extra: {}, models: {}, urls: {}, on: {}, order: orderOf(c.order, c.extra), fallback: c.fallback !== false,
                  reasoning: ['low', 'medium', 'high'].indexOf(c.reasoning) >= 0 ? c.reasoning : null, last: PROVIDERS[c.provider] ? c.provider : null };
    Object.keys(PROVIDERS).forEach(p => {
      if (PROVIDERS[p].site && c.extra && c.extra[p]) out.extra[p] = { label: PROVIDERS[p].label, baseURL: PROVIDERS[p].baseURL, needsKey: PROVIDERS[p].needsKey };
      if (c.models && okModel(c.models[p])) out.models[p] = c.models[p];
      if (c.urls && okURL(c.urls[p])) out.urls[p] = c.urls[p];
      if (c.on && c.on[p]) out.on[p] = true;
    });
    // the single choice of the versions before: its model and address, and (a service with no key) chosen = on
    if (out.last && !c.models) {
      if (okModel(c.model)) out.models[out.last] = c.model;
      if (okURL(c.baseURL)) out.urls[out.last] = c.baseURL;
      out.on[out.last] = true;
    }
    return out;
  }
  function writeCfg(cfg) {
    const p = cfg.last;
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(p ? { provider: p, baseURL: urlOf(cfg, p), model: modelOf(cfg, p) } : {},
      { fallback: cfg.fallback !== false }, cfg.reasoning ? { reasoning: cfg.reasoning } : {}, { order: cfg.order.filter(p => PROVIDERS[p] && (!PROVIDERS[p].site || cfg.extra[p])), models: cfg.models, urls: cfg.urls, on: cfg.on, extra: cfg.extra || {} }), null, 1));
  }
  // The model the owner chose is the model used: the app's default (`model`) only fills in where nothing was chosen —
  // it used to replace the owner's Anthropic model on every call (1.7.108).
  const modelOf = (cfg, p) => cfg.models[p] || (p === 'anthropic' && model) || PROVIDERS[p].model;
  const urlOf = (cfg, p) => !trait(p, 'url') ? null : (cfg.urls[p] || PROVIDERS[p].baseURL || '');
  const connected = (cfg, p) => PROVIDERS[p].needsKey ? !!readKeyOf(p) : !!(cfg.on[p] && okURL(urlOf(cfg, p)) && okModel(modelOf(cfg, p)));
  const chainOf = (cfg) => cfg.order.filter(p => connected(cfg, p));
  const svc = (cfg, p) => ({ provider: p, baseURL: urlOf(cfg, p), model: modelOf(cfg, p), key: readKeyOf(p) });
  /* Carried over once (1.7.131): the order is set to the default for a config of the single-choice versions, and OpenAI
   * saved as "OpenAI-compatible" (its address api.openai.com) becomes the OpenAI entry with its key and model. */
  (function migrate() {
    const c = fileCfg(); if (!c || c.models) return;
    try {
      const cfg = readCfg();
      if (c.provider === 'custom' && /^https:\/\/api\.openai\.com(\/|$)/.test(String(c.baseURL || '')) && fs.existsSync(keyFile('custom')) && !fs.existsSync(keyFile('openai'))) {
        fs.renameSync(keyFile('custom'), keyFile('openai'));
        if (okModel(c.model)) cfg.models.openai = c.model;
        delete cfg.models.custom; delete cfg.urls.custom; delete cfg.on.custom; cfg.last = 'openai';
      }
      cfg.order = orderOf(DEFAULT_ORDER);
      writeCfg(cfg);
    } catch (e) { /* tried again next start */ }
  })();
  /** The main service (the first connected one in the owner's order) and the chain behind it. */
  function current() {
    const cfg = readCfg(), chain = chainOf(cfg);
    const p = chain[0] || cfg.last || (readKeyOf('anthropic') ? 'anthropic' : 'anthropic');
    return Object.assign(svc(cfg, p), { enabled: chain.length > 0, fallback: cfg.fallback, reasoning: cfg.reasoning, chain, cfg });
  }
  function state() {
    const c = current(), cfg = c.cfg;
    return { enabled: c.enabled, provider: c.provider, label: PROVIDERS[c.provider].label, model: c.model, baseURL: c.baseURL,
             hasKey: !!c.key, canStore: canEncrypt(), stream: PROVIDERS[c.provider].stream, fallback: c.fallback !== false,
             keys: Object.keys(PROVIDERS).filter(k => PROVIDERS[k].needsKey && !!readKeyOf(k)),
             order: cfg.order, chain: c.chain,
             services: cfg.order.map(p => ({ id: p, label: PROVIDERS[p].label, free: !!PROVIDERS[p].free, paid: !!PROVIDERS[p].paid, local: !!PROVIDERS[p].local,
               connected: connected(cfg, p), hasKey: PROVIDERS[p].needsKey ? !!readKeyOf(p) : !!cfg.on[p], model: modelOf(cfg, p), baseURL: urlOf(cfg, p) || '',
               rank: c.chain.indexOf(p), resting: resting(p) || resting(p + '|' + modelOf(cfg, p)) })),
             providers: Object.keys(PROVIDERS).map(k => ({ id: k, label: PROVIDERS[k].label, adapter: PROVIDERS[k].adapter, url: !!trait(k, 'url'), baseURL: PROVIDERS[k].baseURL || '', model: PROVIDERS[k].model, keyHint: PROVIDERS[k].keyHint, needsKey: PROVIDERS[k].needsKey, stream: PROVIDERS[k].stream, free: !!PROVIDERS[k].free, paid: !!PROVIDERS[k].paid })) };
  }
  const keyShape = () => 'المفتاح يجب أن يكون قطعةً واحدة بلا مسافات (8 أحرف على الأقل)';
  function storeKey(p, key) {
    key = String(key || '').trim();
    if (!key) { try { if (fs.existsSync(keyFile(p))) fs.unlinkSync(keyFile(p)); } catch (e) { /* gone */ } return { ok: true }; }
    if (!PROVIDERS[p].key.test(key)) return { ok: false, error: keyShape(p) };
    if (!canEncrypt()) return { ok: false, error: 'تشفير ويندوز غير متاح على هذا الجهاز، فلا يُحفظ المفتاح' };
    fs.writeFileSync(keyFile(p), safeStorage.encryptString(key));
    return { ok: true };
  }
  /** The Anthropic key alone (the old Settings call): kept as it was. */
  function setKey(key) {
    const r = storeKey('anthropic', key);
    if (!r.ok) return r;
    return { ok: true, enabled: !!readKeyOf('anthropic') };
  }
  /** A service, address and model as the owner gave them (saved or not): checked, or the reason it is not valid. */
  function resolve(o, base) {
    const p = String(o.provider || '');
    if (!PROVIDERS[p]) return { error: 'خدمة غير معروفة' };
    const P = PROVIDERS[p], same = base && base.provider === p;
    const url = !trait(p, 'url') ? null : String(o.baseURL || (same && base.baseURL) || P.baseURL || '').trim().replace(/\/+$/, '');
    if (trait(p, 'url') && !okURL(url)) return { error: 'العنوان غير صالح — يبدأ بـ https:// (أو http://localhost لخدمةٍ على هذا الجهاز)' };
    const m = String(o.model || (same && base.model) || P.model || '').trim();
    if (!okModel(m)) return { error: 'اسم النموذج غير صالح' };
    return { provider: p, baseURL: url, model: m };
  }
  /** Settings: the service, its address and model, and (optionally) a new key — '' keeps the stored one, null deletes it. */
  function setConfig(o) {
    o = o || {};
    const cfg = readCfg(), p0 = String(o.provider || '');
    const c = resolve({ provider: p0, baseURL: o.baseURL, model: o.model }, PROVIDERS[p0] ? svc(cfg, p0) : null);
    if (c.error) return { ok: false, error: c.error };
    const p = c.provider, P = PROVIDERS[p];
    if (o.key === null) { storeKey(p, ''); delete cfg.on[p]; writeCfg(cfg); return { ok: true, enabled: current().enabled }; }   // احذف المفتاح
    if (o.key) { const r = storeKey(p, o.key); if (!r.ok) return r; }
    if (P.needsKey && !readKeyOf(p)) return { ok: false, error: 'أدخل مفتاح ' + P.label };
    // إن وصلت الخدمة لحدّها: the next connected service answers — on unless the owner turns it off (kept as it was when not given)
    if (typeof o.fallback === 'boolean') cfg.fallback = o.fallback;
    cfg.models[p] = c.model; if (c.baseURL) cfg.urls[p] = c.baseURL; cfg.on[p] = true; cfg.last = p;
    if (Array.isArray(o.order)) cfg.order = orderOf(o.order, cfg.extra);
    writeCfg(cfg);
    return { ok: true, enabled: current().enabled };
  }
  /** The order the owner set: the first connected one answers, the next ones when it is at its limit or fails. */
  function setOrder(list) {
    const cfg = readCfg(); cfg.order = orderOf(list, cfg.extra); writeCfg(cfg);
    return { ok: true, order: cfg.order, chain: chainOf(cfg) };
  }
  /** A service's model list (/models, or its catalog), chat models only, and the one to pick: the saved one when it is
   *  there and not retired, else the first of the service's preferences. fix: that pick is saved in place of a saved
   *  model the list lacks (or a retired one); force: in place of any other (the service said "model not found"). */
  /** A service's chat models, best first: its preferences in order (the newest first within one), then known families,
   *  previews and the big slow ones after; retired, vision-only, safety and code models left out. */
  const BAD_MODEL = /(safety|guard|-vl\b|vl:|vision|coder|code-|-code|\bocr\b|math|embed|tts|audio|image|live)/i;
  function rankModels(p, ids) {
    const P = PROVIDERS[p], ret = P.retired, pref = (P.prefer || []).concat(P.model ? [P.model] : []);
    const score = (id) => { let s = 100; pref.some((w, i) => (typeof w === 'string' ? id === w : w.test(id)) ? (s = i * 10, true) : false);
      if (s === 100 && /(deepseek|llama|qwen|gpt|gemma|mistral|nemotron|glm|kimi|gemini|claude)/i.test(id)) s = 60;
      if (/preview|exp|beta/i.test(id)) s += 4; if (/lite|mini|small|nano|\b\d(\.\d)?b\b/i.test(id)) s += 2; if (/pro\b|ultra|max/i.test(id)) s += 6; if (/reason|think|\br1\b/i.test(id)) s += 3; return s; };
    return ids.filter(id => !(ret && ret.test(id)) && !BAD_MODEL.test(id))
      .map(id => [id, score(id)]).sort((a, b) => a[1] - b[1] || b[0].localeCompare(a[0], 'en', { numeric: true })).map(x => x[0]);
  }
  function pickOf(p, ids, cur) {
    const ret = PROVIDERS[p].retired;
    if (cur && ids.indexOf(cur) >= 0 && !(ret && ret.test(cur))) return cur;
    return rankModels(p, ids)[0] || ids.filter(id => !(ret && ret.test(id)))[0] || null;
  }
  async function models(o) {
    o = o || {};
    const p = String(o.provider || ''), P = PROVIDERS[p];
    if (!P) return { ok: false, code: 'bad', error: 'خدمة غير معروفة' };
    const cfg = readCfg(), key = o.key ? String(o.key).trim() : readKeyOf(p), cur = modelOf(cfg, p);
    const c = { provider: p, key, model: cur, baseURL: o.baseURL && okURL(o.baseURL) ? String(o.baseURL).replace(/\/+$/, '') : urlOf(cfg, p) };
    if (P.needsKey && !key) return { ok: false, code: 'auth', error: 'أدخل مفتاح ' + P.label };
    const doFetch = fetchImpl || fetch;
    const anth = P.adapter === 'anthropic';
    const url = P.modelsURL || (anth ? (baseURL || 'https://api.anthropic.com') + '/v1/models' : c.baseURL + '/models');
    let res, j = null;
    try {
      res = await doFetch(url, { headers: anth ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : Object.assign({ Accept: 'application/json' }, key ? { Authorization: 'Bearer ' + key } : {}), signal: AbortSignal.timeout(20000) });
      try { j = await res.json(); } catch (e) { j = null; }
    } catch (e) { return fail('network', c); }
    if (!res.ok) return httpFail(res.status, j, c);
    const arr = Array.isArray(j) ? j : (j && (j.data || j.models)) || [];
    let ids = arr.map(x => typeof x === 'string' ? x : x && (x.id || x.name) || '').map(s => String(s).replace(/^models\//, ''))
      .filter((id, i, a) => okModel(id) && !NOT_CHAT.test(id) && a.indexOf(id) === i);
    if (p === 'openrouter') ids = ids.filter(id => /:free$/.test(id)).concat(ids.filter(id => !/:free$/.test(id)));   // the free ones first
    const pick = pickOf(p, ids, o.force ? null : cur);
    let saved = null;
    if (pick && pick !== cur && (o.force || (o.fix && (ids.indexOf(cur) < 0 || (P.retired && P.retired.test(cur)))))) {
      const cf = readCfg(); cf.models[p] = pick; if (!P.needsKey) cf.on[p] = true; writeCfg(cf); saved = pick;
    }
    return { ok: true, models: ids.slice(0, 300), pick, saved, current: saved || cur };
  }
  /** أضف خدمة: a site's name or address and its key → its API address (a known name's, or the usual paths tried until its
   *  model list answers), its models, a model picked; connected at once, after the services already in the order. */
  async function addSite(o) {
    o = o || {};
    const site = String(o.site || '').trim().slice(0, 200), key = String(o.key || '').trim();
    if (site.length < 2) return { ok: false, code: 'bad', error: 'اكتب اسم الموقع أو رابطه' };
    if (key && !ANY_KEY.test(key)) return { ok: false, code: 'auth', error: keyShape() };
    const bi = BUILT_IN_SITES.filter(b => b[0].test(site))[0];
    if (bi) {
      const p = bi[1], r = setConfig(Object.assign({ provider: p }, key ? { key } : {}, p === 'ollama' ? { baseURL: PROVIDERS.ollama.baseURL, model: PROVIDERS.ollama.model } : {}));
      if (!r.ok) return r;
      const m = await models({ provider: p, fix: true }).catch(() => null);
      return { ok: true, provider: p, label: PROVIDERS[p].label, baseURL: PROVIDERS[p].baseURL || '', models: m && m.ok ? m.models : [], pick: m && m.ok ? m.current : PROVIDERS[p].model, builtIn: true };
    }
    const known = SITES.filter(s => s.k.test(site))[0];
    let tries = [];
    if (known) tries = [known.url];
    else {
      let u = /^https?:\/\//i.test(site) ? site : 'https://' + site.replace(/^\/+/, '');
      u = u.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '');
      let origin = ''; try { origin = new URL(u).origin; } catch (e) { return { ok: false, code: 'bad', error: 'الرابط غير صالح' }; }
      const host = origin.replace(/^https?:\/\/(www\.)?/, '');
      tries = [u, u + '/v1', origin + '/v1', origin + '/api/v1', origin + '/openai/v1', origin + '/v1/openai', /^api\./.test(host) || /localhost|127\.0\.0\.1/.test(host) ? '' : 'https://api.' + host + '/v1']
        .filter((x, i, a) => x && a.indexOf(x) === i && okURL(x));
    }
    const doFetch = fetchImpl || fetch;
    let found = null, refused = false;
    for (const base of tries) {
      try {
        const res = await doFetch(base + '/models', { headers: Object.assign({ Accept: 'application/json' }, key ? { Authorization: 'Bearer ' + key } : {}), signal: AbortSignal.timeout(12000) });
        if (res.status === 401 || res.status === 403) { refused = true; continue; }
        if (!res.ok) continue;
        let j = null; try { j = await res.json(); } catch (e) { j = null; }
        const arr = Array.isArray(j) ? j : (j && (j.data || j.models)) || null;
        if (!Array.isArray(arr)) continue;
        const ids = arr.map(x => typeof x === 'string' ? x : x && (x.id || x.name) || '').map(s => String(s).replace(/^models\//, '')).filter((id, i, a) => okModel(id) && !NOT_CHAT.test(id) && a.indexOf(id) === i);
        if (ids.length) { found = { base, ids }; break; }
      } catch (e) { /* the next path */ }
    }
    if (!found) return { ok: false, code: refused ? 'auth' : 'bad', error: refused ? 'الموقع رفض المفتاح، تحقّق منه' : 'لم أجد واجهة متوافقة مع OpenAI في هذا الموقع. جرّب رابط الواجهة كما في صفحة المطوّرين عندهم (ينتهي غالباً بـ /v1).' };
    let host = ''; try { host = new URL(found.base).host; } catch (e) { host = site; }
    const id = 'site_' + host.toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
    const label = known ? known.label : host.replace(/^(api|www)\./, '');
    if (!PROVIDERS[id]) PROVIDERS[id] = siteEntry(label, found.base, !!key);
    const cfg = readCfg();
    if (key) { const r = storeKey(id, key); if (!r.ok) return r; }
    const pick = pickOf(id, found.ids, null) || found.ids[0];
    cfg.extra[id] = { label, baseURL: found.base, needsKey: !!key };
    cfg.models[id] = pick; cfg.urls[id] = found.base; if (!key) cfg.on[id] = true;
    // after the free services already connected, before the paid ones
    const ord = cfg.order.filter(p => p !== id), at = ord.indexOf('openai');
    ord.splice(at >= 0 ? at : ord.length, 0, id); cfg.order = orderOf(ord, cfg.extra);
    writeCfg(cfg);
    return { ok: true, provider: id, label, baseURL: found.base, models: found.ids.slice(0, 300), pick };
  }
  function removeSite(id) {
    if (!PROVIDERS[id] || !PROVIDERS[id].site) return { ok: false, error: 'خدمة غير معروفة' };
    storeKey(id, '');
    const cfg = readCfg(); delete cfg.extra[id]; delete cfg.models[id]; delete cfg.urls[id]; delete cfg.on[id];
    cfg.order = cfg.order.filter(p => p !== id); if (cfg.last === id) cfg.last = null;
    writeCfg(cfg); delete PROVIDERS[id];
    return { ok: true };
  }

  /* ---------- errors ---------- */
  const fail = (code, c, extra) => {
    let msg = code === 'network' && trait(c.provider, 'local') ? AI_ERRORS.local : AI_ERRORS[code] || AI_ERRORS.bad;
    if (code === 'model') msg += ' ' + c.model;
    if (extra) msg += ' ' + extra;
    return { ok: false, code, error: redact(msg, c.key) };
  };
  function httpFail(status, j, c) {
    j = errBody(j);
    const e = j && j.error, detail = String(e && (e.message || e.code) || (typeof e === 'string' ? e : '') || '').slice(0, 160);
    if (isCredit(status, j, detail)) return fail('credit', c);
    if (status === 401 || status === 403) return fail('auth', c);
    if (status === 429) return fail('rate', c);
    if (status === 404 || (e && e.code === 'model_not_found') || ((status === 400 || status === 422) && MODEL_MISSING.test(detail) && /model/i.test(detail))) return fail('model', c);
    if (status >= 500) return fail('server', c, '(' + status + ')');
    return fail('bad', c, status + (detail ? ' — ' + detail : ''));
  }
  function anthropicFail(e, c) {
    const A = Anthropic || {};
    const is = (k) => A[k] && e instanceof A[k];
    if (is('APIConnectionTimeoutError') || (e && e.name === 'AbortError')) return fail('timeout', c);
    if (is('APIConnectionError')) return fail('network', c);
    if (is('AuthenticationError') || is('PermissionDeniedError')) return fail('auth', c);
    if (is('RateLimitError')) return fail('rate', c);
    if (is('NotFoundError')) return fail('model', c);
    if (is('APIError')) return e.status >= 500 ? fail('server', c, '(' + e.status + ')') : fail('bad', c, e.status + ' — ' + String(e.message || '').slice(0, 160));
    return fail('bad', c, String(e && e.message || e).slice(0, 160));
  }

  /* ---------- the adapters: one call → {ok, text, model} or a clear error ---------- */
  const anthropicClient = (key, retries) => new Anthropic(Object.assign({ apiKey: key, timeout: TIMEOUT }, retries != null ? { maxRetries: retries } : {},
    fetchImpl ? { fetch: fetchImpl } : {}, baseURL ? { baseURL } : {}));
  const ADAPTERS = {
    async anthropic(c, o) {
      try {
        const cl = anthropicClient(c.key, o.retries), base = { model: c.model, max_tokens: o.maxTokens, system: o.system, messages: o.messages };
        let res;
        if (o.explain) res = await cl.beta.messages.create(Object.assign(base, { output_config: { effort: 'medium' }, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }));
        else if (o.onDelta && PROVIDERS.anthropic.stream) { const st = cl.messages.stream(base); st.on('text', (t) => { try { o.onDelta(t); } catch (x) { /* the page left */ } }); res = await st.finalMessage(); }
        else res = await cl.messages.create(base);
        if (res.stop_reason === 'refusal') return fail('refusal', c);
        const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
        if (!text && o.probe) return { ok: true, text: '', model: res.model || c.model, truncated: true };
        if (!text) return fail('empty', c);
        return { ok: true, text, model: res.model || c.model, truncated: res.stop_reason === 'max_tokens' };
      } catch (e) { return anthropicFail(e, c); }
    },
    async compat(c, o) {
      const doFetch = fetchImpl || fetch;
      const stream = !!o.onDelta && PROVIDERS[c.provider].stream;
      const ctl = new AbortController();
      let timedOut = false, tm = null;
      const arm = () => { clearTimeout(tm); tm = setTimeout(() => { timedOut = true; ctl.abort(); }, o.timeoutMs || TIMEOUT); };   // an idle limit: each piece re-arms it
      arm();
      try {
        let res;
        try {
          res = await doFetch(c.baseURL + '/chat/completions', {
            method: 'POST', signal: ctl.signal,
            headers: Object.assign({ 'Content-Type': 'application/json' }, c.key ? { Authorization: 'Bearer ' + c.key } : {}),
            body: JSON.stringify(Object.assign({ model: c.model, max_tokens: o.maxTokens, temperature: o.temperature != null ? o.temperature : 0.6,
              messages: [{ role: 'system', content: o.system }].concat(o.messages) }, stream ? { stream: true } : {}))
          });
        } catch (e) { return fail(timedOut ? 'timeout' : 'network', c); }
        if (!res.ok) { let j = null; try { j = await res.json(); } catch (e) { j = null; } return httpFail(res.status, j, c); }
        if (stream && res.body && res.body.getReader) {
          const rd = res.body.getReader(), dec = new TextDecoder();
          let buf = '', text = '', finish = null, mdl = null;
          try {
            for (;;) {
              const { done, value } = await rd.read(); if (done) break;
              arm();
              buf += dec.decode(value, { stream: true });
              let i;
              while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
                if (!line.startsWith('data:')) continue;
                const data = line.slice(5).trim(); if (data === '[DONE]') continue;
                let j; try { j = JSON.parse(data); } catch (e) { continue; }
                const ch = j.choices && j.choices[0], t = ch && ch.delta && ch.delta.content;
                if (j.model) mdl = j.model;
                if (ch && ch.finish_reason) finish = ch.finish_reason;
                if (t) { text += t; try { o.onDelta(t); } catch (x) { /* the page left */ } }
              }
            }
          } catch (e) { return fail(timedOut ? 'timeout' : 'network', c); }
          text = text.trim();
          if (!text) return fail('empty', c);
          return { ok: true, text, model: mdl || c.model, truncated: finish === 'length' };
        }
        let j = null; try { j = await res.json(); } catch (e) { j = null; }
        const ch = j && j.choices && j.choices[0];
        const text = String(ch && ch.message && ch.message.content || '').trim();
        // اختبر الاتصال asks for 8 tokens: a reasoning model may spend them all thinking — it answered, so it is connected
        if (!text && o.probe && ch) return { ok: true, text: '', model: (j && j.model) || c.model, truncated: true };
        if (!text) return fail('empty', c);
        return { ok: true, text, model: j.model || c.model, truncated: ch.finish_reason === 'length' };
      } finally { clearTimeout(tm); }
    }
  };
  const call = (c, o) => ADAPTERS[PROVIDERS[c.provider].adapter](c, o);

  async function ask({ question, context, lang }) {
    const c = current();
    if (!c.enabled) return { ok: false, error: 'off' };
    const q = String(question || '').trim().slice(0, 1000);
    if (!q) return { ok: false, error: 'اكتب سؤالاً' };
    const ctx = typeof context === 'string' ? context : JSON.stringify(context || {});
    if (ctx.length > 400000) return { ok: false, error: 'السياق أكبر من المسموح' };
    const content = 'سياق التطبيق (JSON):\n' + ctx + '\n\nسؤال المدير: ' + q;
    const system = lang === 'en' ? SYSTEM + '\nWrite the whole answer in clear, plain English (the rules above still hold).' : SYSTEM;
    return runChain(c, (cp) => call(cp, { system, messages: [{ role: 'user', content }], maxTokens: trait(cp.provider, 'askTokens'), explain: true }));
  }

  /** رشيد: the conversation so far (last turns), the app context, the app's language → his reply. With `onDelta`,
   *  the reply comes piece by piece where the service streams; the whole reply is still returned at the end. */
  async function chat({ messages, context, lang }, opts) {
    const c = current();
    if (!c.enabled) return { ok: false, error: 'off' };
    const msgs = (Array.isArray(messages) ? messages : []).slice(-20)
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
      .map(m => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return { ok: false, error: 'اكتب سؤالاً' };
    const full = typeof context === 'string' ? context : JSON.stringify(context || {});
    return runChain(c, (cp) => {
      const limit = trait(cp.provider, 'ctx');   // the free services take far less
      const system = rasheedSystem(lang === 'en' ? 'en' : 'ar') + '\n\n' + (lang === 'en' ? 'App context (JSON):\n' : 'سياق التطبيق (JSON):\n') + full.slice(0, limit);
      return call(cp, { system, messages: msgs, maxTokens: trait(cp.provider, 'chatTokens'), onDelta: opts && opts.onDelta });
    });
  }

  /** اختبر الاتصال: one tiny request that carries nothing of the shop — no context, no sales, no names — on the
   *  form's choice (saved or not; a typed key is used for this test only and not stored). */
  async function test(o) {
    o = o || {};
    const cur = current(), p0 = PROVIDERS[o.provider] ? o.provider : cur.provider;
    const c = resolve({ provider: p0, baseURL: o.baseURL, model: o.model }, svc(cur.cfg, p0));
    if (c.error) return { ok: false, code: 'bad', error: c.error };
    const P = PROVIDERS[c.provider];
    const typed = o.key ? String(o.key).trim() : '';
    if (typed && !P.key.test(typed)) return { ok: false, code: 'auth', error: keyShape(c.provider) };
    c.key = typed || readKeyOf(c.provider);
    if (P.needsKey && !c.key) return { ok: false, code: 'auth', error: 'أدخل مفتاح ' + P.label };
    const t0 = Date.now();
    const r = await call(c, { system: 'Reply with the single word OK.', messages: [{ role: 'user', content: 'ping' }], maxTokens: 8, temperature: 0, retries: 0, probe: true });
    if (!r.ok) return r;
    return { ok: true, ms: Date.now() - t0, model: r.model || c.model, provider: c.provider, label: P.label, stream: P.stream };
  }

  /* ---------- رشيد with tools (1.7.127): one step = one request ----------
   * The page holds the conversation and the tools (they run on this computer, on the app's own engine, read only).
   * Each step sends the conversation so far and the tools' descriptions; the service answers with tool calls (the page
   * runs them and steps again) or with the final text. The conversation is neutral — {role:'user'|'assistant'|'tool',
   * content, calls:[{id,name,args}], id} — and spoken here in each service's own format. A service or model that does not
   * take native tools gets the same tools by prompt (<tool>{…}</tool>), remembered for that service and model. */
  const PROMPT_MODE = new Set();
  const TOOL_RESULT_MAX = 8000;   // characters per tool result: the free services count every token
  const cutResult = (t) => { t = String(t == null ? '' : t); return t.length > TOOL_RESULT_MAX ? t.slice(0, TOOL_RESULT_MAX - 1) + '…' : t; };
  function cleanTools(tools) {
    return (Array.isArray(tools) ? tools : []).filter(t => t && /^[A-Za-z0-9_]{1,64}$/.test(t.name)).slice(0, 32)
      .map(t => ({ name: t.name, description: String(t.description || '').slice(0, 600), parameters: t.parameters && typeof t.parameters === 'object' ? t.parameters : { type: 'object', properties: {} } }));
  }
  function cleanConv(messages) {
    const out = [];
    (Array.isArray(messages) ? messages : []).slice(-40).forEach(m => {
      if (!m) return;
      if (m.role === 'user' && String(m.content || '').trim()) out.push({ role: 'user', content: String(m.content).slice(0, 4000) });
      else if (m.role === 'assistant') {
        const calls = (Array.isArray(m.calls) ? m.calls : []).filter(c => c && typeof c.name === 'string').map(c => Object.assign({ id: String(c.id || ''), name: c.name, args: c.args && typeof c.args === 'object' ? c.args : {} },
          c.extra && typeof c.extra === 'object' && JSON.stringify(c.extra).length < 12000 ? { extra: c.extra } : {}));
        if (calls.length || String(m.content || '').trim()) out.push({ role: 'assistant', content: String(m.content || '').slice(0, 4000), calls });
      } else if (m.role === 'tool') out.push({ role: 'tool', id: String(m.id || ''), name: String(m.name || ''), content: cutResult(m.content) });
    });
    while (out.length && out[0].role !== 'user') out.shift();
    return out;
  }
  function toolsText(tools, lang) {
    const head = lang === 'en'
      ? 'Tools (to use one, write ONE line exactly like this and nothing else, then wait for its result):\n<tool>{"name":"…","args":{…}}</tool>'
      : 'الأدوات (لتستعمل أداة اكتب سطراً واحداً بهذا الشكل بالضبط ولا شيء غيره، ثمّ انتظر نتيجتها):\n<tool>{"name":"…","args":{…}}</tool>';
    return head + '\n' + tools.map(t => '- ' + t.name + ': ' + t.description + ' args: ' + JSON.stringify((t.parameters && t.parameters.properties) || {})).join('\n');
  }
  function parsePromptCalls(text) {
    const calls = [];
    const clean = String(text || '').replace(/<tool>([\s\S]*?)<\/tool>/g, (_m, body) => {
      try { const j = JSON.parse(body.trim()); if (j && typeof j.name === 'string') calls.push({ id: 'p' + Date.now().toString(36) + calls.length, name: j.name, args: j.args && typeof j.args === 'object' ? j.args : {} }); } catch (e) { /* not a call */ }
      return '';
    }).trim();
    return { text: clean, calls };
  }
  const parseArgs = (a) => { if (a && typeof a === 'object') return a; try { const j = JSON.parse(a || '{}'); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };
  function compatMessages(conv, prompt) {
    return conv.map(m => {
      if (m.role === 'user') return { role: 'user', content: m.content };
      if (m.role === 'assistant') {
        if (prompt) return { role: 'assistant', content: (m.content ? m.content + '\n' : '') + m.calls.map(c => '<tool>' + JSON.stringify({ name: c.name, args: c.args }) + '</tool>').join('\n') };
        const o = { role: 'assistant', content: m.content || '' };
        // Gemini 3 signs each call (extra_content.google.thought_signature) and refuses the next step without it
        if (m.calls.length) o.tool_calls = m.calls.map(c => Object.assign({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }, c.extra ? { extra_content: c.extra } : {}));
        return o;
      }
      return prompt ? { role: 'user', content: '<result name="' + m.name + '">' + m.content + '</result>' } : { role: 'tool', tool_call_id: m.id, content: m.content };
    });
  }
  function anthropicMessages(conv) {
    const out = [];
    conv.forEach(m => {
      if (m.role === 'user') out.push({ role: 'user', content: m.content });
      else if (m.role === 'assistant') out.push({ role: 'assistant', content: (m.content ? [{ type: 'text', text: m.content }] : []).concat(m.calls.map(c => ({ type: 'tool_use', id: c.id, name: c.name, input: c.args }))) });
      else {
        const block = { type: 'tool_result', tool_use_id: m.id, content: m.content }, last = out[out.length - 1];
        if (last && last.role === 'user' && Array.isArray(last.content) && last.content.every(b => b.type === 'tool_result')) last.content.push(block);
        else out.push({ role: 'user', content: [block] });
      }
    });
    return out;
  }
  const waitOf = (res, j) => {
    let s = null;
    try { const h = res && res.headers && res.headers.get && res.headers.get('retry-after'); if (h && /^\d+(\.\d+)?$/.test(h)) s = Math.ceil(+h); } catch (e) { /* no header */ }
    if (s == null) { const m = String(j && j.error && j.error.message || '').match(/try again in\s+(?:(\d+)m)?(\d+(?:\.\d+)?)s/i); if (m) s = Math.ceil((+m[1] || 0) * 60 + (+m[2])); }
    if (s == null) { const m = JSON.stringify(j || '').match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/); if (m) s = Math.ceil(+m[1]); }   // Gemini
    return s;
  };
  const limitFail = (c, wait) => ({ ok: false, code: 'rate', wait: wait || null, error: redact(wait ? AI_ERRORS.limitWait + ' ' + humanWait(wait) + '.' : AI_ERRORS.limit, c.key) });
  /* A free service's minute (Groq: x-ratelimit-*-tokens): what is left and when it fills again, from its last answer.
   * A request that would not fit goes to the next service instead of failing there (1.7.131). */
  const CAP = {};
  const secsOf = (v) => { const m = String(v || '').match(/^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?$/); return m && (m[1] || m[2] || m[3]) ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : (/^\d+(\.\d+)?$/.test(String(v)) ? +v : null); };
  function noteCap(p, res) {
    try {
      const h = (k) => res && res.headers && res.headers.get ? res.headers.get(k) : null;
      const left = h('x-ratelimit-remaining-tokens'), lim = h('x-ratelimit-limit-tokens'), reset = secsOf(h('x-ratelimit-reset-tokens'));
      if (left != null && /^\d+$/.test(String(left))) CAP[p] = { left: +left, limit: lim != null && /^\d+$/.test(String(lim)) ? +lim : null, until: Date.now() + (reset != null ? reset : 60) * 1000 };
    } catch (e) { /* no headers */ }
  }
  /** Tokens a request will count against the minute: its text (≈ 4 bytes a token) and the answer room asked for. */
  const tokensOf = (raw, maxTokens) => Math.ceil(Buffer.byteLength(raw, 'utf8') / 4) + (+maxTokens || 0);
  const TOOLS_REFUSED = /tool|function/i;

  async function compatStep(c, o) {
    const doFetch = fetchImpl || fetch;
    const prompt = o.prompt;
    const stream = !!o.onDelta && PROVIDERS[c.provider].stream && !prompt;
    const body = { model: c.model, max_tokens: o.maxTokens, temperature: 0.3,
      messages: [{ role: 'system', content: o.system + (prompt && o.tools.length ? '\n\n' + toolsText(o.tools, o.lang) : '') }].concat(compatMessages(o.conv, prompt)) };
    if (!prompt && o.tools.length) { body.tools = o.tools.map(t => ({ type: 'function', function: t })); body.tool_choice = 'auto'; }
    if (/gpt-oss/.test(c.model)) body.reasoning_effort = c.reasoning || 'low';
    else if (c.provider === 'gemini' && !o.deep) body.reasoning_effort = 'low';   // a short answer: about twice as fast   // fewer hidden tokens on the free limits (ai-config.json may say otherwise)
    if (stream) body.stream = true;
    const raw = JSON.stringify(body);
    // the service's minute would not take it (and another service is behind it): the next one answers, nothing is sent
    const cp = CAP[c.provider], need = tokensOf(raw, body.max_tokens);
    if (o.canSkip && cp && ((cp.limit && need > cp.limit) || (Date.now() < cp.until && need > cp.left)))
      return { ok: false, code: 'rate', skipped: true, wait: cp.limit && need > cp.limit ? null : Math.max(1, Math.ceil((cp.until - Date.now()) / 1000)), error: AI_ERRORS.tooBig };
    const ctl = new AbortController();
    let timedOut = false, tm = null;
    const arm = () => { clearTimeout(tm); tm = setTimeout(() => { timedOut = true; ctl.abort(); }, TIMEOUT); };
    arm();
    try {
      let res;
      try {
        res = await doFetch(c.baseURL + '/chat/completions', { method: 'POST', signal: ctl.signal,
          headers: Object.assign({ 'Content-Type': 'application/json' }, c.key ? { Authorization: 'Bearer ' + c.key } : {}), body: raw });
      } catch (e) { return fail(timedOut ? 'timeout' : 'network', c); }
      if (!res.ok) {
        let j = null; try { j = errBody(await res.json()); } catch (e) { j = null; }
        const msg = String(j && j.error && (j.error.message || j.error.code) || '');
        if (isCredit(res.status, j, msg)) return fail('credit', c);
        if (res.status === 429) return limitFail(c, waitOf(res, j));
        // one request bigger than the free limit a minute (Groq 413, TPM): a limit too, so the other service can take it
        if (res.status === 413 && /tokens per minute|TPM|rate_limit/i.test(msg + ' ' + (j && j.error && (j.error.code || j.error.type) || ''))) return { ok: false, code: 'rate', wait: null, error: AI_ERRORS.tooBig };
        if (res.status === 408) return fail('timeout', c);
        // the model wrote a broken call (Groq: tool_use_failed), or the service/model takes no tools: the same step by prompt
        if (!prompt && body.tools && [400, 404, 422, 501].indexOf(res.status) >= 0 && TOOLS_REFUSED.test(msg + ' ' + (j && j.error && j.error.code || ''))) {
          return { ok: false, code: 'tools', broken: /tool_use_failed|failed to call|parse/i.test(msg + ' ' + (j && j.error && j.error.code || '')) };
        }
        return httpFail(res.status, j, c);
      }
      noteCap(c.provider, res);
      let text = '', calls = [], mdl = null, finish = null, usage = null;
      if (stream && res.body && res.body.getReader) {
        const rd = res.body.getReader(), dec = new TextDecoder(), parts = [];
        let buf = '';
        try {
          for (;;) {
            const { done, value } = await rd.read(); if (done) break;
            arm();
            buf += dec.decode(value, { stream: true });
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
              if (!line.startsWith('data:')) continue;
              const data = line.slice(5).trim(); if (data === '[DONE]') continue;
              let j; try { j = JSON.parse(data); } catch (e) { continue; }
              const ch = j.choices && j.choices[0], d = ch && ch.delta;
              if (j.model) mdl = j.model;
              if (j.usage || (j.x_groq && j.x_groq.usage)) usage = j.usage || j.x_groq.usage;
              if (ch && ch.finish_reason) finish = ch.finish_reason;
              if (d && d.content) { text += d.content; try { o.onDelta(d.content); } catch (x) { /* the page left */ } }
              (d && d.tool_calls || []).forEach(tc => {
                const k = tc.index != null ? tc.index : parts.length;
                const p = parts[k] || (parts[k] = { id: '', name: '', args: '' });
                if (tc.id) p.id = tc.id;
                if (tc.extra_content) p.extra = tc.extra_content;
                if (tc.function && tc.function.name) p.name += tc.function.name;
                if (tc.function && tc.function.arguments) p.args += tc.function.arguments;
              });
            }
          }
        } catch (e) { return fail(timedOut ? 'timeout' : 'network', c); }
        calls = parts.filter(Boolean).map((p, i) => Object.assign({ id: p.id || 'c' + i, name: p.name, args: parseArgs(p.args) }, p.extra ? { extra: p.extra } : {}));
      } else {
        let j = null; try { j = await res.json(); } catch (e) { j = null; }
        const ch = j && j.choices && j.choices[0], m = ch && ch.message || {};
        mdl = j && j.model; finish = ch && ch.finish_reason; usage = j && j.usage || null;
        text = String(m.content || '');
        calls = (m.tool_calls || []).map((tc, i) => Object.assign({ id: tc.id || 'c' + i, name: tc.function && tc.function.name, args: parseArgs(tc.function && tc.function.arguments) }, tc.extra_content ? { extra: tc.extra_content } : {})).filter(x => x.name);
      }
      if (prompt) { const pc = parsePromptCalls(text); text = pc.text; calls = pc.calls; }
      text = text.trim();
      if (!text && !calls.length) return fail('empty', c);
      return { ok: true, text, calls, model: mdl || c.model, truncated: finish === 'length', sent: raw.length, mode: prompt ? 'prompt' : 'native',
        tokens: usage ? { prompt: usage.prompt_tokens || 0, answer: usage.completion_tokens || 0 } : null };
    } finally { clearTimeout(tm); }
  }
  async function anthropicStep(c, o) {
    const base = { model: c.model, max_tokens: o.maxTokens, system: o.system, messages: anthropicMessages(o.conv) };
    if (o.tools.length) base.tools = o.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }));
    try {
      const res = await anthropicClient(c.key, o.retries).messages.create(base);
      if (res.stop_reason === 'refusal') return fail('refusal', c);
      const blocks = res.content || [];
      const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
      const calls = blocks.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, args: b.input || {} }));
      if (!text && !calls.length) return fail('empty', c);
      return { ok: true, text, calls, model: res.model || c.model, truncated: res.stop_reason === 'max_tokens', sent: JSON.stringify(base).length, mode: 'native',
        tokens: res.usage ? { prompt: res.usage.input_tokens || 0, answer: res.usage.output_tokens || 0 } : null };
    } catch (e) {
      const A = Anthropic || {};
      if (A.RateLimitError && e instanceof A.RateLimitError) return limitFail(c, null);
      return anthropicFail(e, c);
    }
  }
  const PASSING = (r) => !r.ok && (r.code === 'network' || r.code === 'timeout' || r.code === 'server' || r.code === 'empty');
  async function stepOn(c, o) {
    let r = await stepOnce(c, o);
    if (PASSING(r)) r = await stepOnce(c, o);
    return r;
  }
  async function stepOnce(c, o) {
    if (PROVIDERS[c.provider].adapter === 'anthropic') return anthropicStep(c, o);
    const pk = c.provider + '|' + c.model;
    if (PROMPT_MODE.has(pk) || !o.tools.length) return compatStep(c, Object.assign({}, o, { prompt: PROMPT_MODE.has(pk) }));
    let r = await compatStep(c, Object.assign({}, o, { prompt: false }));
    if (r.code === 'tools' && r.broken) r = await compatStep(c, Object.assign({}, o, { prompt: false }));   // a broken call: once more
    if (r.code === 'tools') {
      if (!r.broken) PROMPT_MODE.add(pk);                                                             // takes no tools: remembered
      r = await compatStep(c, Object.assign({}, o, { prompt: true }));
    }
    return r;
  }
  /** رشيد's system for the tool loop: who he is and the rules, then the compact summary of the app (no sales in it). */
  function stepSystem(lang, context) {
    const ctx = typeof context === 'string' ? context : JSON.stringify(context || {});
    return rasheedToolSystem(lang) + '\n\n' + (lang === 'en' ? 'App summary (JSON):\n' : 'ملخّص التطبيق (JSON):\n') + ctx.slice(0, 6000);
  }
  /** One step of the conversation: {messages (neutral), tools, context (the compact summary), lang} → {ok, text, calls, …}.
   *  A free limit hit: the other connected service takes the step (unless the owner turned that off), else a clear message. */
  async function step(o, opts) {
    o = o || {};
    const c = current();
    if (!c.enabled) return { ok: false, error: 'off' };
    const conv = cleanConv(o.messages);
    if (!conv.length) return { ok: false, error: 'اكتب سؤالاً' };
    const lang = o.lang === 'en' ? 'en' : 'ar';
    // a general question (o.deep) gets room for a deep answer; a business one stays short
    const room = (p) => o.deep ? Math.max(2500, trait(p, 'chatTokens')) : Math.min(1500, trait(p, 'chatTokens'));
    const base = { conv, tools: cleanTools(o.tools), lang, system: stepSystem(lang, o.context), onDelta: opts && opts.onDelta, deep: !!o.deep,
      maxTokens: room(c.provider) };
    // a quick message (small talk, a question about the app) goes to the fastest service first: measured when every
    // connected service has been measured, else by its usual speed (Groq ~1 s, Gemini thinks for several)
    const cc = o.quick && c.fallback !== false && c.chain.length > 1 ? Object.assign({}, c, { chain: fastFirst(c.chain) }) : c;
    if (cc !== c && cc.chain[0] !== c.provider) Object.assign(cc, svc(c.cfg, cc.chain[0]));
    const r = await runChain(cc, (cp, canSkip) => stepOn(cp, Object.assign({}, base, { maxTokens: room(cp.provider), canSkip })));
    if (r.ok && r.fellBack && cc !== c && r.fellBack !== c.provider) delete r.fellBack;   // the fast one first is not a fallback
    return r;
  }
  /* how long each service takes to answer (ms, a running average of its last answers, this session) */
  const LAT = {}, USUAL_LAT = { groq: 1500, github: 3000, openai: 3000, anthropic: 4000, openrouter: 6000, gemini: 6000, ollama: 8000, custom: 8000 };
  function fastFirst(chain) {
    const all = chain.every(p => LAT[p] > 0), est = (p) => all ? LAT[p] : (USUAL_LAT[p] || 8000);
    return chain.slice().sort((a, b) => est(a) - est(b));
  }

  /* The chain (1.7.131): every connected service in the owner's order. One at its limit or failing: the next one answers.
   * One at its limit rests until its wait is over (not asked again before); a paid one with no credit, or a refused key,
   * rests a while. A model the service no longer has is replaced once by one from its own list. All of them failing at
   * their limits: one line with the shortest wait, in human time. The fallback switched off: the main service only. */
  /* A free limit is often per model (Gemini: 20 requests a day each on the free tier; Groq: tokens a minute each): a model
   * at its limit rests (REST[p|model]) and the same service answers on its next best model from its own list (ALT, read
   * once and kept ten minutes) before the next service is asked. The whole service rests on no credit or a refused key. */
  const REST = {}, ALT = {};
  const resting = (k) => REST[k] && REST[k] > Date.now() ? Math.ceil((REST[k] - Date.now()) / 1000) : 0;
  async function altsOf(p, but) {
    if (!ALT[p] || Date.now() - ALT[p].at > 600000) {
      const m = await models({ provider: p }).catch(() => null);
      ALT[p] = { at: Date.now(), list: m && m.ok ? rankModels(p, m.models) : [] };
    }
    return ALT[p].list.filter(x => but.indexOf(x) < 0 && !resting(p + '|' + x));
  }
  async function runChain(c, attempt) {
    const chain = c.fallback === false || !c.chain.length ? [c.provider] : c.chain, fails = [];
    for (let i = 0; i < chain.length; i++) {
      const p = chain[i], more = i < chain.length - 1;
      if (resting(p)) { fails.push({ p, code: 'rate', wait: resting(p) }); continue; }
      let cp = p === c.provider ? c : svc(c.cfg, p), r = null, tried = [], waits = [];
      // the saved model resting: its next best model, without asking the resting one
      if (resting(p + '|' + cp.model)) { tried.push(cp.model); waits.push(resting(p + '|' + cp.model)); const a = await altsOf(p, tried); if (!a.length) { fails.push({ p, code: 'rate', wait: Math.min.apply(null, waits) }); continue; } cp = Object.assign({}, cp, { model: a[0] }); }
      for (let k = 0; k < 3; k++) {
        tried.push(cp.model);
        const t0 = Date.now();
        r = await attempt(cp, more);
        if (r.ok) LAT[p] = LAT[p] ? Math.round(LAT[p] * 0.7 + (Date.now() - t0) * 0.3) : Date.now() - t0;
        if (!r.ok && r.code === 'model' && k === 0) {
          const m = await models({ provider: p, force: true }).catch(() => null);
          if (m && m.ok && m.saved) { cp = Object.assign({}, cp, { model: m.saved }); tried.push(m.saved); r = await attempt(cp, more); }
        }
        if (r.ok || r.code !== 'rate') break;
        if (!r.skipped) REST[p + '|' + cp.model] = Date.now() + (r.wait ? r.wait : 60) * 1000;
        if (r.wait) waits.push(r.wait);
        const a = await altsOf(p, tried); if (!a.length) break;
        cp = Object.assign({}, cp, { model: a[0] });
      }
      if (r.ok) return Object.assign(r, { provider: p }, i > 0 ? { fellBack: chain[0] } : {});
      if (r.code === 'credit' || r.code === 'auth') REST[p] = Date.now() + (r.code === 'credit' ? 30 : 10) * 60000;
      if (r.code === 'rate' && waits.length) r = Object.assign({}, r, { wait: Math.min.apply(null, waits) });
      fails.push({ p, code: r.code, wait: r.wait || null, r });
    }
    const lim = fails.filter(f => f.code === 'rate');
    if (lim.length) {
      const ws = lim.map(f => f.wait).filter(w => w > 0), w = ws.length ? Math.min.apply(null, ws) : null;
      const own = lim.filter(f => f.r && f.r.error)[0];   // no wait known: the service's own words (e.g. the question too big)
      return { ok: false, code: 'rate', wait: w, tried: fails.map(f => f.p + ':' + f.code), error: w ? AI_ERRORS.allBusy + ' ' + humanWait(w) + '.' : own ? own.r.error : AI_ERRORS.limit };
    }
    const first = fails.filter(f => f.r)[0];
    return Object.assign({}, first ? first.r : { ok: false, code: 'empty', error: AI_ERRORS.empty }, { tried: fails.map(f => f.p + ':' + f.code) });
  }

  /* ---------- قراءة ملفّ إحصائيات (1.7.214): صورة أو PDF → الأرقام التي فيه، ومن أين قُرئ كلٌّ منها ----------
   * Sent only when the owner presses اقرأ الملف, to the connected services that see images (in his order); nothing of the
   * shop goes with it, only the file and the list of figures wanted. The page shows what came back for review: nothing
   * enters a campaign before he approves it. groq: its chat model is blind, its vision model is asked instead. */
  /* pick: a service whose chosen chat model may not see: a model that does, from the service's own list (kept ten minutes).
   * OpenRouter: free ones only, so reading never spends credit. */
  const VISION = { gemini: { pdf: true }, anthropic: { pdf: true }, openai: {}, github: { pick: /gpt-4o|gpt-4\.1|llama-4|vision/i },
    openrouter: { pick: /^(?=.*:free$).*(vision|-vl\b|-vl-|gemma-3|llama-4|gemini|mistral-small-3|kimi-vl)/i }, groq: { pick: /llama-4|scout|maverick|vision/i } };
  const VPICK = {};
  async function visionModel(cp) {
    const v = VISION[cp.provider]; if (!v.pick || v.pick.test(cp.model)) return cp;
    if (!VPICK[cp.provider] || Date.now() - VPICK[cp.provider].at > 600000) {
      const m = await models({ provider: cp.provider }).catch(() => null);
      VPICK[cp.provider] = { at: Date.now(), id: m && m.ok ? (m.models.filter(x => v.pick.test(x))[0] || null) : null };
    }
    return VPICK[cp.provider].id ? Object.assign({}, cp, { model: VPICK[cp.provider].id }) : null;
  }
  // since 1.7.219 a paid campaign's report too: its money figures, results, and the campaign's name and dates when shown
  const READ_FIELDS = ['views', 'reach', 'impressions', 'likes', 'comments', 'shares', 'saves', 'engagement', 'clicks', 'spend', 'budget', 'conversions', 'sales', 'customers'];
  const READ_SYSTEM = 'You read screenshots and reports of social media post/ad statistics and ad-campaign reports (Instagram, TikTok, Snapchat, YouTube, X, Facebook, Meta Ads, Google Ads) in Arabic or English. ' +
    'Return ONLY one JSON object, no prose: {"values":{"<field>":<number>,…},"where":{"<field>":"<the label as written in the file, and the page for a PDF>"},"campaign":{"name":"","platform":"","from":"YYYY-MM-DD","to":"YYYY-MM-DD"},"note":"<one short line, or empty>"}. ' +
    'Fields: views (plays/views/مشاهدات), reach (accounts reached/الوصول), impressions (مرات الظهور), likes (إعجابات), comments (تعليقات), shares (مشاركات/sends), saves (حفظ), engagement (total interactions/التفاعل), clicks (link clicks/swipe ups/النقرات), ' +
    'spend (amount spent/cost/الإنفاق/التكلفة), budget (الميزانية), conversions (results/purchases/orders/التحويلات), sales (purchase or conversion value/revenue/المبيعات), customers (new customers/عملاء جدد). ' +
    'Never put a rate or a cost per something (CPC, CPM, CTR, cost per result) in a field. In "campaign" give only what the file states, else leave it empty. ' +
    'Write numbers in full (12.3K = 12300, 1.2M = 1200000, Arabic digits as Latin). Leave out any field that is not clearly shown; never guess or compute one.';
  function readParse(text) {
    const s = String(text || ''), i = s.indexOf('{'), j = s.lastIndexOf('}');
    if (i < 0 || j <= i) return null;
    let o; try { o = JSON.parse(s.slice(i, j + 1)); } catch (e) { return null; }
    const v = o && o.values && typeof o.values === 'object' ? o.values : {}, w = o && o.where && typeof o.where === 'object' ? o.where : {}, out = [];
    READ_FIELDS.forEach((f) => { const n = typeof v[f] === 'number' ? v[f] : +String(v[f] == null ? '' : v[f]).replace(/[,\s]/g, '');
      if (v[f] != null && v[f] !== '' && isFinite(n) && n >= 0) out.push({ f, v: Math.round(n * 100) / 100, where: String(w[f] || '').slice(0, 120) }); });
    const cg = o && o.campaign && typeof o.campaign === 'object' ? o.campaign : {}, day = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || '')) ? String(x) : '';
    const campaign = { name: String(cg.name || '').slice(0, 160), platform: String(cg.platform || '').slice(0, 60), from: day(cg.from), to: day(cg.to) };
    return { vals: out, campaign, note: String(o && o.note || '').slice(0, 200) };
  }
  async function geminiNative(c, mime, data, prompt) {
    const doFetch = fetchImpl || fetch, ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), TIMEOUT);
    try {
      let res;
      try {
        res = await doFetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(c.model) + ':generateContent', { method: 'POST', signal: ctl.signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.key || '' },
          body: JSON.stringify({ system_instruction: { parts: [{ text: READ_SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mime, data } }] }], generationConfig: { temperature: 0 } }) });
      } catch (e) { return fail(ctl.signal.aborted ? 'timeout' : 'network', c); }
      let j = null; try { j = await res.json(); } catch (e) { j = null; }
      if (!res.ok) return httpFail(res.status, j, c);
      const parts = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts || [];
      const text = parts.map(p => p.text || '').join('').trim();
      return text ? { ok: true, text, model: c.model } : fail('empty', c);
    } finally { clearTimeout(tm); }
  }
  async function read(o) {
    o = o || {};
    const c = current();
    if (!c.enabled) return { ok: false, error: 'off' };
    const mime = String(o.mime || ''), data = String(o.data || ''), pdf = mime === 'application/pdf';
    if (!/^image\/(png|jpeg|webp|gif)$/.test(mime) && !pdf) return { ok: false, code: 'bad', error: 'نوع الملفّ لا يُقرأ' };
    if (!data || data.length > 20000000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return { ok: false, code: 'bad', error: 'الملفّ أكبر من المسموح أو تالف' };
    const base = c.fallback === false || !c.chain.length ? [c.provider] : c.chain;
    const chain = base.filter(p => VISION[p] && (!pdf || VISION[p].pdf));
    if (!chain.length) return { ok: false, code: 'vision', error: pdf ? 'لا خدمة مربوطة تقرأ PDF، اربط Gemini من الإعدادات' : 'لا خدمة مربوطة تقرأ الصور، اربط Gemini من الإعدادات' };
    const prompt = (o.lang === 'en' ? 'Read the statistics in this file.' : 'اقرأ أرقام الإحصائيات في هذا الملف.') + ' Return the JSON only.';
    const cc = Object.assign(svc(c.cfg, chain[0]), { chain, fallback: c.fallback, cfg: c.cfg });
    const r = await runChain(cc, async (cp0) => {
      const cp = await visionModel(cp0);
      if (!cp) return Object.assign(fail('model', cp0), { code: 'vision', error: 'لا نموذج يقرأ الصور لدى ' + PROVIDERS[cp0.provider].label });
      let x;
      if (PROVIDERS[cp.provider].adapter === 'anthropic')
        x = await call(cp, { system: READ_SYSTEM, maxTokens: 1500, messages: [{ role: 'user', content: [{ type: pdf ? 'document' : 'image', source: { type: 'base64', media_type: mime, data } }, { type: 'text', text: prompt }] }] });
      else {
        x = await call(cp, { system: READ_SYSTEM, maxTokens: 1500, temperature: 0, timeoutMs: 45000, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + data } }] }] });
        // a PDF the OpenAI layer of Gemini does not take: Gemini's own address, which reads it
        // (not through the web's relay, which speaks to the OpenAI layer only: the page says so with native:false)
        if (!x.ok && pdf && cp.provider === 'gemini' && x.code === 'bad' && o.native !== false) x = await geminiNative(cp, mime, data, prompt);
      }
      // a model that cannot read is not a missing model: the owner's saved chat model is never changed for a reading
      if (!x.ok && (x.code === 'model' || (cp !== cp0 && x.code === 'bad'))) x = Object.assign({}, x, { code: 'vision' });
      return x.ok ? Object.assign(x, { model: cp.model }) : x;
    });
    if (!r.ok) return r;
    const p = readParse(r.text);
    if (!p) return { ok: false, code: 'empty', error: 'لم تُفهم إجابة الخدمة، جرّب مرّة أخرى', provider: r.provider };
    return { ok: true, vals: p.vals, campaign: p.campaign, note: p.note, provider: r.provider, label: PROVIDERS[r.provider].label, model: r.model };
  }

  return { state, setKey, setConfig, setOrder, models, addSite, removeSite, ask, chat, step, test, read, MODEL: model || MODEL, SYSTEM, _cfgFile: cfgFile };
}

module.exports = { makeAi, MODEL, SYSTEM, PROVIDERS, DEFAULT_ORDER, AI_ERRORS, redact, humanWait, rasheedSystem, rasheedToolSystem };

};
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
