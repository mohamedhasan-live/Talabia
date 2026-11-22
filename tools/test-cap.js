'use strict';
/*
 * The shelf-life ceiling and the why of an order quantity, through the real app (1.7.108):
 *
 *   1. a whole-unit material (بوكس) is never rounded UP past its shelf-life ceiling — the ceiling is a hard limit
 *      (opMaterialOrder used Math.ceil after the cap: a 4.11 ceiling became 5 boxes)
 *   2. when the ceiling cuts the window's expected demand itself (a 4-day item on a 6-day coverage), the card says so
 *      plainly: the date the order runs out and how much a second transfer must bring — for materials and products
 *   3. a ceiling that only trims the reserve raises no such warning
 *   4. the ✦ اشرح الكمية AI button is gone from the order cards (it redrew the whole screen and asked an outside
 *      service); لماذا؟ opens in place with no redraw, stays open through a background redraw, and starts with one
 *      plain sentence
 *
 * Synthetic data in a temporary profile — none of the shop's records are read.
 *   node tools/test-cap.js            (dev build)
 *   DAFTAR_EXE=...\Talabia.exe node tools/test-cap.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-cap-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const EXE = process.env.DAFTAR_EXE || null;

let pass = 0, fail = 0;
const pageErrors = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 500) : '')); }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function launch() {
  const args = EXE ? ['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT]
                   : ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT];
  return spawn(EXE || ELECTRON, args, { cwd: ROOT, stdio: 'ignore', windowsHide: true });
}
async function target() {
  for (let i = 0; i < 80; i++) {
    try {
      const page = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch (e) { /* still booting */ }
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
      if (msg.method === 'Runtime.exceptionThrown') { const d = msg.params.exceptionDetails; pageErrors.push('exception: ' + (d.exception && d.exception.description || d.text)); }
      if (msg.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
    });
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
async function waitFor(cdp, expr, label, ms = 20000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { try { if (await cdp.evaluate('!!(' + expr + ')')) return; } catch (e) { /* booting */ } await sleep(150); }
  throw new Error('timed out waiting for ' + label);
}
const J = JSON.stringify;

