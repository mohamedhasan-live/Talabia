'use strict';
/*
 * 1.7.122 (owner, CANELÉS كانوليه النرجس: the materials cards kept the old layout, اطلب half width in the middle, the
 * day bars small in a corner): ONE order card for the products, the made-to-order products and the materials, with
 * المخزون on or off. The same parts in the same order, three a row (two, then one on narrower windows), one box spans
 * the card, two boxes side by side, the bars fill the line beside the i, last week / last month stacked, the same box
 * heights and name size on every list.
 * Display only. A throwaway profile, a synthetic shop.
 *
 *   node tools/test-card-shared.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-shared-'));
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
  console.log('one order card everywhere, profile ' + PROFILE + '\n');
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
  // three ready products, three made to order, a coffee box ordered as a product (مجمّع) and three materials
  await cdp.evaluate(`(function(){
    var P=function(id,n,mto){ return {id:id,name:n,shelfLife:3,packSize:1,moq:0,active:true,unit:mto?"كوب":"حبة",aliases:[],mto:!!mto} };
    S.products=[P("X","كيكة اختبار بالشوكولاتة"),P("X1","تشيز كيك اختبار"),P("X2","رول اختبار"),P("Y","لاتيه اختبار",1),P("Z","امريكانو اختبار",1),P("W","موكا اختبار",1)];
    S.days={}; S.imports=[]; S.events=[]; S.stock={}; S.orders={}; S.counts={}; S.overrides={}; S.matOv={};
    S.cfg.trackStock=false; var dw=today().getDay(); S.cfg.orderDays=[dw,(dw+3)%7].sort();
    for(var i=1;i<=49;i++){ var d=addDays(today(),-i), k=ymd(d), it={};
      S.products.forEach(function(p,j){ it[p.id]={sold:3+j+(i%4),waste:0,stockout:false} });
      S.days[k]={date:k, items:it, closed:true}; S.imports.push({id:"t"+k,from:k,to:k,complete:true,mode:"replace",hash:""}); }
    S.cat=emptyCat(curBrandKey());
    S.cat.items=[{id:"M",name:"قهوة اختبار مجمعة",unit:"بوكس",shelfLife:4,active:true,asProduct:true},
                 {id:"G",name:"صوص اختبار",unit:"جرام",shelfLife:5,active:true},
                 {id:"H",name:"كريمة اختبار",unit:"جرام",shelfLife:3,active:true},
                 {id:"K",name:"ورد اختبار",unit:"قطعة",shelfLife:6,active:true}];
    ["Y","Z","W"].forEach(function(id,j){ var p=S.products.filter(function(x){return x.id===id})[0];
      S.cat.recipes[productKeys(p)[0]]={active:true,lines:[{qty:1,item:"M",unit:"بوكس"},{qty:30+j*10,item:"G",unit:"جرام"},{qty:20,item:"H",unit:"جرام"},{qty:1,item:"K",unit:"قطعة"}]} });
    relearn(); S.tab="order"; S.planDate=null; render(); return 1 })()`);
  const openPane = async (k) => { await cdp.evaluate(`(function(){ var b=document.querySelector('.paneSec[data-g="order"][data-s="${k}"]'); if(b&&!b.classList.contains("on")) b.click(); return 1 })()`); await sleep(300); };
  const size = async (w) => { await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(350); };
  const MEASURE = `(function(){
    var g=document.querySelector('#view .pane:not([hidden]) .rows'); if(!g) return {none:1};
    var st=g.style.gridTemplateColumns; g.style.gridTemplateColumns=''; var cols=getComputedStyle(g).display==="grid"?getComputedStyle(g).gridTemplateColumns.split(' ').length:1; g.style.gridTemplateColumns=st;
    var z=asstZoom(), B=function(e){ if(!e||!e.getClientRects().length) return null; var b=e.getBoundingClientRect(); return {l:b.left/z, r:b.right/z, t:b.top/z, w:b.width/z, h:b.height/z} };
    var cards=[].filter.call(g.children,function(r){ return r.classList.contains('row') });
    return {cols:cols, n:cards.length, cards:cards.map(function(r){
      var cs=getComputedStyle(r), rb=B(r), inL=rb.l+parseFloat(cs.paddingLeft), inR=rb.r-parseFloat(cs.paddingRight), rtl=cs.direction==="rtl";
      var kids=[].filter.call(r.children,function(c){ return !c.classList.contains('whyOut') }).map(function(c){ return c.className.split(' ')[0] });
      var ctl=r.querySelector('.ctl'), boxes=[].map.call(ctl.children,function(b){ return B(b) });
      var field=r.querySelector('.ctl .stepper, .ctl .mtoQty'), sin=r.querySelector('.ctl .stockbox input');
      var bars=r.querySelector('.cover svg'), sum=r.querySelector('.cover .whyMore > summary'), sb=B(sum), cov=B(r.querySelector('.cover'));
      return {id:r.dataset.pid||r.dataset.item||r.dataset.mto, shared:r.classList.contains('ocard'), kids:kids.join(','),
        boxes:boxes, inL:inL, inR:inR, fieldH:B(field)&&Math.round(B(field).h), stockH:sin?Math.round(B(sin).h):null,
        bars:B(bars), cover:cov, simB:B(r.querySelector('.cover > .sim')), rtl:rtl, iEdge: sb? (rtl? sb.l-inL : inR-sb.r) : -99,
        dots:[].filter.call(r.querySelectorAll('.sim .simSep'),function(x){return x.getClientRects().length}).length,
        name:parseFloat(getComputedStyle(r.querySelector('.name')).fontSize)} }),
      note:(document.querySelector('#view .pane:not([hidden])')||{}).innerText||'' } })()`;

  const runPane = async (label, pane, w) => {
    await openPane(pane); await size(w);
    const m = await ev(MEASURE);
    const t = label + ' ' + w + 'px: ';
    check(t + 'cards drawn', m.n >= 3, J(m).slice(0, 200));
    if (!m.cards) return m;
    check(t + 'every card from the shared card (ocard)', m.cards.every(c => c.shared), m.cards.map(c => c.id + ':' + c.shared).join(' '));
    check(t + 'parts in the same order: rhead, ctl, rinfo, cover', m.cards.every(c => c.kids === 'rhead,ctl,rinfo,cover'), m.cards.map(c => c.kids).join(' | '));
    check(t + (w >= 1200 ? 'three a row' : 'two a row'), m.cols === (w >= 1200 ? 3 : 2), m.cols);
    m.cards.forEach(c => {
      if (c.boxes.length === 1) check(t + c.id + ' one box spans the card', c.boxes[0].l <= c.inL + 2 && c.boxes[0].r >= c.inR - 2, J([c.boxes[0], c.inL, c.inR]));
      else check(t + c.id + ' المخزون and اطلب side by side, equal', c.boxes.length === 2 && Math.abs(c.boxes[0].w - c.boxes[1].w) <= 2 && Math.abs(c.boxes[0].t - c.boxes[1].t) <= 1, J(c.boxes));
      check(t + c.id + ' the small day bars at the start (1.7.121 look, owner)', c.bars && c.cover && c.bars.w <= 200, J([c.bars, c.cover]));
      check(t + c.id + ' the i at the far edge', c.iEdge >= -3 && c.iEdge <= 6, c.iEdge);
      check(t + c.id + ' last week / last month stacked (no dot)', c.dots === 0, c.dots);
      // 1.7.123 (owner): last week / last month on the bottom line at the start, level with the bars at the far side
      if (c.simB) {
        check(t + c.id + ' last week / last month level with the bars', Math.abs((c.simB.t + c.simB.h / 2) - (c.bars.t + c.bars.h / 2)) <= 8, J([c.simB, c.bars]));
        check(t + c.id + ' last week / last month at the start, the bars at the far side', c.rtl ? c.simB.l >= c.bars.r : c.simB.r <= c.bars.l, J([c.simB, c.bars]));
      }
    });
    return m;
  };

  for (const stockOn of [false, true]) {
    await cdp.evaluate('S.cfg.trackStock=' + stockOn + '; saveCfg(); render(); 1');
    const L = stockOn ? 'stock on' : 'stock off';
    console.log('\n--- ' + L + ' ---');
    for (const w of [1600, 1280, 1100]) {
      const p = await runPane(L + ' products', 'products', w);
      const t = await runPane(L + ' made to order', 'mto', w);
      const mm = await runPane(L + ' materials', 'mat', w);
      if (p.cards && mm.cards && t.cards) {
        const ph = p.cards[0].fieldH, mh = mm.cards[0].fieldH, th = t.cards[0].fieldH;
        check(L + ' ' + w + 'px: the اطلب box is the same height on product and material cards', ph === mh, J([ph, mh]));
        check(L + ' ' + w + 'px: the made-to-order box matches a one-box card', stockOn ? th >= 40 : th === ph, J([th, ph]));
        check(L + ' ' + w + 'px: the name the same size everywhere', p.cards[0].name === mm.cards[0].name && mm.cards[0].name === t.cards[0].name, J([p.cards[0].name, mm.cards[0].name, t.cards[0].name]));
        if (stockOn) check(L + ' ' + w + 'px: material count box beside اطلب, like a product', mm.cards.every(c => c.boxes.length === 2), mm.cards.map(c => c.boxes.length).join(','));
        else check(L + ' ' + w + 'px: no count box on any card', p.cards.concat(mm.cards).every(c => c.boxes.length === 1), '');
      }
    }
    await size(1600); await openPane('mat');
    const note = (await ev(MEASURE)).note;
    if (stockOn) check(L + ': the stale line that material stock is never subtracted is gone', note.indexOf('لا يُطرح رصيدُ المواد بعد') < 0, '');
  }
  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e) + '\npage errors: ' + pageErrors.join(' | ')); try { if (proc) proc.kill(); } catch (x) { /* gone */ } process.exit(1); });
