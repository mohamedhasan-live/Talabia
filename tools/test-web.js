'use strict';
/*
 * رشيد phase 2 (1.7.128): web.js, the free keyless sources, on a stand-in network (no request leaves this computer).
 *   - each source goes to its own fixed host only; the page cannot name an address
 *   - values are checked (a point, dates, a country, a year, a radius); a bad one is refused before any request
 *   - a search text loses anything shaped like an e-mail, a phone number, a key or a link
 *   - answers are cached; a failing source says so plainly, and an old answer is used when there is one
 *   - Nominatim: one request a second; every request names the app (User-Agent)
 *   - search is swappable: DuckDuckGo, SearXNG at the owner's https address, or Wikipedia; DuckDuckGo with nothing
 *     to say falls to Wikipedia
 *   - off in Settings = no request at all
 *
 *   node tools/test-web.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeWeb, cleanText, placeKind } = require('../web.js');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 400) : '')); }
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'talabia-web-'));
const calls = [];
let mode = 'ok';
const json = (v, st) => ({ ok: (st || 200) < 400, status: st || 200, json: async () => v });
async function fakeFetch(url, o) {
  calls.push({ url, o, at: Date.now() });
  if (mode === 'down') throw new Error('getaddrinfo ENOTFOUND');
  if (mode === '500') return json({}, 503);
  const u = new URL(url);
  if (u.host === 'nominatim.openstreetmap.org') return json([{ display_name: 'النرجس، الرياض، السعودية', lat: '24.8396', lon: '46.6731', type: 'suburb', address: { suburb: 'النرجس', city: 'الرياض' } }]);
  if (u.host === 'api.open-meteo.com' || u.host === 'archive-api.open-meteo.com') return json({ timezone: 'Asia/Riyadh', daily: { time: ['2026-10-20', '2026-10-21'], temperature_2m_max: [36.24, 33.1], temperature_2m_min: [22, 21], precipitation_sum: [0, 4.2], weather_code: [0, 61], wind_speed_10m_max: [12, 20] } });
  if (u.host === 'date.nager.at' && u.pathname.endsWith('/SA')) return { ok: true, status: 204, json: async () => { throw new Error('no body'); } };
  if (u.host === 'date.nager.at') return json([{ date: '2026-09-23', localName: 'اليوم الوطني', name: 'National Day', types: ['Public'] }]);
  if (u.host === 'overpass-api.de') return json({ elements: [{ type: 'node', lat: 24.84, lon: 46.674, tags: { shop: 'pastry', name: 'حلويات تجربة' } }, { type: 'way', center: { lat: 24.845, lon: 46.68 }, tags: { amenity: 'cafe', name: 'Cafe X' } }, { type: 'node', lat: 24.83, lon: 46.66, tags: { amenity: 'school', name: 'مدرسة' } }] });
  if (u.host === 'api.duckduckgo.com') return json(mode === 'ddg-empty' ? { AbstractText: '', RelatedTopics: [] } : { Heading: 'Riyadh', AbstractText: 'Riyadh is the capital.', AbstractURL: 'https://en.wikipedia.org/wiki/Riyadh', RelatedTopics: [] });
  if (/\.wikipedia\.org$/.test(u.host) && u.pathname === '/w/api.php') return json({ query: { search: [{ title: 'الرياض' }, { title: 'نجد' }] } });
  if (/\.wikipedia\.org$/.test(u.host)) return json({ extract: 'الرياض عاصمة المملكة.', content_urls: { desktop: { page: 'https://ar.wikipedia.org/wiki/الرياض' } } });
  if (u.host === 'searx.example.org') return json({ results: [{ title: 'نتيجة', url: 'https://a.b/c', content: 'نص' }] });
  return json({}, 404);
}

(async () => {
  let t = 1000000;
  const web = makeWeb({ fetchImpl: fakeFetch, file: path.join(dir, 'web-cache.json'), version: '1.7.128', now: () => t, gapMs: 50 });
  const hosts = new Set();
  const g = async (source, params) => { const r = await web.get({ source, params }); return r; };

  console.log('the sources');
  let r = await g('geocode', { q: 'النرجس الرياض', country: 'SA' });
  check('geocode: a place name → points, with its source', r.ok && r.data.places[0].lat === 24.8396 && r.data.places[0].district === 'النرجس' && r.source.name === 'OpenStreetMap Nominatim' && /openstreetmap\.org/.test(r.source.url), JSON.stringify(r));
  check('geocode keeps to the country asked', /countrycodes=sa/.test(calls[calls.length - 1].url));
  r = await g('weather', { lat: 24.84, lon: 46.67, past_days: 30, forecast_days: 7 });
  check('weather: a row a day (max, min, rain), rounded, with its source', r.ok && r.data.days.length === 2 && r.data.days[0].tmax === 36.2 && r.data.days[1].rain === 4.2 && r.source.name === 'Open-Meteo', JSON.stringify(r));
  r = await g('history', { lat: 24.84, lon: 46.67, from: '2026-01-01', to: '2026-02-01' });
  check('history: the archive, by dates', r.ok && /archive-api\.open-meteo\.com/.test(calls[calls.length - 1].url) && /start_date=2026-01-01/.test(calls[calls.length - 1].url));
  r = await g('holidays', { country: 'eg', year: 2026 });
  check('holidays: a country and a year', r.ok && r.data.covered && r.data.holidays[0].name === 'اليوم الوطني' && /PublicHolidays\/2026\/EG$/.test(calls[calls.length - 1].url), JSON.stringify(r));
  r = await g('holidays', { country: 'SA', year: 2026 });
  check('holidays: a country the source does not cover → said so (covered: false), no crash', r.ok && r.data.covered === false && r.data.holidays.length === 0, JSON.stringify(r));
  r = await g('places', { lat: 24.84, lon: 46.67, radius: 1500 });
  check('places: kinds and distances, nearest first, OpenStreetMap named', r.ok && r.data.places[0].kind === 'dessert' && r.data.places.every((p, i, a) => !i || a[i - 1].dist <= p.dist) && r.data.places.some(p => p.kind === 'school') && /OpenStreetMap/.test(r.source.name), JSON.stringify(r));
  check('places: a POST to Overpass with the point, the radius in metres', calls[calls.length - 1].o.method === 'POST' && /around%3A1500/.test(calls[calls.length - 1].o.body));
  r = await g('wiki', { q: 'الرياض', lang: 'ar' });
  check('wiki: the summary of the closest article, with its link', r.ok && /عاصمة/.test(r.data.summary) && /wikipedia\.org/.test(r.source.url), JSON.stringify(r));
  r = await g('search', { q: 'Riyadh' });
  check('search: DuckDuckGo by default', r.ok && r.source.name === 'DuckDuckGo' && r.data.results[0].text.indexOf('capital') >= 0, JSON.stringify(r));
  mode = 'ddg-empty'; r = await g('search', { q: 'حلويات الرياض الجديدة' }); mode = 'ok';
  check('search: DuckDuckGo with nothing to say → Wikipedia', r.ok && /Wikipedia/.test(r.source.name), JSON.stringify(r));

  console.log('\nonly fixed hosts, checked values');
  calls.forEach(c => hosts.add(new URL(c.url).host));
  const allowed = /^(nominatim\.openstreetmap\.org|api\.open-meteo\.com|archive-api\.open-meteo\.com|date\.nager\.at|overpass-api\.de|api\.duckduckgo\.com|(ar|en)\.wikipedia\.org|searx\.example\.org)$/;
  check('every request went to a known free host', [...hosts].every(h => allowed.test(h)), [...hosts].join(', '));
  check('every request is https', calls.every(c => /^https:\/\//.test(c.url)));
  check('every request names the app (User-Agent)', calls.every(c => c.o && c.o.headers && /^Talabia\/1\.7\.128/.test(c.o.headers['User-Agent'])));
  const n0 = calls.length;
  const bads = await Promise.all([
    g('url', { url: 'https://evil.example/x' }), g('weather', { lat: 200, lon: 46 }), g('weather', { lat: '24', lon: true }),
    g('history', { lat: 24, lon: 46, from: '2020-01-01', to: '2026-01-01' }), g('history', { lat: 24, lon: 46, from: 'x', to: 'y' }),
    g('holidays', { country: 'SAU', year: 2026 }), g('holidays', { country: 'SA', year: 1800 }), g('places', { lat: 24 }), g('geocode', { q: '' })]);
  check('a source not in the list, or bad values: refused, no request made', bads.every(x => !x.ok && x.code === 'bad') && calls.length === n0, JSON.stringify(bads.map(x => x.code)) + ' ' + (calls.length - n0));
  const ct = cleanText('ahmed@mail.com 0551234567 gsk_ABCDEFGHIJKLMNOP https://x.y/z حلويات الرياض');
  check('a search text loses e-mails, phone numbers, keys and links', ct === 'حلويات الرياض', ct);
  check('place kinds read from OpenStreetMap tags', placeKind({ shop: 'bakery' }) === 'bakery' && placeKind({ amenity: 'cafe', cuisine: 'cake' }) === 'dessert' && placeKind({ amenity: 'place_of_worship' }) === 'mosque');

  console.log('\ncache, failures, pace');
  let n1 = calls.length; r = await g('weather', { lat: 24.84, lon: 46.67, past_days: 30, forecast_days: 7 });
  check('the same question within the hour: from the cache, no request', r.ok && r.cached && calls.length === n1);
  t += 2 * 3600000; mode = 'down'; r = await g('weather', { lat: 24.84, lon: 46.67, past_days: 30, forecast_days: 7 }); mode = 'ok';
  check('the source down: the last answer, marked old', r.ok && r.stale && r.cached, JSON.stringify(r).slice(0, 200));
  mode = 'down'; r = await g('holidays', { country: 'AE', year: 2026 }); mode = 'ok';
  check('the source down, nothing kept: a plain line, no crash', !r.ok && r.code === 'network' && /الإنترنت/.test(r.error), JSON.stringify(r));
  mode = '500'; r = await g('holidays', { country: 'KW', year: 2026 }); mode = 'ok';
  check('the source failing: says so', !r.ok && r.code === 'server', JSON.stringify(r));
  await new Promise(res => setTimeout(res, 600));
  check('the cache is kept on disk', fs.existsSync(path.join(dir, 'web-cache.json')) && JSON.parse(fs.readFileSync(path.join(dir, 'web-cache.json'), 'utf8')) && true);
  const web2 = makeWeb({ fetchImpl: fakeFetch, file: path.join(dir, 'web-cache.json'), version: '1.7.128', now: () => t, gapMs: 300 });
  n1 = calls.length; r = await web2.get({ source: 'geocode', params: { q: 'النرجس الرياض', country: 'SA' } });
  check('after a restart, the cache is still there', r.ok && r.cached && calls.length === n1);
  const s0 = Date.now(); await Promise.all([web2.get({ source: 'geocode', params: { q: 'الياسمين' } }), web2.get({ source: 'geocode', params: { q: 'الحمراء' } })]);
  const nom = calls.filter(c => /nominatim/.test(c.url)).slice(-2);
  check('Nominatim: requests wait their turn (one a second in the app)', nom.length === 2 && nom[1].at - nom[0].at >= 250 && Date.now() - s0 >= 250, nom.length && (nom[1].at - nom[0].at));

  console.log('\nsearch is swappable, and off means off');
  check('SearXNG needs an https address', !web.setConfig({ search: 'searxng', searxUrl: 'http://x.y' }).ok && !web.setConfig({ search: 'searxng', searxUrl: '' }).ok);
  const sx = web.setConfig({ search: 'searxng', searxUrl: 'https://searx.example.org' });
  r = await g('search', { q: 'منافسين حلويات' });
  check('SearXNG at the owner\'s address', sx.ok && r.ok && r.source.name === 'SearXNG' && /searx\.example\.org\/search\?format=json/.test(calls[calls.length - 1].url), JSON.stringify(r));
  web.setConfig({ search: 'wikipedia' }); r = await g('search', { q: 'Talabia test' });
  check('Wikipedia as the search', r.ok && /Wikipedia/.test(r.source.name));
  check('the choice is kept on disk', JSON.parse(fs.readFileSync(path.join(dir, 'web-config.json'), 'utf8')).search === 'wikipedia');
  web.setConfig({ on: false }); n1 = calls.length; r = await g('weather', { lat: 1, lon: 1 });
  check('off: no request, a plain line', !r.ok && r.code === 'off' && calls.length === n1);
  check('state lists the sources and the searches', web.state().sources.length >= 7 && web.state().searchers.length === 3 && web.state().on === false);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* */ }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR ' + (e && e.stack || e)); process.exit(1); });
