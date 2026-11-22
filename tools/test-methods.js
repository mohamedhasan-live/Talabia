'use strict';
const { shown, shownRe } = require('./shown-ar');
/*
 * Forecast methods (1.7.111), on the real page with synthetic days in a throwaway profile:
 *   the methods against independent calculations; confirmed zeros vs missing data; fmPick only on a clear repeated win;
 *   the replay never reads ahead and puts everything back; forecast() = the current forecast unless a product's own
 *   replay chose the allowed method; the accuracy shown; the order card and لماذا؟; تحليل رشيد (rising, falling,
 *   anomalies, order more/less) and what Rasheed is sent (aggregates of this branch only).
 *
 *   node tools/test-methods.js            (dev build)
 *   DAFTAR_EXE=...Talabia.exe node tools/test-methods.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-methods-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const EXE = process.env.DAFTAR_EXE || null;

let pass = 0, fail = 0;
const pageErrors = [], dialogs = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 400) : '')); }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function launch() {
  const args = EXE ? ['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT]
                   : ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT];
  return spawn(EXE || ELECTRON, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
}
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
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
      if (msg.method === 'Runtime.exceptionThrown') { const d = msg.params.exceptionDetails; pageErrors.push(d.exception && d.exception.description || d.text); }
      if (msg.method === 'Page.javascriptDialogOpening') { dialogs.push(msg.params.message); send('Page.handleJavaScriptDialog', { accept: true }); }
    });
    ws.addEventListener('error', reject);
    ws.addEventListener('open', () => {
      const evaluate = async (expression) => {
        const r = await Promise.race([send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }),
          sleep(20000).then(() => { throw new Error('the page stopped answering: ' + expression.slice(0, 80)); })]);
        if (r.result && r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'evaluate threw');
        return r.result.result.value;
      };
      resolve({ send, evaluate, close: () => ws.close() });
    });
  });
}
async function waitFor(cdp, expr, label, ms = 20000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { try { if (await cdp.evaluate('!!(' + expr + ')')) return true; } catch (e) { /* reloading */ } await sleep(200); }
  throw new Error('timed out waiting for ' + label);
}
const { killOrphans } = require('./orphans');
const J = JSON.stringify;

// A stand-in OpenAI-compatible service on this computer (test runs only): what Rasheed is sent is captured here.
const http = require('http');
const seen = [];
let reply = 'ok';
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    let j = null; try { j = JSON.parse(body); } catch (e) { /* not json */ }
    seen.push({ url: req.url, headers: req.headers, body: j });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'cmpl_test', model: j && j.model, choices: [{ index: 0, message: { role: 'assistant', content: typeof reply === 'function' ? reply(j) : reply }, finish_reason: 'stop' }] }));
  });
});

// an independent damped Holt (alpha .3, beta .1, phi .9; level starts at the mean of the first three)
function holt(v, h) {
  let l = (v[0] + v[1] + v[2]) / 3, t = 0;
  for (let i = 3; i < v.length; i++) { const lp = l; l = 0.3 * v[i] + 0.7 * (l + 0.9 * t); t = 0.1 * (l - lp) + 0.9 * 0.9 * t; }
  let d = 0; for (let j = 1; j <= h; j++) d += Math.pow(0.9, j);
  return Math.max(0, l + d * t);
}

