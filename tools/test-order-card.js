'use strict';
const { shown, shownRe } = require('./shown-ar');
/*
 * The order card, 1.7.113 (on the real page, a throwaway profile, a synthetic shop):
 *   - three cards a row on a wide window (two in 1.7.113; three again from 1.7.119, see test-cards-three.js)
 *   - اطلب (unit) and المخزون (unit): the unit in the caption, none under the box; the two boxes level, same size,
 *     same number size; الجرد الآن is gone from the card
 *   - top: the name and the alerts only — shelf, reserve %, accuracy %, the long متوقع… line and يجمع مبيعات are
 *     inside لماذا؟ (moved, not deleted)
 *   - الأسبوع الماضي · الشهر الماضي: the same coverage days a week earlier / the same week of last month,
 *     weighted like the forecast; a day with no record is said, never counted as 0; an occasion on those days is marked;
 *     display only (the plan is the same with the line or without it)
 *   - a material ordered as a product (مجمّع) gets a stock box: no count = the order exactly as before; a count is
 *     taken off the same way a product's is (FEFO over the days before the truck, then the window; the shelf ceiling
 *     less what is on hand)
 *
 *   node tools/test-order-card.js            (dev build)
 *   DAFTAR_EXE=...\Talabia.exe node tools/test-order-card.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-card-'));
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
  console.log('order card test, profile ' + PROFILE + '\n');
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

  // Synthetic shop, orders today and in three days. X a 3-day cake; Y and Z two drinks made to order from one
  // material M (a coffee box, 4 days, ordered as a product: مجمّع); G grams of a sauce Y also uses (طلبية المواد).
  // Seven weeks of sales ending yesterday, with no record at all 8 to 10 days ago (like a gap in an import).
  await cdp.evaluate(`(function(){
    S.products=[{id:"X",name:"كيكة اختبار",shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة",aliases:[]},
                {id:"Y",name:"لاتيه اختبار",shelfLife:1,packSize:1,moq:0,active:true,unit:"كوب",aliases:[],mto:true},
                {id:"Z",name:"امريكانو اختبار",shelfLife:1,packSize:1,moq:0,active:true,unit:"كوب",aliases:[],mto:true}];
    S.days={}; S.imports=[]; S.events=[]; S.stock={}; S.orders={}; S.counts={}; S.overrides={}; S.matOv={};
    S.cfg.trackStock=false; var dw=today().getDay(); S.cfg.orderDays=[dw,(dw+3)%7].sort();
    for(var i=1;i<=49;i++){ if(i>=8&&i<=10) continue; var d=addDays(today(),-i), k=ymd(d);
      S.days[k]={date:k, items:{X:{sold:6+(i%4),waste:0,stockout:false}, Y:{sold:3+(i%2),waste:0,stockout:false}, Z:{sold:2,waste:0,stockout:false}}, closed:true};
      S.imports.push({id:"t"+k,from:k,to:k,complete:true,mode:"replace",hash:""}); }
    S.cat=emptyCat(curBrandKey());
    S.cat.items=[{id:"M",name:"قهوة اختبار مجمعة",unit:"بوكس",shelfLife:4,active:true,asProduct:true},
                 {id:"G",name:"صوص اختبار",unit:"جرام",shelfLife:5,active:true}];
    var y=S.products[1], z=S.products[2];
    S.cat.recipes[productKeys(y)[0]]={active:true,lines:[{qty:1,item:"M",unit:"بوكس"},{qty:40,item:"G",unit:"جرام"}]};
    S.cat.recipes[productKeys(z)[0]]={active:true,lines:[{qty:1,item:"M",unit:"بوكس"}]};
    relearn(); S.tab="order"; S.planDate=null; render(); return 1 })()`);
  const OD = await ev('ymd(isOrderDay(today())?today():nextOrderDay(today()))');
  const MO = `(function(){ var d=parseYmd(${J(OD)}), pl=activeProducts().map(function(p){return {p:p,plan:planFor(p,d)}}); return opMaterialOrder(pl,coverageWindow(d)) })()`;
  // open a pane of the order screen so its cards are laid out
  const openPane = async (k) => cdp.evaluate(`(function(){ var b=document.querySelector('.paneSec[data-g="order"][data-s="${k}"]'); if(b&&!b.classList.contains("on")) b.click(); return 1 })()`);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  await openPane('products');
  await sleep(400);

  console.log('--- the same days a week and a month back ---');
  check('monthSameWeek: Sat 17 Oct 2026 (3rd Saturday) -> Sat 19 Sep', await ev('ymd(monthSameWeek(new Date(2026,9,17)))') === '2026-09-19');
  check('monthSameWeek: Sat 31 Oct 2026 (5th) -> the last Saturday of September, 26 Sep', await ev('ymd(monthSameWeek(new Date(2026,9,31)))') === '2026-09-26');
  check('monthSameWeek: Thu 1 Oct 2026 -> Thu 3 Sep', await ev('ymd(monthSameWeek(new Date(2026,9,1)))') === '2026-09-03');
  // independent sum: X sold on each coverage day minus 7, times that day's share of the window
  const simX = await ev(`(function(){ var p=S.products[0], pl=planFor(p,parseYmd(${J(OD)})), r=similarSales(pl.win.days,pl.win.weights,function(d){return productSoldOn(p,d)});
    var ind=0, miss=[]; pl.win.days.forEach(function(d,i){ var k=ymd(addDays(d,-7)), rec=S.days[k]; if(!rec||!hasSold(rec.items.X)) miss.push(k); else ind+=(+rec.items.X.sold)*pl.win.weights[i] });
    var indM=0, missM=[]; pl.win.days.forEach(function(d,i){ var k=ymd(addDays(monthSameWeek(pl.win.days[0]),i)), rec=S.days[k]; if(!rec||!hasSold(rec.items.X)) missM.push(k); else indM+=(+rec.items.X.sold)*pl.win.weights[i] });
    return {r:r, ind:ind, miss:miss, indM:indM, missM:missM} })()`);
  check('last week = the coverage days 7 days earlier, weighted like the forecast', Math.abs(simX.r.week.total - simX.ind) < 1e-9 && simX.r.week.missing.length === simX.miss.length, J(simX));
  check('last month = one run: the first day in the same week last month, the others following it (1.7.116)', Math.abs(simX.r.month.total - simX.indM) < 1e-9 && simX.r.month.missing.length === simX.missM.length, J(simX));
  // a day with no record: said, not counted
  const gap = await ev(`(function(){ var p=S.products[0], days=[addDays(today(),-2),addDays(today(),-1)], r=similarSales(days,[1,1],function(d){return productSoldOn(p,d)});
    return {miss:r.week.missing, total:r.week.total, html:similarLine(r,function(v){return numText(v)})} })()`);
  check('a week-back day inside the gap (8-10 days ago) is reported missing', gap.miss.length === 2, J(gap));
  check('…and the line says لا بيانات instead of a number', /الأسبوع الماضي/.test(gap.html) && /لا بيانات/.test(gap.html), gap.html);
  // a recorded zero is a figure, not a gap
  const zero = await ev(`(function(){ var k=ymd(addDays(today(),-5)), keep=JSON.stringify(S.days[k]); S.days[k].items.X.sold=0;
    var r=similarSales([addDays(today(),2)],[1],function(d){return productSoldOn(S.products[0],d)}); S.days[k]=JSON.parse(keep); return r.week })()`);
  check('a recorded 0 counts as 0 sold (not missing)', zero.missing.length === 0 && zero.total === 0, J(zero));
  // an occasion on those days is marked
  const evMark = await ev(`(function(){ var k=ymd(addDays(today(),-5)); S.events=[{id:"e1",name:"مناسبة اختبار",from:k,to:k,kind:"season",mult:1}];
    var r=similarSales([addDays(today(),2)],[1],function(d){return productSoldOn(S.products[0],d)}); var html=similarLine(r,function(v){return numText(v)}); S.events=[]; return {ev:r.week.events, html:html} })()`);
  check('an occasion on a week-back day is listed', evMark.ev.indexOf('مناسبة اختبار') >= 0, J(evMark));
  check('…and shown on the line', evMark.html.indexOf('مناسبة اختبار') >= 0, evMark.html);
  // display only: nothing the plan reads changes
  const pure = await ev(`(function(){ var a=JSON.stringify([S.days,S.model,S.events,S.stock]), p=S.products[0], d=parseYmd(${J(OD)}), b=planFor(p,d);
    var pl=planFor(p,d); similarSales(pl.win.days,pl.win.weights,function(x){return productSoldOn(p,x)}); render();
    var c=planFor(p,d); return a===JSON.stringify([S.days,S.model,S.events,S.stock]) && b.suggested===c.suggested && b.expected===c.expected && b.target===c.target })()`);
  check('the line is display only: records, model and plan unchanged', pure === true);

  console.log('\n--- the card ---');
  await cdp.evaluate('S.cfg.trackStock=true; render(); 1'); await openPane('products'); await sleep(500);
  const card = await ev(`(function(){
    var r=document.querySelector('#view .row[data-pid="X"]'); if(!r) return {none:1};
    var sb=r.querySelector(".stockbox"), qb=r.querySelector(".qtybox"), s=r.querySelector(".stockIn"), q=r.querySelector(".stepper"), qi=r.querySelector(".qtyIn");
    var rs=s.getBoundingClientRect(), rq=q.getBoundingClientRect();
    var top=r.querySelector(".rhead"), why=r.querySelector("details.whyMore");
    return {sCap:sb.querySelector(".cap").textContent.replace(/\\s+/g," ").trim(), qCap:qb.querySelector(".cap").textContent.replace(/\\s+/g," ").trim(),
      units:r.querySelectorAll(".qtybox .unit,.stockbox .unit").length, sTop:Math.round(rs.top), qTop:Math.round(rq.top), sH:Math.round(rs.height), qH:Math.round(rq.height),
      sW:Math.round(sb.getBoundingClientRect().width), qW:Math.round(qb.getBoundingClientRect().width),
      sF:getComputedStyle(s).fontSize, qF:getComputedStyle(qi).fontSize,
      top:top?top.innerText:"(no .rhead)", why:why?why.textContent:"", sim:(r.querySelector(".sim")||{}).textContent||"",
      simAfterFields:!!(r.querySelector(".ctl")&&r.querySelector(".sim")&&(r.querySelector(".ctl").compareDocumentPosition(r.querySelector(".sim"))&4)),
      old:r.textContent.indexOf("الجرد الآن")>=0, z:asstZoom(), svgH:Math.round(r.querySelector(".cover svg").getBoundingClientRect().height)} })()`);
  check('اطلب (حبة): the unit in the caption', card.qCap === 'اطلب (حبة)', J(card));
  check('المخزون (حبة): renamed, the unit in the caption', card.sCap === 'المخزون (حبة)', J(card));
  check('no unit text under the boxes', card.units === 0, J(card));
  check('الجرد الآن is gone from the card', card.old === false);
  check('the two boxes are level and the same height', Math.abs(card.sTop - card.qTop) <= 1 && Math.abs(card.sH - card.qH) <= 1, J(card));
  check('…the same width', Math.abs(card.sW - card.qW) <= 2, J(card));
  // three a row (1.7.119, owner): the boxes lower and the numbers a little smaller than two a row, still easy to read
  check('…the same number size, still large (≥ 18px)', card.sF === card.qF && parseFloat(card.qF) >= 18, J(card));
  check('the boxes compact but roomy (40–44px of the page)', card.qH / card.z >= 40 && card.qH / card.z <= 44, J(card));
  // 1.7.135 (owner): every card says its shelf life on top; the reserve and the accuracy stay in لماذا؟
  check('top: the shelf-life line, no reserve / accuracy chips', /صلاحية (\d|يوم|يومان)/.test(card.top) && !/احتياطي|دقّة التوقّع|مبيعات قليلة/.test(card.top), card.top);
  check('top: no متوقع line', !/متوقع/.test(card.top), card.top);
  check('لماذا؟ holds the متوقع … احتياطي line, the shelf and the reserve %', /متوقع/.test(card.why) && /احتياطي \d+٪/.test(card.why) && /صلاحية/.test(card.why), card.why.slice(0, 400));
  check('the similar-days line sits under the boxes', card.simAfterFields && /الأسبوع الماضي/.test(card.sim) && /الشهر الماضي/.test(card.sim), J(card));
  check('the mini chart stays small (≤ 50px tall, 1.7.123 a little bigger)', card.svgH > 0 && card.svgH <= 50, J(card));

  const alertTop = await ev(`(function(){ S.stock={X:[{qty:0.5,expiry:ymd(addDays(today(),5))}]}; render(); var r=document.querySelector('#view .row[data-pid="X"]');
    var t=r.querySelector(".rhead").innerText; S.stock={}; render(); return t })()`);
  check('an important alert (ينفد قبل التحويل) stays at the top', /ينفد قبل التحويل/.test(alertTop), alertTop);
  await openPane('products'); await sleep(300);

  // the columns the stylesheet sets (tidyGrids may split them inline to share a short last line; read without that)
  const COLS = `(function(){ var g=document.querySelector('#view .pane:not([hidden]) .rows:not(#mtoNote)'); if(!g) return 0; var st=g.style.gridTemplateColumns; g.style.gridTemplateColumns=''; var n=getComputedStyle(g).gridTemplateColumns.split(' ').length; g.style.gridTemplateColumns=st; return n })()`;
  const cols = await ev(COLS);
  check('three cards a row on a 1600px window (1.7.119)', cols === 3, cols);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
  const cols2 = await ev(COLS);
  check('…and on a 1920px window', cols2 === 3, cols2);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
  // 1.7.117 (owner): المخزون off → one box a card → three cards a row; it follows the setting live, no restart
  await cdp.evaluate('S.cfg.trackStock=false; saveCfg(); render(); 1'); await openPane('products'); await sleep(300);
  const c3 = await ev(COLS);
  check('المخزون off: three cards a row on a 1600px window', c3 === 3, c3);
  // owner: the left half of each card sat empty — the one box now spans the card, the similar-days lines stack, no dangling dot
  const fill = await ev(`(function(){ var r=document.querySelector('#view .rows > .ocard.solo .ctl'); if(!r) return {none:1}; var b=r.querySelector('.qtybox'), s=r.parentNode.querySelector('.sim');
    return {box:Math.round(b.getBoundingClientRect().width), ctl:Math.round(r.getBoundingClientRect().width), sep:s?[].filter.call(s.querySelectorAll('.simSep'),function(x){return x.getClientRects().length}).length:0} })()`);
  check('…the one box spans the card', fill.box >= fill.ctl - 2, J(fill));
  check('…no dangling separator between last week and last month', fill.sep === 0, J(fill));
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
  const c3n = await ev(COLS);
  check('…a narrower window (1100px) falls back to two', c3n === 2, c3n);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
  await cdp.evaluate('S.cfg.trackStock=true; saveCfg(); render(); 1'); await openPane('products'); await sleep(300);
  const c2 = await ev(COLS);
  check('المخزون back on: still three a row (1.7.119), live', c2 === 3, c2);

  console.log('\n--- a material ordered as a product (مجمّع) ---');
  const m0 = await ev(MO);
  const mcard = await ev(`(function(){ var r=document.querySelector('#view .row[data-item="M"]'); if(!r) return {none:1};
    var sb=r.querySelector(".stockbox"), qb=r.querySelector(".qtybox");
    return {stock:!!r.querySelector(".matStockIn"), sCap:sb?sb.querySelector(".cap").textContent.replace(/\\s+/g," ").trim():"", qCap:qb.querySelector(".cap").textContent.replace(/\\s+/g," ").trim(),
      top:r.querySelector(".rhead")?r.querySelector(".rhead").innerText:"(no .rhead)", why:(r.querySelector("details.whyMore")||{}).textContent||"", sim:(r.querySelector(".sim")||{}).textContent||"",
      sTop:sb?Math.round(r.querySelector(".matStockIn").getBoundingClientRect().top):-1, qTop:Math.round(r.querySelector(".stepper").getBoundingClientRect().top)} })()`);
  check('the مجمّع card has a stock box', mcard.stock === true, J(mcard));
  check('المخزون (بوكس) and اطلب (بوكس)', mcard.sCap === 'المخزون (بوكس)' && mcard.qCap === 'اطلب (بوكس)', J(mcard));
  check('…level', Math.abs(mcard.sTop - mcard.qTop) <= 1, J(mcard));
  check('يجمع مبيعات moved into لماذا؟', /يجمع مبيعات/.test(mcard.why) && !/يجمع مبيعات/.test(mcard.top), J(mcard));
  check('its similar-days line', /الأسبوع الماضي/.test(mcard.sim), J(mcard));
  // the material's last week: what Y and Z sold a week before each of its window days × their recipe (1 box each)
  const msim = await ev(`(function(){ var m=${MO}.M, ind=0; m.w.days.forEach(function(d,i){ var rec=S.days[ymd(addDays(d,-7))]; if(rec) ind+=((+rec.items.Y.sold)+(+rec.items.Z.sold))*m.w.weights[i] });
    var it=S.cat.items.filter(function(x){return x.id==="M"})[0], r=matSimilar(it,m); return {t:r.week.total, ind:ind, miss:r.week.missing} })()`);
  check("material last week = its products' sales × recipe, a week earlier", Math.abs(msim.t - msim.ind) < 1e-9, J(msim));

  check('no count typed: the order is the same as without the feature', m0.M.order === (m0.M.capBinds ? Math.round(Math.min(m0.M.target, m0.M.cap)) : Math.ceil(Math.min(m0.M.target, m0.M.cap) - 1e-9)) && !m0.M.onHand, J(m0.M));
  await cdp.evaluate(`(function(){ var el=document.querySelector('#view .matStockIn[data-item="M"]'); el.value="4"; el.dispatchEvent(new Event("input",{bubbles:true})); return 1 })()`);
  await sleep(1300);
  const m4 = await ev(MO);
  const ref = await ev(`(function(){ var m=${MO}.M; var raw=m.target-m.usable, c=Math.min(raw,m.cap-m.onHand), cb=raw>0&&c<raw-1e-9; return {q:Math.max(0,c), cb:cb} })()`);
  check('a count of 4 boxes is stored on the branch', (await ev('JSON.stringify(S.stock["mat_M"]||null)')).indexOf('"qty":4') >= 0, await ev('JSON.stringify(S.stock)'));
  check('…lowers the order', m4.M.order < m0.M.order, J([m0.M.order, m4.M.order]));
  check('…by the product rule: target − usable, shelf ceiling less what is on hand', m4.M.order === (ref.cb ? Math.round(ref.q) : Math.ceil(ref.q - 1e-9)) && m4.M.onHand === 4, J([m4.M, ref]));
  check('…FEFO: the days before the truck are fed first (usable ≤ on hand)', m4.M.usable <= 4 + 1e-9 && m4.M.usable >= 0, J(m4.M));
  await cdp.evaluate(`(function(){ var el=document.querySelector('#view .matStockIn[data-item="M"]'); el.value=""; el.dispatchEvent(new Event("input",{bubbles:true})); return 1 })()`);
  await sleep(1300);
  const mBack = await ev(MO);
  check('emptying the box: back to exactly the order before', mBack.M.order === m0.M.order && (await ev('Object.keys(S.stock)')).indexOf('mat_M') < 0, J([m0.M.order, mBack.M.order]));
  await cdp.evaluate('S.cfg.trackStock=false; render(); 1'); await openPane('products'); await sleep(300);
  check('stock counting off: no stock box on the مجمّع card either', !(await ev('!!document.querySelector("#view .matStockIn")')));
  await cdp.evaluate(`S.stock={mat_M:[{qty:50,expiry:ymd(addDays(today(),3))}]}; 1`);
  const mOff = await ev(MO);
  check('…and a stored count changes nothing while it is off', mOff.M.order === m0.M.order, J([m0.M.order, mOff.M.order]));
  await cdp.evaluate('S.stock={}; S.cfg.trackStock=true; render(); 1');

  console.log('\n--- a material in طلبية المواد (grams) ---');
  await openPane('mat'); await sleep(400);
  const g = await ev(`(function(){ var r=document.querySelector('#view .row[data-item="G"]'); if(!r) return {none:1}; var sb=r.querySelector(".stockbox"), qb=r.querySelector(".qtybox");
    return {stock:!!r.querySelector(".matStockIn"), sCap:sb?sb.querySelector(".cap").textContent.replace(/\\s+/g," ").trim():"", qCap:qb.querySelector(".cap").textContent.replace(/\\s+/g," ").trim(), units:r.querySelectorAll(".qtybox .unit,.stockbox .unit").length} })()`);
  check('اطلب (كجم) / المخزون (كجم) on a grams material', g.qCap === 'اطلب (كجم)' && g.sCap === 'المخزون (كجم)' && g.units === 0, J(g));
  const g0 = (await ev(MO)).G.order;
  await cdp.evaluate(`(function(){ var el=document.querySelector('#view .matStockIn[data-item="G"]'); el.value="0.5"; el.dispatchEvent(new Event("input",{bubbles:true})); return 1 })()`);
  await sleep(1300);
  const g1 = await ev(MO);
  check('half a kilo counted is stored as 500 g and lowers the order', g1.G.onHand === 500 && g1.G.order < g0, J([g0, g1.G]));
  await cdp.evaluate('S.stock={}; render(); 1');

  console.log('\n--- the cards of a row line up; لماذا؟ is an icon; المبيعات has a shopping bag ---');
  await cdp.evaluate('S.cfg.trackStock=true; S.overrides={X:1}; render(); 1'); await openPane('products'); await sleep(400);
  const lineUp = await ev(`(function(){ var rows=[].filter.call(document.querySelectorAll('#view .pane:not([hidden]) .rows > .row'),function(r){return r.getClientRects().length});
    var by={}; rows.forEach(function(r){ var t=Math.round(r.getBoundingClientRect().top); (by[t]=by[t]||[]).push(r) });
    var worst=0, pairs=0, chips=[];
    Object.keys(by).forEach(function(t){ var g=by[t]; if(g.length<2) return; pairs++;
      ["ctl","rinfo","cover"].forEach(function(c){ var tops=g.map(function(r){var e=r.querySelector(":scope > ."+c); return e?Math.round(e.getBoundingClientRect().top):-999}); worst=Math.max(worst,Math.max.apply(null,tops)-Math.min.apply(null,tops)) });
      chips.push(g.map(function(r){return r.querySelectorAll(".rhead .meta .chip").length+(r.querySelector(".editedNote")?"e":"")}).join("/")) });
    return {pairs:pairs, worst:worst, chips:chips} })()`);
  check('cards side by side: boxes, notes and bars at the same height (worst ' + lineUp.worst + 'px, rows ' + lineUp.chips.join(' ') + ')', lineUp.pairs >= 1 && lineUp.worst <= 1, J(lineUp));
  await cdp.evaluate('S.overrides={}; render(); 1'); await openPane('products'); await sleep(300);
  const ico = await ev(`(function(){ var s=document.querySelector('#view .row[data-pid="X"] details.whyMore > summary'); var sr=s&&s.querySelector(".srOnly");
    return {svg:!!(s&&s.querySelector("svg")), aria:s&&s.getAttribute("aria-label"), title:s&&s.getAttribute("title"), w:s?Math.round(s.getBoundingClientRect().width):0, srW:sr?Math.round(sr.getBoundingClientRect().width):-1} })()`);
  check('لماذا؟ is a small icon, the word kept for screen readers and the tooltip', ico.svg && ico.aria === 'لماذا؟' && /لماذا/.test(ico.title || '') && ico.w <= 32 && ico.srW <= 1, J(ico));
  // easier on the eye (owner, 1.7.115): no ring, no fill behind it; 1.7.123 (owner): a bare bold i, medium size, clear ink
  const quiet = await ev(`(function(){ var s=document.querySelector('#view .row[data-pid="X"] details.whyMore > summary'), cs=getComputedStyle(s), sv=s.querySelector("svg");
    var bg=cs.backgroundColor, muted=getComputedStyle(document.documentElement).getPropertyValue("--ink-3").trim();
    var probe=document.createElement("span"); probe.style.color="var(--ink-2)"; document.body.appendChild(probe); var mutedRgb=getComputedStyle(probe).color; probe.remove();
    return {border:cs.borderTopWidth, bg:bg, shadow:cs.boxShadow, color:cs.color, muted:mutedRgb, stroke:+sv.getAttribute("stroke-width"), circle:!!sv.querySelector("circle"), bang:[].map.call(sv.querySelectorAll("path"),function(q){return q.getAttribute("d")}).join("|"), size:Math.round(sv.getBoundingClientRect().width)} })()`);
  check('لماذا؟ icon: no ring, no background, no glow', quiet.border === '0px' && /rgba\(0, 0, 0, 0\)|transparent/.test(quiet.bg) && quiet.shadow === 'none' && !quiet.circle, J(quiet));
  check('…an upright ! (stem on top, dot below), no letter i', /^M12 4\.5v9\.5\|M12 19\.5h\.01$/.test(quiet.bang), J(quiet));
  check('…a bold ! (stroke ≥ 2.4), medium (19-23px), in the clear ink colour', quiet.stroke >= 2.4 && quiet.size >= 19 && quiet.size <= 23 && quiet.color === quiet.muted, J(quiet));
  // a calm screen (owner, 1.7.115): red only for a real shortfall before the truck; shelf notes neutral, no orange frames
  const calmCards = await ev(`(function(){ var p=S.products[0], keep=p.shelfLife; p.shelfLife=1; S.stock={}; S.cfg.trackStock=false; render();
    var r=document.querySelector('#view .row[data-pid="X"]'), chips=[].map.call(r.querySelectorAll(".rhead .meta .chip"),function(c){return c.className+"|"+c.textContent});
    var simNo=r.querySelector(".simNo"), simEv=r.querySelector(".simEv");
    var out={chips:chips, flag:r.classList.contains("flag"), capBinds:planFor(p,parseYmd(${J(OD)})).capBinds};
    S.cfg.trackStock=true; S.stock={X:[{qty:0.5,expiry:ymd(addDays(today(),5))}]}; render(); var r2=document.querySelector('#view .row[data-pid="X"]');
    out.gapChip=[].map.call(r2.querySelectorAll(".rhead .meta .chip"),function(c){return c.className+"|"+c.textContent}).filter(function(t){return /ينفد قبل التحويل/.test(t)})[0]||""; out.gapFlag=r2.classList.contains("flag");
    S.stock={}; p.shelfLife=keep; render(); return out })()`);
  check('shelf-life chips are neutral (no orange or red) on a capped card', calmCards.capBinds && calmCards.chips.length > 0 && calmCards.chips.every(function (c) { return !/chip (w|c)\b/.test(c); }), J(calmCards));
  check('…and the card has no orange frame', calmCards.flag === false, J(calmCards));
  check('ينفد قبل التحويل is the muted warning chip (1.7.115: no red, no coloured frame - see test-calm)', /chip mw\b/.test(calmCards.gapChip) && calmCards.gapFlag === true, J(calmCards));
  // zero on the shelf reads -, like an uncounted material; empty means 0, exactly as typing 0
  const dash = await ev(`(function(){ S.stock={}; render(); var i=document.querySelector('#view .stockIn[data-pid="X"]'); var a={v:i.value, ph:i.placeholder};
    i.value="0"; i.dispatchEvent(new Event("input",{bubbles:true})); a.after0=JSON.stringify(S.stock.X);
    i.value=""; i.dispatchEvent(new Event("input",{bubbles:true})); a.afterEmpty=JSON.stringify(S.stock.X); return a })()`);
  await sleep(1300);
  const dash2 = await ev(`(function(){ var i=document.querySelector('#view .stockIn[data-pid="X"]'); return {v:i.value, ph:i.placeholder} })()`);
  check('a product with 0 on the shelf shows -', dash.v === '' && dash.ph === '-' && dash2.v === '', J([dash, dash2]));
  check('…typing 0 and emptying the box store the same thing (0 on the shelf)', dash.after0 === '[]' && dash.afterEmpty === '[]', J(dash));
  const z0 = await ev(`(function(){ S.overrides={X:0}; render(); var i=document.querySelector('#view .qtyIn[data-pid="X"]'); var a={v:i.value, ph:i.placeholder, ord:orderQty(S.products[0],planFor(S.products[0],parseYmd(${J(OD)})))};
    a.sim=similarLine({week:{total:0,missing:[],events:[],days:["2026-10-01"]},month:{total:0,missing:["2026-09-01"],events:[],days:["2026-09-01"]}},function(v){return numText(v)});
    S.overrides={}; render(); return a })()`);
  check('اطلب at 0 shows - (the quantity is still 0)', z0.v === '' && z0.ph === '-' && z0.ord === 0, J(z0));
  check('the similar line: a real 0 reads -, a gap still reads لا بيانات', /<b>-<\/b>/.test(z0.sim) && /لا بيانات/.test(z0.sim), z0.sim);
  check('المبيعات in the tab bar shows a shopping bag', await ev(`(function(){ var b=document.querySelector('#tabs button[data-tab="entry"] svg'); return !!b && /M6 7h12/.test(b.innerHTML) })()`));

  console.log('\n--- the shelf-life shortfall: one short line, the explanation folded inside ---');
  await openPane('products'); await sleep(300);
  const cs = await ev(`(function(){ var p=S.products[0], keep=p.shelfLife; p.shelfLife=1; render();
    var pl=planFor(p,parseYmd(${J(OD)})), r=document.querySelector('#view .row[data-pid="X"]'), w=r&&r.querySelector(".capShort");
    var out={has:!!pl.capShort, tag:w&&w.tagName, open:w&&w.open, sum:w&&w.querySelector("summary")?w.querySelector("summary").textContent.trim():"",
      body:w?w.textContent:"", h:w?Math.round(w.getBoundingClientRect().height):0};
    // calm, not an orange alarm (owner, 1.7.115): the card's neutral strip colours, a bare ! with no disc
    var col=function(v){ var x=document.createElement("span"); x.style.color=v; document.body.appendChild(x); var c=getComputedStyle(x).color; x.remove(); return c };
    if(w){ var wc=getComputedStyle(w), sc=getComputedStyle(w.querySelector("summary")), bf=getComputedStyle(w.querySelector("summary"),"::before");
      out.calm={bg:wc.backgroundColor, s2:col("var(--surface)"), border:wc.borderTopColor, line:col("var(--line)"), txt:sc.color, ink2:col("var(--ink-2)"), beforeBg:bf.backgroundColor, warn:col("var(--warn)")}; }
    if(w){ w.querySelector("summary").click(); render(); var w2=document.querySelector('#view .row[data-pid="X"] .capShort'); out.kept=!!(w2&&w2.open); }
    p.shelfLife=keep; WHY_OPEN={}; render(); return out })()`);
  check('a 1-day cake on a longer window has a shortfall', cs.has === true, J(cs));
  check('…shown folded (a <details>, closed)', cs.tag === 'DETAILS' && cs.open === false, J(cs));
  check('…one short line: يلزم تحويل إضافي قبل …', /^يلزم تحويل إضافي قبل /.test(cs.sum) && cs.sum.length <= 60, J(cs));
  check('…small when closed (≤ 34px)', cs.h > 0 && cs.h <= 34, J(cs));
  check('…the plain explanation inside: shelf life, coverage, what to do', /الصلاحية/.test(cs.body) && /مدّة التغطية/.test(cs.body) && /تحويل/.test(cs.body) && /قصّر/.test(cs.body), cs.body);
  check('…opened, it stays open through a redraw', cs.kept === true, J(cs));
  const C = cs.calm || {};
  check('…in calm colours: the card background, a neutral border, the text in ink (not orange)', C.bg === C.s2 && C.border === C.line && C.txt === C.ink2 && C.txt !== C.warn, J(C));
  check('…the ! bare, without a filled disc', /rgba\(0, 0, 0, 0\)|transparent/.test(C.beforeBg || 'x'), J(C));
  // shelf life that reaches the window's last day: the ceiling only trims the 95% margin — الصلاحية لا تكفي would be false
  const cov = await ev(`(function(){ var p=S.products[0], keep=p.shelfLife, d=parseYmd(${J(OD)}), w=planFor(p,d).win;
    p.shelfLife=Math.round((w.days[w.days.length-1]-w.delivery)/864e5)+1; render();
    var pl=planFor(p,d), r=document.querySelector('#view .row[data-pid="X"]'), why=r.querySelector("details.whyMore").textContent;
    var out={shelf:p.shelfLife, span:pl.win.span, covers:pl.coversWindow, capShort:!!pl.capShort, capBinds:pl.capBinds, shown:!!r.querySelector(".capShort"), why95:/95٪/.test(why)};
    p.shelfLife=keep; render(); return out })()`);
  check('shelf covering the whole window (' + cov.shelf + ' days for ' + (cov.span && cov.span.toFixed(1)) + '): the engine still trims to 95%', cov.covers === true && cov.capBinds === true && cov.capShort === true, J(cov));
  check('…but no الصلاحية لا تكفي warning on the card', cov.shown === false, J(cov));
  check('…لماذا؟ says the ceiling is 95% of what sells before it expires', cov.why95 === true, J(cov));

  console.log('\n--- made to order ---');
  await openPane('mto'); await sleep(300);
  const mto = await ev(`(function(){ var r=document.querySelector('#view .row.mto'); if(!r) return {none:1}; var qb=r.querySelector(".qtybox");
    return {cap:qb.querySelector(".cap").textContent.replace(/\\s+/g," ").trim(), units:r.querySelectorAll(".qtybox .unit").length} })()`);
  check('المتوقَّع (كوب): the unit in the caption there too', mto.cap === shown('المتوقَّع (كوب)') && mto.units === 0, J(mto));

  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e) + '\npage errors: ' + pageErrors.join(' | ')); try { if (proc) proc.kill(); } catch (x) { /* gone */ } process.exit(1); });
