'use strict';
/*
 * رشيد answers plain sales and app questions from the app itself, with no service (1.7.140); the service only for
 * why, advice, scenarios, other branches, follow-ups, English and the world.
 *   node tools/test-rasheed-direct.js   (build first: node tools/build-unified.js --no-package)
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-rsd-'));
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

const HEADLINE = 'محمد رمضان يطرح أغنية جديدة ويتصدر التريند';
const STUB = `(function(){ window.__WEB=[]; window.__STEPS=[]; window.__REPLY=null;
  RS.web=function(o){ window.__WEB.push(JSON.parse(JSON.stringify(o)));
    if(o.source==="research") return Promise.resolve({ok:true, data:{query:o.params.q, articles:[{title:"محمد رمضان (ممثل)", text:"ممثل ومغني مصري.", url:"https://ar.wikipedia.org/wiki/x"}],
      news:[{title:${J(HEADLINE)}, site:"اليوم السابع", date:"2026-10-23", url:"https://news.google.com/rss/articles/a1"}],
      sources:[{name:"Wikipedia (ar)", url:"https://ar.wikipedia.org/wiki/x"},{name:"Google News", url:"https://news.google.com/search?q=x"}]}, source:{name:"Wikipedia (ar), Google News"}});
    return Promise.resolve({ok:false, code:"bad", error:"bad"}) };
  RS.step=function(o){ window.__STEPS.push(JSON.parse(JSON.stringify(o))); return Promise.resolve(window.__REPLY(o, window.__STEPS.length)) };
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
    const P = JSON.parse(await ev('JSON.stringify((function(){ var L=activeProducts().filter(function(p){return !(OFFER_DEMAND.on&&isOffer(p))}).map(function(p){return {name:p.name, s:soldOver(p,qPeriod(qNorm("")).keys).sold, shelf:shelfDaysOf(p)}}).sort(function(a,b){return b.s-a.s}); return L })())'));
    const top = P[0], sh = P.find(p => p.shelf) || top;
    console.log('open branch top item: ' + top.name + ', shelf item: ' + sh.name);
    const NEVER = `function(){ return {ok:true, calls:[], text:"FROM-SERVICE", sent:10} }`;
    const direct = [
      'الحمدلله بخير', 'انت مين؟', 'مين مطور التطبيق؟', 'التطبيق نسخته كام؟', 'شاشة جدول الطلب بتعمل إيه؟', 'ازاي اسجل المبيعات؟', 'ازاي اضيف صنف جديد؟',
      'كم بعت من ' + top.name + ' الأسبوع ده؟', 'إيه أكتر صنف اتباع الأسبوع ده؟', 'إيه أقل صنف مبيعا الشهر ده؟', 'توقع بكرة لـ' + top.name, 'إيه اللي محتاج طلب؟',
      'إيه أكتر صنف هدر؟', 'إيه اللي نفد الأسبوع ده؟', 'إيه أقوى يوم عندي؟', 'قارن الأسبوع ده باللي قبله', 'كم دقة التوقع؟', 'صلاحية ' + sh.name + ' كام يوم؟'
    ];
    console.log('\nanswered by the app, no service');
    for (const q of direct) {
      const r = JSON.parse(await ev(ask(q, NEVER)));
      check('"' + q + '" → no service, no web', r.steps.length === 0 && r.web.length === 0 && r.text && r.text !== 'FROM-SERVICE' && !/رشيد يراجع/.test(r.text), J({ steps: r.steps.length, text: r.text }));
      console.log('     → ' + String(r.text).split('\n').slice(0, 2).join(' | ').slice(0, 140));
    }
    console.log('\nleft to the service');
    const ai = [
      'ليه مبيعات ' + top.name + ' قلت؟', 'تنصحني أعمل إيه عشان أقلل الهدر؟', 'لو المبيعات زادت 20٪ الطلبية هتبقى كام؟', 'قارن كل الفروع', 'what sold most this week?',
      'من هو محمد رمضان؟', 'اكتبلي رسالة للموظفين عن الهدر', 'إيه سعر الزبدة في السعودية؟', 'إيه رأيك في أداء الفرع؟'
    ];
    for (const q of ai) {
      const r = JSON.parse(await ev(ask(q, NEVER)));
      check('"' + q + '" → the service', r.steps.length >= 1 && r.text === 'FROM-SERVICE', J({ steps: r.steps.length, text: r.text }));
    }
    console.log('\na follow-up leans on the talk before');
    await ev(ask('كم بعت من ' + top.name + ' الأسبوع ده؟', NEVER));
    const F = JSON.parse(await ev(ask('وبكرة؟', NEVER)));
    check('"وبكرة؟" after a question → the service (it needs the talk before)', F.steps.length >= 1, J({ steps: F.steps.length, text: F.text }));
    console.log('\nnot connected: the same direct answers');
    const N = JSON.parse(await ev(ask('ازاي اسجل المبيعات؟', NEVER, false)));
    check('how-to answered with no service connected', /شاشة المبيعات/.test(N.text), N.text);
    const N2 = JSON.parse(await ev(ask('إيه أكتر صنف اتباع الأسبوع ده؟', NEVER, false)));
    check('top items answered with no service connected', /الأكثر مبيعاً/.test(N2.text), N2.text);
    const snap1 = await ev(SNAP);
    check('order and forecast numbers unchanged, nothing saved', snap0 === snap1 && st0 === stamps());
    check('no page errors', cdp.errors.length === 0, J(cdp.errors));
  } finally {
    try { cdp && cdp.close(); } catch (e) {}
    proc.kill(); await sleep(800);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nERROR: ' + (e && e.stack || e)); process.exit(1); });
