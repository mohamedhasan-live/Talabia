'use strict';
/*
 * جرد المخزون (Stock Count, 1.7.109) on SYNTHETIC data in a throwaway profile — nothing reaches a real branch or the cloud.
 *   - off by default: no tab, and a count on file changes no forecast or order
 *   - on, with a count for the order day (or the evening before): the order subtracts the counted shelf, exactly as the
 *     existing الجرد الآن would with the same quantity (same FEFO, same expiry rule, same shelf-life ceiling)
 *   - a stale count (older than the evening before the order) is not used
 *   - the import reuses the sales-import wizard (same columns, matching cards, name table) and writes counts only:
 *     no sales, no import-coverage record, no new product made from a count file
 *   - the counts belong to the open branch's record (payload / sanitizeRecord / applyData)
 *   - the sales import still works as before
 *
 *   node tools/test-stock-count.js            (dev build)
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-count-'));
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
  console.log('stock count test, profile ' + PROFILE + '\n');
  proc = launch();
  const cdp = await connect((await target()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false', 'the sample catalogue');
  const ev = async (x) => JSON.parse(await cdp.evaluate('JSON.stringify(' + x + ')'));

  // Synthetic shop: X a 3-day cake, Y a 30-day coffee bag; 4 weeks of sales ending yesterday. Orders Sun & Wed.
  await cdp.evaluate(`(function(){
    S.products=[{id:"X",name:"كيكة اختبار",shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة",aliases:[]},
                {id:"Y",name:"قهوة اختبار",shelfLife:30,packSize:1,moq:0,active:true,unit:"كيس",aliases:[]}];
    S.days={}; S.imports=[]; S.events=[]; S.stock={}; S.orders={}; S.counts={};
    S.cfg.trackStock=false; var dw=today().getDay(); S.cfg.orderDays=[dw,(dw+3)%7].sort();   // the order day is today, so a count of today applies
    for(var i=1;i<=28;i++){ var d=addDays(today(),-i), k=ymd(d);
      S.days[k]={date:k, items:{X:{sold:6+(i%4),waste:0,stockout:false}, Y:{sold:(i%3===0?1:0),waste:0,stockout:false}}, closed:true};
      S.imports.push({id:"t"+k,from:k,to:k,complete:true,mode:"replace",hash:""}); }
    relearn(); return 1 })()`);
  const OD = await ev('ymd(isOrderDay(today())?today():nextOrderDay(today()))');
  const P = (id) => `S.products.filter(function(x){return x.id==="${id}"})[0]`;
  const plan = (id, od) => `(function(){var pl=planFor(${P(id)},parseYmd("${od}")); return {s:pl.suggested, u:pl.usable, h:pl.onHand, src:pl.stockSrc||null, t:pl.target, cap:pl.cap}})()`;

  console.log('--- off by default ---');
  check('DEFAULT_CFG.stockCountOn is false', await ev('DEFAULT_CFG.stockCountOn===false'));
  check('a fresh branch config has the count switched off', await ev('freshCfg().stockCountOn===false'));
  check('the جرد المخزون tab exists in the bar', await ev('!!document.querySelector(\'#tabs button[data-tab="count"]\')'));
  check('…and is not allowed (hidden) while the switch is off', await ev('tabAllowed("count")===false'));
  await cdp.evaluate('render(); 1');
  check('…hidden in the tab bar', await ev('document.querySelector(\'#tabs button[data-tab="count"]\').hidden===true'));

  const baseX = await ev(plan('X', OD)), baseY = await ev(plan('Y', OD));
  await cdp.evaluate(`S.counts={}; S.counts[${J(OD)}]={at:"t",file:"c.xlsx",items:{X:5,Y:20}}; 1`);
  const offX = await ev(plan('X', OD)), offY = await ev(plan('Y', OD));
  check('switch off + a count on file: X order unchanged', offX.s === baseX.s && offX.u === 0, J([baseX, offX]));
  check('switch off + a count on file: Y order unchanged', offY.s === baseY.s && offY.u === 0, J([baseY, offY]));
  check('switch off: no stock source claimed', offX.src === null && offY.src === null, J([offX.src, offY.src]));

  console.log('\n--- on, with a count for the order day ---');
  await cdp.evaluate('S.cfg.stockCountOn=true; render(); 1');
  check('the tab is allowed once switched on', await ev('tabAllowed("count")===true'));
  const onX = await ev(plan('X', OD)), onY = await ev(plan('Y', OD));
  check('X: the counted shelf is used (source count)', onX.src === 'count' && onX.h === 5, J(onX));
  check('Y: the counted shelf is used (20 bags on hand)', onY.src === 'count' && onY.h === 20, J(onY));
  check('X: the order is lower with 5 counted', onX.s < baseX.s, J([baseX.s, onX.s]));
  check('Y: 20 bags on the shelf cover the window — nothing ordered', onY.s === 0 && baseY.s > 0, J([baseY.s, onY.s]));
  // the same quantity typed in the existing الجرد الآن box gives the very same order: one rule, not two
  const manual = await ev(`(function(){
    var keep=S.cfg.stockCountOn; S.cfg.stockCountOn=false; S.cfg.trackStock=true;
    var exp=function(p){return ymd(addDays(lastDeliveryDate(parseYmd(${J(OD)})),(+p.shelfLife||5)-1))};
    S.stock={X:[{qty:5,expiry:exp(${P('X')})}], Y:[{qty:20,expiry:exp(${P('Y')})}]};
    var r={x:${plan('X', OD)}, y:${plan('Y', OD)}};
    S.stock={}; S.cfg.trackStock=false; S.cfg.stockCountOn=keep; return r })()`);
  check('X: identical to the existing manual count with the same quantity', manual.x.s === onX.s && Math.abs(manual.x.u - onX.u) < 1e-9, J([manual.x, onX]));
  check('Y: identical to the existing manual count with the same quantity', manual.y.s === onY.s && Math.abs(manual.y.u - onY.u) < 1e-9, J([manual.y, onY]));
  check('the counted shelf is subtracted from the target, before the shelf-life ceiling', onX.s === await ev(`roundToPack(Math.max(0,Math.min(${onX.t}-${onX.u},${onX.cap}-5)),${P('X')})`), J(onX));

  console.log('\n--- which count applies ---');
  const prev = await ev(`ymd(addDays(parseYmd(${J(OD)}),-1))`), old = await ev(`ymd(addDays(parseYmd(${J(OD)}),-3))`);
  await cdp.evaluate(`S.counts={}; S.counts[${J(prev)}]={at:"t",file:"c.xlsx",items:{X:5}}; 1`);
  check('a count from the evening before the order day is used', (await ev(plan('X', OD))).src === 'count');
  await cdp.evaluate(`S.counts={}; S.counts[${J(old)}]={at:"t",file:"c.xlsx",items:{X:5}}; 1`);
  const stale = await ev(plan('X', OD));
  check('a count three days old is not used (the order is as without a count)', stale.src === null && stale.s === baseX.s, J(stale));
  await cdp.evaluate(`S.counts={}; S.counts[${J(OD)}]={at:"t",file:"c.xlsx",items:{X:5}}; 1`);
  const absent = await ev(plan('Y', OD));
  check('a product the count does not list is left exactly as without a count', absent.s === baseY.s && absent.src === null, J([absent, baseY]));
  check('orderTrace names the count as the stock source', await ev(`(function(){var t=orderTrace(${P('X')},parseYmd(${J(OD)})); return t.availableSource==="count"&&t.available!==null})()`));

  console.log('\n--- the counts belong to the branch record ---');
  check('payload() carries the counts', await ev(`payload().counts&&payload().counts[${J(OD)}].items.X===5`));
  check('sanitizeRecord keeps a clean count', await ev(`sanitizeRecord(JSON.parse(JSON.stringify(payload()))).counts[${J(OD)}].items.X===5`));
  check('sanitizeRecord drops a bad day key, a bad id and a negative quantity', await ev(`(function(){var d=JSON.parse(JSON.stringify(payload())); d.counts={"x":{items:{X:1}}}; d.counts[${J(OD)}]={items:{"<b>":3,X:-2,Y:"4"}}; var c=sanitizeRecord(d).counts; return !c.x&&Object.keys(c[${J(OD)}].items).join()==="Y"&&c[${J(OD)}].items.Y===4})()`));
  check('sanitizeRecord keeps the switch', await ev('sanitizeRecord(JSON.parse(JSON.stringify(payload()))).cfg.stockCountOn===true'));
  check('another branch\'s record (no counts) leaves none behind', await ev(`(function(){var keep=JSON.parse(JSON.stringify(payload())); var o=JSON.parse(JSON.stringify(keep)); delete o.counts; applyData(o); var r=Object.keys(S.counts).length===0; applyData(keep); relearn(); return r&&S.counts[${J(OD)}].items.X===5})()`));

  console.log('\n--- the import: the sales wizard, in count mode ---');
  await cdp.evaluate('S.counts={}; render(); 1');
  const csv = 'Date,Product,Quantity\n' + OD + ',كيكة اختبار,7\n' + OD + ',قهوة اختبار,0\n' + OD + ',صنف لا يعرفه التطبيق,9\n';
  await cdp.evaluate(`(function(){ S.imp=null; startImport(new File([${J(csv)}],"count.csv"),"count"); return 1 })()`);
  await waitFor(cdp, 'S.imp && S.imp.fileName==="count.csv"', 'the count file to read');
  check('the wizard opens in count mode on the جرد المخزون screen', await ev('S.imp.kind==="count"&&S.tab==="count"'));
  check('…for the day the file states', await ev(`S.imp.scope==="day"&&S.imp.singleDate===${J(OD)}`));
  check('…with the same matching cards as the sales import', await ev('!!document.getElementById("impDetail")&&document.querySelectorAll("#view .cards .card").length>=4'));
  check('…and a count-mode heading', await ev('document.querySelector("#view .section-head h2").textContent.indexOf("الجرد")>=0'));
  check('…no period choice and no mark closed box (a count is one day)', await ev('!document.getElementById("impScopePeriod")&&!document.getElementById("impClose")'));
  const nProd = await ev('S.products.length'), nDays = await ev('Object.keys(S.days).length'), nImp = await ev('S.imports.length');
  await cdp.evaluate('applyImport(); 1');
  await waitFor(cdp, '!S.imp', 'the count to save');
  const cnt = await ev(`S.counts[${J(OD)}]`);
  check('the count is saved for its day: X 7, Y 0 (a written zero is a count)', cnt && cnt.items.X === 7 && cnt.items.Y === 0, J(cnt));
  check('an unknown name is not counted and no product is made from a count file', await ev('S.products.length') === nProd && Object.keys(cnt.items).length === 2, J(cnt));
  check('no sales written and no import-coverage record added', await ev('Object.keys(S.days).length') === nDays && await ev('S.imports.length') === nImp);
  check('the screen goes back to جرد المخزون and lists the count', await ev(`S.tab==="count"&&!!document.querySelector('#cntList tr[data-d="${OD}"]')`));
  const csv2 = 'Date,Product,Quantity\n' + OD + ',كيكة اختبار,4\n';
  await cdp.evaluate(`(function(){ startImport(new File([${J(csv2)}],"count2.csv"),"count"); return 1 })()`);
  await waitFor(cdp, 'S.imp && S.imp.fileName==="count2.csv"', 'the second count file');
  await cdp.evaluate('applyImport(); 1'); await waitFor(cdp, '!S.imp', 'the second count');
  check('a second count of the same day replaces the first (a count is a snapshot, never added)', await ev(`S.counts[${J(OD)}].items.X===4&&S.counts[${J(OD)}].items.Y==null`));
  const after = await ev(plan('X', OD));
  check('…and the order now subtracts 4', after.src === 'count' && after.h === 4, J(after));

  console.log('\n--- the screen and the settings ---');
  await cdp.evaluate('S.tab="count"; render(); 1');
  check('the screen offers the file import', await ev('!!document.getElementById("cntPick")&&!!document.getElementById("cntFile")'));
  check('…and shows the before/after for the next order', await ev('!!document.getElementById("cntEffect")'));
  await cdp.evaluate('S.tab="setup"; render(); 1');
  check('Settings has the جرد المخزون switch', await ev('!!document.getElementById("cfgCount")&&document.getElementById("cfgCount").checked===true'));

  console.log('\n--- the sales import is unchanged ---');
  const sales = 'Date,Product,Quantity\n' + await ev('ymd(today())') + ',كيكة اختبار,3\n';
  await cdp.evaluate(`(function(){ S.imp=null; startImport(new File([${J(sales)}],"sales.csv")); return 1 })()`);
  await waitFor(cdp, 'S.imp && S.imp.fileName==="sales.csv"', 'the sales file');
  check('a sales file opens the sales wizard on المبيعات', await ev('(S.imp.kind||"sales")==="sales"&&S.tab==="entry"'));
  await cdp.evaluate('S.imp.mode="replace"; S.imp.modeChosen=true; applyImport(); 1'); await waitFor(cdp, '!S.imp', 'the sales import');
  check('…and writes the sales, not a count', await ev('S.days[ymd(today())].items.X.sold===3') && await ev(`Object.keys(S.counts).join()===${J(OD)}`));

  console.log('\n--- switched off again ---');
  await cdp.evaluate('S.cfg.stockCountOn=false; S.tab="count"; render(); 1');
  check('off: the tab is gone and the screen falls back', await ev('tabAllowed("count")===false&&S.tab!=="count"'));
  const backX = await ev(plan('X', OD));
  // the sales import above changed X's record, so the reference is taken again with no count on file at all
  const freshX = await ev(`(function(){ var k=S.counts; S.counts={}; var r=${plan('X', OD)}; S.counts=k; return r })()`);
  check('off: the order is exactly as without any count', backX.s === freshX.s && backX.src === null && Object.keys(await ev('S.counts')).length > 0, J([backX, freshX]));

  // before/after on the sample count, for the report
  await cdp.evaluate('S.cfg.stockCountOn=true; 1');
  const sample = await ev(`(function(){ S.counts={}; S.counts[${J(OD)}]={at:"t",file:"sample",items:{X:5,Y:20}};
    var r=[]; ["X","Y"].forEach(function(id){ var p=${'S.products.filter(function(x){return x.id===id})[0]'}; S.cfg.stockCountOn=false; var b=planFor(p,parseYmd(${J(OD)})).suggested;
      S.cfg.stockCountOn=true; var a=planFor(p,parseYmd(${J(OD)})); r.push({p:p.name, shelf:p.shelfLife, counted:S.counts[${J(OD)}].items[id], before:b, after:a.suggested}) }); return r })()`);
  console.log('\n  sample count on ' + OD + ':');
  sample.forEach(r => console.log('    ' + r.p + ' (shelf ' + r.shelf + 'd)  counted ' + r.counted + '  order before ' + r.before + '  after ' + r.after));

  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e) + '\npage errors: ' + pageErrors.join(' | ')); try { if (proc) proc.kill(); } catch (x) { /* gone */ } process.exit(1); });
