'use strict';
/*
 * Rasheed's services in a chain (1.7.131) — pure Node, stand-in services, no network, none of the shop's data:
 *   - GitHub Models (free with a GitHub token) and OpenAI (paid, needs credit) beside Groq, Gemini, OpenRouter, Ollama, any
 *   - every connected service at once, in an order the owner sets (default: Gemini, then Groq, then the others)
 *   - one hits its limit or fails: the next answers; a service at its limit is not asked again until its wait is over
 *   - all at their limit: one clear line with the wait in human time (never "586")
 *   - OpenAI with no credit says so, and the next service answers
 *   - the model list (/models) after a key is saved; a model that exists for that key is picked; "model not found"
 *     mends itself once by picking from the list
 *   - Groq's free tokens a minute: a request that would not fit is sent to the next service instead of failing
 *   - the old single choice (OpenAI saved as "custom") is carried over to the OpenAI entry
 *
 *   node tools/test-ai-chain.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const AI = require('../ai');
const { makeAi, PROVIDERS } = AI;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 500) : '')); }
}
const J = JSON.stringify;
const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('E:' + Buffer.from(s).toString('base64')),
  decryptString: (b) => Buffer.from(String(b).slice(2), 'base64').toString() };
const profile = () => fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-aichain-'));
const hostOf = (u) => { try { return new URL(u).host; } catch (e) { return ''; } };
const WHO = { 'generativelanguage.googleapis.com': 'gemini', 'api.groq.com': 'groq', 'openrouter.ai': 'openrouter', 'models.github.ai': 'github', 'api.openai.com': 'openai' };

/** Each service answers by a rule: (kind 'chat'|'models', body, url) → {status, json, headers}. Every request is recorded. */
function net(rules, seen) {
  return async (url, init) => {
    const who = WHO[hostOf(url)] || 'other', body = init && init.body ? JSON.parse(init.body) : null;
    const kind = /\/models(\?|$)|catalog\/models/.test(url) ? 'models' : 'chat';
    seen.push({ who, kind, url, body });
    const r = await (rules[who] || (() => ({ status: 200, json: { model: body && body.model, choices: [{ message: { content: who + ' answered' }, finish_reason: 'stop' }] } })))(kind, body, url);
    const h = r.headers || {};
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json, body: null, headers: { get: (k) => h[String(k).toLowerCase()] != null ? String(h[String(k).toLowerCase()]) : null } };
  };
}
const OK = (who) => (kind, body) => ({ status: 200, json: { model: body && body.model, usage: { prompt_tokens: 100, completion_tokens: 10 }, choices: [{ message: { content: who + ' answered' }, finish_reason: 'stop' }] } });
const LIMIT = (secs) => () => ({ status: 429, headers: secs != null ? { 'retry-after': secs } : {}, json: { error: { message: 'Rate limit reached. Please try again in ' + secs + 's.' } } });
const conv = (q) => ({ messages: [{ role: 'user', content: q || 'ازيك' }], tools: [], context: {}, lang: 'ar' });

