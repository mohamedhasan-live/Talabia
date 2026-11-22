'use strict';
/*
 * رشيد answers any question (1.7.129). The real app (app/index.html, build first) runs hidden on a temporary COPY of
 * the records (all branches, both brands); the internet and the AI service are stand-ins inside the page.
 *   - a general question (not about the business) is searched on the web at once, before رشيد writes, with no need
 *     to say ابحث; the search text is the question without its filler words; a short follow-up keeps the turn before
 *   - the step is marked deep, carries the research tool and not the business tools, and the answer is not held to
 *     the business-numbers check (its figures come from the sources and the model's knowledge)
 *   - search failed: he is told to answer from his knowledge and say so; the free limit hit: what the sources said is
 *     shown with the limit's message; not connected: the sources' own words
 *   - a business question still goes to the app's tools and the numbers check; a greeting searches nothing
 *   - every order and forecast number the same after all of it, nothing saved
 *
 *   node tools/test-rasheed-deep.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-rsdeep-'));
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

/* the internet and the service, inside the page: research answers from a fixed text; each step is recorded */
const STUB = `(function(){ window.__WEB=[]; window.__WEBOFF=false; window.__STEPS=[]; window.__REPLY=null;
  RS.web=function(o){ window.__WEB.push(JSON.parse(JSON.stringify(o)));
    if(window.__WEBOFF) return Promise.resolve({ok:false, code:"network", error:"تعذّر الوصول إلى المصدر، تحقّق من الإنترنت."});
    if(o.source==="research") return Promise.resolve({ok:true, data:{query:o.params.q, articles:[{title:"جائزة أفضل لاعب كرة قدم في العالم", text:"جائزة سنوية تمنح لأفضل لاعب.", url:"https://ar.wikipedia.org/wiki/x"}],
      news:[{title:"موعد حفل الكرة الذهبية 2026 والمرشحون", site:"الجزيرة نت", date:"2026-10-23", url:"https://news.google.com/rss/articles/a1"}],
      sources:[{name:"Wikipedia (ar)", url:"https://ar.wikipedia.org/wiki/x"},{name:"Google News", url:"https://news.google.com/search?q=x"}]}, source:{name:"Wikipedia (ar), Google News", url:"https://ar.wikipedia.org/wiki/x"}});
    return Promise.resolve({ok:false, code:"bad", error:"bad"}) };
  RS_DIRECT=false; RS.step=function(o){ window.__STEPS.push(JSON.parse(JSON.stringify(o))); return Promise.resolve(window.__REPLY(o, window.__STEPS.length)) };
  return 1 })()`;

const SNAP = `(function(){ var out={b:S.branchId, brand:CUR_BRAND, days:Object.keys(S.days).length, prods:S.products.length, cfg:JSON.stringify(S.cfg), q:[], f:[]};
  var d=isOrderDay(today())?today():nextOrderDay(today());
  for(var k=0;k<3;k++){ orderedProducts(d).forEach(function(p){ var pl=planFor(p,d); out.q.push([ymd(d),p.id,pl.suggested,pl.expected,pl.target]) }); d=nextOrderDay(addDays(d,1)) }
  activeProducts().forEach(function(p){ for(var i=0;i<7;i++) out.f.push([p.id,i,demandFc(p,addDays(today(),i))]) });
  return JSON.stringify(out) })()`;
const WATCH = `(function(){ window.__W={save:0}; if(window.BR&&BR.save&&!BR.__w){ var sv=BR.save; BR.save=function(){ window.__W.save++; return sv.apply(this,arguments) }; BR.__w=1 } return 1 })()`;
/** One question through the window, the service connected (or not); the reply function decides what the service says. */
const ask = (q, reply, connected) => `(async function(){ window.__STEPS=[]; window.__WEB=[]; window.__REPLY=${reply}; var keep=S.aiState; S.aiState={enabled:${connected === false ? 'false' : 'true'}};
  try{ await asstPost(${J(q)}); for(var i=0;i<100&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,50)}); } finally{ S.aiState=keep }
  var last=S.asst[S.asst.length-1]; return JSON.stringify({text:last&&last.text, steps:window.__STEPS, web:window.__WEB, log:RS_LOG[RS_LOG.length-1]||null}) })()`;
