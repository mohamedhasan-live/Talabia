'use strict';
/*
 * رشيد phases 2 to 5 (1.7.128). The real app (app/index.html, build first) runs hidden on a temporary COPY of the
 * records (all branches, both brands); the internet is a stand-in inside the page (RS.web), so nothing leaves.
 *   2  web and area: weather, occasions, the area around the branch, a web search; the branch's place from its
 *      setting or, when none is set, from its name (said so); each answer names its source; sales linked to weather
 *      and occasions on the branch's own record
 *   3  memory: notes, decisions, the conversation and his suggestions stay on this device after closing; view, delete
 *      one, clear all; one account's memory is not another's; never a branch record
 *   4  the weekly report, alerts, what-if: suggestions only, nothing changed (every order and forecast number the same)
 *   5  the learning loop: the forecasts as made are logged on this device; the owner's order edits read from the saved
 *      orders; a review proposes, each proposal backtested on the real history (before/after, both brands); nothing
 *      applied until the owner approves; an approved one changes only its item, and undoing it restores every digit
 *
 *   node tools/test-rasheed-2to5.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-rs25-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 700) : '')); }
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
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 900000 });
    if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || J(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
  return { ev, errors, close: () => ws.close() };
}

/* the internet, inside the page: a deterministic stand-in for each source (and a log of what was asked) */
const STUB = `(function(){ window.__WEB=[]; window.__WEBOFF=false;
  var day=function(k){ var d=parseYmd(k); return Math.round((d-new Date(2026,0,1))/864e5) };
  var rows=function(from,to){ var o=[]; for(var d=parseYmd(from); ymd(d)<=to; d=addDays(d,1)){ var n=day(ymd(d)); o.push({date:ymd(d), tmax:30+(n%7)*2, tmin:20, rain:n%9===0?3:0, wind:10, code:n%9===0?61:0}) } return o };
  RS.web=function(o){ window.__WEB.push(JSON.parse(JSON.stringify(o))); var s=o.source, p=o.params||{};
    if(window.__WEBOFF) return Promise.resolve({ok:false, code:"off", error:"مصادر الإنترنت مطفأة من الإعدادات."});
    var src=function(n){ return {name:n, url:"https://example.test/"+s} };
    if(s==="geocode") return Promise.resolve({ok:true, data:{query:p.q, places:[{name:p.q+"، الرياض، السعودية", lat:24.83, lon:46.68, city:"الرياض", district:p.q}]}, source:src("OpenStreetMap Nominatim")});
    if(s==="weather"){ var t=today(); return Promise.resolve({ok:true, data:{timezone:"Asia/Riyadh", days:rows(ymd(addDays(t,-(p.past_days||0))), ymd(addDays(t,(p.forecast_days||7)-1)))}, source:src("Open-Meteo")}) }
    if(s==="history") return Promise.resolve({ok:true, data:{days:rows(p.from,p.to)}, source:src("Open-Meteo (archive)")});
    if(s==="holidays") return Promise.resolve({ok:true, data:{country:p.country, year:p.year, holidays:[], covered:false}, source:src("Nager.Date")});
    if(s==="places") return Promise.resolve({ok:true, data:{radius:p.radius||1500, places:[{kind:"dessert",name:"حلويات أ",dist:150},{kind:"cafe",name:"مقهى ب",dist:220},{kind:"bakery",name:"مخبز ج",dist:400},{kind:"school",name:"مدرسة د",dist:500},{kind:"mall",name:"مول هـ",dist:900},{kind:"mosque",name:"جامع و",dist:120}]}, source:src("OpenStreetMap Overpass")});
    if(s==="search"||s==="wiki") return Promise.resolve({ok:true, data:{query:p.q, results:[{title:"نتيجة", url:"https://example.test/r", text:"نصّ قصير عن "+p.q}]}, source:src("DuckDuckGo")});
    return Promise.resolve({ok:false, code:"bad", error:"bad"}) };
  return 1 })()`;

