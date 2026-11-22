/*
 * The calendar mark in every date field: ONE mark at the field's edge, never tiled over the date —
 * in the light and the dark theme, in a table cell too (a cell's own background rule used to reset
 * background-repeat, and the dark theme's mark then repeated across the whole field, 1.7.106) —
 * and the date itself has room to be read. A click on a table date still opens the app's calendar.
 *
 *   node tools/test-date-look.js            (dev build)
 *   DAFTAR_EXE=...\Talabia.exe node tools/test-date-look.js
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-datelook-'));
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
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        pageErrors.push('exception: ' + (d.exception && d.exception.description || d.text));
      }
      if (msg.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
    });
    ws.addEventListener('error', reject);
    ws.addEventListener('open', () => {
      const evaluate = async (expression) => {
        const r = await send('Runtime.evaluate', { expression: 'window.REC_VIEW_FORCE="table";' + expression, awaitPromise: true, returnByValue: true });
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
    if (await cdp.evaluate('!!(' + expr + ')')) return true;
    await sleep(150);
  }
  throw new Error('timed out waiting for ' + label);
}
const { killOrphans } = require('./orphans');


const LOOK = `(function(){
  var rtl=(document.documentElement.getAttribute("dir")||getComputedStyle(document.body).direction)==="rtl";
  var c=document.createElement("canvas").getContext("2d");
  return JSON.stringify(Array.prototype.filter.call(document.querySelectorAll('input[type="date"]'),function(el){return el.getClientRects().length}).map(function(el){
    var cs=getComputedStyle(el); c.font=cs.font;
    var padIcon=parseFloat(rtl?cs.paddingLeft:cs.paddingRight), padText=parseFloat(rtl?cs.paddingRight:cs.paddingLeft);
    return {id:el.id||el.className, img:cs.backgroundImage.slice(0,200), rep:cs.backgroundRepeat, size:cs.backgroundSize, pos:cs.backgroundPosition,
      padIcon:padIcon, room:Math.round(el.clientWidth-padIcon-padText), need:Math.ceil(c.measureText("00/00/0000").width)+4, inTd:!!el.closest("td")}
  }))})()`;

(async () => {
  killOrphans();
  process.on('exit', killOrphans);
  console.log('date field look test, profile ' + PROFILE + '\n');
  const proc = launch();
  const cdp = await connect((await targets()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false', 'the sample catalogue');

  const seen = new Set();
  async function scan(where, optional) {
    // every section of the screen open at once, so a date field in a closed section is measured too
    await cdp.evaluate('Array.prototype.forEach.call(document.querySelectorAll(".pane[hidden]"),function(x){x.hidden=false}); 1');
    await sleep(150);
    for (const theme of ['light', 'dark']) {
      await cdp.evaluate(`document.documentElement.setAttribute("data-theme","${theme}"); 1`); await sleep(120);
      const list = JSON.parse(await cdp.evaluate(LOOK));
      const colour = theme === 'dark' ? 'D7D9DD' : '7A725F';
      const bad = list.filter(f => !(f.img.indexOf('svg') >= 0 && f.img.indexOf(colour) >= 0 && f.rep === 'no-repeat' && f.size === '17px 17px' && f.padIcon >= 26 && f.room >= f.need));
      list.forEach(f => seen.add(f.id.split(' ')[0] + (f.inTd ? '(td)' : '')));
      check(where + ' / ' + theme + ': ' + list.length + ' date field(s) — one mark at the edge, the date has room', (optional || list.length > 0) && bad.length === 0,
        JSON.stringify(bad.length ? bad : list).slice(0, 600));
    }
    await cdp.evaluate('document.documentElement.setAttribute("data-theme","light"); 1');
  }
  const tab = async (t) => {
    await cdp.evaluate(`dpClose&&dpClose(true); document.querySelector('#tabs button[data-tab="${t}"]').click()`);
    await waitFor(cdp, `window.S.tab === "${t}"`, 'the ' + t + ' tab');
    await sleep(350);
  };

  await tab('order'); await scan('order');
  await tab('entry'); await scan('day close');
  await tab('stats'); await scan('analysis');
  await tab('calendar');
  await waitFor(cdp, 'document.querySelector(\'.evIn[data-f="from"]\')', 'an occasion row');
  await scan('occasions');
  // the occasions table, dark theme: a click on من still opens the app's calendar, and it closes
  await cdp.evaluate('document.documentElement.setAttribute("data-theme","dark"); var el=document.querySelector(\'.evIn[data-f="from"]\'); el.scrollIntoView({block:"center"}); el.click(); 1');
  await sleep(250);
  check('occasions من (dark): a click opens the app’s calendar', await cdp.evaluate('!!document.getElementById("dpBox") && document.querySelectorAll("#dpBox .dpDay").length===42'));
  await cdp.evaluate('dpClose(true); document.documentElement.setAttribute("data-theme","light"); 1'); await sleep(150);
  check('…and closes', await cdp.evaluate('!document.getElementById("dpBox")'));
  await tab('setup'); await scan('settings', true);
  for (const t of ['items', 'recipes', 'schedule', 'branches']) { await tab(t); await scan(t, true); }

  await tab('entry');
  const today = await cdp.evaluate('ymd(today())'), past = await cdp.evaluate('ymd(addDays(today(), -17))');
  const csv = 'Date,Product,Quantity\n' + past + ',كيكة الشوكولاتة,5\n' + today + ',كيكة الشوكولاتة,6\n,براونيز,2\n';
  await cdp.evaluate(`(function(){ startImport(new File([${JSON.stringify(csv)}], "d.csv", {type:"text/csv"})); return 1 })()`);
  await waitFor(cdp, 'window.S.imp && document.getElementById("impFrom")', 'the import screen');
  await scan('import (range)');
  await cdp.evaluate('document.getElementById("impScopeDay").click()');
  await waitFor(cdp, 'document.getElementById("impSingleDate")', 'the day picker');
  await scan('import (one day)');
  await cdp.evaluate('document.getElementById("impCancel2").click()');
  console.log('  fields measured: ' + [...seen].join(', '));

  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e)); process.exit(1); });
