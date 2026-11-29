'use strict';
/*
 * A copy of the shop's records before an app update runs (1.7.141). Two moments:
 *   - the owner presses "restart into the update" (main.js update:install): copied before the app restarts;
 *   - the first start of a version that differs from the last one run (an update applied any other way, or a new
 *     installer): copied before the branches are opened. A copy the button took a few minutes earlier is not taken twice.
 * Into <data>/backups/pre-update/<time>_<from>-to-<to>/ with info.json. Nothing is ever deleted here: old copies stay
 * (about 1 MB each). The encrypted keys (*.bin) are left out: they open only on this Windows account anyway.
 */
const fs = require('fs');
const path = require('path');

const ITEMS = ['workspace.json', 'workspace.bak.json', 'company.json', 'cloud.json', 'ai-config.json', 'web-config.json',
  'activity-queue.json', 'branches', 'brands', 'catalogs', 'trash', 'Local Storage'];
const RECENT_MS = 15 * 60000;

const bkRoot = (root) => path.join(root, 'backups', 'pre-update');
const stamp = (d) => d.toISOString().replace(/[:T]/g, '-').replace(/\..*$/, '');

/** Copies a file or folder; a file that cannot be read (held by the running page) is skipped and named. */
function copyAny(src, dst, skipped) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const n of fs.readdirSync(src)) copyAny(path.join(src, n), path.join(dst, n), skipped);
    return;
  }
  try { fs.copyFileSync(src, dst); } catch (e) { skipped.push(path.basename(src)); }
}

function backupData(root, { from, to, reason }) {
  try {
    if (!fs.existsSync(path.join(root, 'workspace.json')) && !fs.existsSync(path.join(root, 'branches'))) return { ok: true, dir: null, why: 'no records' };
    const dir = path.join(bkRoot(root), stamp(new Date()) + '_' + (from || 'unknown') + '-to-' + to);
    fs.mkdirSync(dir, { recursive: true });
    const skipped = [], copied = [];
    for (const n of ITEMS) {
      const src = path.join(root, n);
      if (!fs.existsSync(src)) continue;
      try { copyAny(src, path.join(dir, n), skipped); copied.push(n); } catch (e) { skipped.push(n); }
    }
    fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify({ from: from || null, to, reason, at: new Date().toISOString(), copied, skipped }, null, 1));
    return { ok: true, dir };
  } catch (e) { return { ok: false, dir: null, error: String(e && e.message || e) }; }
}

/** At start: back up when this version is not the one that ran last, then remember this one. */
function onVersionStart(root, version) {
  const file = path.join(root, 'app-update', 'last-run.json');
  let prev = null; try { prev = JSON.parse(fs.readFileSync(file, 'utf8')).version || null; } catch (e) { }
  if (prev === version) return { ok: true, dir: null, why: 'same version' };
  let res = null;
  // the restart button copied it moments ago
  const recent = (() => { try {
    return fs.readdirSync(bkRoot(root)).some(n => n.endsWith('-to-' + version) && Date.now() - fs.statSync(path.join(bkRoot(root), n)).mtimeMs < RECENT_MS);
  } catch (e) { return false; } })();
  res = recent ? { ok: true, dir: null, why: 'just backed up' } : backupData(root, { from: prev, to: version, reason: 'start' });
  if (res.ok) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ version, at: new Date().toISOString() })); } catch (e) { } }
  return res;
}

module.exports = { backupData, onVersionStart };
