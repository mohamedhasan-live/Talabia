'use strict';
/*
 * رشيد's window on the world (1.7.128) — free sources that need no key, reached from this computer only.
 *
 * The page never names an address: it asks for a source by name with a few checked values (a point, a date range, a
 * country, a short search text), and this file builds the request to that source's own fixed host. Nothing of the
 * shop's records goes out: a weather or area request carries a point on the map, a holiday request a country and a
 * year, a search a short text with anything shaped like an e-mail, a phone number or a key taken out first.
 *
 *   geocode    OpenStreetMap Nominatim      a place name → points (one request a second, as its rules ask)
 *   weather    Open-Meteo                   past days (up to 92) and the coming days (up to 16), daily
 *   history    Open-Meteo archive           older days, daily (up to 400 days a request)
 *   holidays   Nager.Date                   a country's public holidays for a year
 *   places     OpenStreetMap Overpass       shops, cafés and places around a point
 *   wiki       Wikipedia (ar / en)          the closest article's summary
 *   search     DuckDuckGo instant answers, or a SearXNG address the owner gives, or Wikipedia — chosen in Settings
 *   research   any question (1.7.129): the top two Wikipedia articles' summaries, the latest Google News headlines
 *              (its free RSS) and DuckDuckGo's answer when it has one, read together and cut short
 *
 * Answers are kept for a while (weather an hour, places a week, holidays a month) in web-cache.json next to the
 * other settings, so the same question does not ask twice. A source that fails says so plainly; the app goes on.
 */
const fs = require('fs');
const path = require('path');

const DAY = 86400000;
const SOURCES = {
  geocode: { name: 'OpenStreetMap Nominatim', site: 'https://www.openstreetmap.org', ttl: 30 * DAY },
  weather: { name: 'Open-Meteo', site: 'https://open-meteo.com', ttl: 3600000 },
  history: { name: 'Open-Meteo (archive)', site: 'https://open-meteo.com', ttl: 30 * DAY },
  holidays: { name: 'Nager.Date', site: 'https://date.nager.at', ttl: 30 * DAY },
  places: { name: 'OpenStreetMap Overpass', site: 'https://www.openstreetmap.org', ttl: 7 * DAY },
  wiki: { name: 'Wikipedia', site: 'https://wikipedia.org', ttl: 7 * DAY },
  search: { name: 'web search', site: '', ttl: DAY },
  research: { name: 'research', site: '', ttl: 3600000 }
};
const SEARCHERS = { duckduckgo: 'DuckDuckGo', searxng: 'SearXNG', wikipedia: 'Wikipedia' };
const WEB_ERRORS = {
  off: 'مصادر الإنترنت مطفأة من الإعدادات.',
  bad: 'طلب غير صالح لمصدر الإنترنت.',
  network: 'تعذّر الوصول إلى المصدر، تحقّق من الإنترنت.',
  timeout: 'انتهت المهلة ولم يردّ المصدر.',
  server: 'المصدر لا يجيب الآن، جرّب لاحقاً.',
  empty: 'لم يجد المصدر شيئاً.'
};

const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const num = (v, lo, hi) => { const n = +v; return typeof v !== 'boolean' && v !== '' && v != null && isFinite(n) && n >= lo && n <= hi ? n : null; };
const r4 = (v) => Math.round(v * 10000) / 10000;
/** A short search text with nothing personal in it: no e-mail, phone number, key or address of a site. */
function cleanText(s, max) {
  s = String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ');
  s = s.replace(/\S+@\S+\.\S+/g, ' ').replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b(sk-ant-|sk-or-|gsk_|AIza|sk-)[A-Za-z0-9_\-]{6,}/g, ' ').replace(/\bAQ\.[A-Za-z0-9_\-.]{6,}/g, ' ').replace(/\+?\d[\d\s\-]{7,}\d/g, ' ');
  return s.replace(/\s+/g, ' ').trim().slice(0, max || 120);
}
/** Wikipedia's search is thrown off by a question's verbs and time words (كسب الكرة الذهبية آخر مرة finds a club):
 *  they are left out for it, unless nothing is left. The news search keeps the whole question. */
