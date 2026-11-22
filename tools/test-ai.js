'use strict';
/*
 * The AI explanation layer against a local stand-in for the Anthropic API (no real key, no network):
 *   off without a key; the key stored encrypted and never in the page; the request (model, fallback, system rules,
 *   calculated context only); answers verified number by number; invented numbers flagged; failures said plainly.
 *
 *   node tools/test-ai.js            (dev build)
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-ai-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const EXE = process.env.DAFTAR_EXE || null;

let pass = 0, fail = 0;
const pageErrors = [], dialogs = [];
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
      if (msg.method === 'Page.javascriptDialogOpening') { dialogs.push(msg.params.message); send('Page.handleJavaScriptDialog', { accept: true }); }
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
const { killOrphans } = require('./orphans');
const J = JSON.stringify;

// A stand-in for the Anthropic API on this computer: the app is pointed at it (DAFTAR_AI_BASE_URL, test runs only).
const http = require('http');
const seen = [];
let reply = 'ok';
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    let j = null; try { j = JSON.parse(body); } catch (e) { /* not json */ }
    seen.push({ url: req.url, headers: req.headers, body: j });
    if (reply === '401') { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })); return; }
    const text = typeof reply === 'function' ? reply(j) : reply;
    if (req.url.indexOf('/chat/completions') >= 0 && j && j.stream) {   // streamed: the answer word by word (SSE)
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const words = String(text).split(/(?<= )/);          // paced like a real service: a piece every 60 ms
      words.forEach((w, i) => setTimeout(() => res.write('data: ' + JSON.stringify({ model: j.model, choices: [{ index: 0, delta: { content: w } }] }) + '\n\n'), 60 * i));
      setTimeout(() => res.end('data: [DONE]\n\n'), 60 * words.length + 30);
      return;
    }
    if (req.url.indexOf('/chat/completions') >= 0) {           // an OpenAI-compatible service (Groq, Ollama, …)
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'cmpl_test', model: j && j.model, choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }] }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }],
      stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } }));
  });
});
const TEST_KEY = 'sk-ant-test-' + 'x'.repeat(32);       // a test value for this throwaway profile only

