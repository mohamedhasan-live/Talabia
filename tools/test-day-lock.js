'use strict';
const { shown, shownRe } = require('./shown-ar');
/*
 * A day gone by opens to read; changing it is a permission the owner gives (تعديل الأيام السابقة,
 * entry.edit). Today stays as it was (entry.record). Through the real app and a mock Supabase:
 * the owner sees the permission in the role editor; an account without it reads a past day but
 * cannot change it (fields locked, no عدّل هذا اليوم, no reopening, a script edit refused);
 * the owner gives it and the same account can.
 *
 *   node tools/test-day-lock.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeStore } = require('../store');
const { startMock } = require('./mock-supabase');
const { killOrphans } = require('./orphans');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const EXE = process.env.DAFTAR_EXE || null;
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-daylock-'));
const LEGACY = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-daylock-leg-'));
const PORT = 9900 + Math.floor(Math.random() * 90);
const KEY = 'test-key-' + Date.now();

let pass = 0, fail = 0; const pageErrors = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail !== undefined ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const Y = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return ymd(d); })();
const rec = { v: 1, cfg: { branch: 'فرع تشيززز', orderDays: [0, 3] },
  products: [0, 1, 2].map(i => ({ id: 'z' + i, name: 'صنف z' + i, unit: 'حبة', shelfLife: 5, packSize: 1, active: true })),
  days: { [Y]: { date: Y, items: { z0: { sold: 7, waste: 0, stockout: false }, z1: { sold: 3, waste: 0, stockout: false } }, closed: true } },
  stock: {}, events: [], orders: {} };
makeStore(path.join(LEGACY, 'daftar-chezzz')).save(rec);

async function target() {
  for (let i = 0; i < 80; i++) {
    try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); const p = l.find(t => t.type === 'page'); if (p) return p; } catch (e) {}
    await sleep(500);
  }
  throw new Error('no page');
}
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const w = new Map();
    const send = (m, p) => new Promise(r => { const n = ++id; w.set(n, r); ws.send(JSON.stringify({ id: n, method: m, params: p || {} })); });
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && w.has(m.id)) { w.get(m.id)(m); w.delete(m.id); }
      if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
    });
    ws.addEventListener('error', reject);
    ws.addEventListener('open', async () => {
      await send('Runtime.enable'); await send('Page.enable');
      resolve({ ev: async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
        if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; },
        close: () => ws.close() });
    });
  });
}
async function waitFor(c, expr, label, ms = 25000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { try { if (await c.ev('!!(' + expr + ')')) return true; } catch (e) {} await sleep(250); }
  throw new Error('timed out waiting for ' + label);
}

(async () => {
  killOrphans(); process.on('exit', killOrphans);
  const mock = await startMock({ key: KEY });
  mock.addUser('owner@shop.sa', 'S3cure-pass');
  const env = Object.assign({}, process.env, { DAFTAR_LEGACY_ROOT: LEGACY, DAFTAR_CLOUD_URL: mock.url + '/rest/v1/', DAFTAR_CLOUD_KEY: KEY });
  const args = ['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT];
  const proc = EXE ? spawn(EXE, args, { env }) : spawn(ELECTRON, ['.'].concat(args), { cwd: ROOT, env });
  const c = await connect((await target()).webSocketDebuggerUrl);
  const signIn = async (em, pw) => {
    await waitFor(c, '!document.getElementById("gate").hidden && !document.getElementById("gateForm").hidden', 'the sign-in screen');
    await c.ev(`(function(){document.getElementById("gateEmail").value=${JSON.stringify(em)};document.getElementById("gatePass").value=${JSON.stringify(pw)};document.getElementById("gateBtn").click();return 1})()`);
  };
  const toEntry = async () => { await c.ev('document.querySelector(\'#tabs button[data-tab="entry"]\').click(); 1'); await waitFor(c, 'S.tab==="entry"', 'the day-close screen'); await sleep(300); };
  const openPane = (k) => c.ev(`(function(){var b=document.querySelector('.paneSec[data-g="entry"][data-s="${k}"]'); if(b&&!b.classList.contains("on")) b.click(); return !!b})()`);
  const openDay = async (d) => { await c.ev('S.dayOpen=null; render(); 1'); await openPane('days'); await sleep(200);
    await c.ev(`(function(){var o=document.querySelector('#entDaysTable tr.dayDetail'); var r=document.querySelector('#entDaysTable tr.entDay[data-d="${d}"]'); if(r&&!(o&&o.dataset.d==="${d}")) r.click(); return 1})()`); await sleep(400); };
  const fieldsLocked = () => c.ev('(function(){var f=document.querySelectorAll(".entIn"); return f.length>0 && Array.prototype.every.call(f,function(i){return i.disabled})})()');

  console.log('--- the owner: the permission is offered ---');
  await waitFor(c, 'window.S && S.ready && S.branchId', 'the app to start', 90000);
  await c.ev('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');
  await signIn('owner@shop.sa', 'S3cure-pass');
  await waitFor(c, 'S.cloud && S.cloud.status==="ok" && document.getElementById("gate").hidden', 'the owner to be in');
  check('تعديل الأيام السابقة is a permission of المبيعات', await c.ev('PERM_GROUPS.some(function(g){return g.title==="المبيعات"&&g.items.some(function(it){return it[0]==="entry.edit"&&/تعديل الأيام السابقة/.test(it[1])})})'));
  check('…and it needs the day-close screen', await c.ev('PERM_PARENT["entry.edit"]==="view.entry"'));
  await toEntry();
  await openDay(Y);
  check('by default a past day is read only, even for the owner', await fieldsLocked() && await c.ev('!document.querySelector("#entDaysTable tr.dayDetail .dayEdit")'));
  await openPane('record'); await sleep(300);
  check('…and تسجيل اليوم says it is switched off in Settings', await c.ev('(function(){var n=document.getElementById("dayReadOnly");return !!n&&/للقراءة فقط/.test(n.textContent)&&/الإعدادات/.test(n.textContent)})()'));
  check('…no close / reopen for it', await c.ev('!document.getElementById("closeDay")'));
  await c.ev(`(function(){var i=document.querySelector('.entIn[data-pid="z0"][data-f="sold"]'); i.disabled=false; i.value="70"; i.dispatchEvent(new Event("input",{bubbles:true})); return 1})()`);
  await sleep(400);
  check('…and a script edit is refused for the owner too', await c.ev('S.days[' + JSON.stringify(Y) + '].items.z0.sold') === 7);
  await c.ev(`document.querySelector('#tabs button[data-tab="setup"]').click(); 1`); await waitFor(c, 'S.tab==="setup"', 'settings'); await sleep(300);
  check('Settings has السماح بتعديل الأيام السابقة, off', await c.ev('(function(){var x=document.getElementById("cfgPastEdit");return !!x&&!x.checked&&/السماح بتعديل الأيام السابقة/.test(x.closest("label").textContent)})()'));
  await c.ev('document.getElementById("cfgPastEdit").click(); 1'); await sleep(400);
  check('the owner switches it on', await c.ev('S.cfg.editPastDays===true && document.getElementById("cfgPastEdit").checked'));
  await toEntry();
  await openDay(Y);
  check('now the owner may change a past day', !(await fieldsLocked()) && await c.ev('!!document.querySelector("#entDaysTable tr.dayDetail .dayEdit")'));
  await c.ev('cloudSyncNow()'); await sleep(1500);

  console.log('--- an account without it ---');
  mock.roles().set('cashier', { name: 'كاشير', perms: { 'view.entry': true, 'entry.record': true, 'entry.close': true } });
  mock.addUser('cashier@shop.sa', 'Cashier-pass-9', true, 'staff', ['chezzz-1']);
  mock.member('cashier@shop.sa').roleId = 'cashier';
  await c.ev('doSignOut()');
  await signIn('cashier@shop.sa', 'Cashier-pass-9');
  await waitFor(c, 'S.cloud && S.cloud.access && S.cloud.access.email==="cashier@shop.sa" && S.branchId==="chezzz-1" && S.days[' + JSON.stringify(Y) + ']', 'the cashier view', 40000);
  await toEntry();
  await c.ev('S.entryDate=ymd(today()); render(); 1'); await openPane('record'); await sleep(300);
  check('today stays open to record', await c.ev('S.entryDate===ymd(today())') && !(await fieldsLocked()));
  await openDay(Y);
  const det = await c.ev('(function(){var x=document.querySelector("#entDaysTable tr.dayDetail");return x?x.textContent:""})()');
  check('a past day still opens to read, product by product', /صنف z0/.test(det) && /7/.test(det), det);
  check('…with no عدّل هذا اليوم', await c.ev('!document.querySelector("#entDaysTable tr.dayDetail .dayEdit")'));
  check('its fields are locked', await fieldsLocked());
  await openPane('record'); await sleep(300);
  check('تسجيل اليوم says the day is read only', await c.ev('(function(){var n=document.getElementById("dayReadOnly");return !!n&&!n.hidden&&/للقراءة فقط/.test(n.textContent)})()'));
  check('the reopen button is hidden for a past day', await c.ev('(function(){var b=document.getElementById("closeDay");return !b||b.hidden})()'));
  await c.ev(`(function(){var i=document.querySelector('.entIn[data-pid="z0"][data-f="sold"]'); i.disabled=false; i.value="70"; i.dispatchEvent(new Event("input",{bubbles:true})); return 1})()`);
  await sleep(400);
  check('a script edit of the past day is refused', await c.ev('S.days[' + JSON.stringify(Y) + '].items.z0.sold') === 7);
  await c.ev('document.getElementById("closeDay")&&document.getElementById("closeDay").click(); 1'); await sleep(300);
  check('…and so is reopening it', await c.ev('S.days[' + JSON.stringify(Y) + '].closed') === true);

  await c.ev(`document.querySelector('#tabs button[data-tab="setup"]').click(); 1`); await sleep(400);
  check('the switch is the owner’s: not shown to the account', await c.ev('!document.getElementById("cfgPastEdit")'));
  await toEntry();

  console.log('--- the owner gives it ---');
  mock.roles().get('cashier').perms['entry.edit'] = true;
  await c.ev('cloudSyncNow()');
  await waitFor(c, 'S.cloud.access.perms && S.cloud.access.perms["entry.edit"]===true', 'the new permission');
  await c.ev('render()'); await sleep(300);
  await openDay(Y);
  check('now عدّل هذا اليوم is there', await c.ev('!!document.querySelector("#entDaysTable tr.dayDetail .dayEdit")'));
  check('and the fields open', !(await fieldsLocked()));
  await c.ev(`(function(){var i=document.querySelector('.entIn[data-pid="z0"][data-f="sold"]'); i.value="8"; i.dispatchEvent(new Event("input",{bubbles:true})); return 1})()`);
  await sleep(400);
  check('…and the edit is kept', await c.ev('S.days[' + JSON.stringify(Y) + '].items.z0.sold') === 8);
  await c.ev('S.cfg.editPastDays=false; render(); 1'); await openDay(Y);
  check('with the switch off again, even the permission reads only', await fieldsLocked() && await c.ev('!document.querySelector("#entDaysTable tr.dayDetail .dayEdit")'));

  console.log('--- replacing a recorded day on import is a permission too ---');
  mock.roles().get('cashier').perms['entry.import'] = true;
  await c.ev('cloudSyncNow()');
  await waitFor(c, 'S.cloud.access.perms && S.cloud.access.perms["entry.import"]===true', 'the import permission');
  const T = await c.ev('ymd(today())');
  const pickCsv = (name, rows) => c.ev(`(function(){ var inp=document.getElementById("impFile"), dt=new DataTransfer();
    dt.items.add(new File([${JSON.stringify('Date,Product,Quantity\n' + rows.map(r => r.join(',')).join('\n') + '\n')}], ${JSON.stringify(name)}, {type:"text/csv"}));
    inp.files=dt.files; inp.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()`);
  await toEntry();
  await pickCsv('two-days.csv', [[Y, 'صنف z0', 50], [T, 'صنف z0', 4]]);
  await waitFor(c, 'S.imp && S.imp.fileName==="two-days.csv" && S.imp.fingerprint', 'the file');
  await sleep(300);
  const row = JSON.parse(await c.ev(`(function(){var r=document.querySelector('#impDays tr[data-day="${Y}"]'); return JSON.stringify(r?{t:r.textContent, op:+getComputedStyle(r).opacity, locked:r.classList.contains("impLocked")}:null)})()`));
  check('without it, the recorded day still shows — faded, marked recorded before', row && row.locked && row.op < 1 && shownRe('مسجّل من قبل').test(row.t), JSON.stringify(row));
  check('…replace and add show faded and locked', await c.ev('(function(){var r=document.getElementById("impModeRep"), a=document.getElementById("impModeAdd"); return !!r&&!!a&&r.disabled&&a.disabled})()'));
  check('…the reason is said', await c.ev('/صلاحية/.test((document.getElementById("impModeAsk")||{}).textContent||"")'));
  check('تعديل during the import is a permission: hidden without it', await c.ev('(function(){var b=document.getElementById("impEdit");return !b||b.hidden})()'));
  check('…and the file can still be imported (its new days)', await c.ev('!document.getElementById("impApply").disabled'));
  await c.ev('document.getElementById("impApply").click(); 1');
  await waitFor(c, '!S.imp', 'the import');
  check('the recorded day is left as it was', await c.ev(`S.days[${JSON.stringify(Y)}].items.z0.sold`) === 8);
  check('the new day is imported', await c.ev(`S.days[${JSON.stringify(T)}]&&S.days[${JSON.stringify(T)}].items.z0&&S.days[${JSON.stringify(T)}].items.z0.sold`) === 4);
  check('the import record lists only the day it wrote', await c.ev(`JSON.stringify(S.imports[S.imports.length-1].days)`) === JSON.stringify([T]));

  mock.roles().get('cashier').perms['entry.replace'] = true;
  mock.roles().get('cashier').perms['entry.impedit'] = true;
  await c.ev('cloudSyncNow()');
  await waitFor(c, 'S.cloud.access.perms && S.cloud.access.perms["entry.replace"]===true && S.cloud.access.perms["entry.impedit"]===true', 'the replace permission');
  check('استبدال يومٍ مسجّل is a permission of المبيعات', await c.ev('PERM_GROUPS.some(function(g){return g.title==="المبيعات"&&g.items.some(function(it){return it[0]==="entry.replace"})}) && PERM_PARENT["entry.replace"]==="view.entry"'));
  await pickCsv('again.csv', [[Y, 'صنف z0', 50]]);
  await waitFor(c, 'S.imp && S.imp.fileName==="again.csv" && S.imp.fingerprint', 'the second file');
  await sleep(300);
  check('…and shown once given', await c.ev('(function(){var b=document.getElementById("impEdit");return !!b&&!b.hidden})()') && await c.ev('PERM_GROUPS.some(function(g){return g.items.some(function(it){return it[0]==="entry.impedit"})}) && PERM_PARENT["entry.impedit"]==="view.entry"'));
  check('with it, replace is open', await c.ev('!document.getElementById("impModeRep").disabled && !document.querySelector("#impDays tr.impLocked")'));
  await c.ev('document.getElementById("impModeRep").click(); 1'); await sleep(200);
  await c.ev('document.getElementById("impApply").click(); 1');
  await waitFor(c, '!S.imp', 'the replace');
  check('…and the recorded day is replaced', await c.ev(`S.days[${JSON.stringify(Y)}].items.z0.sold`) === 50);

  c.close(); proc.kill(); await mock.close(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); fs.rmSync(LEGACY, { recursive: true, force: true }); } catch (e) {}
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e)); process.exit(1); });