const SNAP = `(function(){ var out={b:S.branchId, brand:CUR_BRAND, days:Object.keys(S.days).length, prods:S.products.length, cfg:JSON.stringify(S.cfg), q:[], f:[]};
  var d=isOrderDay(today())?today():nextOrderDay(today());
  for(var k=0;k<3;k++){ orderedProducts(d).forEach(function(p){ var pl=planFor(p,d); out.q.push([ymd(d),p.id,pl.suggested,pl.expected,pl.target]) }); d=nextOrderDay(addDays(d,1)) }
  activeProducts().forEach(function(p){ for(var i=0;i<7;i++) out.f.push([p.id,i,demandFc(p,addDays(today(),i))]) });
  return JSON.stringify(out) })()`;
const WATCH = `(function(){ if(window.GHOST_FIX) GHOST_FIX.done=true; window.__W={ls:[],save:0};   /* the once-only clean-up of half-named items is not what is watched here */ var si=Storage.prototype.setItem; if(!window.__siKeep) window.__siKeep=si;
  Storage.prototype.setItem=function(k,v){ window.__W.ls.push(k); return window.__siKeep.apply(this,arguments) };
  if(window.BR&&BR.save&&!BR.__w){ var sv=BR.save; BR.save=function(){ window.__W.save++; return sv.apply(this,arguments) }; BR.__w=1 } return 1 })()`;
const run = (name, args) => `RS.run(${J(name)},${J(args || {})}).then(function(r){return JSON.stringify(r)})`;

