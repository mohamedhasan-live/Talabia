'use strict';
/*
 * رشيد answers any question (1.7.129): the research source in web.js and the deep-answer rules in ai.js, on a
 * stand-in network (no request leaves this computer).
 *   - research reads the top Wikipedia articles (summaries), the latest Google News headlines and DuckDuckGo's
 *     answer when it has one, all free with no key, each from its own fixed host
 *   - the result is compact (the free limits are small), names each source, and is cached
 *   - one source failing leaves the others; all failing says so plainly
 *   - the question loses anything personal before it goes out
 *   - the rules: a general question gets a deep, direct answer (an opinion when asked), then the reasons, then the
 *     sources; search failed = answer from knowledge, said in one line; a deep step may write a longer answer
 *
 *   node tools/test-research.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeWeb } = require('../web.js');
const { makeAi, rasheedToolSystem } = require('../ai.js');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 500) : '')); }
}
const J = JSON.stringify;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'talabia-research-'));
const calls = [];
let down = {};
const json = (v, st) => ({ ok: (st || 200) < 400, status: st || 200, json: async () => v, text: async () => J(v) });
const text = (s) => ({ ok: true, status: 200, json: async () => { throw new Error('not json'); }, text: async () => s });
const LONG = 'ليونيل ميسي لاعب كرة قدم أرجنتيني فاز بالكرة الذهبية ثماني مرات. '.repeat(40);
const RSS = '<?xml version="1.0"?><rss><channel><title>x</title>' + [1, 2, 3, 4, 5, 6, 7].map(i =>
  '<item><title>خبر رقم ' + i + ' عن الكرة الذهبية &amp; المرشحين - الجزيرة نت</title><link>https://news.google.com/rss/articles/a' + i + '</link><pubDate>Thu, 2' + i + ' Oct 2026 10:00:00 GMT</pubDate><source url="https://aljazeera.net">الجزيرة نت</source></item>').join('') + '</channel></rss>';
async function fakeFetch(url, o) {
  const u = new URL(url); calls.push({ url, host: u.host, o });
  if (down[u.host] || down.all) throw new Error('getaddrinfo ENOTFOUND');
  if (u.host === 'news.google.com') return text(RSS);
  if (u.host === 'api.duckduckgo.com') return json({ AbstractText: '', RelatedTopics: [] });
  // Wikipedia: one search that brings each article's whole intro, its address and its English counterpart; then the
  // English intro of the top one (an Arabic question)
  if (/\.wikipedia\.org$/.test(u.host) && u.searchParams.get('generator') === 'search') {
    const en = u.host === 'en.wikipedia.org', page = (i, t) => ({ pageid: i, index: i, title: t, extract: t + ': ' + LONG, fullurl: 'https://' + u.host + '/wiki/' + encodeURIComponent(t), langlinks: en ? undefined : [{ lang: 'en', '*': i === 1 ? 'The Best FIFA Men\'s Player' : 'Lionel Messi' }] });
    return json({ query: { pages: { 22: page(2, en ? 'Lionel Messi' : 'ليونيل ميسي'), 11: page(1, en ? 'Ballon d\'Or' : 'جائزة أفضل لاعب كرة قدم في العالم') } } }); }
  if (/\.wikipedia\.org$/.test(u.host) && u.searchParams.get('titles')) { const t = u.searchParams.get('titles');
    return json({ query: { pages: { 5: { pageid: 5, title: t, extract: t + ' is the award. The current holder is Ousmane Dembélé. ' + 'x'.repeat(2000), fullurl: 'https://' + u.host + '/wiki/' + encodeURIComponent(t) } } } }); }
  return json({}, 404);
}

(async () => {
  let t = 1000000;
  const web = makeWeb({ fetchImpl: fakeFetch, file: path.join(dir, 'web-cache.json'), version: '1.7.129', now: () => t, gapMs: 0 });

  console.log('the research source');
  let r = await web.get({ source: 'research', params: { q: 'افضل لاعب كرة قدم', lang: 'ar' } });
  check('research answers', r && r.ok && r.data, J(r));
  const d = r.data || {};
  check('it reads the top two Wikipedia articles, the intro of each, in the order found', Array.isArray(d.articles) && d.articles[0].title === 'جائزة أفضل لاعب كرة قدم في العالم' && d.articles[1].title === 'ليونيل ميسي' && d.articles.every(a => a.text && a.url), J(d.articles));
  check('an Arabic question also reads the English article of the top one (English Wikipedia is fuller and newer)', d.articles.length === 3 && d.articles[2].title === 'The Best FIFA Men\'s Player' && /current holder is Ousmane/.test(d.articles[2].text) && /^https:\/\/en\.wikipedia\.org\//.test(d.articles[2].url), J(d.articles[2]));
  check('each intro is cut short (the free limits)', (d.articles || []).every(a => a.text.length <= 600), J((d.articles || []).map(a => a.text.length)));
  check('the latest news headlines, at most five, with their site and date', Array.isArray(d.news) && d.news.length === 5 && d.news[0].title === 'خبر رقم 1 عن الكرة الذهبية & المرشحين' && d.news[0].site === 'الجزيرة نت' && /^2026-10-2\d$/.test(d.news[0].date) && /^https:\/\/news\.google\.com\//.test(d.news[0].url), J(d.news && d.news[0]));
  check('the whole result is compact (< 3600 characters)', J(r).length < 3600, J(r).length);
  check('it names its sources: Wikipedia and Google News', Array.isArray(d.sources) && d.sources.some(s => /Wikipedia/.test(s.name)) && d.sources.some(s => /Google News/.test(s.name)), J(d.sources));
  const hosts = [...new Set(calls.map(c => c.host))].sort();
  check('only the fixed free hosts are asked', hosts.every(h => ['ar.wikipedia.org', 'en.wikipedia.org', 'news.google.com', 'api.duckduckgo.com'].indexOf(h) >= 0), J(hosts));
  check('news asked in Arabic for Saudi Arabia', calls.some(c => c.host === 'news.google.com' && /hl=ar/.test(c.url) && /gl=SA/.test(c.url)));
  check('every request names the app', calls.every(c => /Talabia\//.test(c.o.headers['User-Agent'])));
  const n0 = calls.length;
  r = await web.get({ source: 'research', params: { q: 'افضل لاعب كرة قدم', lang: 'ar' } });
  check('asked again within the hour: from the cache, no request', r.ok && r.cached && calls.length === n0, calls.length - n0);
  t += 2 * 3600000;
  r = await web.get({ source: 'research', params: { q: 'افضل لاعب كرة قدم', lang: 'ar' } });
  check('after the hour: asked again (news change)', r.ok && !r.cached && calls.length > n0);

  calls.length = 0;
  await web.get({ source: 'research', params: { q: 'كسب الكرة الذهبية آخر مرة', lang: 'ar' } });
  const wq = calls.filter(c => c.host === 'ar.wikipedia.org').map(c => new URL(c.url).searchParams.get('gsrsearch'))[0], nq = calls.filter(c => c.host === 'news.google.com').map(c => new URL(c.url).searchParams.get('q'))[0];
  check('Wikipedia is searched without the verbs and time words that throw it off; the news keeps the whole question', wq === 'الكرة الذهبية' && nq === 'كسب الكرة الذهبية آخر مرة', J({ wq, nq }));

  console.log('\nEnglish, failures, privacy');
  calls.length = 0;
  r = await web.get({ source: 'research', params: { q: 'best football player', lang: 'en' } });
  check('English: English Wikipedia and English news, no second Wikipedia read', r.ok && r.data.articles.length === 2 && calls.filter(c => c.host === 'en.wikipedia.org').length === 1 && calls.some(c => c.host === 'news.google.com' && /hl=en/.test(c.url)) && !calls.some(c => c.host === 'ar.wikipedia.org'), J(calls.map(c => c.url)));
  down = { 'news.google.com': 1 };
  r = await web.get({ source: 'research', params: { q: 'مين كسب كاس العالم', lang: 'ar' } });
  check('news down: Wikipedia still answers', r.ok && r.data.articles.length > 0 && (!r.data.news || !r.data.news.length), J(r).slice(0, 300));
  down = { all: 1 };
  r = await web.get({ source: 'research', params: { q: 'سؤال جديد تماما عن الفضاء', lang: 'ar' } });
  check('everything down: a plain error, no crash', r && r.ok === false && typeof r.error === 'string' && r.error.length > 3, J(r));
  down = {};
  calls.length = 0;
  await web.get({ source: 'research', params: { q: 'ابعت لـ ali@test.com على 0551234567 مفتاح gsk_ABCDEFGHIJKLMNOP', lang: 'ar' } });
  check('nothing personal leaves: no e-mail, phone or key in any request', calls.length > 0 && calls.every(c => !/ali|test\.com|0551234567|gsk_/.test(decodeURIComponent(c.url))), J(calls.map(c => decodeURIComponent(c.url))));
  r = await web.get({ source: 'research', params: { q: 'x', lang: 'ar' } });
  check('a question too short is refused before any request', r.ok === false);
  const off = makeWeb({ fetchImpl: fakeFetch, file: path.join(dir, 'w2', 'web-cache.json'), version: '1', now: () => t });
  fs.mkdirSync(path.join(dir, 'w2'), { recursive: true });
  off.setConfig({ on: false }); calls.length = 0;
  r = await off.get({ source: 'research', params: { q: 'افضل لاعب', lang: 'ar' } });
  check('internet sources off in Settings: no request at all', r.ok === false && r.code === 'off' && calls.length === 0, J(r));

  console.log('\nthe rules');
  const ar = rasheedToolSystem('ar'), en = rasheedToolSystem('en');
  check('Arabic rules: a general question gets research and a deep, direct answer with the sources at the end', /research/.test(ar) && /المصادر/.test(ar) && /رأي/.test(ar), ar);
  check('Arabic rules: search failed = answer from knowledge, said in one line', /من معلوماتك/.test(ar));
  check('the latest is never answered from memory: search again in English when the sources do not say it', /بالإنجليزية/.test(ar) && /من ذاكرتك/.test(ar) && /in English/.test(en) && /never answer the latest from memory/i.test(en));
  check('Arabic rules: business answers stay short', /الشغل/.test(ar) && /قصير/.test(ar));
  check('English rules say the same', /research/.test(en) && /Sources/.test(en) && /opinion/i.test(en) && /own knowledge/.test(en));
  check('recent figures (prices, results, the latest winner) only from the sources, never guessed; Saudi Arabia when no country is named', /لا تخمّن/.test(ar) && /السعودية/.test(ar) && /never guess/i.test(en) && /Saudi/.test(en));
  check('no long dash and no guillemets in the rules', !/[—«»]/.test(ar + en));
  const seen = [];
  const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('E:' + Buffer.from(s).toString('base64')), decryptString: (b) => Buffer.from(String(b).slice(2), 'base64').toString() };
  const ai = makeAi({ file: path.join(dir, 'ai-key.bin'), safeStorage, timeoutMs: 3000, fetchImpl: async (url, init) => { seen.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ model: 'm', choices: [{ message: { content: 'تمام' }, finish_reason: 'stop' }] }), headers: { get: () => null } }; } });
  ai.setConfig({ provider: 'groq', key: 'gsk_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4' });
  await ai.step({ messages: [{ role: 'user', content: 'إزيك' }], tools: [], context: {}, lang: 'ar' });
  await ai.step({ messages: [{ role: 'user', content: 'مين أفضل لاعب؟' }], tools: [], context: {}, lang: 'ar', deep: true });
  const mt = (b) => b.max_tokens || b.max_completion_tokens;
  check('a general question thinks low like the rest (medium spent the free daily limit in a few questions)', seen[0].reasoning_effort === 'low' && seen[1].reasoning_effort === 'low', J(seen.map(b => b.model + ':' + b.reasoning_effort)));
  calls.length = 0;
  r = await web.get({ source: 'research', params: { q: 'سعر الذهب السعودية', lang: 'ar', news: 1 } });
  check('a price question reads the news only (Wikipedia brought wars and kings for gold)', r.ok && r.data.news.length > 0 && !r.data.articles.length && !calls.some(c => /wikipedia/.test(c.host)), J(calls.map(c => c.host)));
  check('a deep step may write a longer answer than a business one', seen.length === 2 && mt(seen[1]) > mt(seen[0]) && mt(seen[1]) >= 2500, J(seen.map(mt)));

  console.log('\nGroq 413: one request bigger than the free limit a minute');
  {
    const seen2 = [], big = { error: { message: 'Request too large for model `openai/gpt-oss-120b` in organization `org_x` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Requested 10014', type: 'tokens', code: 'rate_limit_exceeded' } };
    const resp = (st, v) => ({ ok: st < 400, status: st, json: async () => v, headers: { get: () => null } });
    const ai2 = makeAi({ file: path.join(dir, 'k2', 'ai-key.bin'), safeStorage, timeoutMs: 3000, fetchImpl: async (url, init) => { seen2.push(url);
      return /groq/.test(url) ? resp(413, big) : resp(200, { model: 'g', choices: [{ message: { content: 'تمام من جيميناي' }, finish_reason: 'stop' }] }); } });
    fs.mkdirSync(path.join(dir, 'k2'), { recursive: true });
    ai2.setConfig({ provider: 'groq', key: 'gsk_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4' });
    let r3 = await ai2.step({ messages: [{ role: 'user', content: 'سؤال كبير' }], tools: [], context: {}, lang: 'ar' });
    check('only Groq: a plain message about the size, as a limit (not a raw error)', !r3.ok && r3.code === 'rate' && /أكبر من حدّ الخدمة المجانية/.test(r3.error) && !/org_x/.test(r3.error), J(r3));
    ai2.setConfig({ provider: 'gemini', key: 'AIza' + 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4o5p' });
    ai2.setConfig({ provider: 'groq', key: 'gsk_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4' });
    ai2.setOrder(['groq', 'gemini']);   // 1.7.131: the owner's order decides the main service (Groq first here)
    r3 = await ai2.step({ messages: [{ role: 'user', content: 'سؤال كبير' }], tools: [], context: {}, lang: 'ar' });
    check('Gemini also connected: it answers when Groq refuses the size', r3.ok && r3.provider === 'gemini' && r3.fellBack === 'groq', J(r3));
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