const SAY = (t) => `function(){ return {ok:true, calls:[], text:${J(t)}, sent:10} }`;

(async () => {
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let cdp;
  try {
    cdp = await cdpConnect();
    const ev = cdp.ev;
    for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); }
    await sleep(1500); await ev(STUB); await ev(WATCH);
    await ev('S.asst=[]; 1');
    const snap0 = await ev(SNAP);
    const prod = await ev('(activeProducts()[0]||S.products[0]).name');
    const branchName = await ev('curBranch()?curBranch().name:""');
    const bizNames = JSON.parse(await ev('JSON.stringify(RS.tools("كم بعت الأسبوع ده؟").map(function(t){return t.name}))'));
    console.log('open branch ' + branchName + ', a product ' + prod);

    console.log('\nwhich questions are general');
    const kinds = JSON.parse(await ev(`JSON.stringify(typeof rsGeneral!=="function"?null:[
      ["مين افضل لاعب كرة قدم؟",true],["إيه آخر أخبار أسعار الذهب؟",true],["مين كسب كاس العالم 2022",true],["who is the best football player?",true],["ليه السما زرقا؟",true],
      ["كم بعت من ${prod} الأسبوع ده؟",false],["الطلبية بكرة كام؟",false],["ازيك يا رشيد",false],["شكرا",false],["الجو حر النهارده هيأثر على البيع؟",false],
      ["مين المنافسين جنب الفرع؟",false],["افتكر إني قررت نوقف الكنافة",false],["اكتب تقرير الأسبوع",false],["انت مين؟",false],["${branchName} عامل ايه؟",false]
    ].map(function(x){ return [x[0], rsGeneral(x[0])===x[1]] }))`));
    check('rsGeneral exists', kinds !== null);
    check('general questions are told from business ones, greetings and the branch\'s weather', kinds && kinds.every(k => k[1]), J(kinds && kinds.filter(k => !k[1])));

    console.log('\na general question: searched first, then a deep answer');
    const A = JSON.parse(await ev(ask('مين افضل لاعب كرة قدم؟', SAY('ميسي هو الأفضل في التاريخ.\n• 8 كرات ذهبية و91 هدفاً في 2012\n• البدائل: رونالدو وبيليه\nالمصادر: Wikipedia، Google News'))));
    const rq = A.web.filter(w => w.source === 'research');
    check('the web is searched at once, with no need to say ابحث (one research request)', rq.length === 1, J(A.web));
    check('the search text is the question without its filler words', rq[0] && /لاعب/.test(rq[0].params.q) && /كرة/.test(rq[0].params.q) && !/مين|؟/.test(rq[0].params.q) && rq[0].params.lang === 'ar', J(rq[0]));
    const s1 = A.steps[0] || {};
    const toolMsg = (s1.messages || []).filter(m => m.role === 'tool' && m.name === 'research')[0];
    const callMsg = (s1.messages || []).filter(m => m.role === 'assistant' && m.calls && m.calls[0] && m.calls[0].name === 'research')[0];
    check('the first step already holds what the sources said (no round spent asking for it)', !!toolMsg && !!callMsg && callMsg.calls[0].id === toolMsg.id && /الكرة الذهبية/.test(toolMsg.content), J(s1.messages).slice(0, 600));
    check('the step is marked deep', s1.deep === true, J(s1.deep));
    const sent = (s1.tools || []).map(t => t.name);
    check('it carries research (to search again with better words), not the business tools', sent.indexOf('research') >= 0 && bizNames.every(n => sent.indexOf(n) < 0), J(sent));
    check('the answer is his, whole: the figures are not held to the business check (no correction round)', A.steps.length === 1 && A.text === 'ميسي هو الأفضل في التاريخ.\n• 8 كرات ذهبية و91 هدفاً في 2012\n• البدائل: رونالدو وبيليه\nالمصادر: Wikipedia، Google News', J({ n: A.steps.length, t: A.text }));
    check('the log shows research first', A.log && A.log.tools[0] === 'research', J(A.log));

    const F = JSON.parse(await ev(ask('وليه مش رونالدو؟', SAY('عشان ميسي أكمل.'))));
    const fq = F.web.filter(w => w.source === 'research')[0];
    check('a short follow-up searches with the turn before (رونالدو and the player)', fq && /رونالدو/.test(fq.params.q) && /لاعب/.test(fq.params.q), J(fq));

    const E = JSON.parse(await ev(ask('who is the best football player?', SAY('Messi.'))));
    const eq = E.web.filter(w => w.source === 'research')[0];
    check('a question written in English is searched in English', eq && eq.params.lang === 'en' && /football/.test(eq.params.q) && !/who|\?/i.test(eq.params.q), J(eq));

    const P = JSON.parse(await ev(ask('إيه سعر الدهب النهارده؟', SAY('الجرام عيار 21 بـ 2560 جنيه النهارده، حسب أخبار 2026'))));
    check('a news or price question: a figure not in the sources is flagged, a year is not', P.steps.length === 1 && /2560 جنيه/.test(P.text) && /أرقام لم أجدها في المصادر، تحقّق منها: 21، 2560\)$/.test(P.text), P.text);
    const P2 = JSON.parse(await ev(ask('مين اخر واحد كسب الكرة الذهبية؟', SAY('موعد حفل الكرة الذهبية 2026 قريب، والمصادر ما قالتش مين كسب آخر مرة.'))));
    check('a figure that is in the sources passes as it is', P2.steps.length === 1 && !/تحقّق منها/.test(P2.text), P2.text);

    const pq = P.web.filter(w => w.source === 'research')[0];
    check('a price with no place named is searched for Saudi Arabia, where the branches are', pq && /السعودية/.test(pq.params.q) && pq.params.news === 1 && !rq[0].params.news, J(pq));
    const P3 = JSON.parse(await ev(ask('إيه آخر أخبار الذهب؟', SAY('مفيش سعر النهارده في المصادر (24‑10‑2026)، آخر خبر يوم 2026-10-23'))));
    check('dates in the answer are not taken for figures', P3.steps.length === 1 && !/تحقّق منها/.test(P3.text), P3.text);
    const R2 = JSON.parse(await ev(ask('مين كسب الكرة الذهبية 2025؟', `function(o,n){ return n===1?{ok:true, calls:[{id:"x1", name:"research", args:{q:"Ballon d'Or 2025 winner", lang:"en"}}], text:"", sent:10}:{ok:true, calls:[], text:"عثمان ديمبيلي.", sent:10} }`)));
    check('he may search once more with better words, in English', R2.web.filter(w => w.source === 'research').length === 2 && R2.web[1].params.lang === 'en', J(R2.web));
    check('then he must answer: two steps at most for a general question (the free limit)', R2.steps.length === 2 && R2.steps[1].tools.length === 0 && R2.text === 'عثمان ديمبيلي.', J({ n: R2.steps.length, t: R2.text }));
    check('web_search is not sent with a general question (research does it)', (R2.steps[0].tools || []).every(t => t.name !== 'web_search'), J((R2.steps[0].tools || []).map(t => t.name)));
    const WT = JSON.parse(await ev(ask('مين اخترع التليفون؟', `function(o,n){ return n===1?{ok:false, code:"rate", wait:1, error:"وصلتَ إلى حدّ الخدمة المجانية، جرّب بعد هذه الثواني: 1"}:{ok:true, calls:[], text:"جراهام بيل.", sent:10} }`)));
    check('the free limit with a short wait: he waits it out once and answers', WT.steps.length === 2 && WT.text === 'جراهام بيل.', J({ n: WT.steps.length, t: WT.text }));

    console.log('\nwhen the search or the service fails');
    await ev('window.__WEBOFF=true; 1');
    const C = JSON.parse(await ev(ask('مين اخترع الطيارة؟', SAY('الأخوان رايت سنة 1903. (الجواب من معلوماتي، البحث ما نفعش)'))));
    await ev('window.__WEBOFF=false; 1');
    const ctm = ((C.steps[0] || {}).messages || []).filter(m => m.role === 'tool' && m.name === 'research')[0];
    check('search failed: he is told so, and to answer from his knowledge and say it', ctm && /error/.test(ctm.content) && /معلوماتك/.test(ctm.content), ctm && ctm.content);
    check('and the answer still comes', C.steps.length === 1 && /رايت/.test(C.text), J(C.text));
    const L = JSON.parse(await ev(ask('مين افضل لاعب في العالم دلوقتي؟', `function(){ return {ok:false, code:"rate", error:"وصلتَ إلى حدّ الخدمة المجانية، جرّب بعد هذه الثواني: 42"} }`)));
    // 1.7.131 (the owner: raw headlines embarrassed him): the sources are never shown as an answer, one short line instead
    check('the free limit hit: one short line, never the sources\' headlines or raw seconds', !/الكرة الذهبية|Google News|الجزيرة نت|وجدته/.test(L.text) && !/42/.test(L.text) && /مشغولة الآن/.test(L.text) && L.text.split('\n').length === 1, L.text);
    const N = JSON.parse(await ev(ask('مين افضل لاعب كرة سلة؟', SAY('x'), false)));
    check('not connected: one line saying a service is needed, never the sources\' words', N.steps.length === 0 && !/جائزة أفضل لاعب|Wikipedia/.test(N.text) && /الإعدادات/.test(N.text) && N.text.split('\n').length === 1, N.text);

    console.log('\na business question and a greeting are as before');
    const B = JSON.parse(await ev(ask('كم بعت من ' + prod + ' الأسبوع ده؟', `function(o,n){ return n===1?{ok:true, calls:[{id:"c1", name:"sales", args:{product:${J(prod)}, period:"last7"}}], text:"", sent:10}:{ok:true, calls:[], text:"بعت 987654 قطعة", sent:10} }`)));
    check('no web search for a business question', B.web.length === 0, J(B.web));
    check('its step is not deep and carries the business tools', B.steps[0] && !B.steps[0].deep && bizNames.every(n => B.steps[0].tools.map(t => t.name).indexOf(n) >= 0), J(B.steps[0] && B.steps[0].tools.map(t => t.name)));
    check('the business numbers check still holds (a number not in the tools is caught)', B.steps.length === 3 && /987654/.test(B.text) && /أرقام لم أجدها/.test(B.text), J({ n: B.steps.length, t: B.text }));
    const G = JSON.parse(await ev(ask('ازيك يا رشيد', SAY('الحمد لله'))));
    check('a greeting searches nothing', G.web.length === 0 && G.steps[0] && !G.steps[0].deep, J(G.web));

    console.log('\nthe app\'s own words, and nothing changed');
    const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'i18n-en.json'), 'utf8'));
    const words = JSON.parse(await ev('JSON.stringify(typeof RS_DEEP_TEXT==="object"?RS_DEEP_TEXT:null)'));
    check('the new words the app shows have their English', words && Object.keys(words).length >= 3 && Object.keys(words).every(k => dict[words[k]]), J(words && Object.keys(words).filter(k => !dict[words[k]]).map(k => words[k])));
    check('and are written in فصحى, no long dash, no guillemets', words && Object.keys(words).every(k => !/[—«»]/.test(words[k]) && !/(ما قدرتش|لقيته|دلوقتي|عشان)/.test(words[k])), J(words));
    check('every order and forecast number is the same after all of it', (await ev(SNAP)) === snap0);
    const W = JSON.parse(await ev('JSON.stringify(window.__W)'));
    check('no branch record was saved', W.save === 0, J(W));
    check('no page errors', cdp.errors.length === 0, J(cdp.errors));
  } catch (e) { fail++; console.log('  FAIL  run: ' + (e && e.stack || e)); }
  finally { try { cdp && cdp.close(); } catch (e) { /* closed */ } try { proc.kill(); } catch (e) { /* gone */ } }
  await sleep(800);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* the app may still hold a file */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
