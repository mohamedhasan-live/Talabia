'use strict';
/*
 * Order backtest — what the order screen WOULD have suggested on each past order day, against what then sold.
 * The real app (app/index.html, build first) runs on a temporary COPY of the records, offline. For each past order
 * day D the page is made to know only the days before D (S.days ← days < D; relearn(); the method replay too), then
 * planFor(p, D) — the real engine — gives the window's expected demand and the suggested quantity, and both are
 * compared with what really sold over the same coverage window (delivery evening share × that day, then whole days).
 * Every brand and branch on its own; nothing is mixed. A window with a missing day is not scored (never a zero).
 *
 * The shelf is assumed empty at each order (stock counting is off in the scored branches, and an old count says
 * nothing about a past day), so EXCESS = ordered − sold over the window (what would be left, before carry-over) and
 * SHORT = sold − ordered (sales the order alone could not cover). Manual coverage (مدة التغطية) is not replayed:
 * every past order uses the schedule.
 *
 *   natural   every past order day with 14 or more recorded days before it, every ordered product
 *   launch    a new item, simulated: for each product with a record, its sales before a launch day L are removed
 *             (as if it did not exist yet) and the orders of the next 16 days are scored on that product only,
 *             while it has 1–13 days of its own sales — the cold start, on many real items at once
 *
 *   node tools/backtest-orders.js [--branch caneles-1] [--mode natural|launch] [--variants cur,cold] [--patch file.js]
 *   Variants are switches in the page (BT_VARIANTS); `cur` = the engine as it is. --patch evaluates a file first
 *   (exploration only). Results: reports/orders-<branch>-<mode>-<date>/summary.json, summary.txt
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const BRANCH = arg('branch', 'caneles-1');
const MODE = arg('mode', 'natural');
const VARIANTS = arg('variants', 'cur').split(',');
const PATCH = arg('patch', null);
const OUTDIR = arg('out', null);
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-btorders-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function copyDir(a, b) { fs.cpSync(a, b, { recursive: true }); }
if (!fs.existsSync(path.join(DATA, 'branches', BRANCH, 'daftar.json'))) { console.error('no records for branch ' + BRANCH); process.exit(1); }
copyDir(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'));
for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) copyDir(path.join(DATA, f), path.join(PROFILE, f));
for (const f of ['workspace.json', 'company.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));
const realStamp = fs.statSync(path.join(DATA, 'branches', BRANCH, 'daftar.json')).mtimeMs;

async function cdpConnect() {
  let t = null;
  for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) { /* booting */ } if (!t) await sleep(500); }
  if (!t) throw new Error('the app never exposed a debuggable page');
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  let id = 0; const wait = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
  const ev = async (expr) => { const n = ++id; const r = await new Promise(res => { wait.set(n, res); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true, timeout: 7200000 } })); });
    if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || JSON.stringify(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
  return { ev, close: () => ws.close() };
}