(async () => {
  killOrphans();
  process.on('exit', killOrphans);
  await new Promise(r => mock.listen(0, '127.0.0.1', r));
  process.env.DAFTAR_AI_BASE_URL = 'http://127.0.0.1:' + mock.address().port;
  console.log('AI layer test, profile ' + PROFILE + ', stand-in ' + process.env.DAFTAR_AI_BASE_URL + '\n');
  const proc = launch();
  const cdp = await connect((await target()).webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await waitFor(cdp, 'window.S && window.S.ready', 'the app to boot');
  await cdp.evaluate('try{localStorage.setItem("talabia.paneEager","1")}catch(e){} 1');   // every section built, as before 1.7.267 (this check reads the AI card)
  await cdp.evaluate('try{localStorage.setItem("talabia.nativeConfirm","1")}catch(e){} 1');   // checks answer the system box
  await cdp.evaluate('document.getElementById("adopt").click()');
  await waitFor(cdp, 'window.S.demo === false', 'the sample catalogue');
  const ev = async (x) => JSON.parse(await cdp.evaluate('(async function(){ return JSON.stringify(await (' + x + ')) })()'));
  // synthetic sales so the context has something calculated in it
  await cdp.evaluate(`(function(){ var p=S.products[0]; for(var i=1;i<=10;i++){ var k=ymd(addDays(today(),-i)); S.days[k]={date:k,items:{}}; S.days[k].items[p.id]={sold:3+i%4,waste:0,stockout:false}; S.imports.push({id:"t"+i,from:k,to:k,complete:true,mode:"replace",hash:""}) } relearn(); AN.lv="branch"; S.tab="stats"; render(); return 1 })()`);

  console.log('--- off until a key is stored ---');
  await waitFor(cdp, 'S.aiState', 'the AI state');
  check('without a key the AI is off and says so', (await ev('S.aiState.enabled')) === false && await ev('!!document.getElementById("aiCard") && !document.getElementById("aiAsk")'));
  check('asking without a key makes no request', (await ev('window.desktop.aiAsk({question:"x",context:"{}"})')).error === 'off' && seen.length === 0);

  console.log('\n--- storing the key (owner, Settings) ---');
  const bad = await ev('window.desktop.aiSetKey("not a key")');
  check('any key shape is taken, but a value with spaces is refused', bad.ok === false, JSON.stringify(bad));
  const set = await ev(`window.desktop.aiSetKey(${J(TEST_KEY)})`);
  check('the key is stored and the AI switches on', set.ok && set.enabled, JSON.stringify(set));
  const keyFile = path.join(PROFILE, 'ai-key.bin');
  check('the key file is encrypted (the key is not readable in it)', fs.existsSync(keyFile) && fs.readFileSync(keyFile).toString('latin1').indexOf(TEST_KEY) < 0);
  check('the page never holds the key', (await ev('window.desktop.aiState()')).enabled === true && (await cdp.evaluate('JSON.stringify(window.S).indexOf(' + J(TEST_KEY) + ')')) < 0);

  console.log('\n--- a question, answered from the app\'s own numbers ---');
  await cdp.evaluate('S.aiState=null; render(); 1');
  await waitFor(cdp, 'document.getElementById("aiAsk")', 'the question box');
  reply = (j) => { const ctx = JSON.parse(j.messages[0].content.split('\n').slice(1).join('\n').split('\n\nسؤال المدير:')[0]); const p = ctx.products[0];
    return 'الصنف ' + p.name + ' متوسّطه ' + (Math.round(p.history.average * 10) / 10) + ' في اليوم.'; };
  await cdp.evaluate('document.querySelector(".aiPreset").click(); 1');
  await waitFor(cdp, 'S.ai && !S.ai.busy', 'the answer');
  const req = seen[seen.length - 1];
  check('the request goes to the Messages API with the stored key', req.url.indexOf('/v1/messages') >= 0 && req.headers['x-api-key'] === TEST_KEY, req.url);
  check('model claude-opus-5-5, refusal fallback on, effort set', req.body.model === 'claude-opus-5-5' && req.body.fallbacks === 'default' && String(req.headers['anthropic-beta'] || '').indexOf('server-side-fallback-2026-07-01') >= 0 && req.body.output_config.effort === 'medium', JSON.stringify({ m: req.body.model, f: req.body.fallbacks, b: req.headers['anthropic-beta'] }));
  check('the system prompt forbids invented numbers and missing-as-zero', /لا تخترع رقماً/.test(req.body.system) && /missing/.test(req.body.system));
  check('the question carries the calculated context (traces, semantics), not raw series', /سياق التطبيق/.test(req.body.messages[0].content) && /next7Days/.test(req.body.messages[0].content) && !/"series"/.test(req.body.messages[0].content));
  check('the answer is shown and marked verified (its numbers are in the data)', await ev('!!document.getElementById("aiAnswer") && S.ai.check.ok') && await ev('document.getElementById("aiCard").parentNode.innerHTML.indexOf("موجودة في بيانات التطبيق")>=0'), await ev('S.ai'));

  console.log('\n--- an invented number is flagged ---');
  reply = 'سيبيع الفرع 7654321 قطعة غداً.';
  await cdp.evaluate('document.getElementById("aiQ").value="كم سيبيع الفرع غداً؟"; document.getElementById("aiAsk").click(); 1');
  await waitFor(cdp, 'S.ai && !S.ai.busy && S.ai.q==="كم سيبيع الفرع غداً؟"', 'the second answer');
  check('the number 7654321 is listed as not found, and the answer is not marked verified', await ev('S.ai.check.ok===false && S.ai.check.unknown.indexOf("7654321")>=0'), await ev('S.ai'));

  console.log('\n--- failures are said plainly ---');
  reply = '401';
  await cdp.evaluate('document.getElementById("aiAsk").click(); 1');
  await waitFor(cdp, 'S.ai && !S.ai.busy && S.ai.error', 'the error');
  check('a rejected key gives a clear message, nothing else changes', /غير صالح/.test(await ev('S.ai.error')), await ev('S.ai.error'));
  check('the forecast and the order are untouched by any of this', await ev('(function(){var p=S.products[0]; return forecastTrace(p,addDays(today(),1)).forecast===forecast(p,addDays(today(),1))})()'));

  console.log('\n--- removing the key ---');
  const clr = await ev('window.desktop.aiSetKey("")');
  check('removing the key switches the AI off and deletes the file', clr.ok && clr.enabled === false && !fs.existsSync(keyFile), JSON.stringify(clr));

  console.log('\n--- رشيد through an OpenAI-compatible service (Groq, Ollama, …) ---');
  const badUrl = await ev('window.desktop.aiSetConfig({provider:"custom", baseURL:"http://example.com/v1", model:"m1"})');
  check('an address that is neither https nor this computer is refused', badUrl.ok === false, JSON.stringify(badUrl));
  const noKey = await ev('window.desktop.aiSetConfig({provider:"groq", model:"llama-3.3-70b-versatile"})');
  check('a service that needs a key is not connected without one', noKey.ok === false, JSON.stringify(noKey));
  const base = process.env.DAFTAR_AI_BASE_URL + '/v1';
  const cfg = await ev(`window.desktop.aiSetConfig({provider:"custom", baseURL:${J(base)}, model:"test-model", key:"test-compat-key-123"})`);
  const st2 = await ev('window.desktop.aiState()');
  check('the service, address and model are saved and Rasheed is connected', cfg.ok && st2.enabled && st2.provider === 'custom' && st2.model === 'test-model' && st2.baseURL === base, JSON.stringify(st2));
  check('the page never holds that key either', (await cdp.evaluate('JSON.stringify(window.S).indexOf("test-compat-key-123")')) < 0 && JSON.stringify(st2).indexOf('test-compat-key-123') < 0);
  reply = 'أهلاً! أنا رشيد، تحت أمرك.';
  const ch = await ev('window.desktop.aiChat({messages:[{role:"user",content:"ازيك يا رشيد؟"}], context:"{}", lang:"ar"})');
  const rq = seen[seen.length - 1];
  check('the chat goes to <address>/chat/completions with the key, the model and Rasheed’s system prompt', ch.ok && /رشيد/.test(ch.text) && rq.url === '/v1/chat/completions' && rq.headers.authorization === 'Bearer test-compat-key-123' && rq.body.model === 'test-model' && rq.body.messages[0].role === 'system' && /رشيد/.test(rq.body.messages[0].content) && /لا تخترع رقماً/.test(rq.body.messages[0].content), JSON.stringify(rq.body && rq.body.messages && rq.body.messages[0]).slice(0, 300));
  const chEn = await ev('window.desktop.aiChat({messages:[{role:"user",content:"hi"}], context:"{}", lang:"en"})');
  check('in English he is Rasheed', chEn.ok && /Rasheed/.test(seen[seen.length - 1].body.messages[0].content));
  await cdp.evaluate('S.aiState=null; aiLoadState(); 1');
  await waitFor(cdp, 'S.aiState && S.aiState.enabled', 'the new state');
  await cdp.evaluate('document.getElementById("asstBtn").click(); 1'); await sleep(300);
  reply = 'تمام، أنا معاك في أي حاجة.';
  await cdp.evaluate('RS_DIRECT=false; document.getElementById("asstInput").value="عامل ايه؟"; document.getElementById("asstSend").click(); 1');
  await waitFor(cdp, '!(S.asst||[]).some(function(m){return m.pending})', 'Rasheed’s reply');
  const win = await ev('(function(){ var m=document.querySelectorAll("#asstLog .asst-msg.bot"); return {title:document.querySelector("#asstWin .ttl").textContent, last:m[m.length-1].innerText} })()');
  check('the chat window is رشيد and shows his reply from the service', win.title === 'رشيد ✨' && /أنا معاك في أي حاجة/.test(win.last) && /رشيد/.test(win.last), JSON.stringify(win));
  // 1.7.131: "عامل ايه؟" is small talk: the compact summary goes, the tools do not (fewer tokens, no searching for a greeting)
  check('…and the conversation went with the compact app summary, and a greeting carries no tools', /ملخّص التطبيق/.test(seen[seen.length - 1].body.messages[0].content) && !(seen[seen.length - 1].body.tools || []).length && seen[seen.length - 1].body.messages.slice(-1)[0].content.indexOf('عامل ايه؟') >= 0);

  console.log('\n--- اختبر الاتصال and streaming (1.7.108) ---');
  await cdp.evaluate('S.tab="setup"; render(); 1');
  await waitFor(cdp, 'document.getElementById("aiTestBtn")', 'the test button');
  const n0 = seen.length;
  await cdp.evaluate('document.getElementById("aiTestBtn").click(); 1');
  await waitFor(cdp, 'new RegExp(noTashkeel("الاتصال يعمل|تعذّر")).test(document.getElementById("aiTestOut").innerText)', 'the test result');
  const tq = seen[seen.length - 1], tOut = await ev('document.getElementById("aiTestOut").innerText');
  check('اختبر الاتصال answers in place: the connection works, with the model', /الاتصال يعمل/.test(tOut) && /test-model/.test(tOut), tOut);
  check('…with one tiny request carrying nothing of the shop (no context, no Arabic, a few tokens)', seen.length === n0 + 1 && tq.body.max_tokens <= 16 && !/[؀-ۿ]/.test(JSON.stringify(tq.body)) && !/سياق|context/i.test(JSON.stringify(tq.body)), JSON.stringify(tq.body));
  reply = '401';
  await cdp.evaluate('document.getElementById("aiTestBtn").click(); 1');
  await waitFor(cdp, 'new RegExp(noTashkeel("تعذّر")).test(document.getElementById("aiTestOut").innerText)', 'the failed test');
  const tBad = await ev('document.getElementById("aiTestOut").innerText');
  check('a rejected key says so plainly, and the key is not in the message', /المفتاح غير صالح/.test(tBad) && tBad.indexOf('test-compat-key-123') < 0, tBad);
  // a service that streams (Ollama here, on this computer): the reply grows in the chat as it arrives
  const st3 = await ev(`window.desktop.aiSetConfig({provider:"ollama", baseURL:${J(base)}, model:"llama-test"})`);
  await cdp.evaluate('S.aiState=null; aiLoadState(); 1');
  await waitFor(cdp, 'S.aiState && S.aiState.provider==="ollama" && S.aiState.enabled', 'the streaming service');
  reply = 'أهلاً يا صديقي، كلّ شيء تمام اليوم.';
  await cdp.evaluate(`(function(){ window.__grew=[]; var keep=asstRefresh; window.asstRefresh=function(){ var m=(S.asst||[]).filter(function(x){return x.pending})[0]; if(m&&m.streamed) window.__grew.push(m.text); return keep.apply(this,arguments) };
    document.getElementById("asstInput").value="ازاي الحال؟"; document.getElementById("asstSend").click(); return 1 })()`);
  await waitFor(cdp, '!(S.asst||[]).some(function(m){return m.pending})', 'the streamed reply');
  const grew = await ev('window.__grew'), last = await ev('(function(){ var m=document.querySelectorAll("#asstLog .asst-msg.bot"); return m[m.length-1].innerText })()');
  check('Rasheed’s answer streams in piece by piece and ends whole', st3.ok && seen[seen.length - 1].body.stream === true && grew.length >= 3 && grew[0].length < grew[grew.length - 1].length && /كل شيء تمام اليوم/.test(last.replace(/[ً-ْ]/g, '')), JSON.stringify({ grew, last }));
  await cdp.evaluate('window.asstRefresh=asstRefresh; 1');
  const clr2 = await ev('window.desktop.aiSetConfig({provider:"custom", baseURL:' + J(base) + ', model:"test-model", key:null})');
  check('احذف المفتاح works for that service too', clr2.ok && !fs.existsSync(path.join(PROFILE, 'ai-key-custom.bin')), JSON.stringify(clr2));

  cdp.close(); proc.kill(); mock.close(); await sleep(800);
  check('no uncaught errors in the page', pageErrors.length === 0, pageErrors.join(' | '));
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e)); process.exit(1); });
