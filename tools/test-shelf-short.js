'use strict';
/*
 * Short shelf life, the owner's way (1.7.137), hidden, on a COPY of the records:
 *   - every product and material card says its shelf life; 20 days or fewer (the threshold) = «مقيّد بالصلاحية»
 *   - the threshold sits on the Items screen; each item may choose for itself under its shelf life:
 *       تلقائي (the threshold), قصيرة (always tagged), ليست قصيرة (only a real cut is tagged)
 *   - the choice is kept with the item (saved), and nothing of the order changes
 *   node tools/test-shelf-short.js     (build app/ first)
 */
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), ELECTRON = require(path.join(ROOT, 'node_modules', 'electron')), DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-shs-')), PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise(r => setTimeout(r, ms)), J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d ? '  <- ' + String(d).slice(0, 600) : '')); } };
fs.cpSync(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'), { recursive: true });
for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) fs.cpSync(path.join(DATA, f), path.join(PROFILE, f), { recursive: true });
for (const f of ['workspace.json', 'company.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));
(async () => {
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let t = null; for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) { } if (!t) await sleep(500); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r)); let id = 0; const wait = new Map();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
  const ev = async (x) => { const r = await new Promise(res => { const n = ++id; wait.set(n, res); ws.send(J({ id: n, method: 'Runtime.evaluate', params: { expression: 'window.REC_VIEW_FORCE="table";' + x, awaitPromise: true, returnByValue: true } })); });
    if (r.result.exceptionDetails) throw new Error(J(r.result.exceptionDetails).slice(0, 500)); return r.result.result.value; };
  try {
    for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); }
    await sleep(1500);
    const SNAP = `(function(){ var d=isOrderDay(today())?today():nextOrderDay(today()), o=[]; orderedProducts(d).forEach(function(p){ var pl=planFor(p,d); o.push([p.id,pl.suggested,pl.target]) }); return JSON.stringify(o) })()`;
    const pick = JSON.parse(await ev(`(function(){ var d=isOrderDay(today())?today():nextOrderDay(today());
      /* 1.7.290: the shop may have no long-life item today; on this copy one item is given a year of shelf life so the rule can be seen */
      var hasLong=activeProducts().some(function(p){ return !p.mto&&+p.shelfLife>20&&!shelfHold(p,planFor(p,d)) });
      if(!hasLong){ var shorts=activeProducts().filter(function(p){ return !p.mto&&+p.shelfLife>0&&+p.shelfLife<=20&&shelfHold(p,planFor(p,d))==="short" }), keepOne=shorts[0];
        /* each other item in turn gets a year of shelf life, until one is held back by nothing (a slow mover is still held by its pace) */
        var C=activeProducts().filter(function(p){ return !p.mto&&p!==keepOne });
        for(var ci=0;ci<C.length;ci++){ var c=C[ci], was=[c.shelfLife,c.shortShelf]; c.shelfLife=365; c.shortShelf=undefined; FC_MEMO=null; if(typeof STAT_KEEP!=="undefined") STAT_KEEP=null; if(!shelfHold(c,planFor(c,d))) break; c.shelfLife=was[0]; c.shortShelf=was[1] } }
      var L=activeProducts().filter(function(p){return !p.mto}).map(function(p){ return {id:p.id, name:p.name, shelf:+p.shelfLife, hold:shelfHold(p,planFor(p,d))} });
      return JSON.stringify({short:L.filter(function(x){return x.shelf<=20&&x.hold==="short"})[0]||null, long:L.filter(function(x){return x.shelf>20&&!x.hold})[0]||null, threshold:shelfShortDays()}) })()`));
    const before = await ev(SNAP);
    check('20 days or fewer: the item is «مقيّد بالصلاحية» by itself (threshold 20)', pick.threshold === 20 && pick.short, J(pick));
    check('a long-life item that nothing holds back is not', !!pick.long, J(pick));
    const scr = JSON.parse(await ev(`(function(){ S.tab="items"; render(); var b=document.querySelector('[data-isec="products"],.itemSec'); if(b&&!document.getElementById("itTableWrap")) b.click();
      var picks=document.querySelectorAll("select.itShort").length, opts=[].map.call((document.querySelector("select.itShort")||{options:[]}).options,function(o){return o.textContent});
      // the threshold is a setting now (1.7.261): الإعدادات ← الطلبية والتوقّع; the Items screen leads there
      var lead=!!document.querySelector('[data-gopane="schedule:lean"]'); S.tab="schedule"; render();
      return JSON.stringify({field:!!document.getElementById("cfgShelfShort"), val:(document.getElementById("cfgShelfShort")||{}).value, picks:picks, opts:opts, lead:lead}) })()`));
    check('the threshold is in the supply plan (الطلبية والتوقّع), set to 20, and the Items screen leads to it', scr.field && scr.val === '20' && scr.lead, J(scr));
    await ev('S.tab="items"; render(); 1'); await sleep(300);   // the items' own choices are on the Items screen
    check('each item has its own choice under its shelf life: تلقائي / قصيرة / ليست قصيرة', scr.picks > 3 && scr.opts.length === 3 && /تلقائي/.test(scr.opts[0]) && /قصيرة/.test(scr.opts[1]) && /ليست قصيرة/.test(scr.opts[2]), J(scr));
    const set = (pid, v) => ev(`(function(){ var s=document.querySelector('select.itShort[data-id="${pid}"]'); if(!s) return "no select"; s.value="${v}"; s.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()`);
    const holdOf = (pid) => ev(`(function(){ var d=isOrderDay(today())?today():nextOrderDay(today()), p=S.products.filter(function(x){return x.id==="${pid}"})[0]; return JSON.stringify({own:p.shortShelf===undefined?null:p.shortShelf, hold:shelfHold(p,planFor(p,d))}) })()`);
    await set(pick.long.id, 'y'); await sleep(600);
    let h = JSON.parse(await holdOf(pick.long.id));
    check('قصيرة on a long-life item: it is «مقيّد بالصلاحية» now, and the choice is kept with it', h.own === true && h.hold === 'short', J(h));
    await ev('S.tab="items"; render(); 1'); await sleep(300);
    await set(pick.short.id, 'n'); await sleep(600);
    h = JSON.parse(await holdOf(pick.short.id));
    check('ليست قصيرة on a short one: not tagged unless its shelf life really cuts the quantity', h.own === false && (h.hold === null || h.hold === 'cut'), J(h));
    await ev('S.tab="items"; render(); 1'); await sleep(300);
    await set(pick.long.id, 'a'); await set(pick.short.id, 'a'); await sleep(600);
    const back = JSON.parse(await holdOf(pick.long.id)), back2 = JSON.parse(await holdOf(pick.short.id));
    check('تلقائي: back to the threshold, the choice gone from the item', back.own === null && !back.hold && back2.own === null && back2.hold === 'short', J({ back, back2 }));
    await ev('S.tab="schedule"; render(); 1'); await sleep(300);
    await ev(`(function(){ var i=document.getElementById("cfgShelfShort"); i.value="5"; i.dispatchEvent(new Event("input",{bubbles:true})); return 1 })()`); await sleep(800);
    const t5 = JSON.parse(await ev(`JSON.stringify({th:shelfShortDays(), saved:S.cfg.shelfShortDays})`));
    check('the threshold changes from the supply plan and is kept', t5.th === 5 && t5.saved === 5, J(t5));
    check('none of it changes the order', await ev(SNAP) === before, '');
  } finally { try { ws.close(); } catch (e) { } proc.kill(); await sleep(800); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { } }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR ' + (e && e.stack || e)); process.exit(1); });
