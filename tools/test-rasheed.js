'use strict';
/*
 * رشيد phase 1 (1.7.127): he asks the app himself, through tools that run on this computer on the app's own engine.
 * The real app (app/index.html, build first) runs hidden on a temporary COPY of the records (all branches, both brands):
 *   - the tools exist, each with a short description, and every one runs on every branch
 *   - READ ONLY: nothing is saved while they run (no branch file, no local storage), and the open branch is exactly
 *     as it was: the same branch, brand, records and the same order and forecast numbers, to the last digit
 *   - another branch is answered by the real engine: its numbers equal what the order screen shows when it is opened
 *   - one branch per answer: a branch's results hold only that branch's products; brands never mixed
 *   - a branch manager reaches only the branches on his device; the owner all
 *   - the loop: the service asks for tools, the page runs them and steps again, the final text is shown; what is sent
 *     first is a compact summary (no sales), detail only when a tool is called; each question's size is logged
 *   - no hourly sales, no invoices, no customers: said, not invented
 *
 *   node tools/test-rasheed.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-rasheed-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const EXE = process.env.DAFTAR_EXE || null;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 600) : '')); }
}

fs.cpSync(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'), { recursive: true });
for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) fs.cpSync(path.join(DATA, f), path.join(PROFILE, f), { recursive: true });
for (const f of ['workspace.json', 'company.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));
const stamps = () => fs.readdirSync(path.join(PROFILE, 'branches')).map(b => { const f = path.join(PROFILE, 'branches', b, 'daftar.json'); return b + ':' + (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0); }).join('|');

async function cdpConnect() {
  let t = null;
  for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) { /* booting */ } if (!t) await sleep(500); }
  if (!t) throw new Error('the app never exposed a debuggable page');
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  let id = 0; const wait = new Map(); const errors = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || 'exception'); });
  const send = (method, params) => new Promise(res => { const n = ++id; wait.set(n, res); ws.send(J({ id: n, method, params })); });
  await send('Runtime.enable', {});
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 600000 });
    if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || J(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
  return { ev, errors, close: () => ws.close() };
}

/* The open branch's numbers: every ordered product's suggested quantity and expected demand on the next 3 order days,
 * and every product's forecast for the next 7 days — what must not move by a digit. */
const SNAP = `(function(){ var out={b:S.branchId, brand:CUR_BRAND, days:Object.keys(S.days).length, prods:S.products.length, q:[], f:[]};
  var d=isOrderDay(today())?today():nextOrderDay(today());
  for(var k=0;k<3;k++){ orderedProducts(d).forEach(function(p){ var pl=planFor(p,d); out.q.push([ymd(d),p.id,pl.suggested,pl.expected,pl.target]) }); d=nextOrderDay(addDays(d,1)) }
  activeProducts().forEach(function(p){ for(var i=0;i<7;i++) out.f.push([p.id,i,demandFc(p,addDays(today(),i))]) });
  return JSON.stringify(out) })()`;

