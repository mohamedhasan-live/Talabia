'use strict';
/*
 * The desktop app updates itself (1.7.139): every so often it asks the shop's web address for the latest app update
 * (<url>/manifest.json, signed: manifest.sig), and when it is newer, fetches its files into
 * <data folder>/app-update/<version>/ beside the running app. Nothing is kept unless the manifest's signature is the
 * shop's release key (the one inside the installer, boot.js) and every file has the hash the manifest says. Then the
 * page is told (update:ready) and the owner restarts into it when he chooses; boot.js runs it from the next start.
 * An update that needs a newer installer (minShell) is said so, and not fetched.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function makeUpdater({ url, urls, current, boot, fetchImpl, onReady }) {
  // 1.7.337 (owner): more than one address (the first, then a spare one where the first is blocked); the update is signed, so any host serves it
  const bases = (urls && urls.length ? urls : [url]).map(u => String(u || '').replace(/\/+$/, '')).filter(Boolean);
  let base = bases[0] || '';
  let busy = null, ready = null, lastCheck = null, lastError = null;
  const doFetch = fetchImpl || globalThis.fetch;
  async function getBuf(u) {
    const r = await doFetch(u, { signal: AbortSignal.timeout(60000), cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + u.replace(base, ''));   // (base: the address in use)
    return Buffer.from(await r.arrayBuffer());
  }
  function state() { return { current, ready, lastCheck, lastError, url: base, urls: bases }; }
  /** The older update folders go (the running one and the newest stay). */
  function prune(keep) {
    try {
      fs.readdirSync(boot.updDir).forEach(v => {
        const full = path.join(boot.updDir, v);
        if (/\.part-/.test(v)) { fs.rmSync(full, { recursive: true, force: true }); return; }
        if (!/^\d+\.\d+\.\d+$/.test(v) || keep.indexOf(v) >= 0) return;
        if (boot.cmpVer(v, keep[0]) < 0 && boot.cmpVer(v, current) < 0) fs.rmSync(full, { recursive: true, force: true });
      });
    } catch (e) { /* tidy next time */ }
  }
  async function run() {
    lastCheck = new Date().toISOString();
    try {
      if (!boot || !boot.pub) throw new Error('no release key in this installer');
      let raw = null, sig = null, errs = [];
      for (const b of bases) { try { base = b; raw = await getBuf(b + '/manifest.json'); sig = (await getBuf(b + '/manifest.sig')).toString('utf8').trim(); break } catch (e) { errs.push(String(e && e.message || e)); raw = null } }
      if (!raw) throw new Error(errs.join(' | ') || 'no update address');
      if (!crypto.verify(null, raw, boot.pub, Buffer.from(sig, 'base64'))) throw new Error('the update is not signed by the release key');
      const man = JSON.parse(raw.toString('utf8'));
      if (!man || !/^\d+\.\d+\.\d+$/.test(man.version) || !Array.isArray(man.files)) throw new Error('bad manifest');
      lastError = null;
      if (boot.cmpVer(man.version, current) <= 0) return state();
      if (man.minShell && boot.cmpVer(boot.shell, man.minShell) < 0) { ready = { version: man.version, needsInstaller: true }; onReady && onReady(state()); return state(); }
      const dest = path.join(boot.updDir, man.version);
      if (!boot.verifyBundle(dest, boot.pub)) {
        const tmp = dest + '.part-' + process.pid, root = path.resolve(tmp) + path.sep;
        fs.rmSync(tmp, { recursive: true, force: true });
        for (const f of man.files) {
          const p = path.resolve(tmp, String(f.path || ''));
          if (!p.startsWith(root)) throw new Error('bad path in the manifest');
          // 1.7.337: a file the running app already has, with the same hash, is copied here instead of fetched (only what changed travels)
          let b = null; try { const local = path.resolve(boot.dir || '', String(f.path || '')); if (boot.dir && local.startsWith(path.resolve(boot.dir) + path.sep) && fs.existsSync(local)) { const lb = fs.readFileSync(local); if (crypto.createHash('sha256').update(lb).digest('hex') === f.sha256) b = lb } } catch (e) { b = null }
          if (!b) b = await getBuf(base + '/' + man.version + '/' + String(f.path).split('/').map(encodeURIComponent).join('/'));
          if (crypto.createHash('sha256').update(b).digest('hex') !== f.sha256) throw new Error('a file changed on the way: ' + f.path);
          fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b);
        }
        fs.writeFileSync(path.join(tmp, 'manifest.json'), raw); fs.writeFileSync(path.join(tmp, 'manifest.sig'), sig);
        if (!boot.verifyBundle(tmp, boot.pub)) throw new Error('the update did not verify');
        fs.rmSync(dest, { recursive: true, force: true }); fs.renameSync(tmp, dest);
      }
      prune([man.version, current]);
      ready = { version: man.version, notes: typeof man.notes === 'string' ? man.notes.slice(0, 400) : null };
      onReady && onReady(state());
    } catch (e) { lastError = String(e && e.message || e).slice(0, 200); }
    return state();
  }
  function check() { if (!busy) busy = run().finally(() => { busy = null; }); return busy; }
  return { check, state };
}

module.exports = { makeUpdater };