(async () => {
  killOrphans();
  process.on('exit', killOrphans);
  await new Promise(r => mock.listen(0, '127.0.0.1', r));
  process.env.DAFTAR_AI_BASE_URL = 'http://127.0.0.1:' + mock.address().port;
  console.log('forecast methods test, profile ' + PROFILE + '\n');
  const proc = launch();
  const cdp = await connect((await target()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false', 'the sample catalogue');
  const ev = async (x) => JSON.parse(await cdp.evaluate('(async function(){ return JSON.stringify(await (' + x + ')) })()'));

  // 35 covered days up to yesterday. H climbs steadily, F is flat, A is flat with one spike; G is absent on day -3
  // (a covered day: a confirmed 0); day -20 has no import at all (missing data); in memory only.
  await cdp.evaluate(`(function(){
    window.today=function(){ return new Date(2026,9,20) };
    S.products=[{id:"H",name:"صنف صاعد",shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة"},
                {id:"F",name:"صنف ثابت",shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة"},
                {id:"A",name:"صنف بقفزة",shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة"},
                {id:"G",name:"صنف يغيب",shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة"},
                {id:"U",name:"صنف قفز مستواه",shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة"}];
    S.days={}; S.imports=[]; S.events=[]; S.orders={}; S.stock={};
    for(var i=35;i>=1;i--){
      var k=ymd(addDays(today(),-i)), it={};
      it.H={sold:Math.round(2+(35-i)*0.6),waste:0,stockout:false};
      it.F={sold:6,waste:0,stockout:false};
      it.A={sold:i===5?40:4,waste:0,stockout:false};
      it.U={sold:i<=7?10:3,waste:0,stockout:false};             // 3 a day, then 10 a day for the last week
      if(i!==3&&i!==20) it.G={sold:3,waste:0,stockout:false};   // day -20 has no import: G absent there is missing, not 0
      S.days[k]={date:k,items:it};
      if(i!==20) S.imports.push({id:"t"+i,from:k,to:k,complete:true,mode:"replace",hash:""});
    }
    relearn(); return 1 })()`);
  const P = (id) => `S.products.filter(function(x){return x.id===${J(id)}})[0]`;

  console.log('--- the methods, on what was known before the day ---');
  check('FMETHODS.allow is what the backtest proved on both brands: the damped smoothing only', J(await ev('FMETHODS.allow')) === J(['holt']), await ev('FMETHODS.allow'));
  const ser = await ev(`fmSeries(${P('G')}, ymd(addDays(today(),-2))).map(function(x){return [x.k,x.q]})`);
  const k3 = await ev('ymd(addDays(today(),-3))'), k20 = await ev('ymd(addDays(today(),-20))'), k2 = await ev('ymd(addDays(today(),-2))');
  check('a covered day the product is absent from is a confirmed 0 in its series', ser.some(x => x[0] === k3 && x[1] === 0), J(ser.slice(-3)));
  check('a day with no import is missing data, not a zero, and the target day is never in it', !ser.some(x => x[0] === k20) && !ser.some(x => x[0] >= k2));
  const h = await ev(`(function(){ var p=${P('H')}, d=today(), s=fmSeries(p,ymd(d)); return {f:fmHolt(p,d,s), v:s.map(function(x){return x.q/fmSeas(x.d)}), seas:fmSeas(d), gap:Math.round((d-s[s.length-1].d)/864e5)} })()`);
  const hInd = holt(h.v, h.gap) * h.seas;
  check('damped exponential smoothing matches an independent calculation', Math.abs(h.f - hInd) < 1e-9, h.f + ' vs ' + hInd);
  const dw = await ev(`(function(){ var p=${P('F')}, d=today(), s=fmSeries(p,ymd(d)), cur=forecastCur(p,d); return {f:fmDow(p,d,cur,s), cur:cur,
     same:s.filter(function(x){return x.d.getDay()===d.getDay()}).slice(-4).reverse().map(function(x){return x.q/(payFactor(x.d)||1)}), adj:payFactor(d)} })()`);
  const Wt = [1, 0.8, 0.6, 0.4]; let sw = 0, sq = 0; dw.same.forEach((q, i) => { sw += Wt[i]; sq += Wt[i] * q; });
  check('the weekday average matches an independent calculation (4 same weekdays, pulled toward the current by 1)', Math.abs(dw.f - (sq * dw.adj + dw.cur) / (sw + 1)) < 1e-9, dw.f);

  console.log('\n--- fmPick: only a clear, repeated win replaces the current forecast ---');
  const row = (a, cur, holt) => ({ k: '2026-01-01', a, f: { cur, holt, dow: cur, sim: cur, trim: cur, occ: cur, blend: cur } });
  const six = Array.from({ length: 6 }, () => row(5, 8, 5));
  const pick = async (rows, allow) => ev(`fmPick(${J(rows)},${J(allow)})`);
  check('fewer than 7 scored days: the current forecast', (await pick(six, ['holt'])).m === 'cur');
  check('7 days, smoothing 100% closer: smoothing', (await pick(six.concat([row(5, 8, 5)]), ['holt'])).m === 'holt');
  check('…but not when it is not allowed', (await pick(six.concat([row(5, 8, 5)]), [])).m === 'cur');
  check('a win under 10% keeps the current forecast', (await pick(Array.from({ length: 8 }, () => row(5, 7, 6.85)), ['holt'])).m === 'cur');
  const pk = await pick(Array.from({ length: 20 }, (x, i) => i < 6 ? row(5, 5, 9) : row(5, 8, 5)), ['holt']);
  check('only the last 14 days count', pk.m === 'holt' && pk.n === 14, J(pk));

  console.log('\n--- the replay never reads ahead, and puts everything back ---');
  const leak = await ev(`(function(){ var full=S.days, keepEv=window.eventFactor, D=ymd(addDays(today(),-6)), next=ymd(addDays(today(),-5));
    var a=fmReplay(1,next); var bent=JSON.parse(JSON.stringify(full)); Object.keys(bent).forEach(function(k){ if(k>=D) Object.keys(bent[k].items).forEach(function(p){ bent[k].items[p].sold=bent[k].items[p].sold*10+7 }) });
    S.days=bent; var b=fmReplay(1,next); S.days=full; relearn();
    var same=Object.keys(a).every(function(pid){ return Object.keys(a[pid][0].f).every(function(m){ return Math.abs(a[pid][0].f[m]-b[pid][0].f[m])<1e-9 }) });
    var c=fmReplay(3); return {same:same, D:a.H[0].k===D, back:S.days===full&&window.eventFactor===keepEv, actualFromDay:a.F[0].a===6, n:Object.keys(c).length} })()`);
  check('changing every day on or after D (x10+7) moves no method\'s forecast for D', leak.same && leak.D, J(leak));
  check('the replay scores the real actual of D and puts the records and the occasion factor back', leak.back && leak.actualFromDay, J(leak));

  console.log('\n--- forecast(): the chosen method per product, the current one otherwise ---');
  const fc = await ev(`(function(){ FMETHODS.allow=[]; FM.dirty=true; var d=addDays(today(),1), ids=["H","F","A","G"];
    var off=ids.map(function(id){ var p=${P('X').replace('"X"', 'id')}; return [forecast(p,d), forecastCur(p,d)] });
    FMETHODS.allow=["holt"]; FM.dirty=true; var t0=Date.now(); fmEnsure(); var ms=Date.now()-t0;
    var on=ids.map(function(id){ var p=${P('X').replace('"X"', 'id')}; return {m:FM.pick[id]&&FM.pick[id].m, f:forecast(p,d), cur:forecastCur(p,d), holt:fmHolt(p,d,fmSeries(p,ymd(d)))} });
    return {off:off, on:on, ms:ms} })()`);
  check('with nothing allowed, forecast() is the current forecast exactly, every product', fc.off.every(x => x[0] === x[1]), J(fc.off));
  check('the climbing product is moved to the smoothing (it lags behind the climb)', fc.on[0].m === 'holt' && Math.abs(fc.on[0].f - fc.on[0].holt) < 1e-9 && fc.on[0].f !== fc.on[0].cur, J(fc.on[0]));
  check('the flat product keeps the current forecast exactly', fc.on[1].m === 'cur' && fc.on[1].f === fc.on[1].cur, J(fc.on[1]));
  check('choosing takes well under 2 s here (' + fc.ms + ' ms)', fc.ms < 2000);
  const acc = await ev(`(function(){ var R=FM.rows.H.slice(-28), pk=FM.pick.H, e=0, a=0; R.forEach(function(r){ e+=Math.abs(r.f[pk.m]-r.a); a+=r.a }); return {mine:accuracyOf("H",28), want:Math.max(0,1-e/a), n:R.length} })()`);
  check('the accuracy shown is the chosen method\'s, replayed on covered days (1 - WAPE)', acc.mine && Math.abs(acc.mine.acc - acc.want) < 1e-9 && acc.mine.n === acc.n, J(acc));

  console.log('\n--- on screen: accuracy on the order card, and لماذا؟ says which method and why ---');
  await cdp.evaluate('S.tab="order"; render(); 1');
  await waitFor(cdp, 'document.querySelector(\'.row[data-pid="H"]\')', 'the order cards');
  const card = await ev(`(function(){ var r=document.querySelector('.row[data-pid="H"]'), f=document.querySelector('.row[data-pid="F"]'); return {h:r.innerText, why:(r.querySelector(".whyMore")||{}).textContent||"", f:(f.querySelector(".whyMore")||{}).textContent||"", chip:!!r.querySelector(".accChip")} })()`);
  check('the card shows the forecast accuracy', card.chip && shownRe('دقّة التوقّع \\d+٪').test(card.h), card.h.slice(0, 300));
  check('لماذا؟ names the smoothing and how much closer it was', shownRe('التمهيد الأسّي').test(card.why) && shownRe('أدقّ من الطريقة الحالية بـ\\d+٪').test(card.why), card.why.slice(-400));
  check('لماذا؟ of a product on the current method says the others were measured and not better', /الطريقة الحالية/.test(card.f) && shownRe('لم تكن أدقّ').test(card.f), card.f.slice(-300));

  console.log('\n--- تحليل رشيد: what rises, what falls, anomalies, more or less — from the record ---');
  const si = await ev('smartInsight()');
  check('the product whose level jumped (3 → 10 a day) is listed as rising', si.rising.some(x => x.name === 'صنف قفز مستواه'), J(si.rising.map(x => x.name)));
  check('one spike day alone does not make a product rising (anomaly days are left out of the comparison)', !si.rising.some(x => x.name === 'صنف بقفزة'), J(si.rising.map(x => x.name)));
  check('the flat product is neither rising nor falling', !si.rising.concat(si.falling).some(x => x.name === 'صنف ثابت'));
  const k5 = await ev('ymd(addDays(today(),-5))');
  check('the one-day spike (40 against about 4) is an anomaly with its date', si.anomalies.some(x => x.name === 'صنف بقفزة' && x.date === k5 && x.actual === 40), J(si.anomalies));
  check('a product sold under its forecast again and again is flagged order more (no quantity)', si.more.some(x => x.name === 'صنف قفز مستواه') && si.more.every(x => x.qty === undefined), J(si.more));
  const sum = await ev('rasheedSummary()'), sumTxt = J(sum);
  check('the summary for Rasheed holds aggregates only: no ids, no file names, no e-mails, no daily rows', sumTxt.indexOf('"H"') < 0 && !/xlsx|@|"items"|"days":\{/.test(sumTxt) && Array.isArray(sum.products) && sum.products[0].last7 != null, sumTxt.slice(0, 300));
  check('…and this branch only (never another branch or brand)', !('branches' in sum) && sum.branch && typeof sum.branch.name === 'string');

  await cdp.evaluate('AN.lv="branch"; S.tab="stats"; render(); 1');
  await waitFor(cdp, 'document.querySelector(\'.paneSec[data-s="smart"]\')', 'the analysis section');
  await cdp.evaluate('(function(){ var b=document.querySelector(\'.paneSec[data-s="smart"]\'); if(!b.classList.contains("on")) b.click(); return 1 })()');
  const sec = await ev('(function(){ var x=document.getElementById("smartSec"); return x?x.parentNode.innerText:"" })()');
  check('the analysis screen has تحليل رشيد with rising, anomalies and order more/less', /يرتفع/.test(sec) && shownRe('شاذّ').test(sec) && /صنف قفز مستواه/.test(sec) && /قد يحتاج زيادة/.test(sec), sec.slice(0, 400));

  const base = process.env.DAFTAR_AI_BASE_URL + '/v1';
  const cfg = await ev(`window.desktop.aiSetConfig({provider:"custom", baseURL:${J(base)}, model:"test-model", key:"test-compat-key-123"})`);
  await cdp.evaluate('S.aiState=null; aiLoadState(); 1');
  await waitFor(cdp, 'S.aiState && S.aiState.enabled', 'Rasheed connected');
  reply = 'صنف صاعد يرتفع.';
  await cdp.evaluate('render(); 1');
  await waitFor(cdp, 'document.getElementById("smartAsk")', 'the Rasheed button');
  const n0 = seen.length;
  await cdp.evaluate('document.getElementById("smartAsk").click(); 1');
  await waitFor(cdp, 'S.ai && S.ai.where==="smart" && !S.ai.busy', 'Rasheed\'s analysis');
  const rq = seen[seen.length - 1], content = rq ? J(rq.body.messages) : '';
  check('one request, carrying the aggregated summary only (not the full app context)', cfg.ok && seen.length === n0 + 1 && /smartSummary/.test(content) && !/next7Days|nextOrder|dataQuality/.test(content), content.slice(0, 300));
  check('Rasheed is told not to set quantities', /لا تقترح أرقام كميات|كمّيات/.test(content));
  const ans = await ev('(document.querySelector(\'.aiInline[data-where="smart"]\')||{}).innerText||""');
  check('his answer appears under the section, its numbers checked', /صنف صاعد يرتفع/.test(ans), ans);

  cdp.close(); proc.kill(); mock.close(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e)); process.exit(1); });
