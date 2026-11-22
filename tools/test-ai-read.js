'use strict';
/*
 * قراءة ملفّ إحصائيات بالذكاء الاصطناعي (ai.js read, 1.7.214) — pure Node, stand-in services, no network:
 *   - the file alone is sent (no context, no sales, no names), as an image to the OpenAI-compatible services
 *   - the figures come back as {f, v, where}; a field the service did not clearly read is left out, never guessed
 *   - a PDF goes only to a service that reads PDFs; Gemini's own address is tried when its OpenAI layer refuses one,
 *     but not through the web's relay (native:false)
 *   - Groq is asked with its vision model, not its blind chat model
 *   - no service that sees images: a clear message; the key never in an error
 *
 *   node tools/test-ai-read.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeAi } = require('../ai');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 400) : '')); }
}
const J = JSON.stringify;
const KEY_GEM = 'AIza' + 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4o5';
const KEY_GROQ = 'gsk_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4';
const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('E:' + Buffer.from(s).toString('base64')),
  decryptString: (b) => Buffer.from(String(b).slice(2), 'base64').toString() };
const IMG = Buffer.from('fake-png-bytes').toString('base64');
const PDF = Buffer.from('%PDF-1.4 fake').toString('base64');
const ANSWER = '```json\n{"values":{"views":"52,300","reach":31000,"likes":1800,"comments":null,"shares":"","saves":-4},"where":{"views":"Plays","reach":"Accounts reached"},"note":"TikTok"}\n```';

function service(scenario, seen) {
  return async (url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : null;
    seen.push({ url, headers: init && init.headers, body });
    const json = (status, obj) => ({ ok: status >= 200 && status < 300, status, json: async () => obj, body: null });
    if (/\/models$/.test(url)) return json(200, { data: [{ id: 'openai/gpt-oss-120b' }, { id: 'meta-llama/llama-4-scout-17b-16e-instruct' }] });
    const s = typeof scenario === 'function' ? scenario(url, body) : scenario;
    if (s === 'native') return json(200, { candidates: [{ content: { parts: [{ text: ANSWER }] } }] });
    if (s === 'nopdf') return json(400, { error: { message: 'Unsupported MIME type: application/pdf' } });
    if (s === 'auth') return json(401, { error: { message: 'API key not valid: ' + KEY_GEM } });
    if (s === 'junk') return json(200, { model: body && body.model, choices: [{ message: { content: 'I can see a video with many views.' }, finish_reason: 'stop' }] });
    return json(200, { model: body && body.model, choices: [{ message: { content: ANSWER }, finish_reason: 'stop' }] });
  };
}
function make(scenario, seen, services) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-air-'));
  const ai = makeAi({ file: path.join(dir, 'ai-key.bin'), safeStorage, Anthropic: null, fetchImpl: service(scenario, seen), timeoutMs: 3000 });
  (services || ['gemini']).forEach((p) => { const r = ai.setConfig({ provider: p, key: p === 'groq' ? KEY_GROQ : KEY_GEM }); if (!r.ok) throw new Error(p + ': ' + J(r)); });
  ai.setOrder(services || ['gemini']);
  return ai;
}

(async () => {
  // 1. an image to Gemini
  let seen = [];
  let ai = make('ok', seen);
  let r = await ai.read({ mime: 'image/jpeg', data: IMG, lang: 'ar' });
  check('an image is read: views 52,300, reach 31,000, likes 1,800', r.ok && J(r.vals.map(v => [v.f, v.v])) === J([['views', 52300], ['reach', 31000], ['likes', 1800]]), J(r));
  check('a field not clearly read (empty, null, negative) is left out, never guessed', r.ok && !r.vals.some(v => /comments|shares|saves/.test(v.f)), J(r.vals));
  check('each value says where it was read', r.ok && r.vals[0].where === 'Plays' && r.vals[1].where === 'Accounts reached', J(r.vals));
  check('the service is named (for the source line)', r.ok && r.provider === 'gemini' && /Gemini/.test(r.label), J(r));
  const sent = seen[0] && seen[0].body;
  const parts = sent && sent.messages && sent.messages[1] && sent.messages[1].content;
  check('the request is the file and the instruction only, as an image to the OpenAI layer', /\/chat\/completions$/.test(seen[0].url) && Array.isArray(parts) && parts.some(p => p.type === 'image_url' && p.image_url.url === 'data:image/jpeg;base64,' + IMG), J(parts));
  check('nothing of the shop goes with it (no context, no sales)', !/سياق التطبيق|App context|daftar|branch|sold/i.test(JSON.stringify(sent)), JSON.stringify(sent).slice(0, 300));
  check('read at temperature 0', sent.temperature === 0, sent.temperature);

  // 2. a PDF: the OpenAI layer refuses it, Gemini's own address reads it (desktop) — never through the web's relay
  seen = [];
  ai = make((url) => /:generateContent$/.test(url) ? 'native' : 'nopdf', seen);
  r = await ai.read({ mime: 'application/pdf', data: PDF });
  const nat = seen.filter(x => /:generateContent$/.test(x.url))[0];
  check('a PDF the OpenAI layer refuses is read at Gemini\'s own address', r.ok && r.vals.length === 3 && !!nat, J(r));
  check('… with the key in its own header and the PDF as inline data', nat && nat.headers['x-goog-api-key'] === KEY_GEM && nat.body.contents[0].parts.some(p => p.inline_data && p.inline_data.mime_type === 'application/pdf'), nat && J(nat.headers));
  seen = [];
  ai = make((url) => /:generateContent$/.test(url) ? 'native' : 'nopdf', seen);
  r = await ai.read({ mime: 'application/pdf', data: PDF, native: false });
  check('through the web\'s relay (native:false) Gemini\'s own address is not asked', !r.ok && !seen.some(x => /:generateContent$/.test(x.url)), J(r));

  // 3. Groq: its vision model; a PDF: not to Groq
  seen = [];
  ai = make('ok', seen, ['groq']);
  r = await ai.read({ mime: 'image/png', data: IMG });
  const gq = seen.filter(x => /chat\/completions$/.test(x.url))[0];
  check('Groq is asked with a vision model from its own list, not its blind chat model', r.ok && gq && gq.body.model === 'meta-llama/llama-4-scout-17b-16e-instruct', gq && gq.body.model);
  check('… and the owner\'s saved chat model is left as it was', ai.state().services.filter(x => x.id === 'groq')[0].model !== 'meta-llama/llama-4-scout-17b-16e-instruct', J(ai.state().services));
  seen = [];
  r = await ai.read({ mime: 'application/pdf', data: PDF });
  check('a PDF with only Groq connected: a clear message, nothing sent', !r.ok && r.code === 'vision' && seen.length === 0 && /PDF/.test(r.error), J(r));

  // 4. errors
  seen = [];
  ai = make('auth', seen);
  r = await ai.read({ mime: 'image/png', data: IMG });
  check('a refused key: a clear error, the key never in it', !r.ok && r.code === 'auth' && String(r.error).indexOf(KEY_GEM) < 0, J(r));
  ai = make('junk', []);
  r = await ai.read({ mime: 'image/png', data: IMG });
  check('an answer that is not the figures: said plainly, nothing invented', !r.ok && r.code === 'empty', J(r));
  r = await ai.read({ mime: 'text/html', data: IMG });
  check('a file that is not an image or a PDF is refused', !r.ok && r.code === 'bad', J(r));
  r = await ai.read({ mime: 'image/png', data: 'not base64 <script>' });
  check('broken data is refused', !r.ok && r.code === 'bad', J(r));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR: ' + (e && e.stack || e)); process.exit(1); });
