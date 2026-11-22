'use strict';
/*
 * Which forecast method is closest on the shop's OWN days - both brands, each branch on its own, nothing mixed.
 * The real app runs on a temporary COPY of the records (offline). fmReplay() in the page forecasts every covered day
 * from the days before it only, every way (current, Similar Days, weekday average, damped exponential smoothing,
 * spikes capped, occasions measured, a blend), scored on a HOLDOUT: the last --holdout covered days (default 14).
 * The per-product chooser fmPick() is replayed too: on each holdout day it picks from that product's earlier rows only.
 * Shortage/excess are forecast-level (rounded forecast vs what sold), before safety stock and stock on hand.
 *
 *   node tools/backtest-methods.js [--branch caneles-1] [--holdout 14]
 *   Results: reports/methods-<branch>-<date>/summary.json, summary.txt
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const BRANCH = arg('branch', 'caneles-1');
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-backtest-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---- a private copy of the shop's records (read only from the real folder) ----
function copyDir(a, b) {
  fs.mkdirSync(b, { recursive: true });
  for (const f of fs.readdirSync(a)) {
    const s = path.join(a, f), t = path.join(b, f);
    if (fs.statSync(s).isDirectory()) copyDir(s, t); else fs.copyFileSync(s, t);
  }
}
if (!fs.existsSync(path.join(DATA, 'branches', BRANCH, 'daftar.json'))) { console.error('no records for branch ' + BRANCH); process.exit(1); }
copyDir(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'));
if (fs.existsSync(path.join(DATA, 'brands'))) copyDir(path.join(DATA, 'brands'), path.join(PROFILE, 'brands'));
fs.copyFileSync(path.join(DATA, 'workspace.json'), path.join(PROFILE, 'workspace.json'));
const realStamp = fs.statSync(path.join(DATA, 'branches', BRANCH, 'daftar.json')).mtimeMs;

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const page = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch (e) { /* booting */ }
    await sleep(500);
  }
  throw new Error('the app never exposed a debuggable page');
}
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const waiting = new Map();
    const send = (method, params) => new Promise((res) => { const n = ++id; waiting.set(n, res); ws.send(JSON.stringify({ id: n, method, params: params || {} })); });
    ws.addEventListener('message', (ev) => { const msg = JSON.parse(ev.data); if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); } });
    ws.addEventListener('error', reject);
    ws.addEventListener('open', () => resolve({
      send,
      evaluate: async (expression) => {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.result && r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'evaluate threw');
        return r.result.result.value;
      },
      close: () => ws.close()
    }));
  });
}
async function waitFor(cdp, expr, label, ms = 30000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { try { if (await cdp.evaluate('!!(' + expr + ')')) return; } catch (e) { /* booting */ } await sleep(250); }
  throw new Error('timed out waiting for ' + label);
}

const HOLDOUT = +arg('holdout', 14);
const IN_PAGE = `(function(){
  var rows=fmReplay(0), dates={};
  Object.keys(rows).forEach(function(pid){ rows[pid].forEach(function(r){ dates[r.k]=1 }) });
  var all=Object.keys(dates).sort(), hold=all.slice(-${HOLDOUT}), from=hold[0];
  var sets={}; FMETHODS.all.forEach(function(m){ sets["auto:"+m]=[m] }); sets["auto:all"]=FMETHODS.all.slice();
  var out=[];
  Object.keys(rows).forEach(function(pid){
    var p=S.products.filter(function(x){return x.id===pid})[0], R=rows[pid];
    R.forEach(function(r,i){
      if(r.k<from) return;
      var o={pid:pid, product:p.name, k:r.k, a:r.a, f:Object.assign({},r.f), pick:{}};
      Object.keys(sets).forEach(function(s){ var c=fmPick(R.slice(0,i),sets[s]); o.f[s]=r.f[c.m]!=null?r.f[c.m]:r.f.cur; o.pick[s]=c.m });
      out.push(o);
    });
  });
  return JSON.stringify({rows:out, holdout:hold, days:all.length, firstScored:all[0], products:S.products.length});
})()`;
// leakage: bending every day on/after D (x10+7) must not move any method's forecast for D
const LEAK = `(function(){
  var full=S.days, keys=Object.keys(full).sort().filter(function(k){var c=coverageOf(k);return c&&c.complete}), D=keys[keys.length-5], next=ymd(addDays(parseYmd(D),1));
  var a=fmReplay(1,next);
  var bent=JSON.parse(JSON.stringify(full)); Object.keys(bent).forEach(function(k){ if(k>=D) Object.keys(bent[k].items||{}).forEach(function(pid){ var e=bent[k].items[pid]; if(e.sold!=null&&e.sold!=="") e.sold=(+e.sold)*10+7 }) });
  var b; S.days=bent; try{ b=fmReplay(1,next) } finally { S.days=full; relearn() }
  var same=true; Object.keys(a).forEach(function(pid){ var x=a[pid][0].f, y=b[pid]&&b[pid][0].f; Object.keys(x).forEach(function(m){ if(!y||Math.abs(x[m]-y[m])>1e-9) same=false }) });
  return JSON.stringify({date:D, same:same, products:Object.keys(a).length});
})()`;

