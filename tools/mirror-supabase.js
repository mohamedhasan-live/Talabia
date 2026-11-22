'use strict';
/*
 * The spare update address (1.7.337, owner): the same signed desktop update (web/desktop/) copied to the shop's Supabase
 * storage, bucket "updates" (public), so an app whose network blocks the first address still finds it (updater.js tries both;
 * the signature and every file's hash are checked there, so the host does not matter).
 * Only the newest version is kept there (the older folders are removed after the new one is up): about 12 MB.
 * The upload key (service_role) is read from %USERPROFILE%\.talabia\supabase-service.key (or SUPABASE_SERVICE_KEY);
 * it never leaves this computer except to Supabase itself. Without it, nothing is done (the first address still works).
 *   node tools/mirror-supabase.js            (release.js runs it after the deploy)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SB = process.env.SUPABASE_URL || 'https://nunuomqvppaadsbpakyt.supabase.co';
const BUCKET = 'updates';
const KEYFILE = path.join(os.homedir(), '.talabia', 'supabase-service.key');
const KEY = (process.env.SUPABASE_SERVICE_KEY || (fs.existsSync(KEYFILE) ? fs.readFileSync(KEYFILE, 'utf8') : '')).trim();
const OUT = path.join(ROOT, 'web', 'desktop');

const TYPES = { '.js': 'application/javascript', '.json': 'application/json', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.sig': 'text/plain', '.pub': 'text/plain', '.txt': 'text/plain' };
// a new secret key (sb_secret_...) goes in the apikey header alone; an old service_role key (a JWT) in both
const head = (extra) => Object.assign(/^sb_/.test(KEY) ? { apikey: KEY } : { Authorization: 'Bearer ' + KEY, apikey: KEY }, extra || {});

async function put(rel, buf) {
  const url = SB + '/storage/v1/object/' + BUCKET + '/' + rel.split('/').map(encodeURIComponent).join('/');
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: head({ 'x-upsert': 'true', 'content-type': TYPES[path.extname(rel).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' }), body: buf });
      if (r.ok) return;
      const t = await r.text(); if (r.status < 500 && r.status !== 429) throw new Error(r.status + ' ' + t.slice(0, 200));
    } catch (e) { if (i === 3 || /^4\d\d /.test(String(e.message))) throw e; }
    await new Promise(res => setTimeout(res, 1500 * (i + 1)));
  }
}
async function list(prefix) {
  const r = await fetch(SB + '/storage/v1/object/list/' + BUCKET, { method: 'POST', headers: head({ 'content-type': 'application/json' }), body: JSON.stringify({ prefix, limit: 1000, offset: 0 }) });
  if (!r.ok) throw new Error('list ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}
async function filesUnder(prefix) {   // every file under a folder, by path
  const out = []; const items = await list(prefix);
  for (const it of items) { const p = prefix + it.name; if (it.id) out.push(p); else out.push(...await filesUnder(p + '/')); }
  return out;
}
async function remove(paths) {
  for (let i = 0; i < paths.length; i += 500) {
    const r = await fetch(SB + '/storage/v1/object/' + BUCKET, { method: 'DELETE', headers: head({ 'content-type': 'application/json' }), body: JSON.stringify({ prefixes: paths.slice(i, i + 500) }) });
    if (!r.ok) throw new Error('remove ' + r.status + ' ' + (await r.text()).slice(0, 200));
  }
}

(async () => {
  if (!KEY) { console.log('spare update address: no upload key at ' + KEYFILE + ', skipped (the first address still serves the update)'); return; }
  const man = JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8')), V = man.version, VDIR = path.join(OUT, V);
  let n = 0, kb = 0;
  for (const f of man.files) { const b = fs.readFileSync(path.join(VDIR, f.path)); await put('desktop/' + V + '/' + f.path, b); n++; kb += b.length / 1024; }
  // the manifest last: an app never sees a version whose files are not all there yet
  await put('desktop/manifest.sig', fs.readFileSync(path.join(OUT, 'manifest.sig')));
  await put('desktop/manifest.json', fs.readFileSync(path.join(OUT, 'manifest.json')));
  // only the newest version stays
  const tops = await list('desktop/'), old = tops.filter(it => !it.id && /^\d+\.\d+\.\d+$/.test(it.name) && it.name !== V).map(it => it.name);
  let gone = 0; for (const v of old) { const ps = await filesUnder('desktop/' + v + '/'); if (ps.length) { await remove(ps); gone++; } }
  console.log('spare update address: ' + V + ' up on Supabase (' + n + ' files, ' + Math.round(kb) + ' KB)' + (gone ? ', ' + gone + ' older version(s) removed' : ''));
})().catch(e => { console.error('spare update address failed (the first address still serves the update): ' + (e && e.message || e)); process.exitCode = 0; });