(async () => {
  console.log('shelf-life ceiling test, profile ' + PROFILE + '\n');
  const proc = launch();
  let cdp;
  try {
    cdp = await connect((await target()).webSocketDebuggerUrl);
    await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
    await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
    await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
    await cdp.evaluate('document.getElementById("fresh").click()');
    await waitFor(cdp, 'window.S.demo === false', 'an empty branch');
    await waitFor(cdp, 'window.S.catBrand && window.S.cat', 'the catalogue');
    await cdp.evaluate('orderFoldsSet({mto:true,mat:true,needs:true,market:true,how:true}); 1');

    // a schedule like the shop's: Sun/Tue/Fri, next-day delivery at 19:00, no shelf count
    // bc  — a made-to-order coffee box: one sale takes one قهوة أمريكي box (4 days)
    // rk  — a ready-made product with a 2-day shelf life
    await cdp.evaluate(`(function(){
      var c=window.S.cfg; c.orderDays=[0,2,5]; c.leadDays=1; c.deliveryHour=19; c.dayCfg={}; c.itemDays={}; c.trackStock=false; c.trackPacking=false;
      [["bc","بلاك كوفي",true,5],["rk","كيكة يومية",false,2]].forEach(function(x){
        var p={id:x[0], name:x[1], unit:"حبة", shelfLife:x[3], packSize:1, moq:0, active:true, mto:x[2], aliases:[]};
        window.S.products.push(p); saveProduct(p) });
      for(var i=1;i<=42;i++){ var k=ymd(addDays(today(),-i)), d=ensureDay(k);
        d.items.bc={sold:i%5===0?0:(i%2===0?1:0), waste:0, stockout:false};     // a slow seller (≈0.4 a day)
        d.items.rk={sold:6+(i%3), waste:0, stockout:false}; saveDay(k) }
      var cat=window.S.cat;
      cat.items.push({id:"box4", name:"قهوة أمريكي", unit:"بوكس", shelfLife:4, active:true, asProduct:true});
      cat.items.push({id:"boxS", name:"بوكس تجربة", unit:"بوكس", shelfLife:2, active:true});
      cat.recipes[productKey(window.S.products.filter(function(p){return p.id==="bc"})[0])]={active:true, lines:[{qty:1,item:"box4",unit:"بوكس"}]};
      relearn(); S.tab="order"; render(); return 1 })()`);

    const orderDay = 'var d=isOrderDay(today())?today():nextOrderDay(today());';
    const matsAt = `function(){ ${orderDay} var plist=activeProducts(), all=plist.map(function(p){return {p:p,plan:planFor(p,d)}}); return opMaterialOrder(materialPlans(plist,d)||all,coverageWindow(d)) }`;

    console.log('--- 1. whole units never go past the shelf-life ceiling ---');
    // a بوكس material on the fast product, at a few levels of its recipe, so that some ceilings land on x.05–x.45
    const rnd = JSON.parse(await cdp.evaluate(`JSON.stringify((function(){
      var rk=window.S.products.filter(function(p){return p.id==="rk"})[0], key=productKey(rk), out=[];
      [0.1,0.13,0.17,0.21,0.25,0.3,0.36,0.42,0.5,0.6,0.7].forEach(function(f){
        window.S.cat.recipes[key]={active:true, lines:[{qty:f,item:"boxS",unit:"بوكس"}]};
        var m=(${matsAt})().boxS; out.push({f:f, cap:m.cap, target:m.target, order:m.order, capBinds:m.capBinds});
      });
      delete window.S.cat.recipes[key]; return out })())`));
    const bound = rnd.filter(r => r.capBinds);
    const fracLow = bound.filter(r => r.cap - Math.floor(r.cap) > 0.03 && r.cap - Math.floor(r.cap) < 0.47);
    check('the probe finds ceilings that bind with a fraction below one half (' + fracLow.length + ')', fracLow.length > 0, J(rnd));
    check('a binding ceiling is rounded to the nearest box, never up past it', bound.length > 0 && bound.every(r => r.order === Math.round(r.cap)), J(bound));
    check('…so a 2.3-box ceiling is 2 boxes, not 3', fracLow.every(r => r.order <= r.cap), J(fracLow));
    check('a ceiling that does not bind keeps the reserve rounded up (target ' + (rnd.find(r => !r.capBinds) || {}).target + ')',
      rnd.filter(r => !r.capBinds).every(r => r.order === Math.ceil(r.target - 1e-9)), J(rnd.filter(r => !r.capBinds)));

    console.log('--- 2. a ceiling that cuts the window\'s demand is said plainly ---');
    // the shop's own مدة التغطية: this order covers 6 days, longer than the 4-day box lasts
    await cdp.evaluate(`(function(){ ${orderDay} covOvSet(d,{d:ymd(addDays(d,1)),n:6,h:19}); render(); return 1 })()`);
    const six = JSON.parse(await cdp.evaluate(`JSON.stringify((function(){ var m=(${matsAt})().box4;
      return {span:m.w.span, exp:m.expected, cap:m.cap, order:m.order, capBinds:m.capBinds, short:m.capShort?{until:ymd(m.capShort.until), more:m.capShort.more, last:ymd(m.w.days[m.w.days.length-1]), first:ymd(m.w.days[0])}:null} })())`));
    check('the 4-day box on a 6-day coverage is capped below the window\'s expected demand', six.capBinds && six.cap < six.exp, J(six));
    check('the plan says when the order runs out and what a second transfer must bring', !!six.short && six.short.more > 0 && six.short.until >= six.short.first && six.short.until <= six.short.last, J(six));
    const card = await cdp.evaluate(`(function(){ var r=document.querySelector('.row[data-item="box4"]'); if(!r) return ""; var w=r.querySelector(".capShort"); return w?w.textContent:"" })()`);
    check('the card shows that warning in words (not just a chip)', /الصلاحية/.test(card) && /لا تكفي/.test(card) && /تحويل/.test(card), card);
    // a ready-made product: the same, through planFor
    const prod = JSON.parse(await cdp.evaluate(`JSON.stringify((function(){ ${orderDay} var p=window.S.products.filter(function(x){return x.id==="rk"})[0], pl=planFor(p,d);
      var row=document.querySelector('.row[data-pid="rk"]'), w=row&&row.querySelector(".capShort");
      return {cap:pl.cap, exp:pl.expected, capBinds:pl.capBinds, sug:pl.suggested, short:pl.capShort?{until:ymd(pl.capShort.until), more:pl.capShort.more}:null, text:w?w.textContent:""} })())`));
    check('a 2-day product on the 6-day coverage gets the same plan and card warning', prod.capBinds && !!prod.short && prod.short.more > 0 && /لا تكفي/.test(prod.text), J(prod));
    check('the suggested quantities themselves are unchanged by the warning (still the ceiling)', six.order === Math.round(Math.min(six.cap, 1e9)) && prod.sug <= Math.round(prod.cap) + 1e-9, J({ six, prod }));

    const unit = JSON.parse(await cdp.evaluate(`JSON.stringify((function(){ var w={days:[new Date(2026,9,19),new Date(2026,9,20),new Date(2026,9,21)]}, r=function(v){return Math.ceil(v)};
      var a=capShortOf(w,[0.5,0.5,0.5],1.1,2,r,0.5), b=capShortOf(w,[1,1,1],1.5,3.6,r,0.5);
      return {tiny:a, until:b&&ymd(b.until), more:b&&b.more} })())`));
    check('a gap under half a unit raises no warning; a real one names the day it runs out (2nd day) and rounds what is missing up',
      unit.tiny === null && unit.until === '2026-10-20' && unit.more === 3, J(unit));

    console.log('--- 3. a ceiling that only trims the reserve is not a shortfall ---');
    await cdp.evaluate(`(function(){ ${orderDay} covOvSet(d,null); render(); return 1 })()`);
    const norm = JSON.parse(await cdp.evaluate(`JSON.stringify((function(){ var m=(${matsAt})().box4; return {span:m.w.span, exp:m.expected, cap:m.cap, capBinds:m.capBinds, short:!!m.capShort,
      warn:!!document.querySelector('.row[data-item="box4"] .capShort')} })())`));
    check('on the normal ' + norm.span + '-day window there is no shortfall warning', !norm.short && !norm.warn && norm.cap >= norm.exp, J(norm));

    console.log('--- 4. اشرح الكمية and لماذا؟ ---');
    await cdp.evaluate('S.aiState={enabled:true}; window.desktop=window.desktop||{}; if(!window.desktop.aiAsk) window.desktop.aiAsk=function(){return Promise.resolve({ok:false})}; render(); 1');
    check('no ✦ اشرح الكمية button on the order cards', await cdp.evaluate('!document.querySelector("#view .row .aiAskBtn")'));
    const why = JSON.parse(await cdp.evaluate(`JSON.stringify((function(){
      var n=0, keep=window.render; window.render=function(){ n++; return keep.apply(this,arguments) };
      var d=document.querySelector('.row[data-pid="rk"] details.whyMore'); d.querySelector("summary").click();
      var opened=d.open; window.render=keep;
      var first=(d.querySelector(".whyBody")||{}).firstElementChild;
      return {opened:opened, renders:n, first:first?first.innerText:""} })())`));
    check('لماذا؟ opens in place without redrawing the screen', why.opened && why.renders === 0, J(why));
    check('…and starts with one plain sentence (نقترح …)', /^نقترح /.test(why.first.trim()), why.first);
    await cdp.evaluate('render(); 1');   // a background redraw (sync, a save)
    check('it stays open through a background redraw', await cdp.evaluate(`!!document.querySelector('.row[data-pid="rk"] details.whyMore[open]')`));
    const mat = await cdp.evaluate(`(function(){ var d=document.querySelector('.row[data-item="box4"] details.whyMore'); d.querySelector("summary").click(); render();
      var d2=document.querySelector('.row[data-item="box4"] details.whyMore'); return d2&&d2.open?(d2.closest(".row").querySelector(".whyBody").firstElementChild||{}).innerText||"":"closed" })()`);   // 1.7.120: the open panel sits at the end of its card
    check('the same for an operational product (قهوة أمريكي)', /^نقترح /.test(String(mat).trim()), mat);
  } catch (e) {
    fail++; console.log('  FAIL  harness: ' + (e && e.stack || e));
  } finally {
    try { cdp && cdp.close(); } catch (e) { /* closed */ }
    proc.kill(); await sleep(800);
  }
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
