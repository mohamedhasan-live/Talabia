'use strict';
/*
 * Several sales files picked at once, through the real app: they open one after the
 * other on the same review screen (each checked on its own: its period, its days, the
 * same file twice), and every file shows a table of what is in it — the product in
 * the app, the name the file wrote, and its sales.
 *
 *   node tools/test-multi-import.js            (dev build)
 *   DAFTAR_EXE=...\Talabia.exe node tools/test-multi-import.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-multi-'));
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
    if (await cdp.evaluate('!!(' + expr + ')')) return true;
    await sleep(200);
  }
  throw new Error('timed out waiting for ' + label);
}
const { killOrphans } = require('./orphans');

const CAKE = 'كيكة الشوكولاتة - قطعة', CHEESE = 'تشيز كيك توت — قطعة', ODD = 'صنف غريب من أودو';
function csv(rows) { return '﻿' + rows.map(r => r.join(',')).join('\n') + '\n'; }
const FILE_A = csv([['Date', 'Product', 'Quantity'], ['2026-05-01', CAKE, 10], ['2026-05-01', CHEESE, 4], ['2026-05-01', CAKE, 2]]);
const FILE_B = csv([['Date', 'Product', 'Quantity'], ['2026-05-02', CAKE, 11], ['2026-05-02', ODD, 3]]);

/** Pick files the way the shop does: all at once in the file dialog, then the input's change event. */
function pick(cdp, files) {
  return cdp.evaluate(`(function(){
    var inp = document.getElementById("impFile"), dt = new DataTransfer();
    ${JSON.stringify(files)}.forEach(function(f){ dt.items.add(new File([f[1]], f[0], {type:"text/csv"})) });
    inp.files = dt.files; inp.dispatchEvent(new Event("change", {bubbles:true})); return true;
  })()`);
}
const detail = (cdp) => cdp.evaluate(`(function(){
  var t = document.getElementById("impDetail"); if(!t) return null;
  return JSON.stringify({head:[].map.call(t.querySelectorAll("thead th"), function(x){return x.textContent.trim()}),
    rows:[].map.call(t.querySelectorAll("tbody tr"), function(r){return [].map.call(r.cells, function(c){return c.textContent.trim()})}),
    foot:t.tFoot?t.tFoot.textContent.replace(/\\s+/g," ").trim():""});
})()`).then(x => x && JSON.parse(x));
const sold = (cdp, d, name) => cdp.evaluate(`(function(){var p=S.products.filter(function(x){return normName(x.name)===normName(${JSON.stringify(name)})})[0];
  var pid=p?p.id:matchProductDetail(${JSON.stringify(name)}).id; var r=S.days[${JSON.stringify(d)}];
  return r&&r.items[pid]?r.items[pid].sold:null})()`);

