'use strict';
/*
 * رشيد answers like a colleague (1.7.131). The real app (app/index.html, build first) runs hidden on a temporary COPY of
 * the records (all branches, both brands); the internet and the AI service are stand-ins inside the page.
 *   - small talk (الحمد لله بخير, شكراً) is answered with no web search and no tools
 *   - "امسح الشات" clears the conversation (his notes and decisions stay), no service, no search
 *   - a question about the app (its developer, version, screens) reads the app first (app_info), never the web
 *   - an item of another brand (مكونات تيراميسو كب) is a business question: the app's recipes, never the web
 *   - a world question, every service at its limit: one short line with the wait in words; never the sources' headlines
 *   - not connected: never the sources' headlines either
 *   - a clear-chat button in رشيد's window (asks first), and a Settings switch to clear the chat when the app closes
 *   - every order and forecast number the same after all of it, nothing saved
 *
 *   node tools/test-rasheed-quality.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-rsq-'));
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
  const ev = async (expr, again) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 900000 });
    // 1.7.290: the page can be between two states for a moment (a settings write answered by a redraw); asked once more, then said plainly
    if (!r.result) { if (!again) { await new Promise(res => setTimeout(res, 1500)); return ev(expr, true); } throw new Error('no answer from the page: ' + J(r.error || r).slice(0, 300)); }
    if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || J(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
  return { ev, errors, close: () => ws.close() };
}

const HEADLINE = 'محمد رمضان يطرح أغنية جديدة ويتصدر التريند';
const STUB = `(function(){ window.__WEB=[]; window.__STEPS=[]; window.__REPLY=null;
  RS.web=function(o){ window.__WEB.push(JSON.parse(JSON.stringify(o)));
    if(o.source==="research") return Promise.resolve({ok:true, data:{query:o.params.q, articles:[{title:"محمد رمضان (ممثل)", text:"ممثل ومغني مصري.", url:"https://ar.wikipedia.org/wiki/x"}],
      news:[{title:${J(HEADLINE)}, site:"اليوم السابع", date:"2026-10-23", url:"https://news.google.com/rss/articles/a1"}],
      sources:[{name:"Wikipedia (ar)", url:"https://ar.wikipedia.org/wiki/x"},{name:"Google News", url:"https://news.google.com/search?q=x"}]}, source:{name:"Wikipedia (ar), Google News"}});
    return Promise.resolve({ok:false, code:"bad", error:"bad"}) };
  RS_DIRECT=false; RS.step=function(o){ window.__STEPS.push(JSON.parse(JSON.stringify(o))); return Promise.resolve(window.__REPLY(o, window.__STEPS.length)) };
  window.confirm=function(){ return true };
  return 1 })()`;
const SNAP = `(function(){ var out={b:S.branchId, brand:CUR_BRAND, days:Object.keys(S.days).length, prods:S.products.length, cfg:JSON.stringify(S.cfg), q:[], f:[]};
  var d=isOrderDay(today())?today():nextOrderDay(today());
  for(var k=0;k<3;k++){ orderedProducts(d).forEach(function(p){ var pl=planFor(p,d); out.q.push([ymd(d),p.id,pl.suggested,pl.expected,pl.target]) }); d=nextOrderDay(addDays(d,1)) }
  activeProducts().forEach(function(p){ for(var i=0;i<7;i++) out.f.push([p.id,i,demandFc(p,addDays(today(),i))]) });
  return JSON.stringify(out) })()`;
const ask = (q, reply, connected) => `(async function(){ window.__STEPS=[]; window.__WEB=[]; window.__REPLY=${reply}; var keep=S.aiState; S.aiState={enabled:${connected === false ? 'false' : 'true'}};
  try{ await asstPost(${J(q)}); for(var i=0;i<200&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,50)}); } finally{ S.aiState=keep }
  var last=S.asst[S.asst.length-1]; return JSON.stringify({text:last&&last.text, n:S.asst.length, steps:window.__STEPS, web:window.__WEB, log:RS_LOG[RS_LOG.length-1]||null}) })()`;
const SAY = (t) => `function(){ return {ok:true, calls:[], text:${J(t)}, sent:10} }`;
const BUSY = `function(){ return {ok:false, code:"rate", wait:586, error:"كلّ خدمات الذكاء المربوطة وصلت إلى حدّها الآن، جرّب بعد نحو 10 دقائق."} }`;
/** the service asks for one tool first, then answers */
const TOOL_THEN = (name, args, t) => `function(o,n){ return n===1?{ok:true, text:"", calls:[{id:"c1", name:${J(name)}, args:${J(args)}}], sent:10}:{ok:true, calls:[], text:${J(t)}, sent:10} }`;
const noDump = (t) => !/وجدته في المصادر/.test(t || '') && (t || '').indexOf(HEADLINE) < 0 && !/586/.test(t || '');