(async () => {
  console.log('the services');
  check('GitHub Models is a service (free with a GitHub token, OpenAI-compatible)', PROVIDERS.github && PROVIDERS.github.adapter === 'compat' && /models\.github\.ai/.test(PROVIDERS.github.baseURL) && PROVIDERS.github.free === true, J(PROVIDERS.github));
  check('OpenAI is a service of its own, marked paid (needs credit)', PROVIDERS.openai && /api\.openai\.com/.test(PROVIDERS.openai.baseURL) && PROVIDERS.openai.paid === true, J(PROVIDERS.openai));
  check('Gemini\'s default is a model new keys can use (gemini-2.5-flash is closed to new users)', PROVIDERS.gemini.model !== 'gemini-2.5-flash', PROVIDERS.gemini.model);
  check('the default order: Gemini first, Groq second', Array.isArray(AI.DEFAULT_ORDER) && AI.DEFAULT_ORDER[0] === 'gemini' && AI.DEFAULT_ORDER[1] === 'groq', J(AI.DEFAULT_ORDER));
  check('a wait is said in human time', typeof AI.humanWait === 'function' && AI.humanWait(586) === 'نحو 10 دقائق' && AI.humanWait(20) === 'أقل من دقيقة' && AI.humanWait(75) === 'دقيقة تقريباً' && AI.humanWait(7200) === 'ساعتين تقريباً', typeof AI.humanWait === 'function' ? [586, 20, 75, 7200].map(AI.humanWait).join(' | ') : 'none');

  console.log('\nevery service connected at once, in order');
  let seen = [], rules = { gemini: OK('gemini'), groq: OK('groq') };
  const dir = profile();
  let ai = makeAi({ file: path.join(dir, 'ai-key.bin'), safeStorage, fetchImpl: net(rules, seen) });
  check('Groq saved', ai.setConfig({ provider: 'groq', key: 'gsk_test_groq_key_123456' }).ok);
  check('Gemini saved', ai.setConfig({ provider: 'gemini', key: 'AQ.test_gemini_key_123456' }).ok);
  let st = ai.state();
  check('both stay connected (saving one does not drop the other)', (st.chain || []).indexOf('gemini') >= 0 && (st.chain || []).indexOf('groq') >= 0, J(st.chain));
  check('Gemini is the main service and Groq its backup by default', st.provider === 'gemini' && st.chain[0] === 'gemini' && st.chain[1] === 'groq', J({ p: st.provider, c: st.chain }));
  check('the state lists every service with its order, its model and whether it is connected', Array.isArray(st.services) && st.services.length >= 8 && st.services.every(s => typeof s.connected === 'boolean' && s.model !== undefined), J(st.services && st.services.slice(0, 2)));
  let r = await ai.step(conv());
  check('the main service answers', r.ok && r.provider === 'gemini' && !r.fellBack, J(r));

  console.log('\nthe main one at its limit: the next one answers, and the limited one rests');
  rules.gemini = LIMIT(586); seen.length = 0;
  r = await ai.step(conv());
  check('Gemini at its limit, Groq answers', r.ok && r.provider === 'groq' && r.fellBack === 'gemini', J(r));
  seen.length = 0;
  r = await ai.step(conv());
  check('…and Gemini is not asked again while its wait lasts', r.ok && r.provider === 'groq' && !seen.some(x => x.who === 'gemini'), J(seen.map(x => x.who)));

  console.log('\nall at their limit: one clear line, the wait in human time');
  rules.groq = LIMIT(30); seen.length = 0;
  r = await ai.step(conv());
  check('it fails as a limit, with the shortest wait', !r.ok && r.code === 'rate' && r.wait > 0 && r.wait <= 30, J(r));
  check('…said in human time, no raw seconds', !r.ok && /أقل من دقيقة|دقيقة/.test(r.error || '') && !/586|\b30\b/.test(r.error || ''), r.error);

  console.log('\nOpenAI with no credit');
  seen = []; rules = { openai: () => ({ status: 429, json: { error: { message: 'You have no credits remaining. Add credits to continue using the API.', type: 'insufficient_quota', code: 'insufficient_quota' } } }), groq: OK('groq') };
  const d2 = profile();
  ai = makeAi({ file: path.join(d2, 'ai-key.bin'), safeStorage, fetchImpl: net(rules, seen) });
  ai.setConfig({ provider: 'openai', key: 'sk-test-openai-key-1234567890' }); ai.setConfig({ provider: 'groq', key: 'gsk_test_groq_key_123456' });
  check('the order can be set by the owner (OpenAI first here)', ai.setOrder && ai.setOrder(['openai', 'groq', 'nope']).ok && ai.state().chain[0] === 'openai' && ai.state().order.indexOf('nope') < 0, J(ai.state().order));
  r = await ai.step(conv());
  check('OpenAI with no credit: Groq answers', r.ok && r.provider === 'groq' && r.fellBack === 'openai', J(r));
  const t1 = await ai.test({ provider: 'openai' });
  check('Test connection says OpenAI needs credit, in Arabic', !t1.ok && t1.code === 'credit' && /رصيد/.test(t1.error || ''), J(t1));
  check('turning the fallback off keeps him on the main service only', ai.setConfig({ provider: 'groq', fallback: false }).ok && (await ai.step(conv())).ok === false, '');
  ai.setConfig({ provider: 'groq', fallback: true });

  console.log('\nthe model list after a key, and a model that exists');
  const GEM_LIST = { models: [{ name: 'models/gemini-2.5-flash' }, { name: 'models/text-embedding-004' }, { name: 'models/gemini-flash-latest' }, { name: 'models/gemini-3.8-flash' }, { name: 'models/imagen-4' }, { name: 'models/gemini-3.8-live' }] };
  seen = []; rules = {
    gemini: (kind, body) => kind === 'models' ? { status: 200, json: { object: 'list', data: GEM_LIST.models.map(m => ({ id: m.name })) } }
      : body.model === 'gemini-2.5-flash' ? { status: 404, json: [{ error: { code: 404, message: 'This model models/gemini-2.5-flash is no longer available to new users.' } }] }
      : OK('gemini')(kind, body),
    openrouter: (kind) => kind === 'models' ? { status: 200, json: { data: [{ id: 'openai/gpt-6-sol' }, { id: 'meta-llama/llama-3.3-70b-instruct:free' }, { id: 'deepseek/deepseek-v4.1-flash:free' }] } } : OK('openrouter')(kind),
    groq: (kind) => kind === 'models' ? { status: 200, json: { data: [{ id: 'whisper-large-v3' }, { id: 'openai/gpt-oss-120b' }, { id: 'allam-2-7b' }] } } : OK('groq')(kind),
    github: (kind) => kind === 'models' ? { status: 200, json: [{ id: 'openai/gpt-4.1-mini' }, { id: 'openai/gpt-4o-mini' }, { id: 'cohere/embed-v3' }] } : OK('github')(kind)
  };
  const d3 = profile();
  ai = makeAi({ file: path.join(d3, 'ai-key.bin'), safeStorage, fetchImpl: net(rules, seen) });
  ai.setConfig({ provider: 'gemini', key: 'AQ.test_gemini_key_123456', model: 'gemini-2.5-flash' });
  const ml = ai.models ? await ai.models({ provider: 'gemini', fix: true }) : null;
  check('Gemini\'s list: chat models only, without the models/ prefix', ml && ml.ok && ml.models.indexOf('gemini-flash-latest') >= 0 && ml.models.indexOf('gemini-3.8-flash') >= 0 && !ml.models.some(m => /embedding|imagen|live|^models\//.test(m)), J(ml));
  check('…a model that exists for his key is picked and saved in place of a missing one', ml && ml.pick && ml.pick !== 'gemini-2.5-flash' && ai.state().services.filter(s => s.id === 'gemini')[0].model === ml.pick, J({ ml, s: ai.state().services.filter(s => s.id === 'gemini')[0] }));
  const or = ai.models ? await ai.models({ provider: 'openrouter', key: 'sk-or-test-1234567890' }) : null;
  check('OpenRouter\'s pick is a free model', or && or.ok && /:free$/.test(or.pick), J(or));
  const gq = ai.models ? await ai.models({ provider: 'groq', key: 'gsk_test_groq_key_123456' }) : null;
  check('Groq\'s pick is gpt-oss-120b, and whisper is not offered', gq && gq.pick === 'openai/gpt-oss-120b' && gq.models.indexOf('whisper-large-v3') < 0, J(gq));
  const gh = ai.models ? await ai.models({ provider: 'github', key: 'github_pat_test_1234567890' }) : null;
  check('GitHub Models: the list comes from its catalog and a chat model is picked', gh && gh.ok && /gpt-4\.1-mini|gpt-4o-mini/.test(gh.pick) && seen.some(x => x.who === 'github' && x.kind === 'models'), J(gh));

  console.log('\n"model not found" mends itself once');
  const d4 = profile();
  seen = [];
  ai = makeAi({ file: path.join(d4, 'ai-key.bin'), safeStorage, fetchImpl: net(rules, seen) });
  ai.setConfig({ provider: 'gemini', key: 'AQ.test_gemini_key_123456', model: 'gemini-2.5-flash' });
  r = await ai.step(conv());
  check('the step answers on a model that exists, picked from the list', r.ok && r.provider === 'gemini' && r.model !== 'gemini-2.5-flash', J(r));
  check('…and that model is kept for next time', ai.state().services.filter(s => s.id === 'gemini')[0].model !== 'gemini-2.5-flash', J(ai.state().services.filter(s => s.id === 'gemini')[0]));

  console.log('\nGroq\'s free tokens a minute');
  const d5 = profile();
  seen = []; rules = { groq: (kind, body) => ({ status: 200, headers: { 'x-ratelimit-limit-tokens': 8000, 'x-ratelimit-remaining-tokens': 400, 'x-ratelimit-reset-tokens': '40s' }, json: { model: body && body.model, choices: [{ message: { content: 'groq answered' }, finish_reason: 'stop' }] } }), gemini: OK('gemini') };
  ai = makeAi({ file: path.join(d5, 'ai-key.bin'), safeStorage, fetchImpl: net(rules, seen) });
  ai.setConfig({ provider: 'groq', key: 'gsk_test_groq_key_123456' }); ai.setConfig({ provider: 'gemini', key: 'AQ.test_gemini_key_123456' });
  ai.setOrder && ai.setOrder(['groq', 'gemini']);
  r = await ai.step(conv());
  check('Groq answers first, and says it has 400 tokens left this minute', r.ok && r.provider === 'groq', J(r));
  seen.length = 0;
  r = await ai.step(conv('x'.repeat(6000)));
  check('a request that would not fit in Groq\'s minute goes to Gemini, Groq is not sent it', r.ok && r.provider === 'gemini' && !seen.some(x => x.who === 'groq' && x.kind === 'chat'), J({ r, seen: seen.map(x => x.who) }));

  console.log('\nthe old single choice carried over');
  const d6 = profile();
  fs.writeFileSync(path.join(d6, 'ai-config.json'), J({ provider: 'custom', baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini', fallback: true }));
  fs.writeFileSync(path.join(d6, 'ai-key-custom.bin'), safeStorage.encryptString('sk-test-openai-key-1234567890'));
  fs.writeFileSync(path.join(d6, 'ai-key-groq.bin'), safeStorage.encryptString('gsk_test_groq_key_123456'));
  fs.writeFileSync(path.join(d6, 'ai-key-gemini.bin'), safeStorage.encryptString('AQ.test_gemini_key_123456'));
  ai = makeAi({ file: path.join(d6, 'ai-key.bin'), safeStorage, fetchImpl: net({}, []) });
  st = ai.state();
  const oa = (st.services || []).filter(s => s.id === 'openai')[0] || {}, cu = (st.services || []).filter(s => s.id === 'custom')[0] || {};
  check('OpenAI saved as "custom" is now the OpenAI entry, its key and model kept', oa.connected === true && oa.model === 'gpt-4o-mini' && cu.connected === false, J({ oa, cu }));
  check('…and the order is the default: Gemini main, Groq backup, OpenAI after them', st.chain && st.chain[0] === 'gemini' && st.chain[1] === 'groq' && st.chain.indexOf('openai') > 1, J(st.chain));

  console.log('\na model at its daily limit: the same service answers on its next model');
  const d9 = profile(); seen = [];
  ai = makeAi({ file: path.join(d9, 'ai-key.bin'), safeStorage, fetchImpl: net({
    gemini: (kind, body) => kind === 'models' ? { status: 200, json: { data: [{ id: 'models/gemini-flash-latest' }, { id: 'models/gemini-3.8-flash' }, { id: 'models/gemini-flash-lite-latest' }] } }
      : body.model === 'gemini-flash-latest' ? { status: 429, json: [{ error: { code: 429, message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: gemini-flash-latest', details: [{ retryDelay: '6250s' }] } }] } : OK('gemini')(kind, body),
    groq: OK('groq') }, seen) });
  ai.setConfig({ provider: 'gemini', key: 'AQ.test_gemini_key_123456' }); ai.setConfig({ provider: 'groq', key: 'gsk_test_groq_key_123456' });
  r = await ai.step(conv());
  check('Gemini answers on gemini-3.8-flash when gemini-flash-latest is at its limit (not Groq)', r.ok && r.provider === 'gemini' && r.model === 'gemini-3.8-flash', J(r));
  seen.length = 0; r = await ai.step(conv());
  check('…and the limited model is not asked again while it rests', r.ok && r.provider === 'gemini' && !seen.some(x => x.kind === 'chat' && x.body && x.body.model === 'gemini-flash-latest'), J(seen.map(x => x.body && x.body.model)));

  console.log('\nGemini 3 signs its tool calls: the signature goes back with the next step');
  const d8 = profile(); seen = [];
  const SIG = { google: { thought_signature: 'sig-abc-123' } };
  ai = makeAi({ file: path.join(d8, 'ai-key.bin'), safeStorage, fetchImpl: net({ gemini: (kind, body) => ({ status: 200, json: { model: body.model, choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: [{ id: 'fc_1', type: 'function', function: { name: 'sales', arguments: '{}' }, extra_content: SIG }] } }] } }) }, seen) });
  ai.setConfig({ provider: 'gemini', key: 'AQ.test_gemini_key_123456' });
  const TL = [{ name: 'sales', description: 'sales', parameters: { type: 'object', properties: {} } }];
  const g1 = await ai.step({ messages: [{ role: 'user', content: 'كم بعت؟' }], tools: TL, context: {}, lang: 'ar' });
  check('the call comes back with its signature', g1.ok && g1.calls[0] && g1.calls[0].extra && g1.calls[0].extra.google.thought_signature === 'sig-abc-123', J(g1));
  await ai.step({ messages: [{ role: 'user', content: 'كم بعت؟' }, { role: 'assistant', content: '', calls: g1.calls }, { role: 'tool', id: 'fc_1', name: 'sales', content: '{}' }], tools: TL, context: {}, lang: 'ar' });
  const sent2 = seen[seen.length - 1].body, am = sent2.messages.filter(m => m.role === 'assistant')[0];
  check('…and is sent back on the next step (else Gemini refuses it)', am && am.tool_calls && am.tool_calls[0].extra_content && am.tool_calls[0].extra_content.google.thought_signature === 'sig-abc-123', J(am));
  check('a short Gemini answer asks for low reasoning (faster)', seen[0].body.reasoning_effort === 'low', J(seen[0].body.reasoning_effort));

  console.log('\na quick question goes to the fastest service (measured), a big one keeps the owner\'s order');
  const d10 = profile(); seen = [];
  const SLOW = (who, ms) => (kind, body) => new Promise(r => setTimeout(() => r(OK(who)(kind, body)), ms));
  ai = makeAi({ file: path.join(d10, 'ai-key.bin'), safeStorage, fetchImpl: net({ gemini: SLOW('gemini', 300), groq: SLOW('groq', 20) }, seen) });
  ai.setConfig({ provider: 'gemini', key: 'AQ.test_gemini_key_123456' }); ai.setConfig({ provider: 'groq', key: 'gsk_test_groq_key_123456' });
  r = await ai.step(conv());
  check('a big question: the owner\'s main service (Gemini)', r.ok && r.provider === 'gemini', J(r));
  r = await ai.step(Object.assign(conv('الحمدلله بخير'), { quick: true }));
  check('a quick one (small talk): the fastest service answers first (Groq)', r.ok && r.provider === 'groq' && !r.fellBack, J(r));
  r = await ai.step(conv());
  check('…and the next big question is the owner\'s order again', r.ok && r.provider === 'gemini', J(r));

  console.log('\nany service, by its site\'s name or address');
  const d7 = profile();
  seen = []; rules = {
    other: (kind, body, url) => {
      if (kind === 'models' && /api\.deepseek\.com\/v1\/models$/.test(url)) return { status: 200, json: { data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] } };
      if (kind === 'models' && /llm\.example\.com\/v1\/models$/.test(url)) return { status: 200, json: { data: [{ id: 'ex-large' }, { id: 'ex-embed-1' }] } };
      if (kind === 'models') return { status: 404, json: { error: { message: 'not found' } } };
      return OK('other')(kind, body);
    } };
  ai = makeAi({ file: path.join(d7, 'ai-key.bin'), safeStorage, fetchImpl: net(rules, seen) });
  const s1 = ai.addSite ? await ai.addSite({ site: 'DeepSeek', key: 'sk-test-deepseek-123456' }) : null;
  check('a known site by its name: its address and models found, a model picked', s1 && s1.ok && s1.baseURL === 'https://api.deepseek.com/v1' && s1.pick === 'deepseek-chat' && s1.models.length === 2, J(s1));
  const s2 = ai.addSite ? await ai.addSite({ site: 'llm.example.com', key: 'sk-test-example-123456' }) : null;
  check('an unknown site by its address: the API address is found by trying the usual paths', s2 && s2.ok && s2.baseURL === 'https://llm.example.com/v1' && s2.pick === 'ex-large', J(s2));
  st = ai.state();
  check('both are connected services, in the order, with their own names', s1 && s2 && st.chain.indexOf(s1.provider) >= 0 && st.chain.indexOf(s2.provider) >= 0 && st.services.some(s => s.label === 'DeepSeek'), J(st.chain));
  r = await ai.step(conv());
  check('…and one of them answers', r.ok && (r.provider === s1.provider || r.provider === s2.provider), J(r));
  const s3 = ai.addSite ? await ai.addSite({ site: 'nothing-here.example.org', key: 'sk-test-x-123456' }) : null;
  check('a site with no API found: a clear Arabic message, nothing added', s3 && !s3.ok && /[؀-ۿ]/.test(s3.error || '') && ai.state().services.length === st.services.length, J(s3));
  const s4 = ai.addSite ? await ai.addSite({ site: 'groq', key: 'gsk_test_groq_key_123456' }) : null;
  check('a built-in service named as a site is that service', s4 && s4.ok && s4.provider === 'groq', J(s4));
  check('a site can be removed (its key too)', ai.removeSite && ai.removeSite(s2.provider).ok && ai.state().services.every(s => s.id !== s2.provider) && !fs.existsSync(path.join(d7, 'ai-key-' + s2.provider + '.bin')), '');
  const ai7 = makeAi({ file: path.join(d7, 'ai-key.bin'), safeStorage, fetchImpl: net(rules, seen) });
  check('a site added stays after the app restarts', ai7.state().chain.indexOf(s1.provider) >= 0, J(ai7.state().chain));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