(async () => {
  killOrphans();
  process.on('exit', killOrphans);
  console.log('multi-file import test, profile ' + PROFILE + '\n');
  const proc = launch();
  const cdp = await connect((await targets()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false && window.S.products.length > 0', 'the sample catalogue');
  await cdp.evaluate('document.querySelector(\'#tabs button[data-tab="entry"]\').click()');
  await sleep(400);

  console.log('--- the file picker takes several files ---');
  check('the sales-file input allows several files', await cdp.evaluate('!!document.getElementById("impFile") && document.getElementById("impFile").multiple'));

  await pick(cdp, [['a.csv', FILE_A], ['b.csv', FILE_B], ['a-again.csv', FILE_A]]);
  await waitFor(cdp, 'S.imp && S.imp.fileName === "a.csv" && S.imp.fingerprint', 'the first file');
  check('the first file opens for review', true);
  check('the screen says which file of how many', /1\s*\/\s*3|1 من 3/.test(await cdp.evaluate('document.querySelector(".section-head .note").textContent')),
    await cdp.evaluate('document.querySelector(".section-head .note").textContent'));

  console.log('--- what is in the file: product · name in the file · sales ---');
  let t = await detail(cdp);
  check('a details table is shown', !!t);
  check('its columns: the product, the name in the file, the sales', t && t.head.length === 3 && /الصنف|المنتج/.test(t.head[0]) && /الملف/.test(t.head[1]) && /المبيعات|الكمية/.test(t.head[2]), t && t.head.join(' | '));
  const cakeRow = t && t.rows.find(r => r[1].indexOf(CAKE) >= 0);
  check('the same name twice in the file is one line with its sales added up (10 + 2)', cakeRow && /(^|\D)12(\D|$)/.test(cakeRow[2]), JSON.stringify(cakeRow));
  check('…and names the product it lands on', cakeRow && cakeRow[0].length > 0 && cakeRow[0] !== '-', JSON.stringify(cakeRow));
  check('every name in the file has its line', t && t.rows.length === 2, JSON.stringify(t && t.rows));
  check('the table carries the file\'s total', t && /16/.test(t.foot), t && t.foot);

  await cdp.evaluate('document.getElementById("impApply").click()');
  await waitFor(cdp, 'S.imp && S.imp.fileName === "b.csv"', 'the second file to open after the first is saved');
  check('saving the first file opens the second', true);
  check('the first file\'s sales were saved', (await sold(cdp, '2026-05-01', CAKE)) === 12);
  t = await detail(cdp);
  const oddRow = t && t.rows.find(r => r[1].indexOf(ODD) >= 0);
  check('a name the app does not know yet shows as new, with its sales', oddRow && /جديد/.test(oddRow[0]) && /3/.test(oddRow[2]), JSON.stringify(oddRow));

  await cdp.evaluate('document.getElementById("impApply").click()');
  await waitFor(cdp, 'S.imp && S.imp.fileName === "a-again.csv"', 'the third file');
  check('the same file picked twice is recognised as already imported', await cdp.evaluate('!!document.getElementById("impSeenBefore")'));
  await cdp.evaluate('document.getElementById("impCancel2").click()');
  await sleep(300);
  check('cancelling the last file ends the queue', await cdp.evaluate('S.imp === null && !(S.impQueue && S.impQueue.length)'));
  check('nothing was counted twice', (await sold(cdp, '2026-05-01', CAKE)) === 12 && (await sold(cdp, '2026-05-02', CAKE)) === 11,
    [await sold(cdp, '2026-05-01', CAKE), await sold(cdp, '2026-05-02', CAKE)].join(','));

  console.log('--- one file still works as before ---');
  await pick(cdp, [['b-only.csv', FILE_B]]);
  await waitFor(cdp, 'S.imp && S.imp.fileName === "b-only.csv"', 'a single file');
  check('a single file shows no 1 of 1', !/1\s*\/\s*1|1 من 1/.test(await cdp.evaluate('document.querySelector(".section-head .note").textContent')));
  await cdp.evaluate('document.getElementById("impCancel").click()');
  await sleep(300);
  check('cancel closes it', await cdp.evaluate('S.imp === null'));

  console.log('--- a cancelled file moves on to the next one ---');
  await pick(cdp, [['x1.csv', FILE_B], ['x2.csv', FILE_A]]);
  await waitFor(cdp, 'S.imp && S.imp.fileName === "x1.csv"', 'x1');
  await cdp.evaluate('document.getElementById("impCancel2").click()');
  await waitFor(cdp, 'S.imp && S.imp.fileName === "x2.csv"', 'x2 after x1 is cancelled');
  check('cancelling one file opens the next', true);
  await cdp.evaluate('document.getElementById("impCancel2").click()');
  await sleep(300);

  console.log('--- several files: all together ---');
  const FILE_C = csv([['Date', 'Product', 'Quantity'], ['2026-05-03', CAKE, 5]]);
  const FILE_D = csv([['Date', 'Product', 'Quantity'], ['2026-05-04', CAKE, 6], ['2026-05-04', CHEESE, 1]]);
  await pick(cdp, [['c.csv', FILE_C], ['d.csv', FILE_D], ['a-third.csv', FILE_A]]);
  await waitFor(cdp, 'S.imp && S.imp.fileName === "c.csv" && S.imp.fingerprint', 'c.csv');
  check('several files offer كلّ الملفّات معاً', await cdp.evaluate('!!document.getElementById("impBulk") && new RegExp(noTashkeel("كلّ الملفّات معاً")).test(document.getElementById("impBulk").textContent)'));
  check('…with replace / add for all, mark closed for all, and import all', await cdp.evaluate('!!document.getElementById("impBulkRep") && !!document.getElementById("impBulkAdd") && !!document.getElementById("impBulkClose") && !!document.getElementById("impBulkGo")'));
  await cdp.evaluate('document.getElementById("impBulkRep").click(); 1'); await sleep(200);
  await cdp.evaluate('(function(){var c=document.getElementById("impBulkClose"); c.checked=true; c.dispatchEvent(new Event("change",{bubbles:true})); return 1})()'); await sleep(200);
  await cdp.evaluate('document.getElementById("impBulkGo").click(); 1');
  await waitFor(cdp, '!S.imp && !(S.impQueue && S.impQueue.length) && !S.impBulk', 'every file to be imported', 20000);
  check('import all saves every file, one after the other', (await sold(cdp, '2026-05-03', CAKE)) === 5 && (await sold(cdp, '2026-05-04', CAKE)) === 6);
  check('…replace for all: the file seen before rewrites, never doubles', (await sold(cdp, '2026-05-01', CAKE)) === 12, await sold(cdp, '2026-05-01', CAKE));
  check('…and every day of every file is marked closed', await cdp.evaluate('["2026-05-01","2026-05-03","2026-05-04"].every(function(d){return S.days[d]&&S.days[d].closed===true})'));
  check('…each file keeps its own import record', await cdp.evaluate('["c.csv","d.csv","a-third.csv"].every(function(f){return S.imports.some(function(x){return x.file===f})})'));

  console.log('--- all together stops at a file that needs a decision ---');
  const FILE_E = csv([['Date', 'Product', 'Quantity'], ['2026-05-05', CAKE, 7]]);
  await pick(cdp, [['e.csv', FILE_E], ['d-again.csv', FILE_D]]);
  await waitFor(cdp, 'S.imp && S.imp.fileName === "e.csv" && S.imp.fingerprint', 'e.csv');
  await cdp.evaluate('document.getElementById("impBulkGo").click(); 1');   // no replace / add chosen
  await waitFor(cdp, 'S.imp && S.imp.fileName === "d-again.csv" && !S.impBulk', 'the stop at the recorded file', 20000);
  check('the new file was saved', (await sold(cdp, '2026-05-05', CAKE)) === 7);
  check('a file reaching recorded days, with no choice made, waits for its own review', await cdp.evaluate('!!document.getElementById("impModeAsk") && document.getElementById("impApply").disabled'));
  check('…and nothing of it was written', (await sold(cdp, '2026-05-04', CAKE)) === 6);
  await cdp.evaluate('document.getElementById("impCancel2").click(); 1'); await sleep(300);

  console.log('--- one by one still works ---');
  await pick(cdp, [['f1.csv', csv([['Date', 'Product', 'Quantity'], ['2026-05-06', CAKE, 2]])], ['f2.csv', csv([['Date', 'Product', 'Quantity'], ['2026-05-07', CAKE, 3]])]]);
  await waitFor(cdp, 'S.imp && S.imp.fileName === "f1.csv" && S.imp.fingerprint', 'f1');
  await cdp.evaluate('document.getElementById("impApply").click(); 1');
  await waitFor(cdp, 'S.imp && S.imp.fileName === "f2.csv"', 'f2 after f1');
  check('saving one file opens the next for its own review', (await sold(cdp, '2026-05-06', CAKE)) === 2 && (await sold(cdp, '2026-05-07', CAKE)) === null);
  await cdp.evaluate('document.getElementById("impCancel2").click(); 1'); await sleep(300);

  console.log('--- تعديل: the file\'s figures corrected during the import ---');
  await pick(cdp, [['g.csv', csv([['Date', 'Product', 'Quantity'], ['2026-05-08', CAKE, 10], ['2026-05-08', CHEESE, 4]])]]);
  await waitFor(cdp, 'S.imp && S.imp.fileName === "g.csv" && S.imp.fingerprint', 'g.csv');
  check('the import screen has a تعديل button', await cdp.evaluate('(function(){var b=document.getElementById("impEdit");return !!b&&!b.hidden&&/تعديل/.test(b.textContent)})()'));
  await cdp.evaluate('document.getElementById("impEdit").click(); 1'); await sleep(300);
  const edRows = JSON.parse(await cdp.evaluate(`JSON.stringify([].map.call(document.querySelectorAll("#impEditTable tbody tr"),function(r){var i=r.querySelector("input.impQtyEd");return {t:r.textContent, k:i&&i.dataset.k, v:i&&i.value}}))`));
  check('…it opens every product of every day, with its figure from the file', edRows.length === 2 && edRows.every(r => r.k && r.v), JSON.stringify(edRows));
  const cakeK = edRows.find(r => r.t.indexOf('كيكة الشوكولاتة') >= 0);
  await cdp.evaluate(`(function(){var i=document.querySelector('input.impQtyEd[data-k="${cakeK && cakeK.k}"]'); i.value="8"; i.dispatchEvent(new Event("change",{bubbles:true})); return 1})()`);
  await sleep(300);
  check('a corrected figure changes what will be saved', /(^|\D)12(\D|$)/.test(await cdp.evaluate('document.querySelector(\'#impDays tr[data-day="2026-05-08"]\').cells[2].textContent')), await cdp.evaluate('document.querySelector(\'#impDays tr[data-day="2026-05-08"]\').cells[2].textContent'));
  check('…and is marked as corrected', await cdp.evaluate('/عُدِّل/.test(document.getElementById("impEditTable").textContent)'));
  check('there is a way back to the file\'s figures', await cdp.evaluate('!!document.getElementById("impEditReset")'));
  await cdp.evaluate('document.getElementById("impApply").click(); 1');
  await waitFor(cdp, '!S.imp', 'g.csv saved');
  check('the corrected figure is saved, the rest as in the file', (await sold(cdp, '2026-05-08', CAKE)) === 8 && (await sold(cdp, '2026-05-08', CHEESE)) === 4);
  check('the import record says it was corrected by hand', await cdp.evaluate('S.imports[S.imports.length-1].edited===1'));
  await pick(cdp, [['h.csv', csv([['Date', 'Product', 'Quantity'], ['2026-05-09', CAKE, 9]])]]);
  await waitFor(cdp, 'S.imp && S.imp.fileName === "h.csv" && S.imp.fingerprint', 'h.csv');
  await cdp.evaluate('document.getElementById("impEdit").click(); 1'); await sleep(300);
  await cdp.evaluate(`(function(){var i=document.querySelector("input.impQtyEd"); i.value="1"; i.dispatchEvent(new Event("change",{bubbles:true})); return 1})()`); await sleep(300);
  await cdp.evaluate('document.getElementById("impEditReset").click(); 1'); await sleep(300);
  check('back to the file undoes the corrections', /(^|\D)9(\D|$)/.test(await cdp.evaluate('document.querySelector(\'#impDays tr[data-day="2026-05-09"]\').cells[2].textContent')) && await cdp.evaluate('!Object.keys(S.imp.qtyEdit||{}).length'));
  await cdp.evaluate('document.getElementById("impCancel2").click(); 1'); await sleep(300);

  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e)); process.exit(1); });
