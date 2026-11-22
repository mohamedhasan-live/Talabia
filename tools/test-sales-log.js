'use strict';
const { shown, shownRe } = require('./shown-ar');
/*
 * سجل المبيعات on the day-close screen: a card that opens on the last seven days, one row a day —
 * the day, the date, the day's total sales, its best seller, and the sales file that brought it in
 * (— when the day was typed by hand or has nothing). A from / to pair changes the range. The file's
 * name is kept per day on the import record, and nothing already saved is changed. In English, no
 * Arabic is left on the card but the shop's own names.
 *
 *   node tools/test-sales-log.js            (dev build)
 *   DAFTAR_EXE=...\Talabia.exe node tools/test-sales-log.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-saleslog-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const EXE = process.env.DAFTAR_EXE || null;

let pass = 0, fail = 0;
const pageErrors = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function launch() {
  const args = EXE ? ['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT]
                   : ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT];
  return spawn(EXE || ELECTRON, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
}
async function targets() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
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
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        pageErrors.push('exception: ' + (d.exception && d.exception.description || d.text));
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        pageErrors.push('console.error: ' + msg.params.args.map(a => a.value || a.description).join(' '));
      }
      if (msg.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
    });
    const send = (method, params) => new Promise((res) => {
      const n = ++id; waiting.set(n, res);
      ws.send(JSON.stringify({ id: n, method, params: params || {} }));
    });
    ws.addEventListener('error', reject);
    ws.addEventListener('open', () => {
      const evaluate = async (expression) => {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.result && r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'evaluate threw');
        return r.result.result.value;
      };
      resolve({ send, evaluate, close: () => ws.close() });
    });
  });
}
async function waitFor(cdp, expr, label, ms = 15000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try { if (await cdp.evaluate('!!(' + expr + ')')) return true; } catch (e) { /* reloading */ }
    await sleep(200);
  }
  throw new Error('timed out waiting for ' + label);
}
const { killOrphans } = require('./orphans');

const CAKE = 'كيكة الشوكولاتة - قطعة', CHEESE = 'تشيز كيك توت — قطعة';
function csv(rows) { return '﻿' + rows.map(r => r.join(',')).join('\n') + '\n'; }

const table = (cdp) => cdp.evaluate(`(function(){
  var t = document.getElementById("salesLogTable"); if(!t) return null;
  return JSON.stringify({head:[].map.call(t.querySelectorAll(":scope > thead > tr > th"), function(x){return x.textContent.trim()}),
    rows:[].map.call(t.querySelectorAll(":scope > tbody > tr:not(.dayDetail)"), function(r){return {d:r.dataset.d, c:[].map.call(r.cells, function(c){return c.textContent.trim()})}})});
})()`).then(x => x && JSON.parse(x));
const DETAIL = (tableId, d) => `(function(){
  var row=document.querySelector('#${tableId} tbody tr[data-d="${d}"]:not(.dayDetail)'), x=document.querySelector('#${tableId} tr.dayDetail');
  if(!x) return JSON.stringify(null);
  return JSON.stringify({next:row&&row.nextElementSibling===x, rows:[].map.call(x.querySelectorAll("table > tbody > tr"),function(r){return [].map.call(r.cells,function(c){return c.textContent.trim()})})});
})()`;
const openLog = (cdp) => cdp.evaluate(`(function(){var b=document.querySelector('.paneSec[data-g="entry"][data-s="log"]');
  if(b&&!b.classList.contains("on")) b.click(); return !!b})()`);
const setInput = (cdp, id, v) => cdp.evaluate(`(function(){var i=document.getElementById(${JSON.stringify(id)}); if(!i) return false;
  i.value=${JSON.stringify(v)}; i.dispatchEvent(new Event("input",{bubbles:true})); return true})()`);

