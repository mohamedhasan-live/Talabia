'use strict';
/*
 * A stand-in Odoo for the tests: the JSON-RPC calls the app makes, answered the way Odoo answers them
 * (read_group with __range and display names, pos.order / pos.order.line for the fallback).
 *   const m = await startOdoo({ key, shops:[{id,name}], lines:[{date,config,name,qty,hour?,state?}] })
 *   m.url, m.calls, m.bodies, m.setOption({noReport:true, down:true}), m.close()
 * A line's date is the Riyadh day; hour (default 12) its Riyadh hour.
 */
const http = require('http');

const pad = (n) => String(n).padStart(2, '0');
/** The moment of a line, as Odoo stores it: UTC. */
function utc(date, hour) { return new Date(Date.parse(date + 'T' + pad(hour == null ? 12 : hour) + ':00:00Z') - 3 * 3600000).toISOString().slice(0, 19).replace('T', ' '); }
const STATES = ['paid', 'done', 'invoiced'];

function startOdoo(opts) {
  const o = Object.assign({ db: 'shop', login: 'sync@shop.sa', key: 'k', uid: 7, version: '18.0+e', shops: [], lines: [] }, opts);
  const flags = {}; const calls = []; const bodies = [];
  const prods = new Map(); let pid = 100;
  const pidOf = (name) => { if (!prods.has(name)) prods.set(name, ++pid); return prods.get(name); };
  const shop = (id) => { const s = o.shops.find(x => x.id === id); return [id, s ? s.name : 'POS']; };
  const lineUtc = (l) => utc(l.date, l.hour);
  const live = () => o.lines.filter(l => STATES.includes(l.state || 'paid'));
  const inDom = (dom, field) => (l) => dom.every(([f, op, v]) => {
    if (f === field) { const t = lineUtc(l); return op === '>=' ? t >= v : t < v; }
    if (f === 'state') return v.includes(l.state || 'paid');
    return true;
  });
  const err = (name, message) => ({ error: { code: 200, message: 'Odoo Server Error', data: { name, message } } });

  function object(model, method, args, kw) {
    if (flags.noReport && model === 'report.pos.order') return err('odoo.exceptions.AccessError', 'You are not allowed to access this document');
    if (model === 'pos.config' && method === 'search_read') return { result: o.shops.map(s => ({ id: s.id, name: s.name })) };
    if (model === 'report.pos.order' && method === 'read_group') {
      const dom = args[0], by = args[2];
      if (!by.includes('date:day')) return { result: [] };
      if (!(kw.context && kw.context.tz === 'Asia/Riyadh')) return err('ValueError', 'expected the shop timezone');
      const g = new Map();
      live().filter(inDom(dom, 'date')).forEach(l => { const k = l.date + '|' + l.config + '|' + l.name, e = g.get(k) || { date: l.date, config: l.config, name: l.name, qty: 0 }; e.qty += l.qty; g.set(k, e); });
      return { result: [...g.values()].map(e => {
        const from = utc(e.date, 0);
        return { 'date:day': e.date, product_id: [pidOf(e.name), e.name], config_id: shop(e.config), product_qty: e.qty, __count: 1, __range: { 'date:day': { from, to: utc(e.date, 24) } }, __domain: [] };
      }) };
    }
    if (model === 'pos.order' && method === 'search_read') {
      const list = live().filter(inDom(args[0], 'date_order')).map((l) => ({ id: o.lines.indexOf(l) + 1, date_order: lineUtc(l), config_id: shop(l.config) }));
      const off = kw.offset || 0;
      return { result: list.slice(off, off + (kw.limit || list.length)) };
    }
    if (model === 'pos.order.line' && method === 'search_read') {
      const dom = args[0]; if (dom[0] && dom[0][0] === 'id') return { result: [] };
      const ids = dom[0][2];
      return { result: ids.map(id => { const l = o.lines[id - 1]; return { id, product_id: [pidOf(l.name), l.name], qty: l.qty, order_id: [id, 'Order ' + id] }; }) };
    }
    return err('KeyError', 'unknown ' + model + '.' + method);
  }

  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
      bodies.push(raw);
      const send = (j, status) => { res.writeHead(status || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(Object.assign({ jsonrpc: '2.0', id: 1 }, j))); };
      if (flags.down) { res.destroy(); return; }
      if (flags.status) { send({}, flags.status); return; }
      if (req.url !== '/jsonrpc') { send({}, 404); return; }
      let p; try { p = JSON.parse(raw).params; } catch (e) { send({}, 400); return; }
      calls.push(p.service + '.' + p.method + (p.service === 'object' ? ':' + p.args[3] + '.' + p.args[4] : ''));
      if (p.service === 'common' && p.method === 'version') { send({ result: { server_version: o.version, server_serie: o.version } }); return; }
      if (p.service === 'common' && p.method === 'authenticate') { const [db, login, key] = p.args; send({ result: db === o.db && login === o.login && key === o.key ? o.uid : false }); return; }
      if (p.service === 'object' && p.method === 'execute_kw') {
        const [db, uid, key, model, method, a, kw] = p.args;
        if (db !== o.db || uid !== o.uid || key !== o.key) { send(err('odoo.exceptions.AccessDenied', 'Access Denied')); return; }
        send(object(model, method, a, kw || {})); return;
      }
      send(err('KeyError', 'unknown service'));
    });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({
    url: 'http://127.0.0.1:' + server.address().port, calls, bodies, options: o,
    setOption: (x) => Object.assign(flags, x), close: () => new Promise(z => { server.closeAllConnections && server.closeAllConnections(); server.close(() => z()); })
  })));
}
module.exports = { startOdoo };