(async () => {
  const before = stamps();
  const args = EXE ? ['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT] : ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT];
  const proc = spawn(EXE || ELECTRON, args, { cwd: ROOT, stdio: 'ignore' });
  let cdp;
  try {
    cdp = await cdpConnect();
    const ev = cdp.ev;
    for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); }
    await sleep(1500);
    const branches = await ev('branchList().map(function(b){return {id:b.id,brand:b.brand,name:b.name}})');
    console.log('branches on the copy: ' + branches.length + ', open ' + await ev('S.branchId'));

    console.log('\nthe tools');
    const tools = await ev('typeof RS==="object"&&RS.tools?RS.tools():null');
    const want = ['all_branches', 'branches', 'sales', 'daily', 'weekdays', 'change', 'forecast', 'order', 'accuracy', 'stock_waste', 'recipes', 'schedule', 'events', 'data_quality', 'compare_branches'];
    check('RS.tools() lists the tools', Array.isArray(tools) && want.every(n => tools.some(t => t.name === n)), J(tools && tools.map(t => t.name)));
    if (!Array.isArray(tools)) throw new Error('no tools: nothing more to test');
    check('each tool has a short description and an object schema', tools.every(t => t.description && t.description.length <= 400 && t.parameters && t.parameters.type === 'object'));
    const toolChars = J(tools).length;
    check('all the tools together stay small for the free limits (< 6000 characters)', toolChars < 6000, toolChars);

    console.log('\nread only, the open branch untouched');
    await ev(`(function(){ window.__W={ls:0,save:0}; var si=Storage.prototype.setItem; Storage.prototype.setItem=function(k,v){ window.__W.ls++; window.__W.lsKeys=(window.__W.lsKeys||[]).concat(k); return si.apply(this,arguments) };
      if(window.BR&&BR.save){ var sv=BR.save; BR.save=function(){ window.__W.save++; return sv.apply(this,arguments) } } return 1 })()`);
    const snap0 = await ev(SNAP);
    const runAll = await ev(`(async function(){ var out=[], t0=Date.now(), slow=0;
      var names=RS.tools().map(function(t){return t.name});
      for(var b of branchList()){ for(var n of names){ var a={branch:b.id}; if(n==="compare_branches") a={brand:b.brand};
          var s=Date.now(), r=null, err=null; try{ r=await RS.run(n,a) }catch(e){ err=String(e&&e.stack||e) }
          var ms=Date.now()-s; if(ms>slow) slow=ms;
          out.push({b:b.id, brand:b.brand, n:n, ok:!!(r&&!r.error), err:err||(r&&r.error)||null, bid:r&&r.branch?r.branch.id:null, len:r?JSON.stringify(r).length:0, txt:r?JSON.stringify(r):""}) } }
      return JSON.stringify({rows:out, ms:Date.now()-t0, slow:slow}) })()`);
    const R = JSON.parse(runAll);
    const NODATA = /لا سجلّ مبيعات في هذا الفرع بعد|لا وصفات ولا مواد|لا يكفي السجلّ/;
    const bad = R.rows.filter(r => !r.ok && !NODATA.test(r.err || ''));
    console.log('  (answered "no data yet": ' + R.rows.filter(r => !r.ok && NODATA.test(r.err || '')).length + ' runs, on branches with no sales yet)');
    check('every tool runs on every branch (' + R.rows.length + ' runs, ' + Math.round(R.ms / 1000) + ' s, slowest ' + R.slow + ' ms)', bad.length === 0, J(bad.slice(0, 4).map(r => [r.b, r.n, r.err])));
    check('each result names the branch it is about', R.rows.filter(r => !/^(branches|compare_branches|all_branches)$/.test(r.n)).every(r => r.bid === r.b), J(R.rows.filter(r => !/^(branches|compare_branches|all_branches)$/.test(r.n) && r.bid !== r.b).slice(0, 3).map(r => [r.b, r.n, r.bid])));
    check('every result fits the free limits (≤ 8000 characters)', R.rows.every(r => r.len <= 8000), J(R.rows.filter(r => r.len > 8000).map(r => [r.b, r.n, r.len])));
    check('no e-mail, key or password in any result', R.rows.every(r => !/@[A-Za-z0-9-]+\.|gsk_|sk-ant-|AIza|password|refresh_token/i.test(r.txt)));
    const W = await ev('JSON.stringify(window.__W)');
    check('nothing saved while the tools ran (no branch save, no local storage)', JSON.parse(W).ls === 0 && JSON.parse(W).save === 0, W);
    const snap1 = await ev(SNAP);
    check('the open branch is exactly as it was: same branch, brand, records, every order and forecast number', snap0 === snap1, snap0.slice(0, 200) + ' / ' + snap1.slice(0, 200));
    check('the branch files on disk did not change', stamps() === before);

    console.log('\nanother branch through the real engine');
    const open0 = await ev('S.branchId');
    const other = branches.find(b => b.id !== open0 && b.id === 'chezzz-1') || branches.find(b => b.id !== open0);
    const viaTool = await ev(`RS.run("order",{branch:${J(other.id)}}).then(function(r){return JSON.stringify(r)})`);
    const fcTool = await ev(`RS.run("forecast",{branch:${J(other.id)}, days:3}).then(function(r){return JSON.stringify(r)})`);
    await ev(`openBranch(${J(other.id)}).then(function(){return 1})`);
    for (let i = 0; i < 40; i++) { if (await ev('S.branchId===' + J(other.id) + '&&!S.demo&&S.catBrand===CUR_BRAND').catch(() => false)) break; await sleep(250); }
    await sleep(500);
    const direct = await ev(`(function(){ var t=JSON.parse(${J(viaTool)}); var d=parseYmd(t.orderDate), out={};
      orderedProducts(d).forEach(function(p){ out[p.name]=Math.round(planFor(p,d).suggested*100)/100 }); return JSON.stringify(out) })()`);
    const vt = JSON.parse(viaTool), dq = JSON.parse(direct);
    const toolQ = {}; (vt.items || []).forEach(r => { toolQ[r.name] = Math.round(r.qty * 100) / 100; });
    check('order via the tool = the order screen on that branch (' + other.id + ', ' + Object.keys(dq).length + ' items)', Object.keys(dq).length > 0 && J(Object.keys(dq).sort().map(k => [k, dq[k]])) === J(Object.keys(dq).sort().map(k => [k, toolQ[k]])), J({ tool: toolQ, screen: dq }));
    // 1.7.290: a branch whose next days all forecast 0 lists no items; then one of its ordered items is asked for by name (it is listed even at 0)
    let fcUse = fcTool; if (!(JSON.parse(fcTool).days || []).some(d => (d.items || []).length) && Object.keys(dq).length) fcUse = await ev(`RS.run("forecast",{branch:${J(other.id)}, product:${J(Object.keys(dq)[0])}, days:3}).then(function(r){return JSON.stringify(r)})`);
    const fcDirect = await ev(`(function(){ var t=JSON.parse(${J(fcUse)}), out=[]; (t.days||[]).forEach(function(d){ (d.items||[]).forEach(function(x){ var p=S.products.filter(function(q){return q.name===x.name})[0]; out.push([d.date,x.name,Math.round(x.qty*100)/100, Math.round(demandFc(p,parseYmd(d.date))*100)/100]) }) }); return JSON.stringify(out) })()`);
    const fcd = JSON.parse(fcDirect);
    check('forecast via the tool = the engine on that branch (' + fcd.length + ' values)', fcd.length > 0 && fcd.every(x => x[2] === x[3]), J(fcd.filter(x => x[2] !== x[3]).slice(0, 5)));
    await ev(`openBranch(${J(open0)}).then(function(){return 1})`);
    for (let i = 0; i < 40; i++) { if (await ev('S.branchId===' + J(open0) + '&&!S.demo&&S.catBrand===CUR_BRAND').catch(() => false)) break; await sleep(250); }
    await sleep(500);

    console.log('\none branch, one brand');
    const iso = await ev(`(async function(){ var out=[]; for(var b of branchList()){ var r=await RS.run("sales",{branch:b.id, period:"all"}); var rec=(b.id===S.branchId)?{products:S.products}:(await BR.load(b.id)).data;
      var own={}; (rec.products||[]).forEach(function(p){own[p.name]=1}); var names=(r.items||[]).map(function(x){return x.name});
      out.push({b:b.id, n:names.length, foreign:names.filter(function(n){return !own[n]})}) } return JSON.stringify(out) })()`);
    const I = JSON.parse(iso);
    check('a branch\'s sales hold only that branch\'s products', I.every(x => x.foreign.length === 0), J(I.filter(x => x.foreign.length)));
    const byName = await ev(`RS.run("sales",{branch:"تشيززز الياسمين"}).then(function(r){return r.branch?r.branch.id:r.error})`);
    check('a branch is found by its name', byName === 'chezzz-munid6fmlj', byName);
    const amb = await ev(`RS.run("sales",{branch:"الياسمين"}).then(function(r){return JSON.stringify({id:r.branch&&r.branch.id, brand:r.branch&&r.branch.brand, open:CUR_BRAND, note:r.note||null, err:r.error||null})})`);
    const A = JSON.parse(amb);
    check('a name in both brands goes to the open brand and says so', A.id && A.brand && A.note && /CANEL|كانوليه/i.test(A.brand + (A.id || '')) === (A.open === 'caneles'), amb);
    const cmp = await ev(`RS.run("compare_branches",{brand:"chezzz"}).then(function(r){return JSON.stringify(r)})`);
    const C = JSON.parse(cmp);
    check('compare_branches stays inside one brand', (C.branches || []).length + (C.noSalesYet || []).length >= 2 && C.branches.every(b => /^chezzz/.test(b.id)), cmp.slice(0, 300));
    const cmpAll = JSON.parse(await ev('RS.run("compare_branches",{brand:"all"}).then(function(r){return JSON.stringify(r)})'));
    check('compare_branches for every branch keeps each brand in its own group', (cmpAll.brands || []).length >= 2 && cmpAll.brands.every(g => g.branches.every(b => b.id.split('-')[0] === g.branches[0].id.split('-')[0])), JSON.stringify(cmpAll).slice(0, 300));

    // 1.7.290: asked from a branch of the other brand, whichever branch the shop had open (the item is CHEZZZ's)
    const cn = await ev('(function(){ var L=branchList().filter(function(x){ return x.brand==="caneles" }), b=L.filter(function(x){ return x.id==="caneles-1" })[0]||L[0]; return b?b.id:"" })()');
    if (cn) { await ev(`openBranch(${J(cn)}).then(function(){return 1})`); for (let i = 0; i < 40; i++) { if (await ev('S.branchId===' + J(cn) + '&&!S.demo').catch(() => false)) break; await sleep(250); } await sleep(400); }
    const moved = JSON.parse(await ev('RS.run("change",{product:"برالين بيكان"}).then(function(r){return JSON.stringify({id:r.branch&&r.branch.id, note:r.note||null, err:r.error||null})})'));
    check('an item not in the open branch: the branch that has it answers, and says so', /^chezzz/.test(moved.id || '') && /ليس في الفرع المفتوح/.test(moved.note || ''), JSON.stringify(moved));
    if (cn) { await ev(`openBranch(${J(open0)}).then(function(){return 1})`); for (let i = 0; i < 40; i++) { if (await ev('S.branchId===' + J(open0) + '&&!S.demo').catch(() => false)) break; await sleep(250); } await sleep(400); }   // back to the branch the run began on
    const allB = JSON.parse(await ev('RS.run("all_branches",{}).then(function(r){return JSON.stringify(r)})'));
    check('all_branches: every brand, each in its own group', (allB.brands || []).length >= 2, JSON.stringify(allB).slice(0, 200));
    const gen = JSON.parse(await ev('(function(){ var keep=S.ws.branches; try{ S.ws.branches=keep.concat([{id:"newbr-x1", brand:"newbrand", name:"فرع تجربة"}]); var t=RS.tools().filter(function(x){return x.name==="compare_branches"})[0]; return JSON.stringify({en:t.parameters.properties.brand.enum, sum:RS.summary()}) } finally{ S.ws.branches=keep } })()'));
    check('a brand or branch the shop adds is known at once (no names written in the code)', gen.en.indexOf('newbrand') >= 0 && gen.en.indexOf('all') >= 0 && JSON.stringify(gen.sum).indexOf('newbr-x1') >= 0, JSON.stringify(gen.en));
    console.log('\nwho sees what');
    const scope = await ev(`(async function(){ var keepC=S.cloud, keepB=S.ws.branches, open=S.branchId;
      try{ S.cloud={enabled:true, access:{role:"user"}}; S.ws.branches=keepB.filter(function(b){return b.id===open});
        var other=keepB.filter(function(b){return b.id!==open})[0];
        var r1=await RS.run("sales",{branch:other.id}), r2=await RS.run("sales",{branch:open}), r3=await RS.run("branches",{});
        return JSON.stringify({other:r1.error||null, own:r2.branch&&r2.branch.id, list:(r3.branches||[]).map(function(b){return b.id})}) }
      finally{ S.cloud=keepC; S.ws.branches=keepB } })()`);
    const SC = JSON.parse(scope), openId = await ev('S.branchId');
    check('a branch manager cannot reach a branch that is not his', !!SC.other && SC.own === openId && SC.list.length === 1 && SC.list[0] === openId, scope);
    const all = await ev('RS.run("branches",{}).then(function(r){return (r.branches||[]).length})');
    check('the owner sees every branch', all === branches.length, all);

    console.log('\nno hour, invoice or customer data: said, not invented');
    const sum = await ev('JSON.stringify(RS.summary())');
    check('the summary says there are no sales by hour, invoices or customers', /hour|ساعة/i.test(sum) && /invoice|فاتورة|فواتير/i.test(sum), sum.slice(0, 400));
    check('the summary is compact and holds no sales figures (< 2500 characters, no items)', sum.length < 2500 && !/"sold"|"items"/.test(sum), sum.length);

    console.log('\nthe loop');
    const loop = await ev(`(async function(){ var seen=[], keepStep=RS.step, keepState=S.aiState;
      RS_DIRECT=false; RS.step=function(o){ seen.push(JSON.parse(JSON.stringify(o)));
        if(seen.length===1) return Promise.resolve({ok:true, calls:[{id:"c1",name:"sales",args:{period:"last7"}}], text:"", sent:1200, provider:"groq", model:"m", mode:"native"});
        return Promise.resolve({ok:true, calls:[], text:"أكتر صنف: تجربة.", sent:3400, provider:"groq", model:"m", mode:"native"}) };
      S.aiState={enabled:true, provider:"groq"};
      try{ S.asst=[]; await asstPost("إيه أكتر صنف اتباع الأسبوع اللي فات؟");
        for(var i=0;i<40&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,100)});
        var last=S.asst[S.asst.length-1];
        return JSON.stringify({n:seen.length, first:seen[0], second:seen[1], last:last, log:(window.RS_LOG||[]).slice(-1)[0]||null}) }
      finally{ RS.step=keepStep; S.aiState=keepState } })()`);
    const L = JSON.parse(loop);
    check('two steps: the tool call, then the answer', L.n === 2, L.n);
    check('the first step carries the tools and the compact summary, not the whole record', L.first && L.first.tools && L.first.tools.length >= 10 && J(L.first.context).length < 2500, L.first && J(L.first.context).length);
    const toolMsg = L.second && L.second.messages.filter(m => m.role === 'tool')[0];
    check('the page ran the tool and sent its result back with the call id', !!toolMsg && toolMsg.id === 'c1' && toolMsg.name === 'sales' && /items/.test(toolMsg.content), J(toolMsg).slice(0, 300));
    check('the final text is shown as رشيد\'s answer', L.last && !L.last.me && !L.last.pending && L.last.text.indexOf('تجربة') >= 0, J(L.last));
    check('each question is logged: tools used and characters sent', L.log && L.log.q && L.log.tools && L.log.tools[0] === 'sales' && L.log.sent === 4600, J(L.log));

    const busy = await ev(`(async function(){ var n=0, keepStep=RS.step, keepState=S.aiState;
      RS_DIRECT=false; RS.step=function(){ n++; return Promise.resolve({ok:true, calls:[{id:"x"+n,name:"branches",args:{}}], text:"", sent:10}) };
      S.aiState={enabled:true};
      try{ S.asst=[]; await asstPost("لف"); for(var i=0;i<60&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,100)});
        return JSON.stringify({n:n, last:S.asst[S.asst.length-1]}) } finally{ RS.step=keepStep; S.aiState=keepState } })()`);
    const fix = await ev(`(async function(){ var n=0, seen=[], keepStep=RS.step, keepState=S.aiState;
      RS_DIRECT=false; RS.step=function(o){ n++; seen.push(JSON.parse(JSON.stringify(o)));
        if(n===1) return Promise.resolve({ok:true, calls:[{id:"c1",name:"sales",args:{period:"last7"}}], text:"", sent:10});
        if(n===2) return Promise.resolve({ok:true, calls:[], text:"قلّت 89٪ تقريباً.", sent:10});
        return Promise.resolve({ok:true, calls:[], text:"قلّت 9876٪.", sent:10}) };
      S.aiState={enabled:true};
      try{ S.asst=[]; await asstPost("ليه قلّت؟"); for(var i=0;i<60&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,100)});
        return JSON.stringify({n:n, third:seen[2]&&seen[2].messages.slice(-1)[0], last:S.asst[S.asst.length-1].text}) } finally{ RS.step=keepStep; S.aiState=keepState } })()`);
    const FX = JSON.parse(fix);
    check('a number not in the tools: one round to correct it, the numbers named', FX.n === 3 && FX.third && /89/.test(FX.third.content), fix);
    check('still not in the tools: shown with a plain note, never as fact', /9876/.test(FX.last) && /لم أجدها في بيانات التطبيق/.test(FX.last), FX.last);
    const B = JSON.parse(busy);
    check('a service that keeps calling tools is stopped after a few rounds with a clear line', B.n <= 6 && B.last && !B.last.pending && B.last.text.length > 0, busy);

    // 1.7.290: asked where the item is sold (CHEZZZ's first branch), whichever branch the shop has open
    { const ch = await ev('(function(){ var b=branchList().filter(function(x){ return x.id==="chezzz-1" })[0]; return b&&S.branchId!==b.id?b.id:"" })()'); if (ch) { await ev(`openBranch(${J(ch)}).then(function(){return 1})`); for (let i = 0; i < 40; i++) { if (await ev('S.branchId===' + J(ch) + '&&!S.demo').catch(() => false)) break; await sleep(250); } await sleep(500); } }
    const lim = await ev(`(async function(){ var keepStep=RS.step, keepState=S.aiState;
      RS_DIRECT=false; RS.step=function(){ return Promise.resolve({ok:false, code:"rate", error:"وصلتَ إلى حدّ الخدمة المجانية، جرّب بعد هذه الثواني: 20"}) };
      S.aiState={enabled:true};
      try{ S.asst=[]; await asstPost("كم بعت من الكنافة الأسبوع ده؟"); for(var i=0;i<40&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,100)});
        return S.asst[S.asst.length-1].text } finally{ RS.step=keepStep; S.aiState=keepState } })()`);
    // 1.7.131: the clear line is the app's own (every service busy), the wait in words, never raw seconds
    check('a free limit hit: the clear line, and the answer from the record on this computer where it can', /مشغولة الآن/.test(lim) && /مبيعات|بِعت|بعت/.test(lim) && !/ 20\b/.test(lim.split('\n').slice(-1)[0]), lim);

    check('no page errors', cdp.errors.length === 0, J(cdp.errors.slice(0, 3)));
  } finally {
    try { cdp && cdp.close(); } catch (e) { /* closing */ }
    proc.kill(); await sleep(800);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nERROR: ' + (e && e.stack || e)); process.exit(1); });