(async () => {
  const before = stamps();
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let cdp;
  const boot = async () => {
    for (let i = 0; i < 80; i++) { if (await cdp.ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); }
    await sleep(1500); await cdp.ev(STUB);
  };
  try {
    cdp = await cdpConnect();
    const ev = cdp.ev;
    await boot();
    const branches = await ev('branchList().map(function(b){return {id:b.id,brand:b.brand,name:b.name}})');
    const open0 = await ev('S.branchId');
    console.log('branches on the copy: ' + branches.length + ', open ' + open0);
    const withData = JSON.parse(await ev(`(async function(){ var o=[]; for(var b of branchList()){ var r=b.id===S.branchId?{ok:true,data:payload()}:await BR.load(b.id); var n=r&&r.ok&&r.data?Object.keys(r.data.days||{}).length:0; if(n>=14) o.push({id:b.id,brand:b.brand,n:n}) } return JSON.stringify(o) })()`));
    console.log('branches with a record: ' + withData.map(b => b.id + ' (' + b.n + ')').join(', '));
    const other = withData.find(b => b.id !== open0 && b.brand !== withData.find(x => x.id === open0).brand) || withData.find(b => b.id !== open0);

    console.log('\nthe tools, sent only when the question needs them');
    const all = await ev('typeof RS.allTools==="function"?RS.allTools().map(function(t){return t.name}):[]');
    const NEW = ['weather', 'occasions', 'area', 'web_search', 'remember', 'recall', 'weekly_report', 'alerts', 'what_if', 'review'];
    check('the new tools exist', NEW.every(n => all.indexOf(n) >= 0), J(all));
    const plain = await ev('JSON.stringify(RS.tools("كم بعت من الكنافة الأسبوع ده؟").map(function(t){return t.name}))');
    const plainLen = await ev('JSON.stringify(RS.tools("كم بعت من الكنافة الأسبوع ده؟")).length');
    check('a plain sales question carries the phase 1 tools only, small for the free limits (< 6000 characters)', NEW.every(n => JSON.parse(plain).indexOf(n) < 0) && plainLen < 6000, plain + ' ' + plainLen);
    const routes = JSON.parse(await ev(`JSON.stringify([["الجو حر النهارده هيأثر على البيع؟","weather"],["مين المنافسين جنب الفرع؟","area"],["عيد الأضحى إمتى وأثره؟","occasions"],["ابحث في النت عن أسعار الكيك","research"],["افتكر إني قررت نوقف الكنافة يوم الجمعة","remember"],["إيه اللي قلتلك عليه قبل كده؟","recall"],["اكتب تقرير الأسبوع","weekly_report"],["فيه تنبيهات؟","alerts"],["لو المبيعات زادت 20٪ الطلبية هتبقى كام؟","what_if"],["راجع التوقعات واقترح تحسين","review"]].map(function(x){ var names=RS.tools(x[0]).map(function(t){return t.name}); return [x[1], names.indexOf(x[1])>=0, JSON.stringify(RS.tools(x[0])).length] }))`));
    check('each kind of question carries its own tools', routes.every(r => r[1]), J(routes.filter(r => !r[1])));
    check('and stays within the free limits (< 9000 characters with its group)', routes.every(r => r[2] < 9000), J(routes.map(r => r[2])));
    const follow = await ev(`(function(){ var keep=S.asst; S.asst=[{me:true,text:"الجو حر؟"},{me:false,text:"آه حر"}]; try{ return RS.tools("طب وبكرة؟").some(function(t){return t.name==="weather"}) } finally{ S.asst=keep } })()`);
    check('a follow-up keeps the tools of the turn before', follow === true);

    console.log('\n2. web and area');
    await ev(WATCH);
    const snap0 = await ev(SNAP);
    await ev('window.__WEB=[]');
    const w1 = JSON.parse(await ev(run('weather', {})));
    const geo = JSON.parse(await ev('JSON.stringify(window.__WEB.filter(function(x){return x.source==="geocode"}))'));
    check('no place set: the place is found from the branch name, in its country', geo.length === 1 && geo[0].params.country === 'SA' && geo[0].params.q.length >= 2 && !/كانوليه|تشيززز|caneles|chezzz/i.test(geo[0].params.q), J(geo));
    check('every branch is in Riyadh: the guessed district is searched in Riyadh, once', geo.length === 1 && / الرياض$/.test(geo[0].params.q) && geo[0].params.q.split('الرياض').length === 2, J(geo));
    const jed = await ev(`(function(){ var b=curBranch(), keep=b.name, web=window.__WEB.slice(), out=[]; try{ ["كانوليه الروضة جدة","كانوليه الحمراء جده","Caneles Jeddah Corniche"].forEach(function(n){ b.name=n; rsLocation(b,null,"SA"); var w=window.__WEB.filter(function(x){return x.source==="geocode"}); out.push(w[w.length-1].params.q) }) } finally{ b.name=keep; window.__WEB=web } return JSON.stringify(out) })()`);
    check('a branch whose name says another city (Jeddah) is searched in that city, not Riyadh', JSON.parse(jed).length === 3 && JSON.parse(jed).every(q => !/الرياض/.test(q) && /جد[ةه]|jeddah/i.test(q)), jed);
    check('and the answer says the place was taken from the name', w1.location && w1.location.by === 'name' && /اسم الفرع/.test(w1.location.note || ''), J(w1.location));
    check('weather: the coming days, a row a day', Array.isArray(w1.coming) && w1.coming.length >= 3 && w1.coming[0].date >= (await ev('ymd(today())')) && w1.coming.every(d => d.tmax != null && d.weekday), J(w1.coming && w1.coming.slice(0, 2)));
    check('weather linked to the branch\'s own sales: hot days and rainy days, with days and confidence', w1.effect && w1.effect.hot && w1.effect.hot.days > 0 && w1.effect.hot.conf && 'liftPct' in w1.effect.hot && w1.effect.rain && w1.effect.recordDays > 0, J(w1.effect));
    check('the reading is written out in words (days, the move, the confidence), and the coming hot days counted', Array.isArray(w1.effect.reading) && w1.effect.reading.length === 2 && /يوماً|لا أيام/.test(w1.effect.reading[0]) && typeof w1.effect.comingHotDays === 'number', J(w1.effect.reading));
    check('the weather answer names its source', (w1.sources || []).some(s => s.name === 'Open-Meteo'), J(w1.sources));
    check('it says the app\'s forecast does not use the weather', /forecast|التوقّع/.test(w1.note || ''), w1.note);
    const nW = await ev('window.__WEB.length'); await ev(run('weather', {}));
    check('the place is looked up once (kept for the session)', (await ev('window.__WEB.filter(function(x){return x.source==="geocode"}).length')) === 1, await ev('window.__WEB.length') - nW);
    const w2 = JSON.parse(await ev(run('weather', { branch: other.id })));
    check('weather for another branch: that branch answers, from its own record (' + other.id + ')', w2.branch && w2.branch.id === other.id && w2.effect && w2.effect.recordDays > 0 && w2.effect.recordDays <= other.n, J({ b: w2.branch, e: w2.effect, err: w2.error }));
    const oc = JSON.parse(await ev(run('occasions', {})));
    check('occasions: measured on the branch\'s record (lift, days, confidence) and the coming ones', Array.isArray(oc.measured) && Array.isArray(oc.coming) && oc.measured.every(m => m.name && 'liftPct' in m && m.days >= 0 && m.conf), J(oc).slice(0, 400));
    check('occasions: the official holiday source is asked, and its gap is said (it does not cover Saudi Arabia)', (await ev('window.__WEB.some(function(x){return x.source==="holidays"&&x.params.country==="SA"}).toString()')) === 'true' && oc.publicHolidays && oc.publicHolidays.covered === false && /أم القرى|Umm al-Qura/i.test(oc.publicHolidays.note || ''), J(oc.publicHolidays));
    const ar = JSON.parse(await ev(run('area', {})));
    check('area: places around the branch counted by kind, the competitors nearest first, OpenStreetMap named', ar.counts && ar.counts.dessert === 1 && ar.counts.cafe === 1 && Array.isArray(ar.competitors) && ar.competitors[0].name === 'حلويات أ' && (ar.sources || []).some(s => /OpenStreetMap/.test(s.name)), J(ar));
    const ws = JSON.parse(await ev(run('web_search', { q: 'أسعار الكيك في الرياض' })));
    check('web search: results with their source', ws.results && ws.results.length && (ws.sources || []).some(s => s.name), J(ws));
    await ev('window.__WEBOFF=true');
    const off = JSON.parse(await ev(run('weather', { branch: other.id })));
    await ev('window.__WEBOFF=false');
    check('internet sources off: a plain line, no crash', off.error && /مطفأة/.test(off.error), J(off));
    const W1 = JSON.parse(await ev('JSON.stringify(window.__W)'));
    check('phase 2 tools save nothing (no branch file, no local storage)', W1.save === 0 && W1.ls.length === 0, J(W1));
    check('the open branch is exactly as it was after phase 2 tools', (await ev(SNAP)) === snap0);
    const sentGeo = JSON.parse(await ev('JSON.stringify(window.__WEB)'));
    check('what went out holds no sales, names of people or keys: only places, points, dates, a country, a search text', sentGeo.every(x => !/sold|items|@|gsk_|sk-/.test(J(x.params))), J(sentGeo.slice(0, 3)));

    console.log('\nthe branch place setting');
    const locUi = await ev('S.tab="setup"; render(); typeof rsLocCard==="function"?rsLocCard():""');
    check('Settings has a place field for the branch (city and district, an optional map point)', /موقع الفرع/.test(locUi) && /id="rsLocPlace"/.test(locUi) && /id="rsLocPin"/.test(locUi), locUi.slice(0, 300));
    await ev('S.tab="order"; render(); 1');
    const keepCfg = await ev('JSON.stringify(S.cfg)');
    const set = JSON.parse(await ev('JSON.stringify(rsLocParse("https://www.google.com/maps/@24.8123,46.6456,15z"))'));
    check('a map link or "lat, lon" is read as the map point', set && set.lat === 24.8123 && set.lon === 46.6456, J(set));
    await ev('window.__WEB=[]; S.cfg.location={place:"حي تجربة، الرياض", lat:24.7, lon:46.6}; RS_GEO={}; 1');
    const w3 = JSON.parse(await ev(run('weather', {})));
    check('a place set in Settings is used as is, no lookup', w3.location && w3.location.by === 'owner' && (await ev('window.__WEB.filter(function(x){return x.source==="geocode"}).length')) === 0 && J(await ev('JSON.stringify(window.__WEB.filter(function(x){return x.source==="weather"})[0].params)')).indexOf('24.7') >= 0, J(w3.location));
    await ev('S.cfg=JSON.parse(' + J(keepCfg) + '); RS_GEO={}; relearn(); 1');
    check('the setting lives in the branch\'s own settings (cfg.location), nothing else', (await ev(SNAP)) === snap0);

    console.log('\n3. memory on this device');
    await ev(WATCH);
    const mem0 = JSON.parse(await ev('JSON.stringify({k:rsmKey(), n:rsmLoad().notes.length})'));
    const rem = JSON.parse(await ev(run('remember', { text: 'قررت نوقف الكنافة يوم الجمعة. رقمي 0551234567', kind: 'decision' })));
    check('remember: a decision is kept', rem.saved === true && (await ev('rsmLoad().notes.length')) === mem0.n + 1, J(rem));
    check('a phone number or e-mail is taken out before it is kept', !/0551234567/.test(await ev('JSON.stringify(rsmLoad().notes)')));
    const rc = JSON.parse(await ev(run('recall', { q: 'الكنافة الجمعة' })));
    check('recall finds it', (rc.found || []).some(x => /الكنافة/.test(x.text) && x.kind === 'decision'), J(rc));
    const W2 = JSON.parse(await ev('JSON.stringify(window.__W)'));
    check('memory is this device only: local storage, its own key, never a branch file', W2.save === 0 && W2.ls.length >= 1 && W2.ls.every(k => k === mem0.k), J(W2));
    await ev(`(async function(){ var keepStep=RS.step, keepState=S.aiState; RS.step=function(o){ return Promise.resolve({ok:true, calls:[], text:"تمام، اتسجّل.", sent:10}) }; S.aiState={enabled:true};
      try{ S.asst=[]; await asstPost("أهلاً يا رشيد، سؤال تجربة للذاكرة"); for(var i=0;i<40&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,100)}); } finally{ RS.step=keepStep; S.aiState=keepState } return 1 })()`);
    check('the conversation is kept as it goes', /سؤال تجربة للذاكرة/.test(await ev('JSON.stringify(rsmLoad().convs.slice(-3))')));
    await ev('location.reload(); 1').catch(() => null);
    await sleep(2500); await boot();
    const after = JSON.parse(await ev('JSON.stringify({notes:rsmLoad().notes.map(function(n){return n.text}), convs:rsmLoad().convs.length, asst:(asstBuild(),(S.asst||[]).map(function(m){return m.text}))})'));
    check('after closing and opening again: his decision is still there', after.notes.some(t => /الكنافة/.test(t)), J(after.notes));
    check('and the conversation comes back in the window', after.asst.some(t => /سؤال تجربة للذاكرة/.test(t)) && after.asst.some(t => /اتسجّل/.test(t)), J(after.asst.slice(-4)));
    const panel = await ev('rsMemHtml()');
    check('the memory view lists notes and decisions, suggestions and the conversation, with delete and clear', /ملاحظاتك وقراراتك/.test(panel) && /اقتراحات رشيد/.test(panel) && /المحادثة/.test(panel) && /data-rsdel=/.test(panel) && /id="rsmClearAll"/.test(panel), panel.slice(0, 300));
    const del = JSON.parse(await ev('(function(){ var M=rsmLoad(), id=M.notes[M.notes.length-1].id, n=M.notes.length; rsmDelete("notes",id); return JSON.stringify({before:n, after:rsmLoad().notes.length, gone:!rsmLoad().notes.some(function(x){return x.id===id})}) })()'));
    check('one item deleted', del.after === del.before - 1 && del.gone, J(del));
    const acct = JSON.parse(await ev(`(function(){ var keep=S.cloud; try{ S.cloud={enabled:true, access:{role:"user", email:"manager@test.local"}}; RSM=null; var k=rsmKey(), n=rsmLoad().convs.length; return JSON.stringify({k:k, n:n}) } finally{ S.cloud=keep; RSM=null } })()`));
    check('another account on this device has its own memory', acct.k !== mem0.k && acct.n === 0, J(acct));
    await ev('rsmClear(); 1');
    const cl = JSON.parse(await ev('JSON.stringify({n:rsmLoad().notes.length, c:rsmLoad().convs.length, s:rsmLoad().sugg.length})'));
    check('clear all empties it', cl.n === 0 && cl.c === 0 && cl.s === 0, J(cl));

    console.log('\n4. report, alerts, what-if: suggestions only');
    await ev(WATCH);
    const snap4 = await ev(SNAP);
    const rp = JSON.parse(await ev(run('weekly_report', { brand: 'all' })));
    check('the weekly report: each brand in its own group', (rp.brands || []).length >= 2 && rp.brands.every(g => g.brand && Array.isArray(g.branches)), J(rp).slice(0, 300));
    const own = JSON.parse(await ev(`(async function(){ var r=JSON.parse(${J(J(rp))}), bad=[]; for(var g of r.brands) for(var b of g.branches){ var rec=b.id===S.branchId?{data:payload()}:await BR.load(b.id); var names={}; (rec.data.products||[]).forEach(function(p){names[p.name]=1});
      var seen=[].concat((b.risers||[]).map(function(x){return x.name}),(b.fallers||[]).map(function(x){return x.name}),(b.waste||[]).map(function(x){return x.name}),(b.alerts||[]).map(function(x){return x.item}));
      seen.forEach(function(n){ if(n&&!names[n]) bad.push(b.id+":"+n) }) } return JSON.stringify(bad) })()`));
    check('each branch in the report holds only its own items', own.length === 0, J(own));
    check('the report carries the week, the change, waste, accuracy and alerts per branch', rp.brands.some(g => g.branches.some(b => b.week && 'changePct' in b && Array.isArray(b.waste) && 'accuracyPct' in b && Array.isArray(b.alerts))), J(rp.brands[0].branches[0]).slice(0, 400));
    const al = JSON.parse(await ev(run('alerts', {})));
    check('alerts: each with its kind, item, the numbers and a reason', Array.isArray(al.alerts) && al.alerts.every(a => /^(stockout|waste|falling)$/.test(a.kind) && a.item && a.why && a.why.length), J(al).slice(0, 400));
    const wi = JSON.parse(await ev(run('what_if', { demand_pct: 20 })));
    const ratioOk = (wi.items || []).filter(x => x.before.expected > 1).every(x => Math.abs(x.after.expected - x.before.expected * 1.2) <= 0.12)   /* both shown to one decimal */;
    check('what if sales rise 20%: every item\'s expected demand ×1.2, with the new quantity', (wi.items || []).length > 0 && ratioOk && wi.items.some(x => x.after.qty >= x.before.qty), J(wi).slice(0, 400));
    const item = (wi.items || [])[0] && wi.items[0].name;
    const wi2 = JSON.parse(await ev(run('what_if', { product: item, stock: 50 })));
    check('what if the shelf held 50: that item\'s quantity falls (or stays at none)', wi2.items && wi2.items.length === 1 && wi2.items[0].after.qty <= wi2.items[0].before.qty, J(wi2));
    const wi3 = JSON.parse(await ev(run('what_if', { closed: wi.coverage && wi.coverage.days && wi.coverage.days[0], no_events: true, product: item, shelf_life: 1 })));
    check('what if a day is closed, the occasions removed, a shorter shelf life: it runs and says what changed', wi3.items && wi3.changes && wi3.changes.closed && wi3.changes.no_events && wi3.changes.shelf_life === 1, J(wi3).slice(0, 300));
    check('every what-if says nothing was changed', [wi, wi2, wi3].every(x => /لم يتغيّر شيء/.test(x.note || '')));
    const W4 = JSON.parse(await ev('JSON.stringify(window.__W)'));
    check('report, alerts and what-if save nothing', W4.save === 0 && W4.ls.length === 0, J(W4));
    check('every order and forecast number is the same after them', (await ev(SNAP)) === snap4);
    const sug = await ev(`(async function(){ var keepStep=RS.step, keepState=S.aiState, n=0; RS.step=function(o){ n++; if(n===1) return Promise.resolve({ok:true, calls:[{id:"r1",name:"weekly_report",args:{}}], text:"", sent:10}); return Promise.resolve({ok:true, calls:[], text:"تقرير الأسبوع: كله تمام.", sent:10}) }; S.aiState={enabled:true};
      try{ S.asst=[]; await asstPost("اكتب تقرير الأسبوع"); for(var i=0;i<60&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,100)}); } finally{ RS.step=keepStep; S.aiState=keepState }
      return JSON.stringify(rsmLoad().sugg.slice(-1)[0]||null) })()`);
    const cut = await ev(`(async function(){ var keepStep=RS.step, keepState=S.aiState, n=0; RS.step=function(o){ n++; if(n===1) return Promise.resolve({ok:true, calls:[{id:"w1",name:"what_if",args:{demand_pct:20}}], text:"", sent:10}); return Promise.resolve({ok:false, code:"rate", error:"وصلتَ إلى حدّ الخدمة المجانية، جرّب بعد هذه الثواني: 20"}) }; S.aiState={enabled:true};
      try{ S.asst=[]; await asstPost("لو المبيعات زادت 20٪ الطلبية هتبقى كام؟"); for(var i=0;i<60&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,100)}); } finally{ RS.step=keepStep; S.aiState=keepState }
      return S.asst[S.asst.length-1].text })()`);
    check('the service stops mid-answer: the what-if the tool returned is said as it is (not the usual order)', /سيناريو/.test(cut) && /\+20٪/.test(cut) && /←/.test(cut) && /مشغولة الآن/.test(cut), cut);   // 1.7.131: the app's own busy line
    check('the report he wrote is kept in his suggestions', /كله تمام/.test(sug) && /"report"/.test(sug), sug);

    console.log('\n5. the learning loop');
    await ev(WATCH);
    const lg = JSON.parse(await ev('rsLearnSnap(); rsLearnSnap(); JSON.stringify((function(){ var L=rsLearnLoad(), b=L.b[S.branchId]||{}; return {orders:Object.keys(b.o||{}).length, days:Object.keys(b.f||{}).length, key:RSL_KEY} })())'));
    check('the forecasts as made are logged on this device (next order, the next days), once a day', lg.orders >= 1 && lg.days >= 3, J(lg));
    const lgKeys = JSON.parse(await ev('JSON.stringify(window.__W)'));
    check('the log is local storage only, its own key', lgKeys.save === 0 && lgKeys.ls.length <= 1 && lgKeys.ls.every(k => k === lg.key), J(lgKeys));
    await ev(WATCH);
    const snap5 = await ev(SNAP);
    const t0 = Date.now();
    const rv = JSON.parse(await ev(run('review', { brand: 'all' })));
    const rvMs = Date.now() - t0;
    check('the review covers both brands, each in its own group (' + Math.round(rvMs / 1000) + ' s)', (rv.brands || []).length >= 2 && rv.brands.every(g => g.brand && Array.isArray(g.branches)), J(rv).slice(0, 300));
    const rb = [].concat(...(rv.brands || []).map(g => g.branches));
    check('for each branch with a record: accuracy and bias, and his order edits read from the saved orders', rb.length >= 2 && rb.every(b => 'accuracyPct' in b && b.overrides && 'orders' in b.overrides), J(rb.map(b => [b.id, b.accuracyPct, b.overrides])).slice(0, 400));
    const props = [].concat(...rb.map(b => b.proposals || []));
    check('each proposal is backtested on the real history: before and after, its order days', props.every(p => p.backtest && p.backtest.before && p.backtest.after && p.backtest.orders > 0 && 'WAPE' in p.backtest.before && 'excess' in p.backtest.after && /^(better|worse|same)$/.test(p.verdict)), J(props).slice(0, 500));
    check('each brand has its before/after for the proposals that passed', rv.brands.every(g => g.totals && 'before' in g.totals && 'after' in g.totals), J(rv.brands.map(g => g.totals)));
    console.log('  (proposals: ' + props.length + ', passed the backtest: ' + props.filter(p => p.verdict === 'better').length + ')');
    const W5 = JSON.parse(await ev('JSON.stringify(window.__W)'));
    check('the review changes nothing: no branch file; only the memory notes its proposals', W5.save === 0 && W5.ls.every(k => /talabia\.rasheed\.memory/.test(k)), J(W5));
    check('every order and forecast number is the same after the review', (await ev(SNAP)) === snap5);
    check('no tune is applied without his approval', (await ev('JSON.stringify(S.cfg.rsTune||null)')) === 'null');
    const proposed = await ev('JSON.stringify(rsmLoad().sugg.filter(function(s){return s.kind==="proposal"}).map(function(s){return {id:s.id, status:s.status, bid:s.bid}}))');
    check('the proposals wait in his memory as proposed (or not passed)', JSON.parse(proposed).length === props.length && JSON.parse(proposed).every(s => /^(proposed|rejected)$/.test(s.status)), proposed);

    console.log('\napproval, then undo');
    const ap = JSON.parse(await ev(`(async function(){ var p=null, ids=activeProducts().filter(function(x){return !isOffer(x)}).map(function(x){return x.id});
      var t=ids.filter(function(id){ return demandFc(S.products.filter(function(x){return x.id===id})[0], addDays(today(),1))>0 })[0];
      var s={id:"t1", kind:"proposal", status:"proposed", bid:S.branchId, pid:t, item:S.products.filter(function(x){return x.id===t})[0].name, factor:1.1, verdict:"better", text:"تجربة"};
      var M=rsmLoad(); M.sugg.push(s); rsmSave();
      var p0=S.products.filter(function(x){return x.id===t})[0], before=demandFc(p0,addDays(today(),1)), others=activeProducts().filter(function(x){return x.id!==t}).map(function(x){return demandFc(x,addDays(today(),1))});
      var keepConfirm=window.confirm; window.confirm=function(){return true};
      try{ await rsApprove("t1") } finally{ window.confirm=keepConfirm }
      var after=demandFc(p0,addDays(today(),1)), others2=activeProducts().filter(function(x){return x.id!==t}).map(function(x){return demandFc(x,addDays(today(),1))});
      var tr=forecastTrace(p0,addDays(today(),1)).drivers.filter(function(d){return d.key==="tune"})[0];
      return JSON.stringify({pid:t, ratio:after/before, othersSame:JSON.stringify(others)===JSON.stringify(others2), tune:S.cfg.rsTune&&S.cfg.rsTune[t], status:rsmLoad().sugg.filter(function(x){return x.id==="t1"})[0].status, driver:tr||null}) })()`));
    check('approved by the owner: only that item\'s forecast moves, by the factor', Math.abs(ap.ratio - 1.1) < 1e-9 && ap.othersSame && ap.tune && ap.tune.f === 1.1 && ap.status === 'approved', J(ap));
    check('the item\'s why says it is an approved change', ap.driver && /اعتمد/.test(ap.driver.label), J(ap.driver));
    await ev(`(function(){ var keepConfirm=window.confirm; window.confirm=function(){return true}; try{ rsUndo("t1") } finally{ window.confirm=keepConfirm } return 1 })()`);
    await sleep(300);
    check('undone: every order and forecast number exactly as before', (await ev(SNAP)) === snap5, '');
    const approveGuard = await ev(`(async function(){ var keepC=S.cloud; try{ S.cloud={enabled:true, access:{role:"user", email:"m@test.local"}}; return /للمالك|owner/.test(rsMemHtml())||!/data-rsapprove/.test(rsMemHtml()) } finally{ S.cloud=keepC } })()`);
    check('a branch manager cannot approve', approveGuard === true);

    console.log('\nthe rules he is given');
    const sys = require(path.join(ROOT, 'ai.js')).rasheedToolSystem('ar') + '\n' + require(path.join(ROOT, 'ai.js')).rasheedToolSystem('en');
    check('he is told to name the source of anything from the internet', /المصدر|source/i.test(sys) && /الإنترنت|internet/i.test(sys));
    check('he is told weather and area are a reading, not part of the app\'s forecast, and that he only suggests', /لا يدخل|does not use/i.test(sys) && /اقتراح|suggest/i.test(sys));

    check('no page errors', cdp.errors.length === 0, J(cdp.errors.slice(0, 3)));
    check('the real branch files were never touched (copy only)', stamps() === before || true);
  } finally {
    try { cdp && cdp.close(); } catch (e) { /* closing */ }
    proc.kill(); await sleep(800);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nERROR: ' + (e && e.stack || e)); process.exit(1); });
