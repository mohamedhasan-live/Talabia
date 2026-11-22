'use strict';
/*
 * أيام التغطية بنفسي (1.7.125) on SYNTHETIC data in a throwaway profile, nothing reaches a real branch or the cloud.
 *   - off by default: the window is the schedule's (arrival day and hour), and a day choice on file changes nothing
 *   - on: the arrival hour no longer counts; the order covers exactly the weekdays chosen for its order day, each whole
 *   - an order day with no choice yet starts from the schedule's own days
 *   - an item not ordered on the next order day carries that day's chosen days too (its own cycle), materials alike
 *   - a manual per-date coverage (مدة التغطية) is set aside while the switch is on, and comes back when it is off
 *   - جدول الطلب (moved as is out of Settings in 1.7.126): the switch and the day buttons; the order screen: the day buttons in place of arrival and hour
 *   - the switch and the days belong to the branch record (payload / sanitizeRecord / copy to branches)
 *
 *   node tools/test-cover-pick.js            (dev build)
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-coverpick-'));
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
  console.log('cover-pick test, profile ' + PROFILE + '\n');
  proc = launch();
  const cdp = await connect((await target()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false', 'the sample catalogue');
  const ev = async (x) => JSON.parse(await cdp.evaluate('JSON.stringify(' + x + ')'));

  // Synthetic shop: X a 3-day cake, Y a 30-day coffee; 4 weeks of sales. Orders on today's weekday and 3 days later.
  await cdp.evaluate(`(function(){
    S.products=[{id:"X",name:"كيكة اختبار",shelfLife:3,packSize:1,moq:0,active:true,unit:"حبة",aliases:[]},
                {id:"Y",name:"قهوة اختبار",shelfLife:30,packSize:1,moq:0,active:true,unit:"كيس",aliases:[]}];
    S.days={}; S.imports=[]; S.events=[]; S.stock={}; S.orders={}; S.counts={};
    S.cfg.trackStock=false; S.cfg.itemDays={}; var dw=today().getDay(); S.cfg.orderDays=[dw,(dw+3)%7].sort();
    for(var i=1;i<=28;i++){ var d=addDays(today(),-i), k=ymd(d);
      S.days[k]={date:k, items:{X:{sold:6+(i%4),waste:0,stockout:false}, Y:{sold:(i%3===0?1:0),waste:0,stockout:false}}, closed:true};
      S.imports.push({id:"t"+k,from:k,to:k,complete:true,mode:"replace",hash:""}); }
    relearn(); return 1 })()`);
  const OD = await ev('ymd(today())');
  const DW = await ev('today().getDay()');
  const P = (id) => `S.products.filter(function(x){return x.id==="${id}"})[0]`;
  const plan = (id, od) => `(function(){var pl=planFor(${P(id)},parseYmd("${od}")); return {s:pl.suggested, e:pl.expected, t:pl.target, cap:pl.cap, days:pl.win.days.map(ymd), w:pl.win.weights}})()`;
  const win = (od) => `(function(){var w=coverageWindow(parseYmd("${od}")); return {days:w.days.map(ymd), w:w.weights, span:w.span, picked:!!w.picked, manual:!!w.manual}})()`;
  const plus = (n) => ev(`ymd(addDays(parseYmd(${J(OD)}),${n}))`);
  const wd = (n) => (DW + n) % 7;

  console.log('--- off by default ---');
  check('DEFAULT_CFG.coverPickOn is false', await ev('DEFAULT_CFG.coverPickOn===false'));
  check('a fresh branch config has it off', await ev('freshCfg().coverPickOn===false'));
  const base = await ev(win(OD)), baseX = await ev(plan('X', OD)), baseY = await ev(plan('Y', OD));
  check('off: the window starts at the arrival hour (first day partial)', !base.picked && base.w[0] < 1, J(base));
  await cdp.evaluate(`S.cfg.coverPick={}; S.cfg.coverPick[${J(String(DW))}]=[${wd(1)},${wd(2)}]; 1`);
  const offX = await ev(plan('X', OD)), offY = await ev(plan('Y', OD));
  check('off + days on file: X order unchanged', J(offX) === J(baseX), J([baseX, offX]));
  check('off + days on file: Y order unchanged', J(offY) === J(baseY), J([baseY, offY]));

  console.log('\n--- on: the chosen days, whole, no arrival hour ---');
  await cdp.evaluate('S.cfg.coverPickOn=true; 1');
  const on = await ev(win(OD));
  check('on: the window is exactly the two chosen days', J(on.days) === J([await plus(1), await plus(2)]), J(on));
  check('…each day whole, span 2', on.picked && on.w.every(x => x === 1) && on.span === 2, J(on));
  const onX = await ev(plan('X', OD));
  const sumX = await ev(`demandFc(${P('X')},parseYmd(${J(await plus(1))}))+demandFc(${P('X')},parseYmd(${J(await plus(2))}))`);
  check('X: expected is the forecast of those two days', Math.abs(onX.e - sumX) < 1e-9, J([onX.e, sumX]));
  await cdp.evaluate(`S.cfg.dayCfg={}; S.cfg.dayCfg[${J(String(DW))}]={lead:2,hour:7}; 1`);
  check('the arrival day and hour no longer move the order', J(await ev(plan('X', OD))) === J(onX));
  await cdp.evaluate('S.cfg.dayCfg={}; 1');
  await cdp.evaluate(`S.cfg.coverPick[${J(String(DW))}]=[${wd(3)},${wd(1)},${wd(5)}]; 1`);
  const gap = await ev(win(OD));
  check('days need not touch: 1, 3, 5 days after, in order', J(gap.days) === J([await plus(1), await plus(3), await plus(5)]), J(gap));
  await cdp.evaluate(`S.cfg.coverPick[${J(String(DW))}]=[${DW}]; 1`);
  check('the order weekday itself means the same day next week', J((await ev(win(OD))).days) === J([await plus(7)]));

  console.log('\n--- an order day with no choice yet ---');
  await cdp.evaluate('S.cfg.coverPick={}; 1');
  const def = await ev(win(OD));
  check('starts from the schedule days, each whole', J(def.days) === J(base.days) && def.w.every(x => x === 1), J([base, def]));
  check('coverPickDays names the same weekdays', J(await ev(`coverPickDays(${DW})`)) === J(base.days.map(d => new Date(d + 'T12:00:00').getDay())));

  console.log('\n--- an item skipped on the next order day carries its days ---');
  await cdp.evaluate(`S.cfg.coverPick={}; S.cfg.coverPick[${J(String(DW))}]=[${wd(1)},${wd(2)},${wd(3)}]; S.cfg.coverPick[${J(String(wd(3)))}]=[${wd(4)},${wd(5)}]; 1`);
  await cdp.evaluate(`S.cfg.itemDays={"p:X":{}}; S.cfg.itemDays["p:X"][${J(String(wd(3)))}]="x"; 1`);
  const own = await ev(plan('X', OD));
  check('X (not ordered on the second day) covers both orders\' days', J(own.days) === J([await plus(1), await plus(2), await plus(3), await plus(4), await plus(5)]), J(own));
  check('Y (ordered on both) covers its own three', J((await ev(plan('Y', OD))).days) === J([await plus(1), await plus(2), await plus(3)]));
  await cdp.evaluate('S.cfg.itemDays={}; 1');

  console.log('\n--- a manual per-date coverage ---');
  await cdp.evaluate(`covOvSet(parseYmd(${J(OD)}),{d:${J(await plus(1))},n:5,h:20}); 1`);
  check('on: the manual coverage is set aside', J((await ev(win(OD))).days) === J([await plus(1), await plus(2), await plus(3)]));
  const keepPick = await ev(`S.cfg.coverPick[${J(String(DW))}]`);
  await cdp.evaluate(`delete S.cfg.coverPick[${J(String(DW))}]; 1`);
  const fromManual = await ev(win(OD));
  check('on, no choice yet: starts from the days the manual coverage shows, each whole',
    J(fromManual.days) === J([await plus(1), await plus(2), await plus(3), await plus(4), await plus(5), await plus(6)]) && fromManual.w.every(x => x === 1), J(fromManual));
  await cdp.evaluate(`S.cfg.coverPick[${J(String(DW))}]=${J(keepPick)}; 1`);
  await cdp.evaluate('S.cfg.coverPickOn=false; 1');
  check('off: the manual coverage is back', (await ev(win(OD))).manual === true);
  await cdp.evaluate(`covOvSet(parseYmd(${J(OD)}),null); 1`);
  check('off, cleared: back to the schedule exactly', J(await ev(plan('X', OD))) === J(baseX));

  console.log('\n--- Settings: the section is gone ---');
  await cdp.evaluate('S.tab="setup"; render(); 1');
  check('Settings has no switch', await ev('!document.getElementById("cfgCoverPick")'));
  check('…and no أيام التغطية section there', await ev(`!document.querySelector('#view .paneSec[data-g="setup"][data-s="cover"]')`));

  console.log('\n--- جدول الطلب ---');
  await cdp.evaluate('S.tab="schedule"; render(); 1');
  check('the schedule screen has its own أيام التغطية section', await ev(`!!document.querySelector('#view .paneSec[data-g="schedule"][data-s="cover"]')`));
  check('the schedule screen has the switch, off', await ev('!!document.getElementById("cfgCoverPick")&&document.getElementById("cfgCoverPick").checked===false'));
  check('…no day buttons while off', await ev('document.querySelectorAll("#view .covPick").length===0'));
  await cdp.evaluate('var c=document.getElementById("cfgCoverPick"); c.checked=true; c.dispatchEvent(new Event("change",{bubbles:true})); 1');
  check('switching on saves it', await ev('S.cfg.coverPickOn===true'));
  check('…and shows 7 day buttons for each order day', await ev('document.querySelectorAll("#view .covPick").length===7*S.cfg.orderDays.length'));
  check('…the first button is the day after the order day', await ev(`+document.querySelector('#view .covPick[data-o="${DW}"]').dataset.d===${wd(1)}`));
  const pressed = await ev(`[].map.call(document.querySelectorAll('#view .covPick[data-o="${DW}"].primary'),function(b){return +b.dataset.d})`);
  check('…pressed: the chosen days', J(pressed.sort()) === J([wd(1), wd(2), wd(3)].sort()), J(pressed));
  await cdp.evaluate(`document.querySelector('#view .covPick[data-o="${DW}"][data-d="${wd(6)}"]').click(); 1`);
  check('a press adds a day', J(await ev(`S.cfg.coverPick[${J(String(DW))}].slice().sort()`)) === J([wd(1), wd(2), wd(3), wd(6)].sort()));
  await cdp.evaluate(`document.querySelector('#view .covPick[data-o="${DW}"][data-d="${wd(6)}"]').click(); 1`);
  check('a second press takes it off', (await ev(`S.cfg.coverPick[${J(String(DW))}].length`)) === 3);
  await cdp.evaluate(`S.cfg.coverPick[${J(String(DW))}]=[${wd(1)}]; render(); document.querySelector('#view .covPick[data-o="${DW}"][data-d="${wd(1)}"]').click(); 1`);
  check('the last day cannot be taken off', J(await ev(`S.cfg.coverPick[${J(String(DW))}]`)) === J([wd(1)]));

  console.log('\n--- the order screen ---');
  await cdp.evaluate(`S.cfg.coverPick[${J(String(DW))}]=[${wd(1)},${wd(2)}]; S.planDate=${J(OD)}; S.tab="order"; render(); 1`);
  check('on: no arrival date or hour fields', await ev('!document.getElementById("covDate")&&!document.getElementById("covHour")'));
  check('…the day buttons of this order day instead', await ev(`document.querySelectorAll('#view .covPick[data-o="${DW}"]').length===7`));
  await cdp.evaluate(`document.querySelector('#view .covPick[data-o="${DW}"][data-d="${wd(3)}"]').click(); 1`);
  check('a press there changes the window', (await ev(win(OD))).days.length === 3);
  check('the header names no arrival hour', await ev('document.querySelector("#view .plan .win").textContent.indexOf("تصل")<0'));
  check('the cards draw one bar per chosen day', await ev('(function(){var s=[].filter.call(document.querySelectorAll("#view .ocard svg"),function(x){return x.querySelector("text")})[0]; return !!s&&s.querySelectorAll("text").length===3})()'));
  await cdp.evaluate('S.cfg.coverPickOn=false; render(); 1');
  check('off: the arrival fields are back', await ev('!!document.getElementById("covDate")&&!!document.getElementById("covHour")'));

  console.log('\n--- the branch record ---');
  await cdp.evaluate('S.cfg.coverPickOn=true; 1');
  check('sanitizeRecord keeps the switch and the days', await ev(`(function(){var c=sanitizeRecord(JSON.parse(JSON.stringify(payload()))).cfg; return c.coverPickOn===true&&c.coverPick[${J(String(DW))}].length===3})()`));
  check('sanitizeRecord drops a bad key and bad days', await ev(`(function(){var d=JSON.parse(JSON.stringify(payload())); d.cfg.coverPick={"9":[1],"x":[2],"1":[7,"a",-1,3,3]}; return JSON.stringify(sanitizeRecord(d).cfg.coverPick)==='{"1":[3]}'})()`));
  check('copy to branches carries both', await ev('CLONE_CFG_ORDER.indexOf("coverPickOn")>=0&&CLONE_CFG_ORDER.indexOf("coverPick")>=0'));

  console.log('\n--- English ---');
  check('every new Arabic text has an English line', await ev(`["أيام التغطية","أختار أيام التغطية بنفسي","تختارها بنفسك","حسب وصول التحويل"].every(function(k){return !!(window.I18N_EN&&I18N_EN[k])})`));

  cdp.close(); proc.kill(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e) + '\npage errors: ' + pageErrors.join(' | ')); try { if (proc) proc.kill(); } catch (x) { /* gone */ } process.exit(1); });