(async () => {
  killOrphans();
  process.on('exit', killOrphans);
  console.log('sales log test, profile ' + PROFILE + '\n');
  const proc = launch();
  let cdp = await connect((await targets()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false && window.S.products.length > 0', 'the sample catalogue');
  await cdp.evaluate('document.querySelector(\'#tabs button[data-tab="entry"]\').click()');
  await sleep(400);

  const D = JSON.parse(await cdp.evaluate('JSON.stringify([0,1,2,3,4,5,6,7,8].map(function(k){return ymd(addDays(today(),-k))}))'));
  const fileName = 'sales-' + D[1] + '.csv';

  // the sample catalogue comes with past sales: the three newest days start empty in this scratch profile
  await cdp.evaluate('(function(){' + JSON.stringify(D.slice(0, 3)) + '.forEach(function(k){ S.days[k]={date:k, items:{}} }); render(); return 1})()');
  // yesterday comes from a sales file; the day before is typed by hand
  await cdp.evaluate(`(function(){ var inp=document.getElementById("impFile"), dt=new DataTransfer();
    dt.items.add(new File([${JSON.stringify(csv([['Date', 'Product', 'Quantity'], [D[1], CAKE, 10], [D[1], CHEESE, 4]]))}], ${JSON.stringify(fileName)}, {type:"text/csv"}));
    inp.files=dt.files; inp.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()`);
  await waitFor(cdp, 'S.imp && S.imp.fileName === ' + JSON.stringify(fileName) + ' && S.imp.fingerprint', 'the file to open');
  const impTitle = await cdp.evaluate('(function(){var h=document.querySelector(".section-head h2");return h?h.textContent.trim():null})()');
  check('the import screen is titled استيراد ملف المبيعات (no system named)', impTitle === 'استيراد ملف المبيعات', impTitle);
  await cdp.evaluate('document.getElementById("impApply").click()');
  await waitFor(cdp, '!S.imp', 'the file to be saved');
  const before = await cdp.evaluate('JSON.stringify({days:S.days, n:S.imports.length})');
  await cdp.evaluate(`(function(){ var p=S.products.filter(function(x){return x.active!==false})[0];
    S.cfg.editPastDays=true; S.entryDate=${JSON.stringify(D[2])}; render();   // typing a past day needs the owner's switch on
    var i=document.querySelector('.entIn[data-pid="'+p.id+'"][data-f="sold"]'); i.value="5"; i.dispatchEvent(new Event("input",{bubbles:true})); i.dispatchEvent(new Event("change",{bubbles:true}));
    S.cfg.editPastDays=false; S.entryDate=ymd(today()); render(); return 1 })()`);
  await sleep(300);

  console.log('--- the card ---');
  const btn = await cdp.evaluate('(function(){var b=document.querySelector(\'.paneSec[data-g="entry"][data-s="log"]\'); return b?b.querySelector("b").textContent.trim():null})()');
  check('the day-close screen has a سجل المبيعات card', (btn === 'سجل المبيعات' || btn === 'سجلّ المبيعات'), btn);
  check('it sits with تسجيل اليوم, ملف المبيعات and the last fourteen days', await cdp.evaluate('["record","import","days","log"].every(function(k){return !!document.querySelector(\'.paneSec[data-g="entry"][data-s="\'+k+\'"]\')})'));

  await openLog(cdp);
  await sleep(300);
  let t = await table(cdp);
  check('opening it shows a table', !!t);
  check('its columns: day, date, total sales, best seller, file name', t && t.head.length === 5 &&
    t.head[0] === 'اليوم' && t.head[1] === 'التاريخ' && t.head[2] === 'إجمالي المبيعات' && t.head[3] === shown('الأكثر مبيعاً') && t.head[4] === 'اسم الملف', t && t.head.join(' | '));
  check('the last seven days, ready, newest first', t && t.rows.length === 7 && t.rows[0].d === D[0] && t.rows[6].d === D[6], t && t.rows.map(r => r.d).join(','));
  const r1 = t && t.rows.find(r => r.d === D[1]), r2 = t && t.rows.find(r => r.d === D[2]), r0 = t && t.rows.find(r => r.d === D[0]);
  check('the file day: its total is the pieces sold (10 + 4)', r1 && /(^|\D)14(\D|$)/.test(r1.c[2]), JSON.stringify(r1));
  check('…its best seller is the cake, with its sales', r1 && r1.c[3].indexOf('كيكة الشوكولاتة') >= 0 && /(^|\D)10(\D|$)/.test(r1.c[3]), JSON.stringify(r1));
  check('…and its file name', r1 && r1.c[4] === fileName, JSON.stringify(r1));
  check('a day typed by hand: its total, and — for the file', r2 && /(^|\D)5(\D|$)/.test(r2.c[2]) && r2.c[4] === '-', JSON.stringify(r2));
  check('a day with nothing: — throughout', r0 && r0.c[2] === '-' && r0.c[3] === '-' && r0.c[4] === '-', JSON.stringify(r0));
  check('the date column shows the date (day/month/year)', r1 && r1.c[1].indexOf(D[1].split('-').reverse().join('/')) >= 0, JSON.stringify(r1));

  console.log('--- the file name is kept per day ---');
  const rec = JSON.parse(await cdp.evaluate('JSON.stringify(S.imports[S.imports.length-1])'));
  check('the import record lists the days its file brought in', Array.isArray(rec.days) && rec.days.length === 1 && rec.days[0] === D[1], JSON.stringify(rec));
  check('…and keeps them through a save and load', await cdp.evaluate('(function(){var d=sanitizeRecord(JSON.parse(JSON.stringify(payload())));var x=d.imports[d.imports.length-1];return !!(x&&x.days&&x.days[0]===' + JSON.stringify(D[1]) + ')})()'));
  check('an older record without days is read as it was (no days added)', await cdp.evaluate('(function(){var d=sanitizeRecord({products:[],days:{},imports:[{id:"old",file:"x.csv",from:"2026-01-01",to:"2026-01-02"}]});return d.imports[0].file==="x.csv"&&d.imports[0].from==="2026-01-01"&&!d.imports[0].days})()'));
  check('opening the card changed no saved sales', await cdp.evaluate('JSON.stringify(S.days[' + JSON.stringify(D[1]) + '])') === JSON.stringify(JSON.parse(before).days[D[1]]));

  console.log('--- from / to ---');
  check('there is a من and إلى date pair', await cdp.evaluate('!!document.getElementById("logFrom") && !!document.getElementById("logTo") && document.getElementById("logFrom").type==="date"'));
  await setInput(cdp, 'logFrom', D[2]);
  await sleep(200);
  await setInput(cdp, 'logTo', D[1]);
  await sleep(300);
  t = await table(cdp);
  check('a range of two days shows two rows', t && t.rows.length === 2 && t.rows[0].d === D[1] && t.rows[1].d === D[2], t && t.rows.map(r => r.d).join(','));
  check('the card stays open after the change', await cdp.evaluate('!document.querySelector(\'.pane[data-g="entry"][data-s="log"]\').hidden'));
  await setInput(cdp, 'logFrom', D[8]);
  await sleep(300);
  t = await table(cdp);
  check('a wider range shows every day in it', t && t.rows.length === 8, t && t.rows.length);
  await setInput(cdp, 'logFrom', D[0]); await sleep(200); await setInput(cdp, 'logTo', D[3]); await sleep(300);
  t = await table(cdp);
  check('a from after to is read the other way round', t && t.rows.length === 4, t && t.rows.map(r => r.d).join(','));
  check('a button brings back the last seven days', await cdp.evaluate('!!document.getElementById("logReset")'));
  await cdp.evaluate('document.getElementById("logReset").click()');
  await sleep(300);
  t = await table(cdp);
  check('…and it does', t && t.rows.length === 7 && t.rows[0].d === D[0], t && t.rows.length);

  console.log('--- a day pressed shows its sales, product by product ---');
  const press = (sel) => cdp.evaluate(`(function(){var x=document.querySelector(${JSON.stringify(sel)}); if(x) x.click(); return !!x})()`);
  await cdp.evaluate(`(function(){var b=document.querySelector('.paneSec[data-g="entry"][data-s="days"]'); if(b&&!b.classList.contains("on")) b.click(); return 1})()`);
  await sleep(300);
  await press(`#entDaysTable tr.entDay[data-d="${D[1]}"]`);
  await sleep(300);
  let det = JSON.parse(await cdp.evaluate(DETAIL('entDaysTable', D[1])));
  check('pressing a day in the last fourteen days opens a detail right under it', det && det.next, JSON.stringify(det));
  check('…listing every product it sold, with its sales, biggest first', det && det.rows.length === 2 && det.rows[0][0].indexOf('كيكة الشوكولاتة') >= 0 && /(^|\D)10(\D|$)/.test(det.rows[0][1]) && det.rows[1][0].indexOf('تشيز كيك توت') >= 0 && /(^|\D)4(\D|$)/.test(det.rows[1][1]), JSON.stringify(det));
  check('…and the day is the one opened above', (await cdp.evaluate('S.entryDate')) === D[1]);
  check('the fourteen days stay open (nothing jumps away)', await cdp.evaluate(`!document.querySelector('.pane[data-g="entry"][data-s="days"]').hidden`));
  await press(`#entDaysTable tr.entDay[data-d="${D[1]}"]`);
  await sleep(300);
  check('pressing it again closes the detail', await cdp.evaluate('!document.querySelector("#entDaysTable tr.dayDetail")'));
  await press(`#entDaysTable tr.entDay[data-d="${D[0]}"]`);
  await sleep(300);
  check('a day with nothing says so', /لا مبيعات/.test(await cdp.evaluate('(function(){var x=document.querySelector("#entDaysTable tr.dayDetail");return x?x.textContent:""})()')));
  await press(`#entDaysTable tr.entDay[data-d="${D[1]}"]`);
  await sleep(300);
  check('a past day opens read only by default: no edit button', await cdp.evaluate('!document.querySelector("#entDaysTable tr.dayDetail .dayEdit")'));
  await cdp.evaluate('S.cfg.editPastDays=true; S.dayOpen={t:"days",d:' + JSON.stringify(D[1]) + '}; render(); 1');   // the owner's switch in Settings
  await sleep(300);
  check('the detail has a button to edit that day once editing past days is on', await cdp.evaluate('!!document.querySelector("#entDaysTable tr.dayDetail .dayEdit")'));
  await press('#entDaysTable tr.dayDetail .dayEdit');
  await sleep(300);
  check('…which opens تسجيل اليوم on that day', await cdp.evaluate(`S.entryDate===${JSON.stringify(D[1])} && !document.querySelector('.pane[data-g="entry"][data-s="record"]').hidden`));
  await openLog(cdp); await sleep(300);
  await press(`#salesLogTable tbody tr[data-d="${D[1]}"]`);
  await sleep(300);
  det = JSON.parse(await cdp.evaluate(DETAIL('salesLogTable', D[1])));
  check('a day in سجل المبيعات opens the same way', det && det.next && det.rows.length === 2, JSON.stringify(det));
  check('…and the log keeps its seven days', (await cdp.evaluate('document.querySelectorAll("#salesLogTable > tbody > tr.logDay").length')) === 7);

  console.log('--- in English ---');
  await cdp.evaluate('document.getElementById("langBtn").click(); 1');
  await sleep(1500);
  cdp.close();
  cdp = await connect((await targets()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready && window.LANG==="en"', 'the app in English', 20000);
  await cdp.evaluate('document.querySelector(\'#tabs button[data-tab="entry"]\').click()');
  await sleep(500);
  await openLog(cdp);
  await sleep(500);
  await cdp.evaluate(`(function(){var r=document.querySelector('#salesLogTable tbody tr[data-d="${D[1]}"]'); if(r&&!document.querySelector("#salesLogTable tr.dayDetail")) r.click(); return 1})()`);
  await sleep(400);
  const left = JSON.parse(await cdp.evaluate(`(function(){
    var keep=[]; (S.products||[]).forEach(function(p){keep.push(p.name); if(p.unit) keep.push(p.unit)});
    keep.sort(function(a,b){return b.length-a.length});
    var out={}, scan=function(s){ s=String(s||""); keep.forEach(function(k){ if(k) s=s.split(k).join("#") });
      s.split(/\\n/).forEach(function(l){ l=l.trim(); if(/[\\u0600-\\u06FF]/.test(l)) out[l]=1 }) };
    scan(document.querySelector('.paneSec[data-g="entry"][data-s="log"]').innerText);
    scan(document.querySelector('.pane[data-g="entry"][data-s="log"]').innerText);
    return JSON.stringify(Object.keys(out)); })()`));
  check('English: no Arabic left on the card (' + left.length + ' left)', left.length === 0, left.join(' ‖ '));
  t = await table(cdp);
  check('English: the columns read Day, Date, Total sales, Best seller, File name', t && /^Day\|Date\|Total sales\|Best sellers?\|File name$/.test(t.head.join('|')), t && t.head.join(' | '));
  await cdp.evaluate('document.getElementById("langBtn").click(); 1');
  await sleep(1500);

  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e)); process.exit(1); });
