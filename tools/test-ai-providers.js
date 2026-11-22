'use strict';
/*
 * Rasheed's services (ai.js, 1.7.108) — pure Node, stand-in services, no network and none of the shop's data:
 *   - اختبر الاتصال: a tiny request that carries nothing of the shop (no context, no sales, no names)
 *   - clear errors, Arabic with English in the dictionary, for: no network, timeout, bad key, rate limit, model not found
 *   - the key never appears in an error, whatever the service sends back
 *   - the model the owner chose is the one used (the Anthropic default no longer overrides it)
 *   - one adapter per kind of service (Anthropic / OpenAI-compatible), streaming only where the service supports it
 *
 *   node tools/test-ai-providers.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeAi, PROVIDERS, AI_ERRORS } = require('../ai');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 400) : '')); }
}
const J = JSON.stringify;
const KEY_GROQ = 'gsk_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4';
const KEY_ANT = 'sk-ant-' + 'api03-ZZZZyyyyXXXXwwwwVVVVuuuu';

// DPAPI stand-in: reversible, but never the plain key on disk
const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('E:' + Buffer.from(s).toString('base64')),
  decryptString: (b) => Buffer.from(String(b).slice(2), 'base64').toString() };

function profile() { return fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-aip-')); }

/* An OpenAI-compatible stand-in: records every request; answers per scenario. */
function compatFetch(scenario, seen) {
  return async (url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : null;
    seen.push({ url, headers: init && init.headers, body });
    const s = typeof scenario === 'function' ? scenario(body) : scenario;
    if (s === 'network') throw new TypeError('fetch failed');
    if (s === 'timeout') return new Promise((_res, rej) => { init.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }); });
    const json = (status, obj) => ({ ok: status >= 200 && status < 300, status, json: async () => obj, body: null });
    if (s === 'auth') return json(401, { error: { message: 'Invalid API Key: ' + KEY_GROQ } });
    if (s === 'rate') return json(429, { error: { message: 'Rate limit reached for key ' + KEY_GROQ } });
    if (s === 'model') return json(404, { error: { message: 'The model `nope-1` does not exist', code: 'model_not_found' } });
    if (s === 'model400') return json(400, { error: { message: 'model_not_found: nope-1', code: 'model_not_found' } });
    if (s === 'server') return json(503, { error: { message: 'overloaded' } });
    // a reasoning model given 8 tokens: it answered, but spent them thinking (Groq's gpt-oss, 2026-10)
    if (s === 'thinking') return json(200, { model: body && body.model, choices: [{ message: { content: '', reasoning: 'The user says ping' }, finish_reason: 'length' }] });
    if (s === 'stream') {
      const chunks = ['data: {"choices":[{"delta":{"content":"أهلاً "}}]}\n\n', 'data: {"choices":[{"delta":{"content":"يا "}}]}\n', '\ndata: {"choices":[{"delta":{"content":"محمد"},"finish_reason":"stop"}]}\n\n', 'data: [DONE]\n\n'];
      let i = 0;
      return { ok: true, status: 200, json: async () => { throw new Error('streamed'); },
        body: { getReader: () => ({ read: async () => i < chunks.length ? { done: false, value: new TextEncoder().encode(chunks[i++]) } : { done: true } }) } };
    }
    return json(200, { model: body && body.model, choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] });
  };
}

/* An Anthropic SDK stand-in with the error classes ai.js checks. */
function fakeAnthropic(scenario, seen) {
  class APIError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  class AuthenticationError extends APIError {}
  class PermissionDeniedError extends APIError {}
  class NotFoundError extends APIError {}
  class RateLimitError extends APIError {}
  class APIConnectionError extends Error {}
  class APIConnectionTimeoutError extends APIConnectionError {}
  function fail() {
    const s = scenario;
    if (s === 'network') throw new APIConnectionError('Connection error.');
    if (s === 'timeout') throw new APIConnectionTimeoutError('Request timed out.');
    if (s === 'auth') throw new AuthenticationError(401, 'invalid x-api-key ' + KEY_ANT);
    if (s === 'rate') throw new RateLimitError(429, 'rate_limit_error');
    if (s === 'model') throw new NotFoundError(404, 'model: claude-nope');
    if (s === 'server') throw new APIError(529, 'overloaded_error');
  }
  const reply = (o) => ({ model: o.model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'OK' }] });
  class Anthropic {
    constructor(o) { this.o = o; const self = this;
      this.messages = {
        create: async (o) => { seen.push({ kind: 'create', o, client: self.o }); fail(); return reply(o); },
        stream: (o) => { seen.push({ kind: 'stream', o, client: self.o }); const h = {};
          const api = { on: (ev, fn) => { h[ev] = fn; return api; },
            finalMessage: async () => { fail(); ['أهلاً ', 'يا ', 'محمد'].forEach(t => h.text && h.text(t)); return { model: o.model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'أهلاً يا محمد' }] }; } };
          return api; }
      };
      this.beta = { messages: { create: async (o) => { seen.push({ kind: 'beta', o, client: self.o }); fail(); return reply(o); } } };
    }
  }
  Object.assign(Anthropic, { APIError, AuthenticationError, PermissionDeniedError, NotFoundError, RateLimitError, APIConnectionError, APIConnectionTimeoutError });
  return Anthropic;
}