const IN_PAGE = (mode, variants) => `(function(MODE,VARIANTS){
  var MATS=MODE==="natural";
  var V=window.BT_VARIANTS||{}; V.cur=V.cur||{apply:function(){},restore:function(){}};
  VARIANTS.forEach(function(v){ if(!V[v]) throw new Error("unknown variant "+v) });
  var full=S.days, keys=Object.keys(full).sort();
  var rec=keys.filter(function(k){ return !full[k].ignore&&dayKind(k)!=="missing" });
  var keepCov=window.covOvFor, keepTS=S.cfg.trackStock, keepSC=S.cfg.stockCountOn, keepPD=S.planDate, out=[], t0=Date.now(), relearns=0;
  window.covOvFor=function(){ return null }; S.cfg.trackStock=false; S.cfg.stockCountOn=false;
  function actual(data,p,w){ var keep=S.days, t=0; S.days=data; try{ for(var i=0;i<w.days.length;i++){ var o=obsOf(p,ymd(w.days[i])); if(o.state==="missing") return null; t+=o.qty*w.weights[i] } } finally { S.days=keep } return t }
  function pastOf(data,D){ var o={}; Object.keys(data).forEach(function(k){ if(k<D) o[k]=data[k] }); return o }
  function score(data,D,prods,tag){
    var dd=parseYmd(D), res=[];
    VARIANTS.forEach(function(v){
      V[v].apply(); S.days=pastOf(data,D); relearn(); relearns++;
      try{
        prods.forEach(function(p){
          var m=S.model[p.id]||{n:0}, pl=planFor(p,dd), a=actual(data,p,pl.win);
          if(a==null) return;
          res.push({v:v, D:D, pid:p.id, name:p.name, tag:tag||"", n:m.n||0, ordered:!p.mto&&!p.noOrder, shelf:+p.shelfLife||0,
            exp:pl.expected, target:pl.target, qty:pl.suggested, span:pl.win.span, act:a});
        });
        // materials (recipes): the material order as the order screen makes it, against what its products really used
        if(MATS&&S.cat&&catHasRules(S.cat)){
          var all=activeProducts(), plans=all.map(function(p){ return {p:p, plan:planFor(p,dd)} }), mo=opMaterialOrder(plans,coverageWindow(dd))||{};
          var ctx=opCtx(S.cat,S.branchId), per={}; all.forEach(function(p){ var a=opAcc(), ks=productKeys(p); opExpand(ctx,ks,1,a,ks[0],0,[]); per[p.id]=a.items });
          Object.keys(mo).forEach(function(k){
            var it=(S.cat.items||[]).filter(function(x){return x.id===k})[0], mw=coverageWindow(dd,mainDaysOf("i:"+k)), keep=S.days, a=0, ok=true;
            S.days=data; try{ mw.days.forEach(function(day,i){ all.forEach(function(p){ var u=per[p.id][k]; if(!u||!ok) return; var o=obsOf(p,ymd(day)); if(o.state==="missing"){ ok=false; return } a+=o.qty*u*mw.weights[i] }) }) } finally { S.days=keep }
            if(!ok) return;
            res.push({v:v, D:D, pid:"mat:"+k, name:it?it.name:k, mat:true, n:99, ordered:true, shelf:+(it&&it.shelfLife)||0, exp:mo[k].expected, target:mo[k].target, qty:mo[k].order, span:mw.span, act:a});
          });
        }
      } finally { S.days=data; V[v].restore() }
    });
    return res;
  }
  try{
    var last=rec[rec.length-1];
    if(MODE==="natural"){
      for(var d=addDays(parseYmd(rec[0]),1); ymd(d)<=last; d=addDays(d,1)){
        var D=ymd(d); if(!isOrderDay(d)) continue;
        if(rec.filter(function(k){return k<D}).length<14) continue;
        out=out.concat(score(full,D,activeProducts()));
      }
    } else {
      // launch: from every 3rd recorded day (the 8th on, until 10 days before the end), the product's first day with a sale
      var L0=rec.filter(function(k,i){ return i>=7&&i%3===1&&k<=ymd(addDays(parseYmd(last),-10)) });
      activeProducts().forEach(function(p){
        var sold=rec.filter(function(k){ var o=obsOf(p,k); return o.state==="sold" }), seen={};
        L0.forEach(function(c){
          var L=sold.filter(function(k){return k>=c})[0]; if(!L||seen[L]) return; seen[L]=1;     // a launch day is a day it sold
          if(sold.filter(function(k){return k<L}).length<5) return;          // it really sold before L: a real record to hide
          var data={}; keys.forEach(function(k){ var r=full[k]; if(k<L&&r.items&&r.items[p.id]){ r=JSON.parse(JSON.stringify(r)); delete r.items[p.id] } data[k]=r });
          for(var g=1, d2=addDays(parseYmd(L),1); g<=16; g++, d2=addDays(d2,1)){
            var D2=ymd(d2); if(D2>last) break; if(!isOrderDay(d2)) continue;
            var own=rec.filter(function(k){ return k>=L&&k<D2&&data[k]&&data[k].items&&hasSold(data[k].items[p.id]) }).length;
            if(own<1||own>13) continue;
            out=out.concat(score(data,D2,[p],"L"+L));
          }
        });
      });
    }
  } finally { window.covOvFor=keepCov; S.cfg.trackStock=keepTS; S.cfg.stockCountOn=keepSC; S.days=full; S.planDate=keepPD; relearn() }
  return JSON.stringify({rows:out, recorded:rec.length, from:rec[0], to:rec[rec.length-1], ms:Date.now()-t0, relearns:relearns});
})(${JSON.stringify(mode)},${JSON.stringify(variants)})`;

function metrics(rows) {
  let a = 0, e = 0, b = 0, ex = 0, sh = 0, shN = 0, ord = 0, n = 0, oa = 0;
  rows.forEach(r => { n++; a += r.act; e += Math.abs(r.exp - r.act); b += r.exp - r.act;
    if (r.ordered) { oa += r.act; ord += r.qty; if (r.qty > r.act) ex += r.qty - r.act; else if (r.act > r.qty) { sh += r.act - r.qty; shN++; } } });
  return { n, sold: a, WAPE: a > 0 ? e / a : null, MAE: n ? e / n : null, Bias: a > 0 ? b / a : null,
    orderedSold: oa, ordered: ord, excess: ex, short: sh, shortOrders: shN, fill: oa > 0 ? (oa - sh) / oa : null };
}
const pct = v => v == null ? '-' : (v * 100).toFixed(1) + '%';
const f1 = v => v == null ? '-' : v.toFixed(1);