const WIKI_DROP = new Set(['كسب', 'كسبت', 'فاز', 'فازت', 'ربح', 'ربحت', 'خسر', 'خسرت', 'أخد', 'اخد', 'خد', 'جاب', 'آخر', 'اخر', 'أخير', 'اخير', 'أول', 'اول',
  'مرة', 'مره', 'النهارده', 'النهاردة', 'اليوم', 'دلوقتي', 'حاليا', 'حالياً', 'الآن', 'الان', 'كام', 'كم', 'won', 'win', 'wins', 'last', 'latest', 'first', 'time', 'now', 'today']);
const wikiWords = (q) => { const w = q.split(' ').filter(x => !WIKI_DROP.has(x.toLowerCase())); return w.length ? w.join(' ') : q; };
/** An RSS text with its entities and CDATA undone. */
const unXml = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
const okSearx =(u) => typeof u === 'string' && u.length <= 200 && /^https:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?(\/[A-Za-z0-9._\-\/]*)?$/.test(u);

function makeWeb({ fetchImpl, file, version, now, timeoutMs, gapMs }) {
  const cfgFile = file ? path.join(path.dirname(file), 'web-config.json') : null;
  const TIMEOUT = timeoutMs || 15000, GAP = gapMs == null ? 1100 : gapMs;
  const clock = now || (() => Date.now());
  const UA = 'Talabia/' + (version || '1') + ' (desktop order planner for dessert shops)';
  let cache = {}, cfg = { on: true, search: 'duckduckgo', searxUrl: '' }, lastNominatim = 0, chain = Promise.resolve();
  try { if (file) cache = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { cache = {}; }
  try { if (cfgFile) Object.assign(cfg, JSON.parse(fs.readFileSync(cfgFile, 'utf8')) || {}); } catch (e) { /* defaults */ }
  if (!SEARCHERS[cfg.search]) cfg.search = 'duckduckgo';
  let saveT = null;
  function saveCache() {
    if (!file || saveT) return;
    saveT = setTimeout(() => { saveT = null; try {
      const keys = Object.keys(cache).sort((a, b) => cache[b].t - cache[a].t).slice(0, 300), o = {};
      keys.forEach(k => { o[k] = cache[k]; });
      cache = o; fs.writeFileSync(file, JSON.stringify(cache), 'utf8');
    } catch (e) { /* a cache only */ } }, 400);
  }

  async function fetchJson(url, opts, ms, asText) {
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ac ? setTimeout(() => ac.abort(), ms || TIMEOUT) : null;
    try {
      const r = await fetchImpl(url, Object.assign({ headers: { 'User-Agent': UA, 'Accept': 'application/json', 'Accept-Language': 'ar,en' } }, opts || {}, ac ? { signal: ac.signal } : {}));
      if (r && r.status === 204) { const e = new Error('no content'); e.code = 'empty'; throw e; }
      if (!r || !r.ok) { const e = new Error('status ' + (r && r.status)); e.code = r && r.status >= 500 ? 'server' : r && r.status === 404 ? 'empty' : 'server'; throw e; }
      return asText ? await r.text() : await r.json();
    } catch (e) {
      if (e && e.code) throw e;
      const x = new Error(String(e && e.message || e)); x.code = /abort|timeout/i.test(String(e && (e.name + e.message))) ? 'timeout' : 'network'; throw x;
    } finally { if (t) clearTimeout(t); }
  }
  /** Nominatim asks for one request a second at most: the requests wait their turn. */
  function politely(fn) {
    const run = chain.then(async () => { const w = lastNominatim + GAP - clock(); if (w > 0) await new Promise(r => setTimeout(r, w)); lastNominatim = clock(); return fn(); });
    chain = run.catch(() => null);
    return run;
  }
  const src = (k, url, extra) => Object.assign({ name: SOURCES[k].name, url: url || SOURCES[k].site }, extra || {});

  /* each source: check the values, then build its one request; the answer is cut to what رشيد needs */
  const RUN = {
    async geocode(o) {
      const q = cleanText(o.q, 100); if (q.length < 2) return null;
      const cc = typeof o.country === 'string' && /^[A-Za-z]{2}$/.test(o.country) ? '&countrycodes=' + o.country.toLowerCase() : '';
      const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&q=' + encodeURIComponent(q) + cc;
      const j = await politely(() => fetchJson(url));
      const L = (Array.isArray(j) ? j : []).map(x => ({ name: String(x.display_name || '').slice(0, 160), lat: r4(+x.lat), lon: r4(+x.lon), type: x.type || x.addresstype || '',
        city: x.address && (x.address.city || x.address.town || x.address.state) || null, district: x.address && (x.address.suburb || x.address.neighbourhood || x.address.quarter) || null })).filter(x => isFinite(x.lat) && isFinite(x.lon));
      return { data: { query: q, places: L }, source: src('geocode', 'https://www.openstreetmap.org/search?query=' + encodeURIComponent(q)) };
    },
    async weather(o) {
      const lat = num(o.lat, -90, 90), lon = num(o.lon, -180, 180); if (lat == null || lon == null) return null;
      const past = Math.round(num(o.past_days, 0, 92) || 0), next = Math.round(num(o.forecast_days, 1, 16) || 7);
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + r4(lat) + '&longitude=' + r4(lon) +
        '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,wind_speed_10m_max&timezone=auto&past_days=' + past + '&forecast_days=' + next;
      const j = await fetchJson(url);
      return { data: dailyOf(j), source: src('weather', 'https://open-meteo.com/en/docs') };
    },
    async history(o) {
      const lat = num(o.lat, -90, 90), lon = num(o.lon, -180, 180);
      if (lat == null || lon == null || !isYmd(o.from) || !isYmd(o.to) || o.from > o.to) return null;
      if ((Date.parse(o.to) - Date.parse(o.from)) / DAY > 400) return null;
      const url = 'https://archive-api.open-meteo.com/v1/archive?latitude=' + r4(lat) + '&longitude=' + r4(lon) + '&start_date=' + o.from + '&end_date=' + o.to +
        '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,wind_speed_10m_max&timezone=auto';
      const j = await fetchJson(url);
      return { data: dailyOf(j), source: src('history', 'https://open-meteo.com/en/docs/historical-weather-api') };
    },
    async holidays(o) {
      const cc = typeof o.country === 'string' && /^[A-Za-z]{2}$/.test(o.country) ? o.country.toUpperCase() : null, y = Math.round(num(o.year, 2000, 2100) || 0);
      if (!cc || !y) return null;
      const url = 'https://date.nager.at/api/v3/PublicHolidays/' + y + '/' + cc;
      let j;
      // Nager.Date does not cover every country (Saudi Arabia among them): it answers with nothing, said so
      try { j = await fetchJson(url); } catch (e) { if (e && e.code === 'empty') return { data: { country: cc, year: y, holidays: [], covered: false }, source: src('holidays', 'https://date.nager.at/Country') }; throw e; }
      const L = (Array.isArray(j) ? j : []).map(x => ({ date: x.date, name: x.localName || x.name, en: x.name, types: x.types || [] })).filter(x => isYmd(x.date));
      return { data: { country: cc, year: y, holidays: L, covered: true }, source: src('holidays', 'https://date.nager.at/PublicHoliday/Country/' + cc + '/' + y) };
    },
    async places(o) {
      const lat = num(o.lat, -90, 90), lon = num(o.lon, -180, 180), rad = Math.round(num(o.radius, 200, 5000) || 1500);
      if (lat == null || lon == null) return null;
      const A = '(around:' + rad + ',' + r4(lat) + ',' + r4(lon) + ')';
      const q = '[out:json][timeout:40];(' +
        'nwr' + A + '[shop~"^(pastry|bakery|confectionery|chocolate|coffee|deli|mall|supermarket)$"];' +
        'nwr' + A + '[amenity~"^(cafe|ice_cream|restaurant|fast_food|school|university|college|hospital|clinic|place_of_worship)$"];' +
        'nwr' + A + '[leisure~"^(park|sports_centre)$"][name];' +
        ');out center tags 250;';
      const url = 'https://overpass-api.de/api/interpreter';
      const j = await fetchJson(url, { method: 'POST', headers: { 'User-Agent': UA, 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) }, Math.max(TIMEOUT, 45000));
      const L = (j && Array.isArray(j.elements) ? j.elements : []).map(e => {
        const t = e.tags || {}, la = e.lat != null ? e.lat : e.center && e.center.lat, lo = e.lon != null ? e.lon : e.center && e.center.lon;
        if (la == null || lo == null) return null;
        return { kind: placeKind(t), name: (t['name:ar'] || t.name || t['name:en'] || '').slice(0, 80) || null, brand: t.brand || null, cuisine: t.cuisine || null,
          dist: Math.round(metres(lat, lon, la, lo)) };
      }).filter(Boolean).sort((a, b) => a.dist - b.dist);
      return { data: { radius: rad, places: L.slice(0, 250) }, source: src('places', 'https://www.openstreetmap.org/#map=15/' + r4(lat) + '/' + r4(lon), { note: 'OpenStreetMap is mapped by volunteers: a place may be missing' }) };
    },
    async wiki(o) {
      const q = cleanText(o.q, 100), lang = o.lang === 'en' ? 'en' : 'ar'; if (q.length < 2) return null;
      const j = await fetchJson('https://' + lang + '.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=3&srsearch=' + encodeURIComponent(q));
      const hits = j && j.query && Array.isArray(j.query.search) ? j.query.search : [];
      if (!hits.length) { const e = new Error('empty'); e.code = 'empty'; throw e; }
      const title = hits[0].title, s = await fetchJson('https://' + lang + '.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')));
      const url = s && s.content_urls && s.content_urls.desktop && s.content_urls.desktop.page || ('https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(title));
      return { data: { title, summary: String(s && s.extract || '').slice(0, 900), others: hits.slice(1).map(h => h.title) }, source: src('wiki', url, { name: 'Wikipedia (' + lang + ')' }) };
    },
    async search(o) {
      const q = cleanText(o.q, 120); if (q.length < 2) return null;
      const how = cfg.search === 'searxng' && okSearx(cfg.searxUrl) ? 'searxng' : cfg.search === 'wikipedia' ? 'wikipedia' : 'duckduckgo';
      if (how === 'searxng') {
        const base = cfg.searxUrl.replace(/\/+$/, ''), j = await fetchJson(base + '/search?format=json&q=' + encodeURIComponent(q));
        const L = (j && Array.isArray(j.results) ? j.results : []).slice(0, 6).map(x => ({ title: String(x.title || '').slice(0, 140), url: String(x.url || '').slice(0, 300), text: String(x.content || '').slice(0, 300) }));
        if (!L.length) { const e = new Error('empty'); e.code = 'empty'; throw e; }
        return { data: { query: q, results: L }, source: { name: 'SearXNG', url: base } };
      }
      if (how === 'duckduckgo') {
        const j = await fetchJson('https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&no_redirect=1&q=' + encodeURIComponent(q));
        const L = [];
        if (j && j.AbstractText) L.push({ title: j.Heading || q, url: j.AbstractURL || '', text: String(j.AbstractText).slice(0, 600) });
        if (j && j.Answer) L.push({ title: 'answer', url: '', text: String(j.Answer).slice(0, 300) });
        (j && Array.isArray(j.RelatedTopics) ? j.RelatedTopics : []).forEach(t => { if (L.length < 6 && t && t.Text) L.push({ title: String(t.Text).slice(0, 100), url: t.FirstURL || '', text: String(t.Text).slice(0, 300) }); });
        if (L.length) return { data: { query: q, results: L }, source: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' + encodeURIComponent(q) } };
      }
      // DuckDuckGo had nothing to say (it answers entities, not every question), or Wikipedia was chosen
      const w = await RUN.wiki({ q, lang: o.lang });
      return { data: { query: q, results: [{ title: w.data.title, url: w.source.url, text: w.data.summary }] }, source: w.source };
    },
    /** Any question: the sources read side by side; one failing leaves the others. Cut short for the free limits. */
    async research(o) {
      const q = cleanText(o.q, 120), lang = o.lang === 'en' ? 'en' : 'ar'; if (q.length < 2) return null;
      const RT = Math.min(TIMEOUT, 8000);   // a slow source is left out, not waited for
      const wikiHost = 'https://' + lang + '.wikipedia.org';
      // an intro, cut short: its first sentence, then the sentences naming the last three years (the newest facts), then the rest
      const yr = new Date(clock()).getUTCFullYear(), recent = new RegExp('\\b(' + [yr, yr - 1, yr - 2].join('|') + ')\\b');
      const pick = (t, max) => { const S = String(t || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?؟])\s+/);
        const order = S.slice(0, 1).concat(S.slice(1).filter(x => recent.test(x)), S.slice(1).filter(x => !recent.test(x)));
        let out = ''; for (const x of order) { if ((out + ' ' + x).length > max) break; out = (out ? out + ' ' : '') + x; } return out || S[0].slice(0, max); };
      const intros = (host, part) => fetchJson('https://' + host + '/w/api.php?action=query&format=json&utf8=1&redirects=1&prop=extracts|info|langlinks&exintro=1&explaintext=1&inprop=url&lllang=en&' + part, null, RT)
        .then(j => Object.values(j && j.query && j.query.pages || {}).filter(p => p && p.extract).sort((a, b) => (a.index || 0) - (b.index || 0)));
      const articles = (async () => {
        if (o.news) return [];   // a price: the news only (Wikipedia has no prices, and its matches mislead)
        // one request: the top two articles of the search, each with its whole intro, its address and its English counterpart
        const P = (await intros(lang + '.wikipedia.org', 'generator=search&gsrlimit=2&gsrsearch=' + encodeURIComponent(wikiWords(q)))).slice(0, 2);
        const L = P.map(p => ({ title: p.title, text: pick(p.extract, 450), url: p.fullurl || (wikiHost + '/wiki/' + encodeURIComponent(p.title)) }));
        // an Arabic question: the English article of the top one too (fuller, and newer for the latest results)
        const en = lang === 'ar' && P[0] && Array.isArray(P[0].langlinks) && P[0].langlinks[0] && P[0].langlinks[0]['*'];
        if (en) { const E = await intros('en.wikipedia.org', 'titles=' + encodeURIComponent(en)).catch(() => []);
          if (E[0]) L.push({ title: E[0].title, text: pick(E[0].extract, 600), url: E[0].fullurl || 'https://en.wikipedia.org/wiki/' + encodeURIComponent(E[0].title) }); }
        return L;
      })();
      const news = (async () => {
        const rss = await fetchJson('https://news.google.com/rss/search?q=' + encodeURIComponent(q) + (lang === 'en' ? '&hl=en&gl=US&ceid=US:en' : '&hl=ar&gl=SA&ceid=SA:ar'),
          { headers: { 'User-Agent': UA, 'Accept': 'application/rss+xml, text/xml' } }, RT, true);
        const tag = (x, t) => { const m = new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>').exec(x); return m ? unXml(m[1]) : ''; };
        return (String(rss || '').match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 5).map(x => {
          const site = tag(x, 'source'), d = new Date(tag(x, 'pubDate'));
          let title = tag(x, 'title'); if (site && title.endsWith(' - ' + site)) title = title.slice(0, -(site.length + 3));
          return { title: title.slice(0, 160), site: site.slice(0, 60), date: isNaN(d) ? '' : d.toISOString().slice(0, 10), url: tag(x, 'link').slice(0, 300) };
        }).filter(n => n.title);
      })();
      const ddg = (async () => {
        const j = await fetchJson('https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&no_redirect=1&q=' + encodeURIComponent(q), null, RT);
        return j && (j.AbstractText || j.Answer) ? { title: j.Heading || q, text: String(j.AbstractText || j.Answer).slice(0, 400), url: j.AbstractURL || '' } : null;
      })();
      const [a, n, g] = await Promise.allSettled([articles, news, ddg]);
      const A = a.status === 'fulfilled' ? a.value : [], N = n.status === 'fulfilled' ? n.value : [], G = g.status === 'fulfilled' ? g.value : null;
      if (!A.length && !N.length && !G) { const why = [a, n, g].map(x => x.reason && x.reason.code).filter(Boolean)[0]; const e = new Error('nothing'); e.code = why && why !== 'empty' ? why : 'empty'; throw e; }
      const sources = [];
      if (A.length) sources.push({ name: 'Wikipedia (' + lang + ')', url: A[0].url });
      if (N.length) sources.push({ name: 'Google News', url: 'https://news.google.com/search?q=' + encodeURIComponent(q) });
      if (G) sources.push({ name: 'DuckDuckGo', url: G.url || 'https://duckduckgo.com/?q=' + encodeURIComponent(q) });
      return { data: { query: q, articles: A, news: N, answer: G || undefined, sources }, source: { name: sources.map(s => s.name).join(', '), url: sources[0].url } };
    }
  };

  return {
    SOURCES,
    state() { return { on: cfg.on !== false, search: cfg.search, searxUrl: cfg.searxUrl || '', searchers: Object.keys(SEARCHERS).map(k => ({ id: k, label: SEARCHERS[k] })), sources: Object.keys(SOURCES).map(k => ({ id: k, name: SOURCES[k].name })) }; },
    setConfig(o) {
      o = o || {};
      if (o.on != null) cfg.on = !!o.on;
      if (o.search != null) { if (!SEARCHERS[o.search]) return { ok: false, error: WEB_ERRORS.bad }; cfg.search = o.search; }
      if (o.searxUrl != null) { if (o.searxUrl !== '' && !okSearx(o.searxUrl)) return { ok: false, error: 'عنوان SearXNG يجب أن يبدأ بـ https://' }; cfg.searxUrl = o.searxUrl; }
      if (cfg.search === 'searxng' && !okSearx(cfg.searxUrl)) return { ok: false, error: 'اكتب عنوان SearXNG أوّلاً' };
      try { if (cfgFile) fs.writeFileSync(cfgFile, JSON.stringify(cfg), 'utf8'); } catch (e) { return { ok: false, error: String(e.message || e) }; }
      return Object.assign({ ok: true }, this.state());
    },
    /** One source, by name, with its values → {ok, data, source:{name,url}, cached} or {ok:false, code, error}. */
    async get(o) {
      o = o && typeof o === 'object' ? o : {};
      const k = typeof o.source === 'string' ? o.source : '', p = o.params && typeof o.params === 'object' ? o.params : {};
      if (!RUN[k]) return { ok: false, code: 'bad', error: WEB_ERRORS.bad };
      if (cfg.on === false) return { ok: false, code: 'off', error: WEB_ERRORS.off };
      const ck = k + '|' + (k === 'search' ? cfg.search + '|' : '') + JSON.stringify(Object.keys(p).sort().map(x => [x, p[x]]));
      const hit = cache[ck];
      if (hit && clock() - hit.t < SOURCES[k].ttl) return { ok: true, data: hit.v.data, source: hit.v.source, cached: true };
      try {
        const r = await RUN[k](p);
        if (!r) return { ok: false, code: 'bad', error: WEB_ERRORS.bad };
        cache[ck] = { t: clock(), v: r }; saveCache();
        return { ok: true, data: r.data, source: r.source };
      } catch (e) {
        const code = e && WEB_ERRORS[e.code] ? e.code : 'network';
        if (hit) return { ok: true, data: hit.v.data, source: hit.v.source, cached: true, stale: true };
        return { ok: false, code, error: WEB_ERRORS[code] };
      }
    }
  };
}