const NAMES = { cur: 'Current method (today)', sim: 'Similar days', dow: 'Weekday weighted avg', holt: 'Exp. smoothing + trend', trim: 'Outlier trimming',
  occ: 'Occasions measured', blend: 'Blend (cur+dow+holt)' };
function metrics(list, key) {
  let a = 0, e = 0, b = 0, short = 0, over = 0, shortDays = 0;
  list.forEach(r => { const f = r.f[key]; a += r.a; e += Math.abs(f - r.a); b += f - r.a; const q = Math.round(f);
    if (r.a > q) { short += r.a - q; shortDays++; } else over += q - r.a; });
  return { n: list.length, actual: a, WAPE: a > 0 ? e / a : null, MAE: list.length ? e / list.length : null, Bias: a > 0 ? b / a : null, short, over, shortDays };
}
const pct = v => v == null ? '-' : (v * 100).toFixed(1) + '%';

(async () => {
  console.log('methods backtest - branch ' + BRANCH + ', holdout ' + HOLDOUT + ' covered days, private copy in ' + PROFILE + '\n');
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore' });
  let cdp;
  try {
    cdp = await connect((await target()).webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await waitFor(cdp, 'window.S && window.S.ready && window.S.ws', 'the app');
    await cdp.evaluate(`openBranch(${JSON.stringify(BRANCH)}); 1`);
    await waitFor(cdp, `window.S.branchId===${JSON.stringify(BRANCH)} && window.S.ready && !window.S.demo`, 'the branch');
    await sleep(800);
    const t0 = Date.now();
    const leak = JSON.parse(await cdp.evaluate(LEAK));
    const res = JSON.parse(await cdp.evaluate(IN_PAGE));
    const ms = Date.now() - t0;
    const keys = ['cur', 'sim', 'dow', 'holt', 'trim', 'occ', 'blend'];
    const autos = Object.keys(res.rows[0] ? res.rows[0].pick : {});
    const out = { branch: BRANCH, ranAt: new Date().toISOString(), holdout: res.holdout, leak, ms, overall: {}, perProduct: {} };
    keys.concat(autos).forEach(k => { out.overall[k] = metrics(res.rows, k); });
    const byP = {}; res.rows.forEach(r => { (byP[r.product] = byP[r.product] || []).push(r); });
    Object.entries(byP).forEach(([p, l]) => { out.perProduct[p] = {}; keys.concat(autos).forEach(k => { out.perProduct[p][k] = metrics(l, k); });
      out.perProduct[p].picks = l.map(r => r.pick['auto:all']).join(' '); });
    const L = [];
    L.push('Methods backtest - ' + BRANCH + ' - holdout ' + res.holdout[0] + ' -> ' + res.holdout[res.holdout.length - 1] + ' (' + res.holdout.length + ' covered days) - scored days in record ' + res.days);
    L.push('Leakage check on ' + leak.date + ': ' + (leak.same ? 'OK (later days bent, forecasts unchanged)' : 'LEAKS') + ' - run ' + Math.round(ms / 1000) + ' s');
    L.push('');
    L.push('method'.padEnd(30) + 'WAPE    MAE    Bias    short(units/days)  excess(units)');
    keys.concat(autos).forEach(k => { const m = out.overall[k];
      L.push((NAMES[k] || ('chooser ' + k.slice(5))).padEnd(30) + pct(m.WAPE).padEnd(8) + m.MAE.toFixed(2).padEnd(7) + pct(m.Bias).padEnd(8) + (m.short + '/' + m.shortDays).padEnd(19) + m.over); });
    L.push('');
    L.push('-- per product: WAPE by method, chooser(all) [its pick per holdout day]');
    Object.entries(out.perProduct).sort((a, b) => b[1].cur.actual - a[1].cur.actual).forEach(([p, m]) =>
      L.push('  ' + p + ': n=' + m.cur.n + ' sold ' + m.cur.actual + ' | ' + keys.map(k => k + ' ' + pct(m[k].WAPE)).join(' | ') + ' | chooser ' + pct(m['auto:all'].WAPE) + ' [' + m.picks + ']'));
    const dir = path.join(ROOT, 'reports', 'methods-' + BRANCH + '-' + new Date().toISOString().slice(0, 10));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(Object.assign(out, { rows: res.rows }), null, 1), 'utf8');
    fs.writeFileSync(path.join(dir, 'summary.txt'), L.join('\r\n'), 'utf8');
    console.log(L.join('\n'));
    console.log('\nreports in ' + dir);
  } finally {
    try { cdp && cdp.close(); } catch (e) { /* closing */ }
    proc.kill(); await sleep(800);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
    const now = fs.statSync(path.join(DATA, 'branches', BRANCH, 'daftar.json')).mtimeMs;
    console.log(now === realStamp ? 'real records untouched (same timestamp)' : 'WARNING: the real record file changed during the run');
  }
})().catch(e => { console.error('\nERROR: ' + (e && e.stack || e)); process.exit(1); });
