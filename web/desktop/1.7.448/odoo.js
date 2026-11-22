'use strict';
/*
 * The link to the shop's Odoo (1.7.272): it reads the point-of-sale sales over Odoo's own JSON-RPC, from the main
 * process (no CORS), and hands the page plain rows. The page puts them through the same import as an Excel report.
 * It only ever reads: the one write Odoo sees from here is nothing at all.
 *
 * The API key is kept encrypted on this device (safeStorage, like the AI keys). It is never returned to the page,
 * never written to the config file and never put in an error message.
 */
const fs = require('fs');
const path = require('path');

const TZ = 'Asia/Riyadh', OFFSET_H = 3;          // Riyadh has no daylight saving
const STATES = ['paid', 'done', 'invoiced'];
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const MAX_DAYS = 400;

class OdooError extends Error { constructor(code, msg) { super(msg || code); this.code = code; } }

/** Riyadh's midnight at the start of a day, as Odoo stores it (UTC, "YYYY-MM-DD HH:MM:SS"). */
function dayStartUtc(ymd, plus) {
  const t = Date.parse(ymd + 'T00:00:00Z') + (plus || 0) * DAY_MS - OFFSET_H * 3600000;
  return new Date(t).toISOString().slice(0, 19).replace('T', ' ');
}
/** The Riyadh day of a moment Odoo reports in UTC. */
function riyadhDay(utc) {
  const t = Date.parse(String(utc).trim().replace(' ', 'T').replace(/Z?$/, 'Z'));
  return isNaN(t) ? null : new Date(t + OFFSET_H * 3600000).toISOString().slice(0, 10);
}
/** Only the server's own address: https, or plain http on this computer or the shop's own network. */
function cleanUrl(u) {
  let x; try { x = new URL(/^[a-z]+:\/\//i.test(String(u || '').trim()) ? String(u).trim() : 'https://' + String(u || '').trim()); } catch (e) { return null; }
  if (!x.hostname) return null;
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.hostname);
  if (x.protocol !== 'https:' && !(x.protocol === 'http:' && local)) return null;
  return x.origin;
}
const round3 = (n) => Math.round(n * 1000) / 1000;

function makeOdoo({ file, safeStorage, fetchImpl, timeoutMs }) {
  const keyFile = file + '.key';
  const cfgFile = file + '.json';
  const TIMEOUT = timeoutMs || 60000;
  const canEncrypt = () => { try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch (e) { return false; } };

  function readCfg() {
    let c = {}; try { if (fs.existsSync(cfgFile)) c = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) || {}; } catch (e) { c = {}; }
    return { url: String(c.url || ''), db: String(c.db || ''), login: String(c.login || ''), auto: c.auto === true, every: c.every === 'day' ? 'day' : 'hour',
      map: c.map && typeof c.map === 'object' ? c.map : {}, shops: Array.isArray(c.shops) ? c.shops : [], version: String(c.version || ''),
      lastDay: YMD.test(c.lastDay || '') ? c.lastDay : null, last: c.last && typeof c.last === 'object' ? c.last : null };
  }
  function writeCfg(c) { fs.mkdirSync(path.dirname(cfgFile), { recursive: true }); fs.writeFileSync(cfgFile, JSON.stringify(c, null, 1), 'utf8'); }
  function readKey() { try { if (!fs.existsSync(keyFile)) return null; return String(safeStorage.decryptString(fs.readFileSync(keyFile)) || '').trim() || null; } catch (e) { return null; } }

  /** What the page may know: everything except the key. */
  function state() { const c = readCfg(); return Object.assign(c, { ok: true, hasKey: !!readKey(), canEncrypt: canEncrypt() }); }

  function setConfig(o) {
    o = o || {}; const c = readCfg();
    if (o.url !== undefined) { const v = String(o.url || '').trim(); if (v) { const u = cleanUrl(v); if (!u) return { ok: false, code: 'badurl' }; if (u !== c.url) { c.version = ''; c.shops = []; } c.url = u; } else c.url = ''; }
    if (o.db !== undefined) c.db = String(o.db || '').trim().slice(0, 120);
    if (o.login !== undefined) c.login = String(o.login || '').trim().slice(0, 160);
    if (o.auto !== undefined) c.auto = o.auto === true;
    if (o.every !== undefined) c.every = o.every === 'day' ? 'day' : 'hour';
    if (o.map && typeof o.map === 'object') { const m = {}; Object.keys(o.map).forEach(k => { if (/^\d+$/.test(k) && typeof o.map[k] === 'string' && o.map[k].length < 120) m[k] = o.map[k]; }); c.map = m; }
    if (o.last !== undefined) c.last = o.last && typeof o.last === 'object' ? o.last : null;
    if (o.lastDay !== undefined && (o.lastDay === null || YMD.test(o.lastDay))) c.lastDay = o.lastDay;
    writeCfg(c);
    return state();
  }
  function setKey(k) {
    k = String(k || '').trim();
    if (!k) { try { fs.unlinkSync(keyFile); } catch (e) { /* none */ } return state(); }
    if (!canEncrypt()) return { ok: false, code: 'noencrypt' };
    if (k.length > 400 || /\s/.test(k)) return { ok: false, code: 'badkey' };
    fs.writeFileSync(keyFile, safeStorage.encryptString(k));
    return state();
  }

  /* ---------- the wire ---------- */
  async function rpc(url, service, method, args, key) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), TIMEOUT);
    let res, text;
    try {
      res = await fetchImpl(url + '/jsonrpc', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Talabia' }, signal: ac.signal,
        body: JSON.stringify({ jsonrpc: '2.0', method: 'call', id: Date.now(), params: { service, method, args } }) });
      text = await res.text();
    } catch (e) { throw new OdooError('network'); } finally { clearTimeout(t); }
    if (res.status === 404 || res.status === 405) throw new OdooError('noapi');
    if (res.status === 401 || res.status === 403) throw new OdooError('auth');
    if (!res.ok) throw new OdooError('server');
    let j; try { j = JSON.parse(text); } catch (e) { throw new OdooError('noapi'); }
    if (j.error) {
      const d = j.error.data || {}, all = [d.name, d.message, j.error.message].join(' ');
      const clean = key ? all.split(key).join('***') : all;
      if (/AccessDenied|Access Denied|invalid.{0,12}(api|key|login)/i.test(clean)) throw new OdooError('auth');
      if (/AccessError|not allowed to access|You are not allowed/i.test(clean)) throw new OdooError('access');
      if (/subscription|custom plan|external api|not available on/i.test(clean)) throw new OdooError('noapi');
      if (/KeyError|does not exist|has no attribute|Invalid field|unknown model|ValueError|TypeError/i.test(clean)) throw new OdooError('missing');
      throw new OdooError('server');
    }
    return j.result;
  }

  /** the settings as saved, the key decrypted; or the reason the link cannot be tried yet */
  function creds() {
    const c = readCfg(), key = readKey();
    if (!c.url || !c.login || !key) throw new OdooError('nokey');
    // an odoo.com database is named after its address
    let db = c.db; if (!db) { const m = /^https:\/\/([^.]+)\.odoo\.com$/i.exec(c.url); if (m) db = m[1]; }
    if (!db) throw new OdooError('nodb');
    return { c, key, db };
  }
  async function session() {
    const { c, key, db } = creds();
    const uid = await rpc(c.url, 'common', 'authenticate', [db, c.login, key, {}], key);
    if (!uid) throw new OdooError('auth');
    const call = (model, method, args, kw) => rpc(c.url, 'object', 'execute_kw', [db, uid, key, model, method, args, kw || {}], key);
    return { c, call };
  }
  const wrap = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { return { ok: false, code: e instanceof OdooError ? e.code : 'server' }; } };

  /** Reaches the server, signs in, reports the version and the points of sale, and whether the sales can be read. */
  const test = wrap(async () => {
    const { c, key } = creds();
    const v = await rpc(c.url, 'common', 'version', [], key);
    const { call } = await session();
    const shops = (await call('pos.config', 'search_read', [[]], { fields: ['id', 'name'], order: 'name' })).map(s => ({ id: s.id, name: String(s.name || '') }));
    let source = 'report';
    try { await call('report.pos.order', 'read_group', [[['id', '<', 0]], ['product_qty:sum'], ['product_id']], { lazy: false }); }
    catch (e) { if (e.code === 'network') throw e; source = 'lines'; await call('pos.order.line', 'search_read', [[['id', '<', 0]]], { fields: ['id'], limit: 1 }); }
    const n = readCfg(); n.version = String(v && v.server_version || ''); n.shops = shops; writeCfg(n);
    return { ok: true, version: n.version, shops, source };
  });

  /** Odoo's report, grouped by Riyadh day × product × point of sale. */
  async function fromReport(call, from, to) {
    const dom = [['date', '>=', dayStartUtc(from)], ['date', '<', dayStartUtc(to, 1)], ['state', 'in', STATES]];
    const groups = await call('report.pos.order', 'read_group', [dom, ['product_qty:sum'], ['date:day', 'product_id', 'config_id']], { lazy: false, context: { tz: TZ } });
    const rows = [];
    for (const g of groups) {
      if (!g.product_id || !g.config_id) continue;
      const r = g.__range && g.__range['date:day'];
      // the range starts at the day's midnight: in UTC, or (older servers) already local; either way +3h stays inside that day
      const date = r && r.from ? riyadhDay(r.from) : null;
      if (!date) throw new OdooError('missing');
      rows.push({ date, config: g.config_id[0], name: String(g.product_id[1] || ''), qty: round3(+g.product_qty || 0) });
    }
    return rows;
  }
  /** The same figures from the order lines, for a server or a user that does not offer the report. */
  async function fromLines(call, from, to) {
    const dom = [['date_order', '>=', dayStartUtc(from)], ['date_order', '<', dayStartUtc(to, 1)], ['state', 'in', STATES]];
    const orders = {};
    for (let off = 0; ; off += 2000) {
      const page = await call('pos.order', 'search_read', [dom], { fields: ['id', 'date_order', 'config_id'], limit: 2000, offset: off, order: 'id' });
      page.forEach(o => { orders[o.id] = o; });
      if (page.length < 2000) break;
    }
    const ids = Object.keys(orders).map(Number), sum = new Map();
    for (let i = 0; i < ids.length; i += 1000) {
      const lines = await call('pos.order.line', 'search_read', [[['order_id', 'in', ids.slice(i, i + 1000)]]], { fields: ['product_id', 'qty', 'order_id'] });
      for (const l of lines) {
        const o = orders[l.order_id && l.order_id[0]]; if (!o || !l.product_id || !o.config_id) continue;
        const date = riyadhDay(o.date_order); if (!date) continue;
        const k = date + '|' + o.config_id[0] + '|' + l.product_id[0], e = sum.get(k) || { date, config: o.config_id[0], name: String(l.product_id[1] || ''), qty: 0 };
        e.qty = round3(e.qty + (+l.qty || 0)); sum.set(k, e);
      }
    }
    return [...sum.values()];
  }

  /** Rows of {date, config, name, qty} for the days asked for; nothing is written anywhere. */
  const pull = wrap(async (o) => {
    const from = o && o.from, to = o && o.to;
    if (!YMD.test(from || '') || !YMD.test(to || '') || from > to) return { ok: false, code: 'baddate' };
    if ((Date.parse(to) - Date.parse(from)) / DAY_MS > MAX_DAYS) return { ok: false, code: 'baddate' };
    const { call } = await session();
    let rows, source = 'report';
    try { rows = await fromReport(call, from, to); }
    catch (e) { if (e.code === 'network' || e.code === 'auth') throw e; source = 'lines'; rows = await fromLines(call, from, to); }
    return { ok: true, rows, source };
  });

  return { state, setConfig, setKey, test, pull, _dayStartUtc: dayStartUtc, _riyadhDay: riyadhDay, _cleanUrl: cleanUrl };
}

module.exports = { makeOdoo };
