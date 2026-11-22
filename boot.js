'use strict';
/*
 * The loader (1.7.139): the installed program starts here. It runs the newest app update that is verified, else the
 * app that came with the installer.
 *
 * An update is the app's own files (main.js and its modules, the page in app/), published with the web version
 * (tools/release.js) and fetched by updater.js into <data folder>/app-update/<version>/. It runs only when:
 *   - its manifest is signed by the shop's release key (update-key.pub, shipped inside this installer), and every file
 *     it lists has the hash the manifest says — so nothing changed on the way or on disk runs;
 *   - it is newer than this installer's own app, and this installer is new enough for it (minShell);
 *   - it did not fail to start before: a version is "on trial" until its page has painted once; one that never got that
 *     far is set aside on the next start, and the version before it runs.
 * The update's code finds this installer's node_modules (the AI SDK) through the global module paths.
 */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');

const SHELL = app.getVersion();
const pinned = !process.argv.some(a => a.startsWith('--user-data-dir'));
let dataDir;
try { dataDir = pinned ? path.join(app.getPath('appData'), require('./brand').appName) : app.getPath('userData'); } catch (e) { dataDir = app.getPath('userData'); }
const UPD = path.join(dataDir, 'app-update');
const STATE = path.join(UPD, 'state.json');
const keyFile = path.join(__dirname, 'update-key.pub');
const PUB = (!pinned && process.env.DAFTAR_UPDATE_PUBKEY) ? process.env.DAFTAR_UPDATE_PUBKEY : (fs.existsSync(keyFile) ? fs.readFileSync(keyFile, 'utf8') : null);

const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const readState = () => { try { const s = JSON.parse(fs.readFileSync(STATE, 'utf8')); return { good: Array.isArray(s.good) ? s.good : [], bad: Array.isArray(s.bad) ? s.bad : [], trying: s.trying || null, tries: +s.tries || 0 }; } catch (e) { return { good: [], bad: [], trying: null, tries: 0 }; } };
const writeState = (s) => { try { fs.mkdirSync(UPD, { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(s)); } catch (e) { /* next start decides again */ } };

/** A folder holding a signed manifest whose every file matches: its manifest, else null. */
function verifyBundle(dir, pub) {
  try {
    if (!pub) return null;
    const raw = fs.readFileSync(path.join(dir, 'manifest.json'));
    const sig = Buffer.from(fs.readFileSync(path.join(dir, 'manifest.sig'), 'utf8').trim(), 'base64');
    if (!crypto.verify(null, raw, pub, sig)) return null;
    const man = JSON.parse(raw.toString('utf8'));
    if (!man || !/^\d+\.\d+\.\d+$/.test(man.version) || !Array.isArray(man.files)) return null;
    const root = path.resolve(dir) + path.sep;
    for (const f of man.files) {
      const p = path.resolve(dir, String(f.path || ''));
      if (!p.startsWith(root)) return null;
      if (crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') !== f.sha256) return null;
    }
    return man;
  } catch (e) { return null; }
}

function pick() {
  if (!PUB || !fs.existsSync(UPD)) return null;
  const st = readState();
  // tried twice and never painted its page: set aside for good (once could be the window closed at once)
  if (st.trying && st.good.indexOf(st.trying) < 0 && st.bad.indexOf(st.trying) < 0 && st.tries >= 2) { st.bad.push(st.trying); st.trying = null; st.tries = 0; writeState(st); }
  const vers = fs.readdirSync(UPD).filter(v => /^\d+\.\d+\.\d+$/.test(v) && cmpVer(v, SHELL) > 0 && st.bad.indexOf(v) < 0).sort((a, b) => cmpVer(b, a));
  for (const v of vers) {
    const dir = path.join(UPD, v), man = verifyBundle(dir, PUB);
    if (!man || man.version !== v) continue;
    if (man.minShell && cmpVer(SHELL, man.minShell) < 0) continue;
    return { version: v, dir, man };
  }
  return null;
}

const chosen = pick();
global.__talabiaBoot = {
  shell: SHELL, version: chosen ? chosen.version : SHELL, dir: chosen ? chosen.dir : __dirname, pub: PUB, updDir: UPD,
  verifyBundle, cmpVer,
  // the page painted: this version starts well
  markGood() {
    if (!chosen) return;
    const st = readState();
    if (st.good.indexOf(chosen.version) < 0) st.good.push(chosen.version);
    if (st.trying === chosen.version) { st.trying = null; st.tries = 0; }
    st.good = st.good.slice(-10); writeState(st);
  }
};
if (chosen) {
  const st = readState();
  if (st.good.indexOf(chosen.version) < 0) { st.tries = st.trying === chosen.version ? st.tries + 1 : 1; st.trying = chosen.version; writeState(st); }
  process.env.TALABIA_BUNDLE = chosen.version;
  // the update's code finds this installer's modules (the AI SDK): NODE_PATH, read again by Node's own lookup
  process.env.NODE_PATH = [path.join(__dirname, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  Module._initPaths();
  require(path.join(chosen.dir, 'main.js'));
} else {
  require('./main.js');
}
