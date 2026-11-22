'use strict';
/*
 * 1.7.120 (owner): the i panel on an order card
 *   - opens that card alone: the other cards on its line keep their height (they used to stretch with it)
 *   - the i stays where it is: a click opens the panel below, a second click closes it
 *   - the days of the window stand side by side (a few compact columns), not a long list one under the other
 * Display only. A throwaway profile, a synthetic shop.
 *
 *   node tools/test-why-panel.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-whyp-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const EXE = process.env.DAFTAR_EXE || null;

let pass = 0, fail = 0;
const pageErrors = [];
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
      if (msg.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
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
const J = JSON.stringify;
let proc = null;

(async () => {
  console.log('the i panel, profile ' + PROFILE + '\n');
  proc = launch();
  const cdp = await connect((await target()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  // window-width checks: the side menu (open by default since 1.7.280) is closed so the page has the whole width
  await cdp.evaluate('(function(){ try{ localStorage.setItem("talabia.sbOpen.v1","0") }catch(e){} if(window.sbOpen) sbOpen(false); return 1 })()');
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false', 'the sample catalogue');
  const ev = async (x) => JSON.parse(await cdp.evaluate('JSON.stringify(' + x + ')'));
  await cdp.evaluate(`(function(){
    var names=["كيكة اختبار بالشوكولاتة والبندق","تشيززز البيكان","صوص اختبار","قهوة امريكي","كور سينابون","رول اختبار","كوكيز اختبار"];
    S.products=names.map(function(n,i){ return {id:"P"+i,name:n,shelfLife:i===2?1:3,packSize:1,moq:0,active:true,unit:"حبة",aliases:[]} });
    S.days={}; S.imports=[]; S.events=[]; S.stock={}; S.orders={}; S.counts={}; S.overrides={}; S.matOv={};
    S.cfg.trackStock=true; var dw=today().getDay(); S.cfg.orderDays=[dw,(dw+3)%7].sort();
    for(var i=1;i<=49;i++){ var d=addDays(today(),-i), k=ymd(d), it={};
      S.products.forEach(function(p,j){ it[p.id]={sold:(j+2)*3+(i%4),waste:0,stockout:false} });
      S.days[k]={date:k, items:it, closed:true}; S.imports.push({id:"t"+k,from:k,to:k,complete:true,mode:"replace",hash:""}); }
    S.cat=emptyCat(curBrandKey());
    relearn(); S.tab="order"; S.planDate=null; render(); return 1 })()`);
  const openPane = async (k) => cdp.evaluate(`(function(){ var b=document.querySelector('.paneSec[data-g="order"][data-s="${k}"]'); if(b&&!b.classList.contains("on")) b.click(); return 1 })()`);
  const size = async (w) => { await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(350); };
  // every visible card of the products grid: its box, the i's box, the boxes' top; in the page's own px
  const SNAP = `(function(){ var z=asstZoom(), B=function(e){ if(!e||!e.getClientRects().length) return null; var b=e.getBoundingClientRect(); return {l:Math.round(b.left/z), t:Math.round(b.top/z), w:Math.round(b.width/z), h:Math.round(b.height/z), b:Math.round(b.bottom/z)} };
    var o={}; [].forEach.call(document.querySelectorAll('#view .pane:not([hidden]) .rows:not(#mtoNote) > .row[data-pid]'),function(r){ o[r.dataset.pid]={card:B(r), i:B(r.querySelector('.whyMore > summary')), ctl:B(r.querySelector('.ctl'))} }); return o })()`;
  const clickI = (pid) => cdp.evaluate(`(function(){ document.querySelector('#view .pane:not([hidden]) .rows:not(#mtoNote) > .row[data-pid="${pid}"] .whyMore > summary').click(); return 1 })()`);
  const panel = (pid) => ev(`(function(){ var r=document.querySelector('#view .pane:not([hidden]) .rows:not(#mtoNote) > .row[data-pid="${pid}"]'), d=r.querySelector('.whyMore'), days=[].filter.call(r.querySelectorAll('.whyDay'),function(x){return x.getClientRects().length});
    var tops={}; days.forEach(function(x){ if(x.offsetHeight>0) tops[Math.round(x.getBoundingClientRect().top)]=1 });
    var p=r.querySelector('.whyBody'), z=asstZoom(), vis=!!(p&&p.offsetHeight>0&&getComputedStyle(p).display!=='none');
    return {open:!!d.open, days:days.length, lines:Object.keys(tops).length, shown:vis, h:vis?Math.round(p.getBoundingClientRect().height/z):0, text:p?p.textContent:''} })()`);
  await size(1600); await openPane('products'); await sleep(400);

  for (const [label, setup] of [['stock on', null], ['stock off', 'S.cfg.trackStock=false; saveCfg(); render(); 1']]) {
    console.log('--- ' + label + ' ---');
    if (setup) { await cdp.evaluate(setup); await openPane('products'); await sleep(300); }
    for (const w of [1600, 1100]) {
      await size(w);
      const a = await ev(SNAP);
      if (process.env.DBG) console.log('DBG', J(await panel('P0')).slice(0,200), J(await ev(`[].map.call(document.querySelectorAll('#view .row[data-pid="P0"]'),function(r){return [r.closest('.pane')&&r.closest('.pane').dataset.s, r.offsetHeight, !!r.querySelector('details[open]')]})`)));
      const line = Object.keys(a).filter(k => a[k].card.t === a.P0.card.t && k !== 'P0');
      const below = Object.keys(a).filter(k => a[k].card.t > a.P0.card.t);
      await clickI('P0'); await sleep(450);
      const b = await ev(SNAP), pa = await panel('P0');
      check(w + 'px ' + label + ': the i opens the panel', pa.open && pa.shown, J(pa));
      check(w + 'px ' + label + ': the card opened grows', b.P0.card.h > a.P0.card.h + 40, J([a.P0.card, b.P0.card]));
      check(w + 'px ' + label + ': its neighbours on the line keep their height (' + line.join(',') + ')', line.length >= 1 && line.every(k => Math.abs(b[k].card.h - a[k].card.h) <= 1 && b[k].card.t === a[k].card.t), J(line.map(k => [k, a[k].card.h, b[k].card.h])));
      check(w + 'px ' + label + ': the i does not move when the panel opens', Math.abs(b.P0.i.l - a.P0.i.l) <= 1 && Math.abs(b.P0.i.t - a.P0.i.t) <= 1, J([a.P0.i, b.P0.i]));
      check(w + 'px ' + label + ': the next line starts below the opened card (no overlap)', below.length >= 1 && below.every(k => b[k].card.t >= b.P0.card.b + 8), J(below.map(k => [k, b[k].card.t, b.P0.card.b])));
      check(w + 'px ' + label + ': the days stand side by side (' + pa.days + ' days on ' + pa.lines + ' line(s))', pa.days >= 2 && pa.lines < pa.days && pa.lines <= Math.ceil(pa.days / 2), J(pa));
      check(w + 'px ' + label + ': the panel is short (' + pa.h + 'px)', pa.h > 0 && pa.h <= 420, pa.h);
      check(w + 'px ' + label + ': no guillemets in the panel', !/[«»]/.test(pa.text), pa.text.slice(0, 200));
      await clickI('P0'); await sleep(450);
      const c = await ev(SNAP), pc = await panel('P0');
      check(w + 'px ' + label + ': a second click closes it, the card back to its height', !pc.open && !pc.shown && Math.abs(c.P0.card.h - a.P0.card.h) <= 1, J([pc.open, pc.shown, a.P0.card, c.P0.card]));
      check(w + 'px ' + label + ': the i still in the same place after closing', Math.abs(c.P0.i.l - a.P0.i.l) <= 1 && Math.abs(c.P0.i.t - a.P0.i.t) <= 1, J([a.P0.i, c.P0.i]));
      const lv = Object.keys(c).filter(k => c[k].card.t === c.P0.card.t).map(k => c[k].ctl.t);
      check(w + 'px ' + label + ': the boxes still level across the line', Math.max(...lv) - Math.min(...lv) <= 1, J(lv));
      // a card on the second line opens alone too
      const top2 = Math.min(...below.map(x => a[x].card.t)), second = below.filter(k => a[k].card.t === top2);
      if (second.length >= 2) {
        const d0 = await ev(SNAP); await clickI(second[0]); await sleep(450); const d1 = await ev(SNAP);
        check(w + 'px ' + label + ': a second-line card opens alone', second.slice(1).every(k => Math.abs(d1[k].card.h - d0[k].card.h) <= 1) && d1[second[0]].card.h > d0[second[0]].card.h + 40, J(second.map(k => [k, d0[k].card.h, d1[k].card.h])));
        await clickI(second[0]); await sleep(400);
      }
    }
    // one a row (a narrow window): the i stays put too
    await size(800);
    { const a = await ev(SNAP); await clickI('P1'); await sleep(450); const b = await ev(SNAP), pa = await panel('P1');
      check('800px ' + label + ': opens below, the i in place', pa.shown && Math.abs(b.P1.i.l - a.P1.i.l) <= 1 && Math.abs(b.P1.i.t - a.P1.i.t) <= 1, J([a.P1.i, b.P1.i]));
      await clickI('P1'); await sleep(300); }
    await size(1600);
  }

  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e) + '\npage errors: ' + pageErrors.join(' | ')); try { if (proc) proc.kill(); } catch (x) { /* gone */ } process.exit(1); });
