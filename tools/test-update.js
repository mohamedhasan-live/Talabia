'use strict';
/*
 * The desktop app updates itself (1.7.139), end to end, hidden, on a COPY of the records, nothing real touched:
 * a test release key, a stand-in for the web address (local), the app run from this folder (or an exe):
 *   - an update whose file changed on the way is refused, nothing kept
 *   - an update signed by another key is refused
 *   - a good one is fetched and verified, and the page says «نسخة جديدة … جاهزة»
 *   - حدّث الآن: the app starts again on it (its version is the update's), and the loader marks it as starting well
 *   node tools/test-update.js [exe]        (build app/ first)
 */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..'), EXE = process.argv[2] || null;
const ELECTRON = EXE || require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-upd-')), PROFILE = path.join(TMP, 'profile'), SITE = path.join(TMP, 'site');
const PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise(r => setTimeout(r, ms)), J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d ? '  <- ' + String(d).slice(0, 600) : '')); } };

fs.mkdirSync(PROFILE, { recursive: true });
fs.cpSync(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'), { recursive: true });
for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) fs.cpSync(path.join(DATA, f), path.join(PROFILE, f), { recursive: true });
for (const f of ['workspace.json', 'company.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));

const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const cur = PKG.version.split('.').map(Number), NEXT = cur[0] + '.' + cur[1] + '.' + (cur[2] + 50);
const good = crypto.generateKeyPairSync('ed25519'), other = crypto.generateKeyPairSync('ed25519');
const PUB = good.publicKey.export({ type: 'spki', format: 'pem' });
function expand(p) { if (!/\*/.test(p)) return fs.existsSync(path.join(ROOT, p)) ? [p] : []; const b = p.split('/**')[0], o = []; (function w(r) { for (const e of fs.readdirSync(path.join(ROOT, r), { withFileTypes: true })) { const x = r + '/' + e.name; if (e.isDirectory()) w(x); else o.push(x); } })(b); return o; }
const FILES = [...new Set([].concat(...PKG.build.files.map(expand)))].filter(f => f !== 'boot.js' && f !== 'update-key.pub');
/** The stand-in web address: a release of NEXT, signed with `key`; `tamper` serves one file changed. */
function publish(key, tamper) {
  fs.rmSync(SITE, { recursive: true, force: true });
  const vd = path.join(SITE, 'desktop', NEXT); const list = [];
  // 1.7.337: the next version's updater.js differs from the running one, so it is fetched (the unchanged files are copied from the running app)
  for (const f of FILES) { const b0 = fs.readFileSync(path.join(ROOT, f)), b = f === 'updater.js' ? Buffer.concat([b0, Buffer.from('\n// next version')]) : b0; fs.mkdirSync(path.dirname(path.join(vd, f)), { recursive: true });
    fs.writeFileSync(path.join(vd, f), tamper && f === 'updater.js' ? Buffer.concat([b, Buffer.from('\n// changed')]) : b);
    list.push({ path: f, size: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') }); }
  const man = Buffer.from(J({ version: NEXT, minShell: PKG.version, files: list }));
  fs.writeFileSync(path.join(SITE, 'desktop', 'manifest.json'), man);
  fs.writeFileSync(path.join(SITE, 'desktop', 'manifest.sig'), crypto.sign(null, man, key.privateKey).toString('base64'));
}
const server = http.createServer((req, res) => { const f = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(SITE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200); fs.createReadStream(f).pipe(res); });

async function cdp() {
  let t = null; for (let i = 0; i < 100 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl && /index\.html/.test(x.url)); } catch (e) { } if (!t) await sleep(500); }
  if (!t) throw new Error('no page');
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  let id = 0; const wait = new Map(); ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
  const ev = async (x) => { const r = await new Promise(res => { const n = ++id; wait.set(n, res); ws.send(J({ id: n, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true } })); }); if (r.result.exceptionDetails) throw new Error(J(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
  for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws)').catch(() => false)) break; await sleep(500); }
  return { ev, close: () => ws.close() };
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const env = Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1', DAFTAR_UPDATE_URL: 'http://127.0.0.1:' + server.address().port + '/desktop', DAFTAR_UPDATE_PUBKEY: PUB });
  const start = () => spawn(ELECTRON, (EXE ? [] : ['.']).concat(['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT]), { cwd: ROOT, stdio: 'ignore', env });
  let proc = start(), c;
  try {
    publish(good, true);
    c = await cdp();
    const v0 = await c.ev('window.desktop.state().then(function(s){return s.version})');
    let st = await c.ev('window.desktop.checkUpdate()');
    check('a file changed on the way: refused, nothing kept', !st.ready && /changed on the way/.test(st.lastError || '') && !fs.existsSync(path.join(PROFILE, 'app-update', NEXT)), J(st));
    publish(other, false);
    st = await c.ev('window.desktop.checkUpdate()');
    check('an update signed by another key: refused', !st.ready && /not signed/.test(st.lastError || ''), J(st));
    publish(good, false);
    st = await c.ev('window.desktop.checkUpdate()');
    check('a good update: fetched and verified into the data folder', st.ready && st.ready.version === NEXT && fs.existsSync(path.join(PROFILE, 'app-update', NEXT, 'main.js')), J(st));
    await sleep(500);
    const bar = await c.ev('(function(){ var b=document.getElementById("updBar"); return b&&!b.hidden?b.innerText:"" })()');
    check('the page says a new version is ready, with حدّث الآن', new RegExp(NEXT.replace(/\./g, '\\.')).test(bar) && /حدّث الآن|حدث الآن/.test(bar), bar);
    await c.ev('(function(){ document.querySelector("#updBar .ub-go").click(); return 1 })()');
    c.close();
    await sleep(6000);
    let up = await fetch('http://127.0.0.1:' + PORT + '/json/list').then(() => true, () => false);
    check('حدّث الآن restarts the app by itself', up, '');
    if (!up) {   // started by hand, to see whether the update itself runs and what it says
      const p2 = spawn(ELECTRON, (EXE ? [] : ['.']).concat(['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT]), { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env });
      let errOut = ''; p2.stderr.on('data', d => { errOut += d; }); p2.stdout.on('data', d => { errOut += d; });
      await sleep(8000); console.log('     started by hand: ' + errOut.slice(0, 800));
      proc = p2;
    }
    c = await cdp();
    const v1 = await c.ev('window.desktop.state().then(function(s){return s.version})');
    check('after حدّث الآن the app runs the update (version ' + v0 + ' → ' + v1 + ')', v1 === NEXT, v1);
    await sleep(2500);
    const stt = JSON.parse(fs.readFileSync(path.join(PROFILE, 'app-update', 'state.json'), 'utf8'));
    check('…and the loader marks it as starting well (its page painted)', stt.good.indexOf(NEXT) >= 0 && !stt.trying, J(stt));
    const again = await c.ev('window.desktop.checkUpdate()');
    check('the same version is not offered again', !again.ready, J(again));
    c.close();
  } finally {
    try { proc.kill(); } catch (e) { }
    // the relaunched app has its own process: close every Electron with this test profile
    try { require('child_process').execSync('wmic process where "CommandLine like \'%' + path.basename(TMP) + '%\'" call terminate', { stdio: 'ignore' }); } catch (e) { }
    server.close(); await sleep(1500);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { }
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR ' + (e && e.stack || e)); process.exit(1); });
