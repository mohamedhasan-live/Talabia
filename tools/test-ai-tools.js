'use strict';
/*
 * رشيد's tool loop in ai.js (1.7.127) — pure Node, stand-in services, no network, none of the shop's data:
 *   - Google Gemini is a service like the others (free tier, OpenAI-compatible address, AIza… key)
 *   - one step = one request: the app's tools go with it; the service answers with tool calls or the final text
 *   - the neutral conversation (user / assistant with calls / tool results) is spoken in each service's own format
 *   - a service or model without native tools: the same tools by prompt, remembered for that service and model
 *   - a free limit hit: the other connected service answers (when allowed), else a clear message with the wait
 *   - the rules: read only, short, the writer's dialect, no brands mixed, numbers from tools only
 *   - what is sent is measured, and never holds a key
 *
 *   node tools/test-ai-tools.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeAi, PROVIDERS } = require('../ai');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 500) : '')); }
}
const J = JSON.stringify;
const KEY_GROQ = 'gsk_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4';
const KEY_GEM = 'AIza' + 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4o5p';
const KEY_ANT = 'sk-ant-' + 'api03-ZZZZyyyyXXXXwwwwVVVVuuuu';
const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('E:' + Buffer.from(s).toString('base64')),
  decryptString: (b) => Buffer.from(String(b).slice(2), 'base64').toString() };
const profile = () => fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-ait-'));

const TOOLS = [
  { name: 'sales', description: 'Sales per product in a period', parameters: { type: 'object', properties: { branch: { type: 'string' }, period: { type: 'string', enum: ['last7', 'prev7'] } } } },
  { name: 'branches', description: 'The branches', parameters: { type: 'object', properties: {} } }
];
const CTX = { today: '2026-10-24', open: { id: 'caneles-1', name: 'كانوليه النرجس', brand: 'CANELÉS' } };

const json = (status, obj, headers) => ({ ok: status >= 200 && status < 300, status, json: async () => obj, body: null,
  headers: { get: (k) => (headers || {})[String(k).toLowerCase()] || null } });
function fetcher(fn, seen) {
  return async (url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : null;
    seen.push({ url, headers: init && init.headers, body, raw: init && init.body });
    return fn(url, body, seen.length);
  };
}
const toolReply = (calls) => json(200, { model: 'm', choices: [{ message: { content: null, tool_calls: calls.map((c, i) => ({ id: 'call_' + i, type: 'function', function: { name: c[0], arguments: J(c[1]) } })) }, finish_reason: 'tool_calls' }] });
const textReply = (t) => json(200, { model: 'm', choices: [{ message: { content: t }, finish_reason: 'stop' }] });

function aiWith(dir, fetchImpl, extra) {
  return makeAi(Object.assign({ file: path.join(dir, 'ai-key.bin'), safeStorage, fetchImpl, timeoutMs: 3000 }, extra || {}));
}

(async () => {
  console.log('Gemini as a service');
  check('Gemini is listed, OpenAI-compatible, at Google\'s address, with a free model', PROVIDERS.gemini && PROVIDERS.gemini.adapter === 'compat' &&
    /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/openai$/.test(PROVIDERS.gemini.baseURL) && /gemini/.test(PROVIDERS.gemini.model) && PROVIDERS.gemini.needsKey, J(PROVIDERS.gemini));
  check('a Gemini key: the old AIza… and the new AQ.… shape are both taken (no shape check, Google answers)', PROVIDERS.gemini && PROVIDERS.gemini.key.test(KEY_GEM) && PROVIDERS.gemini.key.test('AQ.' + 'Ab8RN6x1y2z3w4v5u6t7s8r9q0p1o2n3m4l5k6j7') && !PROVIDERS.gemini.key.test('AQ. spaced key'));
  {
    const dir = profile(), seen = [];
    const ai = aiWith(dir, fetcher(() => textReply('تمام'), seen));
    const r = ai.setConfig({ provider: 'gemini', key: KEY_GEM });
    check('Gemini is saved from Settings like the others', r.ok && ai.state().provider === 'gemini' && ai.state().enabled, J(r));
    check('the Gemini key is stored encrypted, not as written', fs.readFileSync(path.join(dir, 'ai-key-gemini.bin')).toString().indexOf(KEY_GEM) < 0);
    const t = await ai.test({});
    check('اختبر الاتصال works on Gemini (Bearer key, its address)', t.ok && seen[0].url === PROVIDERS.gemini.baseURL + '/chat/completions' && seen[0].headers.Authorization === 'Bearer ' + KEY_GEM, J(t));
  }

  console.log('\nOne step with native tools (OpenAI-compatible)');
  {
    const dir = profile(), seen = [];
    const ai = aiWith(dir, fetcher(() => toolReply([['sales', { branch: 'caneles-1', period: 'last7' }], ['branches', {}]]), seen));
    ai.setConfig({ provider: 'groq', key: KEY_GROQ });
    const r = await ai.step({ messages: [{ role: 'user', content: 'إيه أكتر صنف اتباع الأسبوع اللي فات؟' }], tools: TOOLS, context: CTX, lang: 'ar' });
    const b = seen[0].body;
    check('step exists and answers', typeof ai.step === 'function' && r && r.ok, J(r));
    check('the tools go as OpenAI functions with tool_choice auto', b && Array.isArray(b.tools) && b.tools.length === 2 && b.tools[0].type === 'function' && b.tools[0].function.name === 'sales' && b.tool_choice === 'auto', J(b && b.tools));
    check('the calls come back parsed: id, name, args', r.calls && r.calls.length === 2 && r.calls[0].id === 'call_0' && r.calls[0].name === 'sales' && r.calls[0].args.period === 'last7' && r.calls[1].name === 'branches', J(r.calls));
    check('the mode is native', r.mode === 'native', r.mode);
    const sys = b.messages[0].content;
    check('the system holds the compact app summary (today, open branch)', b.messages[0].role === 'system' && sys.indexOf('2026-10-24') >= 0 && sys.indexOf('caneles-1') >= 0, sys.slice(0, 300));
    check('rules: read only', /للقراءة فقط|لا تغيّر/.test(sys));
    check('rules: answer in the writer\'s dialect, Egyptian when he writes Egyptian', /المصرية|مصري/.test(sys));
    check('rules: short, the answer first', /قصير|باختصار|ابدأ بالجواب|ابدأ بالإجابة/.test(sys));
    check('rules: never mix brands unless asked across brands', /براند/.test(sys) && /لا تخلط/.test(sys));
    check('rules: every business number from a tool, cite the numbers', /أداة|الأدوات/.test(sys) && /اذكر الأرقام/.test(sys));
    check('what was sent is measured and holds no key', r.sent > 0 && r.sent === seen[0].raw.length && seen[0].raw.indexOf(KEY_GROQ) < 0, r.sent);
    check('the service and model used are named', r.provider === 'groq' && !!r.model);
  }

  console.log('\nThe conversation spoken in each format');
  {
    const dir = profile(), seen = [];
    const ai = aiWith(dir, fetcher(() => textReply('الكنافة أكتر صنف: 42 قطعة.'), seen));
    ai.setConfig({ provider: 'groq', key: KEY_GROQ });
    const big = 'x'.repeat(20000);
    const r = await ai.step({ messages: [
      { role: 'user', content: 'أكتر صنف؟' },
      { role: 'assistant', content: '', calls: [{ id: 'c1', name: 'sales', args: { period: 'last7' } }] },
      { role: 'tool', id: 'c1', name: 'sales', content: J({ rows: [['كنافة', 42]] }) },
      { role: 'assistant', content: '', calls: [{ id: 'c2', name: 'branches', args: {} }] },
      { role: 'tool', id: 'c2', name: 'branches', content: big }
    ], tools: TOOLS, context: CTX, lang: 'ar' });
    const m = seen[0].body.messages;
    check('final text comes back with no calls', r.ok && r.text.indexOf('42') >= 0 && (!r.calls || !r.calls.length), J(r));
    check('assistant calls → tool_calls with JSON arguments', m[2].role === 'assistant' && m[2].tool_calls[0].id === 'c1' && m[2].tool_calls[0].function.name === 'sales' && JSON.parse(m[2].tool_calls[0].function.arguments).period === 'last7', J(m[2]));
    check('tool results → role tool with tool_call_id', m[3].role === 'tool' && m[3].tool_call_id === 'c1' && m[3].content.indexOf('كنافة') >= 0, J(m[3]));
    check('a huge tool result is cut (free limits)', m[5].content.length <= 8000, m[5].content.length);
  }

  console.log('\nNo native tools: the same tools by prompt');
  {
    const dir = profile(), seen = [];
    let n = 0;
    const ai = aiWith(dir, fetcher((url, body) => {
      n++;
      if (body.tools) return json(400, { error: { message: 'This model does not support tools' } });
      if (n === 2) return textReply('هشوف المبيعات.\n<tool>{"name":"sales","args":{"period":"last7"}}</tool>');
      return textReply('الكنافة: 42.');
    }, seen));
    ai.setConfig({ provider: 'ollama', model: 'tiny' });
    const r = await ai.step({ messages: [{ role: 'user', content: 'أكتر صنف؟' }], tools: TOOLS, context: CTX, lang: 'ar' });
    check('refused tools → asked again without them, the tools in the system text', seen.length === 2 && !seen[1].body.tools && seen[1].body.messages[0].content.indexOf('sales') >= 0 && seen[1].body.messages[0].content.indexOf('<tool>') >= 0, J(seen.map(s => !!s.body.tools)));
    check('the <tool> line becomes a call', r.ok && r.mode === 'prompt' && r.calls && r.calls[0].name === 'sales' && r.calls[0].args.period === 'last7', J(r));
    check('the visible text keeps no <tool> tag', r.text.indexOf('<tool>') < 0, r.text);
    const r2 = await ai.step({ messages: [{ role: 'user', content: 'أكتر صنف؟' }, { role: 'assistant', content: '', calls: [{ id: 'p1', name: 'sales', args: { period: 'last7' } }] }, { role: 'tool', id: 'p1', name: 'sales', content: '{"top":"كنافة"}' }], tools: TOOLS, context: CTX, lang: 'ar' });
    const m = seen[2].body.messages;
    check('remembered: the next step goes straight to prompt mode', seen.length === 3 && !seen[2].body.tools, seen.length);
    check('prompt mode: a call is written as <tool>, its result goes back as the user\'s message', m[2].role === 'assistant' && m[2].content.indexOf('<tool>') >= 0 && m[3].role === 'user' && m[3].content.indexOf('كنافة') >= 0, J(m.slice(1)));
    check('prompt mode: the final answer', r2.ok && r2.text.indexOf('42') >= 0 && !(r2.calls && r2.calls.length), J(r2));
  }

  console.log('\nA free limit hit');
  {
    const dir = profile(), seen = [];
    const ai = aiWith(dir, fetcher((url) => url.indexOf('groq') >= 0 ? json(429, { error: { message: 'Rate limit reached for ' + KEY_GROQ } }, { 'retry-after': '37' }) : textReply('تمام من جيميناي'), seen));
    ai.setConfig({ provider: 'gemini', key: KEY_GEM });
    ai.setConfig({ provider: 'groq', key: KEY_GROQ });
    ai.setOrder(['groq', 'gemini']);   // 1.7.131: the owner's order decides the main service (Groq first here)
    const r = await ai.step({ messages: [{ role: 'user', content: 'إزيك' }], tools: TOOLS, context: CTX, lang: 'ar' });
    check('the other connected service answers, and says so', r.ok && r.provider === 'gemini' && r.fellBack === 'groq' && seen.filter(x => /chat\/completions/.test(x.url))[1].url.indexOf('generativelanguage') >= 0, J(r));
    check('the fallback can be switched off in Settings (kept in ai-config.json)', ai.setConfig({ provider: 'groq', fallback: false }).ok && ai.state().fallback === false);
    const n1 = seen.length;
    const r2 = await ai.step({ messages: [{ role: 'user', content: 'إزيك' }], tools: TOOLS, context: CTX, lang: 'ar' });
    check('off: no other service is used, a clear message with the wait in words (Groq rests out its 37 s)', !r2.ok && r2.code === 'rate' && /أقل من دقيقة/.test(r2.error) && r2.error.indexOf('37') < 0 && !seen.slice(n1).some(x => x.url.indexOf('generativelanguage') >= 0), J(r2));
    check('the limit message never shows the key', r2.error.indexOf(KEY_GROQ) < 0);
  }
  {
    const dir = profile(), seen = [];
    const ai = aiWith(dir, fetcher(() => json(429, { error: { message: 'Rate limit' } }), seen));
    ai.setConfig({ provider: 'groq', key: KEY_GROQ });
    const r = await ai.step({ messages: [{ role: 'user', content: 'إزيك' }], tools: TOOLS, context: CTX, lang: 'ar' });
    check('only one service connected: the free-limit message, no other service tried', !r.ok && r.code === 'rate' && seen.filter(x => /chat\/completions/.test(x.url)).length === 1 && /المجاني|مجانية/.test(r.error), J(r));
  }

  console.log('\nA passing failure is tried once more');
  {
    const dir = profile(), seen = [];
    const ai = aiWith(dir, fetcher((url, body, n) => n === 1 ? json(408, { error: { message: 'Request timeout' } }) : json(200, { model: 'm', usage: { prompt_tokens: 812, completion_tokens: 40 }, choices: [{ message: { content: 'تمام' }, finish_reason: 'stop' }] }), seen));
    ai.setConfig({ provider: 'groq', key: KEY_GROQ });
    const r = await ai.step({ messages: [{ role: 'user', content: 'إزيك' }], tools: TOOLS, context: CTX, lang: 'ar' });
    check('a 408 from the service is asked once more, and answers', r.ok && seen.length === 2, J(r));
    check('the tokens the service counted come back', r.tokens && r.tokens.prompt === 812 && r.tokens.answer === 40, J(r.tokens));
    const seen2 = [];
    const ai2 = aiWith(profile(), fetcher(() => json(408, { error: { message: 'Request timeout' } }), seen2));
    ai2.setConfig({ provider: 'groq', key: KEY_GROQ });
    const r2 = await ai2.step({ messages: [{ role: 'user', content: 'إزيك' }], tools: TOOLS, context: CTX, lang: 'ar' });
    check('408 twice: the timeout message, tried twice only', !r2.ok && r2.code === 'timeout' && seen2.length === 2, J({ r2, n: seen2.length }));
    check('rules: plain text, no markdown, no long dash', /بلا \*\*/.test(seen[0].body.messages[0].content) && /شَرطة طويلة/.test(seen[0].body.messages[0].content));
  }

  console.log('\nStreaming with tools');
  {
    const dir = profile(), seen = [], got = [];
    const enc = new TextEncoder();
    const sse = (chunks) => ({ ok: true, status: 200, headers: { get: () => null }, body: { getReader() { let i = 0; return { read: async () => i < chunks.length ? { done: false, value: enc.encode(chunks[i++]) } : { done: true } }; } } });
    let n = 0;
    const ai = aiWith(dir, fetcher(() => {
      n++;
      if (n === 1) return sse(['data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c9","function":{"name":"sales","arguments":"{\\"per"}}]}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"iod\\":\\"last7\\"}"}}]},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n']);
      return sse(['data: {"choices":[{"delta":{"content":"الكنافة "}}]}\n\n', 'data: {"choices":[{"delta":{"content":"أولاً"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']);
    }, seen));
    ai.setConfig({ provider: 'groq', key: KEY_GROQ });
    const r = await ai.step({ messages: [{ role: 'user', content: 'أكتر صنف؟' }], tools: TOOLS, context: CTX, lang: 'ar' }, { onDelta: (t) => got.push(t) });
    check('streamed tool-call pieces are put together', r.ok && r.calls && r.calls[0].id === 'c9' && r.calls[0].args.period === 'last7' && seen[0].body.stream === true, J(r));
    const r2 = await ai.step({ messages: [{ role: 'user', content: 'أكتر صنف؟' }], tools: TOOLS, context: CTX, lang: 'ar' }, { onDelta: (t) => got.push(t) });
    check('the final answer streams piece by piece', r2.ok && r2.text === 'الكنافة أولاً' && got.join('') === 'الكنافة أولاً', J({ r2, got }));
  }

  console.log('\nAnthropic speaks the same conversation');
  {
    const dir = profile(), seen = [];
    class Fake {
      constructor(o) { this.o = o; const self = this; this.messages = { create: async (b) => { seen.push(b); return seen.length === 1
        ? { model: 'claude', stop_reason: 'tool_use', content: [{ type: 'text', text: 'لحظة' }, { type: 'tool_use', id: 'tu1', name: 'sales', input: { period: 'last7' } }] }
        : { model: 'claude', stop_reason: 'end_turn', content: [{ type: 'text', text: 'الكنافة 42' }] }; } }; }
    }
    const ai = aiWith(dir, null, { Anthropic: Fake });
    ai.setConfig({ provider: 'anthropic', key: KEY_ANT });
    const r = await ai.step({ messages: [{ role: 'user', content: 'أكتر صنف؟' }], tools: TOOLS, context: CTX, lang: 'ar' });
    check('Anthropic: tools as input_schema, tool_use read back', r.ok && seen[0].tools[0].input_schema && seen[0].tools[0].name === 'sales' && r.calls[0].id === 'tu1' && r.calls[0].args.period === 'last7', J({ r, t: seen[0].tools }));
    await ai.step({ messages: [{ role: 'user', content: 'أكتر صنف؟' }, { role: 'assistant', content: 'لحظة', calls: [{ id: 'tu1', name: 'sales', args: { period: 'last7' } }] }, { role: 'tool', id: 'tu1', name: 'sales', content: '{"top":"كنافة"}' }], tools: TOOLS, context: CTX, lang: 'ar' });
    const m = seen[1].messages;
    check('Anthropic: calls as tool_use blocks, results as tool_result in a user turn', m[1].role === 'assistant' && m[1].content.some(b => b.type === 'tool_use' && b.id === 'tu1') && m[2].role === 'user' && m[2].content[0].type === 'tool_result' && m[2].content[0].tool_use_id === 'tu1', J(m));
  }

  console.log('\nOff and bad input');
  {
    const dir = profile();
    const ai = aiWith(dir, fetcher(() => textReply('x'), []));
    const r = await ai.step({ messages: [{ role: 'user', content: 'x' }], tools: TOOLS, context: CTX });
    check('no service connected: off', !r.ok && r.error === 'off', J(r));
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
