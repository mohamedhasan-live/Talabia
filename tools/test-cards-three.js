'use strict';
/*
 * 1.7.119 (owner, CHEZZZ تشيززز النرجس with المخزون on: two cards a row and a lot of empty space) — the order cards
 * stand three a row on a wide window whether المخزون is on or off, and stay clear:
 *   - المخزون and اطلب side by side, smaller (lower boxes, narrower − / + buttons), the number still fits in full
 *   - a tighter card; the name line, the alert strip, last week / last month, the day bars and the i span the card
 *     (the i at the far edge, no empty half)
 *   - boxes level across a row; a narrower window falls back to two, then one; المخزون off stays three
 * Display only. A throwaway profile, a synthetic shop.
 *
 *   node tools/test-cards-three.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-three-'));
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
  console.log('three cards a row, profile ' + PROFILE + '\n');
  proc = launch();
  const cdp = await connect((await target()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  // these checks measure the page at a given window width; the side menu (open by default since 1.7.280) is closed so the page has the whole width
  await cdp.evaluate('(function(){ try{ localStorage.setItem("talabia.sbOpen.v1","0") }catch(e){} if(window.sbOpen) sbOpen(false); return 1 })()');
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false', 'the sample catalogue');
  const ev = async (x) => JSON.parse(await cdp.evaluate('JSON.stringify(' + x + ')'));
  // sizes below are in the page's own px: the whole page is zoomed to the window (reference 1536 wide)
  // seven products, long names and a big number (2474 like كور سينابون), المخزون on
  await cdp.evaluate(`(function(){
    var names=["كيكة اختبار بالشوكولاتة والبندق","تشيززز البيكان","صوص اختبار","قهوة امريكي","كور سينابون","رول اختبار","كوكيز اختبار"];
    S.products=names.map(function(n,i){ return {id:"P"+i,name:n,shelfLife:i===2?1:3,packSize:1,moq:0,active:true,unit:"حبة",aliases:[]} });
    S.days={}; S.imports=[]; S.events=[]; S.stock={}; S.orders={}; S.counts={}; S.overrides={P4:2474}; S.matOv={};
    S.cfg.trackStock=true; var dw=today().getDay(); S.cfg.orderDays=[dw,(dw+3)%7].sort();
    for(var i=1;i<=49;i++){ var d=addDays(today(),-i), k=ymd(d), it={};
      S.products.forEach(function(p,j){ it[p.id]={sold:(j+2)*3+(i%4),waste:0,stockout:false} });
      S.days[k]={date:k, items:it, closed:true}; S.imports.push({id:"t"+k,from:k,to:k,complete:true,mode:"replace",hash:""}); }
    S.cat=emptyCat(curBrandKey());
    relearn(); S.tab="order"; S.planDate=null; render(); return 1 })()`);
  const openPane = async (k) => cdp.evaluate(`(function(){ var b=document.querySelector('.paneSec[data-g="order"][data-s="${k}"]'); if(b&&!b.classList.contains("on")) b.click(); return 1 })()`);
  const size = async (w) => { await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(350); };
  // the columns the stylesheet sets (tidyGrids may split them inline to share a short last line; read without that)
  const COLS = `(function(){ var g=document.querySelector('#view .pane:not([hidden]) .rows:not(#mtoNote)'); if(!g) return 0; if(getComputedStyle(g).display!=="grid") return 1;
    var st=g.style.gridTemplateColumns; g.style.gridTemplateColumns=''; var n=getComputedStyle(g).gridTemplateColumns.split(' ').length; g.style.gridTemplateColumns=st; return n })()`;
  await size(1600); await openPane('products'); await sleep(400);

  console.log('--- المخزون on ---');
  for (const w of [1920, 1600, 1366, 1280]) { await size(w); const c = await ev(COLS); check('three cards a row on a ' + w + 'px window', c === 3, c); }
  await size(1100); { const c = await ev(COLS); check('a 1100px window falls back to two', c === 2, c); }
  await size(800); { const c = await ev(COLS); check('an 800px window: one a row', c === 1, c); }

  for (const w of [1600, 1280]) {
    await size(w);
    const m = await ev(`(function(){ var r=document.querySelector('#view .row[data-pid="P4"]'); if(!r) return {none:1};
      var cs=getComputedStyle(r), padL=parseFloat(cs.paddingLeft), padR=parseFloat(cs.paddingRight), rb=r.getBoundingClientRect(), inL=rb.left+padL+1, inR=rb.right-padR-1;
      var sb=r.querySelector('.stockbox'), qb=r.querySelector('.qtybox'), st=qb.querySelector('.stepper'), qi=qb.querySelector('.qtyIn'), si=sb.querySelector('input'), bt=st.querySelector('button');
      var z=asstZoom(), B=function(e){ var b=e.getBoundingClientRect(); return {l:Math.round(b.left/z), r:Math.round(b.right/z), t:Math.round(b.top/z), w:Math.round(b.width/z), h:Math.round(b.height/z)} };   // in the page's own px (the page is zoomed to the window)
      var full=function(sel){ var e=r.querySelector(sel); if(!e||!e.getClientRects().length) return null; var b=e.getBoundingClientRect(); return b.left<=inL+1&&b.right>=inR-1 };
      var why=r.querySelector('.cover .whyMore > summary'), wb=why&&why.getBoundingClientRect();
      var rtl=getComputedStyle(r).direction==="rtl";
      return {pad:[parseFloat(cs.paddingTop),padR], gap:parseFloat(cs.rowGap), card:B(r), sb:B(sb), qb:B(qb), stepH:B(st).h, btnW:B(bt).w, inH:B(si).h, qi:{sw:qi.scrollWidth, cw:qi.clientWidth, v:qi.value},
        rhead:full('.rhead'), ctl:full('.ctl'), sim:full('.sim'), cover:full('.cover'),
        whyEdge: wb? Math.round((rtl? wb.left-(rb.left+padL) : (rb.right-padR)-wb.right)/z) : -1,
        simSep:[].filter.call(r.querySelectorAll('.sim .simSep'),function(x){return x.getClientRects().length}).length } })()`);
    console.log('  ' + w + 'px ' + J({ card: m.card, sb: m.sb, qb: m.qb, stepH: m.stepH, btnW: m.btnW }));
    check(w + 'px: المخزون and اطلب side by side, the same height and width', m.sb.t === m.qb.t && Math.abs(m.sb.w - m.qb.w) <= 2 && (m.sb.r <= m.qb.l || m.qb.r <= m.sb.l), J([m.sb, m.qb]));
    check(w + 'px: compact boxes (lower than 50px, the − / + narrower than 40px)', m.stepH <= 44 && m.inH <= 44 && m.stepH === m.inH && m.btnW < 40, J([m.stepH, m.inH, m.btnW]));
    check(w + 'px: 2474 fits in its box in full', m.qi.v === '2474' && m.qi.sw <= m.qi.cw, J(m.qi));
    check(w + 'px: the name line, the boxes, the bars line span the card', m.rhead && m.ctl && m.cover, J(m));
    check(w + 'px: last week / last month one under the other (no dangling dot), on the bars line (1.7.123)', m.sim !== null && m.simSep === 0, J(m));
    check(w + 'px: the i at the far edge of the card (no empty half)', m.whyEdge >= -3 && m.whyEdge <= 6, m.whyEdge);
    check(w + 'px: a tighter card (padding 14 / 16px, 10px between its parts)', m.pad[0] <= 14 && m.pad[1] <= 16 && m.gap <= 10, J([m.pad, m.gap]));
  }
  await size(1600);
  const lineUp = await ev(`(function(){ var rows=[].filter.call(document.querySelectorAll('#view .pane:not([hidden]) .rows > .row'),function(r){return r.getClientRects().length});
    var by={}; rows.forEach(function(r){ var t=Math.round(r.getBoundingClientRect().top); (by[t]=by[t]||[]).push(r) });
    var worst=0, full=0; Object.keys(by).forEach(function(t){ var g=by[t]; if(g.length<2) return; if(g.length===3) full++;
      var tops=g.map(function(r){ return Math.round(r.querySelector('.ctl').getBoundingClientRect().top) }); worst=Math.max(worst, Math.max.apply(null,tops)-Math.min.apply(null,tops)) });
    return {worst:worst, full:full} })()`);
  check('cards of a row: the boxes level (worst ' + lineUp.worst + 'px)', lineUp.full >= 1 && lineUp.worst <= 1, J(lineUp));
  await size(1100);
  const two = await ev(`(function(){ var r=document.querySelector('#view .row[data-pid="P4"]'), st=r.querySelector('.stepper'); return Math.round(st.getBoundingClientRect().height/asstZoom()) })()`);
  check('two a row (1100px): the large boxes as before', two === 50, two);

  console.log('\n--- المخزون off ---');
  await size(1600);
  await cdp.evaluate('S.cfg.trackStock=false; saveCfg(); render(); 1'); await openPane('products'); await sleep(300);
  { const c = await ev(COLS); check('three cards a row on a 1600px window', c === 3, c); }
  await size(1100); { const c = await ev(COLS); check('…1100px falls back to two', c === 2, c); }
  await size(1600);

  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e) + '\npage errors: ' + pageErrors.join(' | ')); try { if (proc) proc.kill(); } catch (x) { /* gone */ } process.exit(1); });
