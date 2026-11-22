'use strict';
/*
 * 1.7.121 (owner screenshot): the صنف جديد line under an order card, opened to pick a similar product, was glued
 * together (the list, the word بنسبة, the 100 box and a lone ٪). It now reads like the card's other fields:
 *   - a small label above each field (الصنف الشبيه, النسبة), the two the same height, level, a normal gap between
 *   - ٪ inside the percentage field as a muted suffix
 *   - the helper lines above and below small, grey, without the long dash
 *   - fits three cards a row, المخزون on or off, light and dark
 * Display only. A throwaway profile, a synthetic shop.
 *
 *   node tools/test-new-like.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-newlike-'));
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
  console.log('the new-product line, profile ' + PROFILE + '\n');
  proc = launch();
  const cdp = await connect((await target()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false', 'the sample catalogue');
  const ev = async (x) => JSON.parse(await cdp.evaluate('JSON.stringify(' + x + ')'));
  // eight products (nine cards: three full lines) with seven weeks of sales, and a new one (one day sold) started from the first, its line opened
  await cdp.evaluate(`(function(){
    var names=["كيكة اختبار بالشوكولاتة والبندق","تشيززز البيكان","صوص اختبار","قهوة امريكي","كور سينابون","رول اختبار","كوكيز اختبار","بسكويت اختبار"];
    S.products=names.map(function(n,i){ return {id:"P"+i,name:n,shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة",aliases:[]} });
    S.products.push({id:"NW",name:"كيكة اختبار بالشوكولاتة والبندق كوب كبير",shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة",aliases:[],like:"P0",likePct:100});
    S.days={}; S.imports=[]; S.events=[]; S.stock={}; S.orders={}; S.counts={}; S.overrides={}; S.matOv={};
    S.cfg.trackStock=true; var dw=today().getDay(); S.cfg.orderDays=[dw,(dw+3)%7].sort();
    for(var i=1;i<=49;i++){ var d=addDays(today(),-i), k=ymd(d), it={};
      S.products.forEach(function(p,j){ if(p.id!=="NW"||i===1) it[p.id]={sold:(j+2)*3+(i%4),waste:0,stockout:false} });
      S.days[k]={date:k, items:it, closed:true}; S.imports.push({id:"t"+k,from:k,to:k,complete:true,mode:"replace",hash:""}); }
    S.cat=emptyCat(curBrandKey()); LIKE_OPEN.NW=1;
    relearn(); S.tab="order"; S.planDate=null; render(); return 1 })()`);
  const openPane = async (k) => cdp.evaluate(`(function(){ var b=document.querySelector('.paneSec[data-g="order"][data-s="${k}"]'); if(b&&!b.classList.contains("on")) b.click(); return 1 })()`);
  const size = async (w) => { await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(350); };
  await size(1600); await openPane('products'); await sleep(400);

  const MEASURE = `(function(){ var r=document.querySelector('#view .row[data-pid="NW"]'); if(!r) return {none:1};
    var box=r.querySelector('.newLike'); if(!box) return {nobox:1};
    var z=asstZoom(), B=function(e){ if(!e||!e.getClientRects().length) return null; var b=e.getBoundingClientRect(); return {l:b.left/z, r:b.right/z, t:b.top/z, b:b.bottom/z, w:b.width/z, h:b.height/z} };
    var cs=getComputedStyle(r), rb=B(r), inL=rb.l+parseFloat(cs.paddingLeft)-1, inR=rb.r-parseFloat(cs.paddingRight)+1;
    var sel=box.querySelector('select.likeSel'), pf=box.querySelector('.likePctBox'), pin=box.querySelector('input.likePct'), suf=box.querySelector('.likePctBox .likeSuf');
    var caps=[].map.call(box.querySelectorAll('.likeF > .cap'),function(c){ return c.textContent.trim() });
    // text that sits loose in the line, outside a label, a field or a button (the old بنسبة and a lone ٪)
    var loose=[].map.call(box.querySelectorAll('.likeBody, .likeFields'),function(x){ return [].filter.call(x.childNodes,function(n){ return n.nodeType===3&&n.nodeValue.trim() }).map(function(n){return n.nodeValue.trim()}).join('|') }).join('');
    var txt=box.innerText, sB=B(sel), pB=B(pf), fB=B(box.querySelector('.likeFields'));
    var head=box.querySelector('.likeHead'), tail=box.querySelector('.likeTail');
    return {caps:caps, loose:loose, dash:txt.indexOf(String.fromCharCode(8212))>=0, binisba:txt.indexOf('بنسبة')>=0, sel:sB, pct:pB, fields:fB, inL:inL, inR:inR,
      sufIn: !!(suf&&pB&&B(suf)&&B(suf).l>=pB.l-1&&B(suf).r<=pB.r+1&&B(suf).t>=pB.t-1&&B(suf).b<=pB.b+1), sufText: suf?suf.textContent.trim():'',
      sufMuted: !!(suf&&pin&&getComputedStyle(suf).color!==getComputedStyle(pin).color), pinVal: pin?pin.value:'',
      pinFits: pin? pin.scrollWidth<=pin.clientWidth+1 : false, pinWH: pin? [pin.scrollWidth,pin.clientWidth,pin.scrollHeight,pin.clientHeight] : null,
      overflow: box.scrollWidth>box.clientWidth+1 || r.scrollWidth>r.clientWidth+1,
      head: head&&B(head)? {fs:parseFloat(getComputedStyle(head).fontSize), c:getComputedStyle(head).color} : null,
      tail: tail&&B(tail)? {fs:parseFloat(getComputedStyle(tail).fontSize), c:getComputedStyle(tail).color, txt:tail.textContent} : null,
      tagCalm: !!box.querySelector('.chip.k') } })()`;

  const runAll = async (label) => {
    for (const w of [1600, 1366, 1280, 1100]) {
      await size(w);
      const m = await ev(MEASURE);
      if (w === 1600) console.log('  ' + label + ' ' + J(m).slice(0, 700));
      const t = label + ' ' + w + 'px: ';
      check(t + 'a label above each field (الصنف الشبيه, النسبة)', J(m.caps) === J(['الصنف الشبيه', 'النسبة']), J(m.caps));
      check(t + 'no loose بنسبة or ٪ beside the fields', !m.binisba && !m.loose, J([m.binisba, m.loose]));
      check(t + 'select and percentage: the same height, top aligned', m.sel && m.pct && Math.abs(m.sel.h - m.pct.h) <= 1 && Math.abs(m.sel.t - m.pct.t) <= 1, J([m.sel, m.pct]));
      const gap = m.sel && m.pct ? (m.sel.l > m.pct.r ? m.sel.l - m.pct.r : m.pct.l - m.sel.r) : -1;
      check(t + 'a comfortable gap between them (8 to 16px)', gap >= 7.5 && gap <= 16.5, gap);
      check(t + '٪ inside the percentage field, muted, the value fits', m.sufIn && m.sufText === '٪' && m.sufMuted && m.pinVal === '100' && m.pinFits, J([m.sufIn, m.sufText, m.sufMuted, m.pinVal, m.pinFits, m.pinWH]));
      check(t + 'the fields stay inside the card, nothing overflows', m.fields && m.fields.l >= m.inL && m.fields.r <= m.inR && !m.overflow, J([m.fields, m.inL, m.inR, m.overflow]));
      check(t + 'no long dash in the line', !m.dash, m.dash);
      check(t + 'top and bottom helper lines small and grey, alike', m.head && m.tail && m.head.fs <= 12.5 && m.tail.fs <= 12.5 && m.head.c === m.tail.c, J([m.head, m.tail]));
      check(t + 'the صنف جديد tag stays calm', m.tagCalm, m.tagCalm);
    }
    await size(1600);
  };
  console.log('--- المخزون on, light ---'); await runAll('on');
  await cdp.evaluate('S.cfg.trackStock=false; saveCfg(); render(); 1'); await openPane('products'); await sleep(300);
  console.log('--- المخزون off ---'); await runAll('off');
  await cdp.evaluate('document.getElementById("themeBtn").click(); 1'); await sleep(1300);   // 1.7.300: the change glides for half a second
  console.log('--- dark ---'); await runAll('dark');
  // the choice still works: a new percentage is saved, the line stays open
  const ch = await ev(`(function(){ var i=document.querySelector('.row[data-pid="NW"] input.likePct'); i.value="80"; i.dispatchEvent(new Event("change",{bubbles:true}));
    var p=S.products.filter(function(x){return x.id==="NW"})[0], b=document.querySelector('.row[data-pid="NW"] .likeBody'); return {pct:p.likePct, open:!!b&&!b.hidden} })()`);
  check('changing the percentage still saves it, the line stays open', ch.pct === 80 && ch.open, J(ch));
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'i18n-en.json'), 'utf8'));
  const keys = ['الصنف الشبيه', 'النسبة'];
  check('English kept in sync for the new labels', keys.every(k => en[k]), keys.filter(k => !en[k]).join(', '));
  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e) + '\npage errors: ' + pageErrors.join(' | ')); try { if (proc) proc.kill(); } catch (x) { /* gone */ } process.exit(1); });