(async () => {
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let cdp;
  try {
    cdp = await cdpConnect();
    const ev = cdp.ev;
    for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); }
    await sleep(1500); await ev(STUB);
    await ev('S.asst=[]; 1');
    const snap0 = await ev(SNAP), st0 = stamps();
    const brands = await ev('JSON.stringify(rsBranches().map(function(b){return b.brand+":"+b.name}))');
    console.log('branches: ' + brands);

    console.log('\nwhat each message is');
    const kinds = JSON.parse(await ev(`JSON.stringify(typeof rsIntent!=="function"?null:[
      ["الحمدلله بخير","chat"],["الحمد لله تمام وانت","chat"],["شكرا يا رشيد","chat"],["صباح الخير","chat"],["امسح الشات اللي بيننا","clear"],["امسح المحادثة","clear"],
      ["من هو محمد رمضان؟","world"],["مين أفضل لاعب كرة؟","world"],["مين مطور التطبيق؟","app"],["التطبيق ده نسخته كام؟","app"],["شاشة جدول الطلب بتعمل إيه؟","app"],
      ["مكونات تيراميسو كب إيه؟","biz"],["إيه أكتر صنف اتباع الأسبوع ده؟","biz"],["الطلبية بكرة كام؟","biz"]
    ].map(function(x){ return [x[0], rsIntent(x[0]), x[1]] }))`));
    check('rsIntent exists', kinds !== null);
    check('small talk, clear, app, business and world questions are told apart', kinds && kinds.every(k => k[1] === k[2]), J(kinds && kinds.filter(k => k[1] !== k[2])));

    console.log('\nsmall talk: no search, no tools');
    const G = JSON.parse(await ev(ask('الحمدلله بخير', SAY('الحمد لله، دايماً يا رب. تحب أساعدك في إيه؟'))));
    check('no web search for small talk', G.web.length === 0, J(G.web));
    check('one step, no tools, not deep', G.steps.length === 1 && (G.steps[0].tools || []).length === 0 && !G.steps[0].deep, J(G.steps.map(s => ({ t: (s.tools || []).length, d: s.deep }))));
    check('his reply is shown as it is', G.text === 'الحمد لله، دايماً يا رب. تحب أساعدك في إيه؟', G.text);
    const G2 = JSON.parse(await ev(ask('الحمدلله بخير', BUSY)));
    check('small talk with every service busy: a friendly line from the app, no headlines, no seconds', G2.web.length === 0 && noDump(G2.text) && G2.text && G2.text.length < 120 && /الحمد لله/.test(G2.text), G2.text);

    console.log('\na world question: never the raw sources');
    const W = JSON.parse(await ev(ask('من هو محمد رمضان؟', BUSY)));
    check('the web is read for it', W.web.some(w => w.source === 'research'), J(W.web));
    check('…with its own words, not the greeting before it', W.web.filter(w => w.source === 'research').every(w => /رمضان/.test(w.params.q) && !/الحمد|بخير/.test(w.params.q)), J(W.web));
    check('every service busy: no "what I found in the sources", no headline, no 586', noDump(W.text), W.text);
    check('…one short line with the wait in words', W.text && W.text.split('\n').length === 1 && /دقائق|دقيقة/.test(W.text), W.text);
    const W2 = JSON.parse(await ev(ask('من هو محمد رمضان؟', SAY('محمد رمضان ممثل ومغني مصري.'), false)));
    check('not connected: no headlines either, one short line', noDump(W2.text) && W2.text.split('\n').length === 1, W2.text);
    const W3 = JSON.parse(await ev(ask('مين أفضل لاعب كرة؟', SAY('ميسي في رأيي.\nالمصادر: Wikipedia'))));
    check('a world question with a service: a direct answer, searched first', W3.text === 'ميسي في رأيي.\nالمصادر: Wikipedia' && W3.steps[0] && W3.steps[0].deep === true, W3.text);
    const dump = await ev('typeof rsToolText==="function"?rsToolText(["research"],[{articles:[{title:"x",text:"y"}],news:[{title:"z"}],sources:[]}]):null');
    check('no path turns search results into an answer (rsToolText on research = nothing)', dump == null, dump);

    console.log('\nthe app itself: read first, never the web');
    const info = JSON.parse(await ev('RS.run("app_info",{}).then(function(r){ return JSON.stringify(r) })'));
    check('app_info: the version and the developer from About', info && info.app && info.app.developer === 'Mohamed Hasan' && info.app.version && info.app.version === (await ev('S.appVersion')), J(info && info.app));
    check('app_info: the screens and what each is for (المكوّنات والوصفات among them)', info && Array.isArray(info.screens) && info.screens.some(s => /الوصفات/.test(s.name) && s.purpose && s.purpose.length > 10) && info.screens.length >= 8, J(info && info.screens));
    check('app_info: the brands and branches, read from the app', info && Array.isArray(info.brands) && info.brands.length >= 2 && info.brands.every(b => b.branches >= 1), J(info && info.brands));
    check('app_info: the settings that shape the order (order days, stock counting)', info && info.settings && Array.isArray(info.settings.orderDays) && typeof info.settings.stockCounted === 'boolean', J(info && info.settings));
    check('app_info: the open branch\'s items with their state', info && Array.isArray(info.items) && info.items.length > 0 && info.items.every(x => x.name && x.state), J(info && info.items && info.items.slice(0, 3)));
    const D = JSON.parse(await ev(ask('مين مطور التطبيق؟', TOOL_THEN('app_info', {}, 'مطوّر التطبيق محمد حسن.'))));
    check('"who is the developer": no web search, app_info offered and used', D.web.length === 0 && (D.steps[0].tools || []).some(t => t.name === 'app_info') && D.log && D.log.tools.indexOf('app_info') >= 0, J({ web: D.web, tools: D.log && D.log.tools }));
    check('…and his answer stands', D.text === 'مطوّر التطبيق محمد حسن.', D.text);

    console.log('\nan item of the other brand: the recipes, not the web');
    const R = JSON.parse(await ev(ask('مكونات تيراميسو كب إيه؟', TOOL_THEN('recipes', { product: 'تيراميسو كب' }, 'تيراميسو كب فيه كذا.'))));
    check('no web search for an item of the shop', R.web.length === 0, J(R.web));
    check('the recipes tool is offered', (R.steps[0].tools || []).some(t => t.name === 'recipes'), J((R.steps[0].tools || []).map(t => t.name)));
    const rec = JSON.parse(await ev('RS.run("recipes",{product:"تيراميسو كب"}).then(function(r){ return JSON.stringify(r) })'));
    check('the recipes tool finds تيراميسو كب in the branch that sells it (not "no such item")', rec && !/^لا يوجد صنف/.test(rec.error || '') && (rec.perUnit || rec.error || rec.note), J(rec).slice(0, 400));
    console.log('     recipes → ' + J(rec).slice(0, 300));
    const RB = JSON.parse(await ev(ask('مكونات تيراميسو كب إيه؟', BUSY)));
    check('ingredients with every service busy: never a sales line in its place', !/بِعت|بعت|مبيعات|حبة/.test(RB.text) && /مشغولة الآن/.test(RB.text), RB.text);
    const RT = JSON.parse(await ev(ask('مكونات تيراميسو كب إيه؟', `function(o,n){ return n===1?{ok:true, text:"", calls:[{id:"c1", name:"recipes", args:{product:"تيراميسو كب"}}], sent:10}:{ok:false, code:"rate", wait:586, error:"x"} }`)));
    // 1.7.290: the shop may have linked a recipe since: then its ingredients are what is given; either way never a sales line
    const hasRec = !!(rec && rec.perUnit && (Array.isArray(rec.perUnit) ? rec.perUnit.length : Object.keys(rec.perUnit).length));
    check('…but what the recipes tool already said is given (its ingredients, or no recipe linked yet)', /تيراميسو كب/.test(RT.text) && (hasRec ? !/لا وصفة مربوطة/.test(RT.text) : /لا وصفة مربوطة|ليس في الفرع المفتوح/.test(RT.text)) && !/بِعت|بعت|مبيعات/.test(RT.text), J({ hasRec, text: RT.text }));
    const DB = JSON.parse(await ev(ask('مين مطور التطبيق؟', BUSY)));
    check('the developer with every service busy: answered from About', /Mohamed Hasan/.test(DB.text), DB.text);
    const B = JSON.parse(await ev(ask('إيه أكتر صنف اتباع الأسبوع ده؟', TOOL_THEN('sales', { period: 'last7' }, 'الأكثر مبيعاً كذا.'))));
    check('best seller this week: the sales tool, no web', B.web.length === 0 && (B.steps[0].tools || []).some(t => t.name === 'sales'), J(B.web));

    console.log('\nclear the chat');
    await ev('rsmNote("قرار تجريبي للاختبار","decision"); 1');
    const C = JSON.parse(await ev(ask('امسح الشات اللي بيننا', SAY('لا يجب أن يُسأل'))));
    const mem = JSON.parse(await ev('JSON.stringify({convs:rsmLoad().convs.length, notes:rsmLoad().notes.filter(function(n){return /قرار تجريبي/.test(n.text)}).length, asst:S.asst.length})'));
    check('"امسح الشات": no service, no web', C.steps.length === 0 && C.web.length === 0, J({ s: C.steps.length, w: C.web.length }));
    check('…the conversation is gone, here and on the device', mem.convs === 0 && mem.asst <= 1, J(mem));
    check('…his notes and decisions stay', mem.notes === 1, J(mem));
    await ev(ask('شكرا', SAY('العفو.')));
    const btn = JSON.parse(await ev(`(function(){ asstOpen(); var b=document.getElementById("asstClearB"); if(!b) return JSON.stringify({b:false}); b.click(); return JSON.stringify({b:true, asst:S.asst.length, convs:rsmLoad().convs.length}) })()`));
    check('a clear-chat button in رشيد\'s window empties the chat (after asking)', btn.b && btn.asst === 0 && btn.convs === 0, J(btn));

    console.log('\nclear the chat when the app closes (Settings, off by default)');
    const ac = JSON.parse(await ev(`(function(){ if(typeof rsAutoClear!=="function") return null; var off=rsAutoClear();
      S.tab="setup"; render(); var sw=document.getElementById("rsAutoClear");
      rsmAddConv({me:true,text:"رسالة"}); asstStartup(); var kept=rsmLoad().convs.length;
      if(sw){ sw.checked=true; sw.dispatchEvent(new Event("change",{bubbles:true})) } var on=rsAutoClear();
      rsmAddConv({me:true,text:"رسالة"}); asstStartup(); var gone=rsmLoad().convs.length;
      if(sw){ sw.checked=false; sw.dispatchEvent(new Event("change",{bubbles:true})) }
      return JSON.stringify({off:off, sw:!!sw, kept:kept, on:on, gone:gone, after:rsAutoClear()}) })()`));
    check('the switch is in Settings and off by default', ac && ac.sw && ac.off === false, J(ac));
    check('off: the chat stays when the app opens again', ac && ac.kept > 0, J(ac));
    check('on: the chat is cleared when the app opens again (it was closed)', ac && ac.on === true && ac.gone === 0 && ac.after === false, J(ac));
    console.log('\nSettings: every service, in an order he sets');
    const so = JSON.parse(await ev(`(async function(){ var r=await window.desktop.aiSetConfig({provider:"ollama", baseURL:"http://localhost:9/v1", model:"llama-test"});
      S.aiState=null; aiLoadState(); for(var i=0;i<200&&!S.aiState;i++) await new Promise(function(x){setTimeout(x,50)});   /* 1.7.290: up to 10 s on a busy computer */
      S.tab="setup"; render(); var rows=[].slice.call(document.querySelectorAll(".aiRow")).map(function(x){return x.innerText.replace(/\\s+/g," ")});
      var before=((S.aiState&&S.aiState.order)||[]).slice(), up=document.querySelector('.aiMove[data-p="ollama"][data-d="-1"]'); if(up) up.click();
      for(var j=0;j<60;j++){ await new Promise(function(x){setTimeout(x,50)}); if(S.aiState&&S.aiState.order&&S.aiState.order.indexOf("ollama")!==before.indexOf("ollama")) break }
      return JSON.stringify({saved:r.ok, rows:rows, before:before, after:S.aiState&&S.aiState.order, main:S.aiState&&S.aiState.provider}) })()`));
    check('the list shows every service, GitHub Models and OpenAI (paid) among them', so.rows.length >= 8 && so.rows.some(r => /GitHub Models/.test(r)) && so.rows.some(r => /OpenAI/.test(r) && /رصيد/.test(r)), J(so.rows));
    check('…the connected one marked main', so.rows.some(r => /Ollama/.test(r) && /الأساسية/.test(r)), J(so.rows));
    check('↑ moves a service up in the order (saved)', so.after && so.after.indexOf('ollama') === so.before.indexOf('ollama') - 1, J({ b: so.before, a: so.after }));
    await ev('window.desktop.aiSetConfig({provider:"ollama", key:null}).then(function(){ S.aiState=null; aiLoadState(); S.tab="order"; render(); return 1 })');

    console.log('\nnothing else changed');
    const snap1 = await ev(SNAP);
    check('every order and forecast number is the same', snap1 === snap0, '');
    check('no branch record was written', stamps() === st0, '');
    check('no page errors', cdp.errors.length === 0, J(cdp.errors));
  } finally {
    try { cdp && cdp.close(); } catch (e) { /* closing */ }
    proc.kill(); await sleep(800);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nERROR: ' + (e && e.stack || e)); process.exit(1); });
