'use strict';
/*
 * The Odoo link, through the real app on a COPY of this computer's records, against a stand-in Odoo (tools/odoo-mock.js).
 * The same report through the link and through the Excel import must leave the same record; a day the shop wrote stays
 * until the shop decides; unknown names are never dropped; the key shows nowhere.
 *   node tools/test-odoo.js          (DAFTAR_EXE=… for the packaged app)
 */
const { runReal, check, J } = require('./real-app');
const { startOdoo } = require('./odoo-mock');
const fs = require('fs'), os = require('os'), path = require('path');

const KEY = 'test-odoo-key-' + 'f3a9c1d27e';
const odd = (k) => 'ODD-' + k;

runReal(async (ev, send, init, PROFILE) => {
  // two branches with history, and some days long before their first record (empty, so nothing clashes)
  const pick = JSON.parse(await ev(`(async function(){ var out=[]; for(var b of S.ws.branches){ var r=await BR.load(b.id); var d=r&&r.data; if(!d||!d.days) continue; var ks=Object.keys(d.days).filter(function(k){ var it=d.days[k].items||{}; return Object.keys(it).some(function(p){return +it[p].sold>0}) }).sort(); if(ks.length<20) continue;
    var ps=(d.products||[]).filter(function(p){return p.active!==false}).slice(0,6).map(function(p){return {id:p.id,name:p.name}}); out.push({id:b.id,name:b.name,first:ks[0],last:ks[ks.length-1],days:ks,products:ps}) } return JSON.stringify(out) })()`));
  check('two branches with a history to test on', pick.length >= 2, J(pick.map(p => p.name)));
  const [A, B] = pick;
  const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const earliest = pick.map(p => p.first).sort()[0];
  const xlDay = add(earliest, -40), syncDay = add(earliest, -30), handDay = add(earliest, -20), newDay = add(earliest, -25), today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);

  const rowsA = A.products.map((p, i) => ({ name: p.name, qty: 5 + i * 2 }));
  const rowsB = B.products.map((p, i) => ({ name: p.name, qty: 9 + i }));
  const lines = [];
  rowsA.forEach(r => lines.push({ date: syncDay, config: 1, name: r.name, qty: r.qty - 1, hour: 23 }));           // split by a late hour…
  rowsA.forEach(r => lines.push({ date: syncDay, config: 1, name: r.name, qty: 2, hour: 1 }));                    // …and an early one (21:00–24:00 UTC is the day before in UTC)
  rowsA.forEach(r => lines.push({ date: syncDay, config: 1, name: r.name, qty: -1, hour: 14 }));                  // a refund nets out
  lines.push({ date: syncDay, config: 1, name: rowsA[0].name, qty: 999, state: 'draft' });                        // an open order never counts
  lines.push({ date: syncDay, config: 1, name: rowsA[0].name, qty: 999, state: 'cancel' });
  rowsB.forEach(r => lines.push({ date: syncDay, config: 2, name: r.name, qty: r.qty }));
  rowsA.forEach(r => lines.push({ date: handDay, config: 1, name: r.name, qty: r.qty }));
  lines.push({ date: newDay, config: 1, name: odd('صنف جديد تماما'), qty: 4 }); rowsA.forEach(r => lines.push({ date: newDay, config: 1, name: r.name, qty: r.qty }));
  rowsA.forEach(r => lines.push({ date: today, config: 1, name: r.name, qty: 3 }));
  const mock = await startOdoo({ key: KEY, shops: [{ id: 1, name: A.name }, { id: 2, name: B.name }, { id: 3, name: 'نقطة أخرى لا فرع لها' }], lines });

  const cfg = async (o) => JSON.parse(await ev(`window.desktop.odooSetConfig(${J(o)}).then(function(r){return JSON.stringify(r)})`));
  await cfg({ url: mock.url, db: 'shop', login: 'sync@shop.sa' });
  await ev(`window.desktop.odooSetKey(${J(KEY)}).then(function(s){ ODOO.state=s; return 1 })`);

  console.log('--- the connection ---');
  const t = JSON.parse(await ev('window.desktop.odooTest().then(function(r){return JSON.stringify(r)})'));
  check('the test shows the version and the points of sale', t.ok && t.version === '18.0+e' && t.shops.length === 3, J(t));
  const mapped = JSON.parse(await ev(`(function(){ return JSON.stringify([odooMatch(${J(A.name)}),odooMatch(${J(B.name)}),odooMatch("نقطة أخرى لا فرع لها")]) })()`));
  check('a point of sale matches its branch by name, and one with no branch matches nothing', mapped[0] === A.id && mapped[1] === B.id && mapped[2] === '', J(mapped));
  await cfg({ map: { 1: A.id, 2: B.id } });
  await ev('odooLoad()');

  const sold = async (bid, day) => JSON.parse(await ev(`(async function(){ flushSave(); await __w(300); var r=await BR.load(${J(bid)}); var it=(r.data.days[${J(day)}]||{}).items||{}, o={}; Object.keys(it).sort().forEach(function(k){ if(+it[k].sold) o[k]=+it[k].sold }); return JSON.stringify(o) })()`));
  const importsOf = async (bid) => JSON.parse(await ev(`BR.load(${J(bid)}).then(function(r){ return JSON.stringify(r.data.imports||[]) })`));

  console.log('--- the same report by file and by the link ---');
  // the very figures the link will net to, as a POS report file for one earlier day, in the open branch A
  await ev(`openBranch(${J(A.id)},{})`); await ev('__w(400)');
  const csv = ['تقرير طلبات نقاط البيع، ' + A.name, 'الفترة: من ' + xlDay + ' إلى ' + xlDay, 'التاريخ,المنتج,الكمية'].concat(rowsA.map(r => [xlDay, r.name, r.qty].join(','))).join('\n');
  await ev(`(function(){ var f=new File([${J(csv)}],"report.csv",{type:"text/csv"}); startImport(f); return 1 })()`); await ev('__w(500)');
  const xlState = JSON.parse(await ev('JSON.stringify({ok:!!S.imp, a:(function(){ S.imp.mode="replace"; S.imp.modeChosen=true; applyImport(); return 1 })()})'));
  check('the file went through the import', xlState.ok, J(xlState));
  const before = await ev('S.branchId');
  const r1 = JSON.parse(await ev(`odooRun({from:${J(syncDay)},to:${J(syncDay)},manual:true}).then(function(r){return JSON.stringify(r)})`));
  check('the link ran', r1.ok && r1.source === 'report' && r1.wrote === 2, J(r1).slice(0, 400));
  check('the open branch is still open after it', (await ev('S.branchId')) === before && (await ev('!ODOO.busy && !document.getElementById("odooBusy")')));
  const xs = await sold(A.id, xlDay), ys = await sold(A.id, syncDay);
  check('the link leaves exactly what the file left (branch × product)', J(xs) === J(ys) && Object.keys(ys).length === rowsA.length, J({ xs, ys }));
  const xb = await sold(B.id, syncDay);
  check('…in the other branch too, without opening it on screen', Object.values(xb).reduce((a, v) => a + v, 0) === rowsB.reduce((a, r) => a + r.qty, 0), J(xb));
  const cov = JSON.parse(await ev(`BR.load(${J(A.id)}).then(function(r){ var L=r.data.imports||[], f=function(d){ for(var i=L.length-1;i>=0;i--){ if((L[i].days||[]).indexOf(d)>=0) return {c:L[i].complete, r:L[i].reason} } return null }; return JSON.stringify([f(${J(xlDay)}),f(${J(syncDay)})]) })`));
  check('both are recorded as a complete report', cov[0] && cov[1] && cov[0].c === true && cov[1].c === true, J(cov));
  const zeroes = JSON.parse(await ev(`BR.load(${J(A.id)}).then(function(r){ var f=function(d){ return Object.keys(r.data.days[d].items).filter(function(k){return r.data.days[d].items[k].sold===0}).length }; return JSON.stringify([f(${J(xlDay)}),f(${J(syncDay)})]) })`));
  check('…and the products not sold read zero the same way', zeroes[0] === zeroes[1], J(zeroes));

  console.log('--- the fallback, and the day boundary ---');
  mock.setOption({ noReport: true });
  const dryL = JSON.parse(await ev(`odooRun({from:${J(syncDay)},to:${J(syncDay)},dry:true}).then(function(r){return JSON.stringify(r)})`));
  check('without the report, the order lines give the same figures', dryL.ok && dryL.source === 'lines' && dryL.diffs.length === 0 && dryL.checked === 2, J(dryL).slice(0, 500));
  mock.setOption({ noReport: false });
  check('an order at 01:00 Riyadh belongs to that Riyadh day', ys[A.products[0].id] === rowsA[0].qty, J(ys));

  console.log('--- again: nothing changes ---');
  const impN = (await importsOf(A.id)).length;
  const r2 = JSON.parse(await ev(`odooRun({from:${J(syncDay)},to:${J(syncDay)}}).then(function(r){return JSON.stringify(r)})`));
  check('the same day pulled again writes nothing', r2.ok && r2.wrote === 0 && r2.same === 2, J(r2).slice(0, 300));
  check('…and adds no record', (await importsOf(A.id)).length === impN);

  console.log('--- a late change in Odoo ---');
  mock.options.lines.push({ date: syncDay, config: 1, name: rowsA[1].name, qty: -2, hour: 18 });
  const r3 = JSON.parse(await ev(`odooRun({from:${J(syncDay)},to:${J(syncDay)}}).then(function(r){return JSON.stringify(r)})`));
  const ys2 = await sold(A.id, syncDay); const pid1 = A.products[1].id;
  check('a late refund updates a day the link wrote', r3.wrote === 1 && ys2[pid1] === rowsA[1].qty - 2, J({ r3: r3.wrote, v: ys2[pid1] }));
  check('…and one record stays for the day', (await importsOf(A.id)).filter(x => x.odoo && x.odoo[syncDay]).length === 1);

  console.log('--- a day the shop wrote ---');
  await ev(`(function(){ var d=${J(handDay)}, r=ensureDay(d); ${J(A.products.map(p => p.id))}.forEach(function(p){ r.items[p]={sold:77,waste:0,stockout:false} }); saveDay(d); return 1 })()`); await ev('__w(800)');
  const handBefore = await sold(A.id, handDay);
  const r4 = JSON.parse(await ev(`odooRun({from:${J(handDay)},to:${J(handDay)}}).then(function(r){return JSON.stringify(r)})`));
  check('a day typed by hand is not overwritten', r4.parked === 1 && r4.wrote === 0 && J(await sold(A.id, handDay)) === J(handBefore), J(r4).slice(0, 300));
  check('…it waits for the shop', (await ev(`ODOO.pending[${J(A.id)}].length`)) === 1 && (await ev(`ODOO.pending[${J(A.id)}][0].why`)) === 'clash');
  await ev(`(async function(){ await odooReviewStart(${J(A.id)}); await __w(400); return 1 })()`);
  check('review opens the ordinary import screen, asking replace or add', await ev('!!S.imp && S.imp.odoo===true && S.imp.modeChosen===false && S.tab==="entry" && importNeedsMode(analyzeImport())'));
  await ev('(function(){ S.imp=null; S.tab="setup"; render(); return 1 })()');
  // a day written by the link and then changed by hand
  await ev(`(function(){ var d=${J(syncDay)}; S.days[d].items[${J(A.products[0].id)}].sold=123; saveDay(d); return 1 })()`); await ev('__w(800)');
  const r5 = JSON.parse(await ev(`odooRun({from:${J(syncDay)},to:${J(syncDay)}}).then(function(r){return JSON.stringify(r)})`));
  check('a day the link wrote and the shop then changed is left alone', r5.parked === 1 && r5.wrote === 0 && (await sold(A.id, syncDay))[A.products[0].id] === 123, J(r5).slice(0, 300));

  console.log('--- a name the app does not know ---');
  const r6 = JSON.parse(await ev(`odooRun({from:${J(newDay)},to:${J(newDay)}}).then(function(r){return JSON.stringify(r)})`));
  check('an unknown product stops the day for review, and writes nothing', r6.parked === 1 && r6.wrote === 0 && !Object.keys(await sold(A.id, newDay)).length, J(r6).slice(0, 300));
  check('…as a name waiting, not dropped', (await ev(`ODOO.pending[${J(A.id)}].filter(function(x){return x.why==="names"}).length`)) === 1);
  await ev(`(function(){ ODOO.pending[${J(A.id)}]=ODOO.pending[${J(A.id)}].filter(function(x){return x.why==="names"}); return 1 })()`);
  await ev(`(async function(){ await odooReviewStart(${J(A.id)}); await __w(400); return 1 })()`);
  check('the ordinary screen lists it among the new names', await ev(`(function(){ var a=analyzeImport(); return Object.keys(a.unmatched).some(function(k){ return a.unmatched[k].name.indexOf("صنف جديد")>=0 }) })()`));
  await ev('(function(){ S.imp=null; ODOO.review=null; S.tab="setup"; render(); return 1 })()');

  console.log('--- today ---');
  const r7 = JSON.parse(await ev(`odooRun({from:${J(today)},to:${J(today)}}).then(function(r){return JSON.stringify(r)})`));
  check('today is shown but not written while it is running', r7.ok && r7.wrote === 0 && (await ev(`ODOO.today[${J(A.id)}]`)) === rowsA.length * 3 && !Object.keys(await sold(A.id, today)).filter(k => k === 'never').length, J(r7).slice(0, 200));
  const todayRec = await ev(`BR.load(${J(A.id)}).then(function(r){ return (r.data.imports||[]).filter(function(x){ return x.odoo&&x.odoo[${J(today)}] }).length })`);
  check('…no record of it', todayRec === 0);

  console.log('--- the comparison writes nothing ---');
  const snap = await ev(`BR.load(${J(A.id)}).then(function(r){ return JSON.stringify([r.data.days,r.data.imports]) })`);
  const c = JSON.parse(await ev(`odooRun({from:${J(syncDay)},to:${J(syncDay)},dry:true}).then(function(r){return JSON.stringify(r)})`));
  check('it shows the shop\'s change as a difference', c.ok && c.diffs.some(d => d.date === syncDay && d.rec === 123), J(c.diffs).slice(0, 300));
  await ev('__w(800)');
  check('…and leaves the record exactly as it was', snap === await ev(`BR.load(${J(A.id)}).then(function(r){ return JSON.stringify([r.data.days,r.data.imports]) })`));

  console.log('--- trouble ---');
  const msg = async (x) => { await ev(`(function(){ ${x} })()`); const r = JSON.parse(await ev(`odooRun({from:${J(syncDay)},to:${J(syncDay)},dry:true}).then(function(r){return JSON.stringify(r)})`)); return r; };
  mock.setOption({ down: true });
  const down = await msg('return 1');
  check('the server down: a clear message, and the app goes on', !down.ok && down.code === 'network' && await ev('!ODOO.busy && !!S.ready && odooMsg("network").indexOf("تعذّر الوصول")===0'), J(down));
  mock.setOption({ down: false });
  await ev('window.desktop.odooSetKey("wrong-key-000").then(function(s){ ODOO.state=s; return 1 })');
  const bad = await msg('return 1');
  check('a wrong key: a clear message', !bad.ok && bad.code === 'auth' && (await ev('odooMsg("auth")')).indexOf('رفض') === 0, J(bad));
  await ev(`window.desktop.odooSetKey(${J(KEY)}).then(function(s){ ODOO.state=s; return 1 })`);

  console.log('--- the key ---');
  await ev('(function(){ S.tab="setup"; var P=panesLoad(); P.setup="odoo"; localStorage.setItem("talabia.panes.v1",JSON.stringify(P)); render(); return 1 })()'); await ev('__w(400)');
  check('the section is drawn, with its fields', await ev('!!document.getElementById("odooUrl")&&!!document.getElementById("odooNow")&&document.querySelectorAll(".odooMap").length===3'));
  const sawKey = await ev(`(function(){ var s=document.documentElement.outerHTML+JSON.stringify(ODOO)+JSON.stringify(localStorage); return s.indexOf(${J(KEY)})>=0 })()`);
  check('the key is nowhere in the page, its state or its storage', !sawKey);
  const st = JSON.parse(await ev('window.desktop.odooState().then(function(r){return JSON.stringify(r)})'));
  check('the state the page gets has no key', !J(st).includes(KEY) && st.hasKey === true && !('key' in st));
  check('the key did travel to Odoo (the check above is meaningful)', mock.bodies.some(b => b.includes(KEY)));
  const dir = PROFILE;
  let onDisk = null;
  if (dir && fs.existsSync(path.join(dir, 'odoo.json'))) {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => /^(Cache|Code Cache|GPUCache|DawnCache|DawnGraphiteCache|DawnWebGPUCache|Network|blob_storage|Shared Dictionary|Crashpad)$/i.test(e.name) ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    onDisk = walk(dir).filter(f => { try { return fs.statSync(f).size < 30e6 && fs.readFileSync(f).includes(KEY); } catch (e) { return false; } });
  }
  check('the key is written nowhere readable on disk', onDisk && onDisk.length === 0, J(onDisk));
  await mock.close();
});