(async () => {
  console.log('order backtest - ' + BRANCH + ' - ' + MODE + ' - variants ' + VARIANTS.join(',') + '\n');
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore' });
  let cdp;
  try {
    cdp = await cdpConnect();
    for (let i = 0; i < 80; i++) { if (await cdp.ev('!!(window.S&&S.ready&&S.ws)').catch(() => false)) break; await sleep(500); }
    await cdp.ev('openBranch(' + JSON.stringify(BRANCH) + ').then(function(){return 1})');
    for (let i = 0; i < 40; i++) { if (await cdp.ev('S.branchId===' + JSON.stringify(BRANCH) + '&&S.ready&&!S.demo').catch(() => false)) break; await sleep(250); }
    await sleep(600);
    if (PATCH) await cdp.ev(fs.readFileSync(PATCH, 'utf8') + '\n;1');
    const res = JSON.parse(await cdp.ev(IN_PAGE(MODE, VARIANTS)));
    const out = { branch: BRANCH, mode: MODE, ranAt: new Date().toISOString(), recorded: res.recorded, from: res.from, to: res.to, ms: res.ms, relearns: res.relearns, overall: {}, byAge: {}, perProduct: {} };
    const L = [];
    L.push('Order backtest - ' + BRANCH + ' - ' + MODE + ' - record ' + res.from + ' -> ' + res.to + ' (' + res.recorded + ' days with data) - ' + Math.round(res.ms / 1000) + ' s');
    L.push('expected vs sold over each window (WAPE, bias), then the suggested order vs sold for ordered items (excess, short, fill)');
    L.push('');
    L.push('variant'.padEnd(14) + 'windows  sold     WAPE    MAE    Bias     ordered  excess  short  shortOrders  fill');
    VARIANTS.forEach(v => {
      const m = out.overall[v] = metrics(res.rows.filter(r => r.v === v && !r.mat));
      L.push(v.padEnd(14) + String(m.n).padEnd(9) + f1(m.sold).padEnd(9) + pct(m.WAPE).padEnd(8) + f1(m.MAE).padEnd(7) + pct(m.Bias).padEnd(9) + f1(m.ordered).padEnd(9) + f1(m.excess).padEnd(8) + f1(m.short).padEnd(7) + String(m.shortOrders).padEnd(13) + pct(m.fill));
    });
    const mats = [...new Set(res.rows.filter(r => r.mat).map(r => r.pid))];
    if (mats.length) {
      L.push(''); L.push('-- materials (recipes), each against its own use over its windows, then the average share across ' + mats.length + ' materials');
      out.materials = {};
      VARIANTS.forEach(v => {
        let ex = 0, sh = 0, er = 0, k = 0;
        mats.forEach(id => { const m = metrics(res.rows.filter(r => r.v === v && r.pid === id)); if (!(m.sold > 0)) return; k++; ex += m.excess / m.sold; sh += m.short / m.sold; er += m.WAPE; });
        out.materials[v] = { materials: k, excessShare: ex / k, shortShare: sh / k, WAPE: er / k };
        L.push('  ' + v.padEnd(14) + 'WAPE ' + pct(er / k).padEnd(8) + 'excess ' + pct(ex / k).padEnd(8) + 'short ' + pct(sh / k) + '  (of each material use)');
      });
    }
    const ages = [[1, 1], [2, 3], [4, 6], [7, 13], [14, 9999]];
    L.push(''); L.push('-- by the product\'s own days of sales at order time');
    ages.forEach(([lo, hi]) => {
      VARIANTS.forEach(v => {
        const rs = res.rows.filter(r => r.v === v && r.n >= lo && r.n <= hi); if (!rs.length) return;
        const m = (out.byAge[lo + '-' + hi] = out.byAge[lo + '-' + hi] || {})[v] = metrics(rs);
        L.push(('  ' + lo + (hi > 999 ? '+' : '-' + hi) + ' ' + v).padEnd(22) + 'n ' + String(m.n).padEnd(5) + 'sold ' + f1(m.sold).padEnd(8) + 'WAPE ' + pct(m.WAPE).padEnd(8) + 'bias ' + pct(m.Bias).padEnd(8) + 'ordered ' + f1(m.ordered).padEnd(7) + 'excess ' + f1(m.excess).padEnd(7) + 'short ' + f1(m.short));
      });
    });
    L.push(''); L.push('-- per product (first variant / others): WAPE, excess/short');
    const names = [...new Set(res.rows.filter(r => !r.mat).map(r => r.name))];
    names.forEach(nm => {
      const per = {}; VARIANTS.forEach(v => { per[v] = metrics(res.rows.filter(r => r.v === v && r.name === nm)); });
      out.perProduct[nm] = per;
      L.push('  ' + nm + ': sold ' + f1(per[VARIANTS[0]].sold) + ' | ' + VARIANTS.map(v => v + ' ' + pct(per[v].WAPE) + ' ' + f1(per[v].excess) + '/' + f1(per[v].short)).join(' | '));
    });
    const dir = OUTDIR || path.join(ROOT, 'reports', 'orders-' + BRANCH + '-' + MODE + '-' + new Date().toISOString().slice(0, 10));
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
    console.log(now === realStamp ? 'real records untouched (same timestamp)' : 'note: the real record file changed during the run (the app was in use)');
  }
})().catch(e => { console.error('\nERROR: ' + (e && e.stack || e)); process.exit(1); });
