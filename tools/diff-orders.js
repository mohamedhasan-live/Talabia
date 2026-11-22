'use strict';
/*
 * Every order and forecast number, on every branch, from one build — to compare two builds digit by digit.
 * Runs the app (dev, or an installed Talabia.exe) hidden on a temporary COPY of the records.
 *   node tools/diff-orders.js dump <out.json> [exe]      every branch: next 6 order days × every ordered item (suggested,
 *                                                       expected, target, safety) and every item's forecast for 14 days
 *        RS_FIRST=1 → before each branch's numbers, every رشيد tool runs on every branch (they must change nothing;
 *        the internet is off in the run, DAFTAR_WEB_STUB, so the web tools take their no-source path)
 *   node tools/diff-orders.js compare <a.json> <b.json>
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;
const [mode, a1, a2] = process.argv.slice(2);

if (mode === 'compare') {
  const A = JSON.parse(fs.readFileSync(a1, 'utf8')), B = JSON.parse(fs.readFileSync(a2, 'utf8'));
  let n = 0, d = 0; const diffs = [];
  const keys = new Set(Object.keys(A.values).concat(Object.keys(B.values)));
  keys.forEach(k => { n++; if (A.values[k] !== B.values[k]) { d++; if (diffs.length < 20) diffs.push([k, A.values[k], B.values[k]]); } });
  console.log(A.label + ' vs ' + B.label + ': ' + n + ' values, ' + d + ' differences, branches ' + A.branches + ' / ' + B.branches);
  diffs.forEach(x => console.log('  ' + x.join('  |  ')));
  process.exit(d ? 1 : 0);
}

const out = a1, EXE = a2 || null;
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-diff-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
fs.cpSync(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'), { recursive: true });
for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) fs.cpSync(path.join(DATA, f), path.join(PROFILE, f), { recursive: true });
for (const f of ['workspace.json', 'company.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));

async function cdpConnect() {
  let t = null;
  for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) { /* booting */ } if (!t) await sleep(500); }
  if (!t) throw new Error('the app never exposed a debuggable page');
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  let id = 0; const wait = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
  const ev = async (expr) => { const n = ++id; const r = await new Promise(res => { wait.set(n, res); ws.send(J({ id: n, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true, timeout: 600000 } })); });
    if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || J(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
  return { ev, close: () => ws.close() };
}

const VALUES = `(function(){ var v={}, d=isOrderDay(today())?today():nextOrderDay(today());
  for(var k=0;k<6;k++){ orderedProducts(d).forEach(function(p){ var pl=planFor(p,d), key=S.branchId+"|"+ymd(d)+"|"+p.id;
      v[key+"|q"]=String(pl.suggested); v[key+"|e"]=String(pl.expected); v[key+"|t"]=String(pl.target); v[key+"|s"]=String(pl.z*pl.sigmaW) }); d=nextOrderDay(addDays(d,1)) }
  activeProducts().forEach(function(p){ for(var i=0;i<14;i++) v[S.branchId+"|fc|"+p.id+"|"+i]=String(demandFc(p,addDays(today(),i))) });
  return JSON.stringify(v) })()`;

(async () => {
  const args = EXE ? ['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT] : ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT];
  const proc = spawn(EXE || require(path.join(ROOT, 'node_modules', 'electron')), args, { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let cdp;
  try {
    cdp = await cdpConnect();
    for (let i = 0; i < 80; i++) { if (await cdp.ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); }
    await sleep(1500);
    const version = await cdp.ev('(S.ws&&S.ws.version)||null').catch(() => null);
    const ids = await cdp.ev('branchList().map(function(b){return b.id})');
    const values = {};
    for (const id of ids) {
      await cdp.ev('openBranch(' + J(id) + ').then(function(){return 1})');
      for (let i = 0; i < 60; i++) { if (await cdp.ev('S.branchId===' + J(id) + '&&S.ready&&S.catBrand===CUR_BRAND').catch(() => false)) break; await sleep(250); }
      await sleep(400);
      if (process.env.RS_FIRST) await cdp.ev(`(async function(){ for(var b of branchList()) for(var t of (RS.allTools?RS.allTools():RS.tools())) await RS.run(t.name, t.name==="compare_branches"?{brand:"all"}:t.name==="what_if"?{branch:b.id, demand_pct:20}:t.name==="remember"?{text:"تجربة"}:{branch:b.id}); return 1 })()`);
      Object.assign(values, JSON.parse(await cdp.ev(VALUES)));
    }
    fs.writeFileSync(out, J({ label: (EXE ? 'installed ' : 'dev ') + (version || '') + (process.env.RS_FIRST ? ' +tools' : ''), branches: ids.length, values }), 'utf8');
    console.log('wrote ' + Object.keys(values).length + ' values from ' + ids.length + ' branches → ' + out);
  } finally {
    try { cdp && cdp.close(); } catch (e) { /* closing */ }
    proc.kill(); await sleep(800);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  }
})().catch(e => { console.error('\nERROR: ' + (e && e.stack || e)); process.exit(1); });