function aiWith({ provider, key, model, scenario = 'ok', ctorModel, timeoutMs }) {
  const dir = profile(), seen = [];
  const ai = makeAi({ file: path.join(dir, 'ai-key.bin'), safeStorage, Anthropic: fakeAnthropic(scenario, seen), fetchImpl: compatFetch(scenario, seen),
    model: ctorModel, timeoutMs: timeoutMs || 300 });
  if (provider) {
    const r = ai.setConfig({ provider, model, key, baseURL: provider === 'custom' ? 'https://llm.example.com/v1' : undefined });
    if (!r.ok) throw new Error('setConfig: ' + J(r));
  }
  return { ai, seen };
}

(async () => {
  console.log('--- the connection test carries none of the shop\'s data ---');
  {
    const { ai, seen } = aiWith({ provider: 'groq', key: KEY_GROQ });
    const r = await ai.test({ provider: 'groq' });
    const req = seen[0] || {};
    const sent = J(req.body || {});
    check('اختبر الاتصال succeeds against a working service, and says which model answered', r.ok === true && r.model === PROVIDERS.groq.model && typeof r.ms === 'number', J(r));
    check('…with one tiny request: two short messages, a handful of tokens', seen.length === 1 && req.body.messages.length === 2 && req.body.max_tokens <= 16 && sent.length < 400, sent);
    check('…and nothing of the shop in it (no context, no Arabic text, no JSON of the app)', !/[؀-ۿ]/.test(sent) && !/context|sales|branch|S\.days/i.test(sent), sent);
    check('…sent with the key as a bearer token, to the service\'s own address', req.url === PROVIDERS.groq.baseURL + '/chat/completions' && /^Bearer gsk_/.test(req.headers.Authorization), J(req.headers));
  }
  {
    // the form's values before they are saved: another model, a key typed but not stored
    const { ai, seen } = aiWith({});
    const r = await ai.test({ provider: 'groq', model: 'llama-3.1-8b-instant', key: KEY_GROQ });
    check('the test can run on the form\'s unsaved choice (model and typed key) without storing anything',
      r.ok && seen[0].body.model === 'llama-3.1-8b-instant' && !fs.readdirSync(path.dirname(ai._cfgFile)).some(f => /ai-key|ai-config/.test(f)), J({ r, files: fs.readdirSync(path.dirname(ai._cfgFile)) }));
  }
  {
    const { ai, seen } = aiWith({ provider: 'anthropic', key: KEY_ANT });
    const r = await ai.test({ provider: 'anthropic' });
    const o = (seen[0] || {}).o || {};
    check('Anthropic: the same tiny request (no context), through the Anthropic adapter', r.ok && seen.length === 1 && o.max_tokens <= 16 && !/[؀-ۿ]/.test(J(o)) && o.messages.length === 1, J(seen));
  }

  console.log('--- clear errors, and never the key ---');
  const cases = [['network', 'network'], ['timeout', 'timeout'], ['auth', 'auth'], ['rate', 'rate'], ['model', 'model'], ['model400', 'model'], ['server', 'server']];
  for (const [sc, code] of cases) {
    const { ai } = aiWith({ provider: 'groq', key: KEY_GROQ, scenario: sc });
    const r = await ai.test({ provider: 'groq' });
    const c = await ai.chat({ messages: [{ role: 'user', content: 'مرحبا' }], context: '{}', lang: 'ar' });
    check(`OpenAI-compatible ${sc} → ${code}, in plain Arabic, without the key`,
      !r.ok && r.code === code && /[؀-ۿ]/.test(r.error) && r.error.indexOf(KEY_GROQ) < 0 && !/gsk_/.test(r.error) && c.code === code && c.error.indexOf(KEY_GROQ) < 0, J({ r, c }));
  }
  for (const [sc, code] of [['network', 'network'], ['timeout', 'timeout'], ['auth', 'auth'], ['rate', 'rate'], ['model', 'model'], ['server', 'server']]) {
    const { ai } = aiWith({ provider: 'anthropic', key: KEY_ANT, scenario: sc });
    const r = await ai.test({ provider: 'anthropic' });
    const a = await ai.ask({ question: 'لماذا؟', context: '{}' });
    check(`Anthropic ${sc} → ${code}, without the key`, !r.ok && r.code === code && r.error.indexOf(KEY_ANT) < 0 && !/sk-ant-/.test(r.error) && a.code === code && !/sk-ant-/.test(a.error), J({ r, a }));
  }
  {
    const { ai } = aiWith({ provider: 'groq', key: KEY_GROQ, scenario: 'model' });
    const r = await ai.test({ provider: 'groq', model: 'nope-1' });
    check('a missing model is named in the message', /nope-1/.test(r.error), r.error);
  }
  {
    const { redact } = require('../ai');
    const s = redact('Bearer ' + KEY_GROQ + ' / ' + KEY_ANT + ' / sk-or-v1-abcdefghijklmnopqrstuvwxyz0123 / x-api-key: ' + KEY_ANT, KEY_GROQ);
    check('redact() hides the stored key and anything shaped like a key or a bearer token', !/gsk_|sk-ant-|sk-or-|A1b2C3/.test(s) && /•••/.test(s), s);
  }
  {
    const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n-en.json'), 'utf8'));
    const missing = Object.keys(AI_ERRORS).filter(k => { const t = AI_ERRORS[k]; return !en[t] || !/[A-Za-z]/.test(en[t]); });
    check('every error has its English in the dictionary (the page shows it in English)', missing.length === 0, J(missing));
  }

  console.log('--- the owner\'s model is the model used ---');
  {
    const { ai, seen } = aiWith({ provider: 'anthropic', key: KEY_ANT, model: 'claude-sonnet-5-5', ctorModel: 'claude-opus-5-5' });
    await ai.chat({ messages: [{ role: 'user', content: 'hi' }], context: '{}', lang: 'en' });
    check('a chosen Anthropic model is not overridden by the app\'s default', ai.state().model === 'claude-sonnet-5-5' && seen.every(x => x.o.model === 'claude-sonnet-5-5'), J({ state: ai.state().model, sent: seen.map(x => x.o.model) }));
  }
  {
    const { ai } = aiWith({ ctorModel: 'claude-haiku-5-5' });
    check('…and the default only fills in when nothing was chosen', ai.state().model === 'claude-haiku-5-5', ai.state().model);
  }

  console.log('--- adapters and streaming ---');
  {
    check('each service names its adapter and whether it streams', PROVIDERS.anthropic.adapter === 'anthropic' && ['groq', 'openrouter', 'ollama', 'custom'].every(p => PROVIDERS[p].adapter === 'compat') &&
      PROVIDERS.anthropic.stream === true && PROVIDERS.groq.stream === true && PROVIDERS.custom.stream === false, J(PROVIDERS));
    const { ai, seen } = aiWith({ provider: 'groq', key: KEY_GROQ, scenario: 'stream' });
    const parts = [];
    const r = await ai.chat({ messages: [{ role: 'user', content: 'مرحبا' }], context: '{}', lang: 'ar' }, { onDelta: (t) => parts.push(t) });
    check('Groq streams Rasheed\'s answer piece by piece, and the whole answer is returned at the end', r.ok && r.text === 'أهلاً يا محمد' && parts.join('') === 'أهلاً يا محمد' && parts.length === 3 && seen[0].body.stream === true, J({ r, parts, body: seen[0].body }));
  }
  {
    const { ai, seen } = aiWith({ provider: 'custom', key: 'abcdefgh123', model: 'some-model' });
    const parts = [];
    const r = await ai.chat({ messages: [{ role: 'user', content: 'hi' }], context: '{}', lang: 'en' }, { onDelta: (t) => parts.push(t) });
    check('a custom service (streaming unknown) is asked without streaming', r.ok && r.text === 'OK' && !seen[0].body.stream && parts.length === 0, J({ r, body: seen[0].body }));
  }
  {
    const { ai, seen } = aiWith({ provider: 'anthropic', key: KEY_ANT });
    const parts = [];
    const r = await ai.chat({ messages: [{ role: 'user', content: 'hi' }], context: '{}', lang: 'en' }, { onDelta: (t) => parts.push(t) });
    check('Anthropic streams through its adapter', r.ok && r.text === 'أهلاً يا محمد' && parts.join('') === 'أهلاً يا محمد' && seen[0].kind === 'stream', J({ r, parts, kinds: seen.map(x => x.kind) }));
  }
  {
    const { ai, seen } = aiWith({ provider: 'groq', key: KEY_GROQ });
    const r = await ai.chat({ messages: [{ role: 'user', content: 'hi' }], context: '{}', lang: 'en' });
    check('without a listener nothing is streamed (the plain answer, as before)', r.ok && r.text === 'OK' && !seen[0].body.stream, J(seen[0].body));
  }

  console.log('\n--- a reasoning model and the retired Groq model (1.7.109) ---');
  {
    const { ai } = aiWith({ provider: 'groq', key: KEY_GROQ, scenario: 'thinking' });
    const t = await ai.test({ provider: 'groq' });
    check('اختبر الاتصال: a model that answers with thinking only (200, no text) is connected, not no answer', t.ok === true, J(t));
    const r = await ai.chat({ messages: [{ role: 'user', content: 'hi' }], context: '{}', lang: 'en' });
    check('…while Rasheed still reports an empty reply as empty', r.ok === false && r.code === 'empty', J(r));
  }
  check('Groq\'s default is a model Groq still serves (llama-3.3-70b-versatile was retired: model_not_found on the owner\'s key)', PROVIDERS.groq.model === 'openai/gpt-oss-120b', PROVIDERS.groq.model);

  console.log('\n--- a new service is one PROVIDERS entry: Rasheed\'s logic is not touched (1.7.109) ---');
  {
    // an OpenAI-compatible service nobody wired before
    PROVIDERS.together = { label: 'Together', adapter: 'compat', stream: true, baseURL: 'https://api.together.example/v1', model: 'meta/llama-x', key: /^tg_[A-Za-z0-9]{20,}$/, keyHint: 'tg_…', needsKey: true };
    const KEY_TG = 'tg_' + 'Q1w2E3r4T5y6U7i8O9p0A1s2';
    const { ai, seen } = aiWith({ provider: 'together', key: KEY_TG });
    const t = await ai.test({ provider: 'together' });
    const r = await ai.chat({ messages: [{ role: 'user', content: 'hi' }], context: '{}', lang: 'en' });
    check('a new OpenAI-compatible entry: اختبر الاتصال and Rasheed work through the compat adapter', t.ok && r.ok && seen.every(x => x.url === 'https://api.together.example/v1/chat/completions'), J({ t, r, urls: seen.map(x => x.url) }));
    check('…the settings list offers it, with its adapter', ai.state().providers.some(p => p.id === 'together' && p.adapter === 'compat'), J(ai.state().providers.map(p => p.id)));
    delete PROVIDERS.together;
  }
  {
    // a second service that speaks Anthropic's protocol: no Base URL to type, and Anthropic's limits, by its adapter
    PROVIDERS.claude2 = { label: 'Claude (second account)', adapter: 'anthropic', stream: true, model: 'claude-x', key: /^sk-ant-[A-Za-z0-9_\-]{20,}$/, keyHint: 'sk-ant-…', needsKey: true };
    const { ai, seen } = aiWith({ provider: 'claude2', key: KEY_ANT });
    const big = J({ pad: 'x'.repeat(100000) });
    const r = await ai.chat({ messages: [{ role: 'user', content: 'hi' }], context: big, lang: 'en' });
    const sys = seen[0] && seen[0].o ? String(seen[0].o.system || '') : '';
    check('a new Anthropic-protocol entry is saved with no Base URL and answers through the Anthropic adapter', r.ok && seen.length === 1 && seen[0].kind, J({ r, seen: seen.map(x => x.kind) }));
    check('…with the Anthropic adapter\'s context limit (the whole 100 KB context, not the free services\' 60 KB)', sys.length > 100000, sys.length);
    check('…and no Base URL field for it in Settings', ai.state().providers.some(p => p.id === 'claude2' && p.adapter === 'anthropic'), J(ai.state().providers));
    delete PROVIDERS.claude2;
  }
  {
    // the local-service message follows the entry's own local mark, not the name ollama
    check('Ollama is marked local in its entry', PROVIDERS.ollama.local === true, J(PROVIDERS.ollama));
    check('no provider name is tested inside ask()/chat(): limits come from the entry or its adapter',
      (() => { const src = fs.readFileSync(path.join(__dirname, '..', 'ai.js'), 'utf8'); const body = src.slice(src.indexOf('/* ---------- errors'), src.indexOf('return { state, setKey'));
        return body.length > 1000 && !/provider\s*===\s*'(anthropic|groq|ollama|openrouter|custom)'/.test(body); })());
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR: ' + (e && e.stack || e)); process.exit(1); });