/** Open-Meteo's daily columns → one row a day. */
function dailyOf(j) {
  const d = j && j.daily || {}, t = d.time || [];
  return { timezone: j && j.timezone || null, days: t.map((day, i) => ({ date: day, tmax: pick(d.temperature_2m_max, i), tmin: pick(d.temperature_2m_min, i), rain: pick(d.precipitation_sum, i), wind: pick(d.wind_speed_10m_max, i), code: pick(d.weather_code, i) })) };
}
const pick = (a, i) => Array.isArray(a) && a[i] != null && isFinite(+a[i]) ? Math.round(+a[i] * 10) / 10 : null;
function placeKind(t) {
  if (/^(pastry|confectionery|chocolate)$/.test(t.shop || '') || t.amenity === 'ice_cream') return 'dessert';
  if (t.shop === 'bakery') return 'bakery';
  if (t.amenity === 'cafe' || t.shop === 'coffee') return /dessert|cake|donut|waffle|crepe|ice_cream/i.test(t.cuisine || '') ? 'dessert' : 'cafe';
  if (t.amenity === 'restaurant' || t.amenity === 'fast_food') return 'restaurant';
  if (t.shop === 'mall') return 'mall';
  if (t.shop === 'supermarket' || t.shop === 'deli') return 'supermarket';
  if (/^(school|college)$/.test(t.amenity || '')) return 'school';
  if (t.amenity === 'university') return 'university';
  if (t.amenity === 'hospital' || t.amenity === 'clinic') return 'hospital';
  if (t.amenity === 'place_of_worship') return 'mosque';
  if (t.leisure) return 'park';
  return 'other';
}
function metres(a, b, c, d) {
  const R = 6371000, x = (c - a) * Math.PI / 180, y = (d - b) * Math.PI / 180;
  const h = Math.sin(x / 2) ** 2 + Math.cos(a * Math.PI / 180) * Math.cos(c * Math.PI / 180) * Math.sin(y / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

module.exports = { makeWeb, SOURCES, SEARCHERS, WEB_ERRORS, cleanText, placeKind };
