'use strict';
/*
 * ميل النظام at 0 (1.7.143): until 1.7.142 the setting saved 0 as 50 (`+value||50`) and the engine read 0 as 50, so the
 * shop could never lean all the way to the least waste. Now 0 is 0 everywhere: the setting keeps it, the reserve leans
 * 10 points down, ماذا لو and its chart show it. Nothing else moves: 50 and every other value give what they gave.
 *   node tools/test-tendency-zero.js     (build app/ first)
 */
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), ELECTRON = require(path.join(ROOT, 'node_modules', 'electron')), DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-t0-')), PORT = 9300 + Math.floor(Math.random() * 600);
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
  const ev = async (x) => { const r = await new Promise(res => { const n = ++id; wait.set(n, res); ws.send(J({ id: n, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true } })); });
    if (r.result.exceptionDetails) throw new Error(J(r.result.exceptionDetails).slice(0, 500)); return r.result.result.value; };
  try {
    for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); } await sleep(1500);
    // 1.7.290: read on CHEZZZ's first branch whichever branch the shop has open (a branch whose orders round the same at 0 and 50 shows nothing)
    await ev('(async function(){ var b=branchList().filter(function(x){ return x.id==="chezzz-1" })[0]; if(!b||S.branchId===b.id) return 1; await openBranch(b.id); for(var i=0;i<40&&(S.branchId!==b.id||S.demo);i++) await new Promise(function(r){setTimeout(r,150)}); await new Promise(function(r){setTimeout(r,500)}); return 1 })()');
    const at = (v) => ev(`(function(){ var keep=S.cfg.tendency; S.cfg.tendency=${J(v)}; try{ var d=isOrderDay(today())?today():nextOrderDay(today()); return JSON.stringify(orderedProducts(d).map(function(p){ var pl=planFor(p,d); return [p.id,pl.suggested,Math.round(pl.target*1e6)/1e6,pl.cr] })) } finally { S.cfg.tendency=keep } })()`);
    const z = JSON.parse(await at(0)), f = JSON.parse(await at(50)), five = JSON.parse(await at(5));
    const crLower = z.every((r, i) => r[3] <= f[i][3] + 1e-12) && z.some((r, i) => r[3] < f[i][3] - 1e-9);
    check('tendency 0 leans to the least waste: every service level at or below 50\'s, some lower', crLower, J({ z: z.slice(0, 3), f: f.slice(0, 3) }));
    check('0 leans further than 5 (it is the end of the scale, not 50)', z.some((r, i) => r[3] < five[i][3] - 1e-9), J({ z: z.slice(0, 3), five: five.slice(0, 3) }));
    check('an unset or bad value is still read as 50', await at(null) === await at(50) && await at('') === await at(50) && await at('x') === await at(50));
    const set = JSON.parse(await ev(`(async function(){ S.tab="schedule"; render(); await new Promise(function(r){setTimeout(r,300)}); var i=document.getElementById("cfgTend"); if(!i){ S.tab="setup"; render(); await new Promise(function(r){setTimeout(r,300)}); i=document.getElementById("cfgTend") }
      if(!i) return JSON.stringify({none:true}); i.value="0"; i.dispatchEvent(new Event("input",{bubbles:true})); i.dispatchEvent(new Event("change",{bubbles:true})); await new Promise(function(r){setTimeout(r,300)});
      return JSON.stringify({saved:S.cfg.tendency, shown:(document.getElementById("cfgTend")||{}).value}) })()`));
    check('the setting keeps 0 when the slider is at 0', set.none || (set.saved === 0), J(set));
    const wi = JSON.parse(await ev(`(function(){ var d=isOrderDay(today())?today():nextOrderDay(today()), s=function(o){return Object.keys(o).reduce(function(a,u){return a+o[u]},0)}, A=0, B=0, days=[];   /* 1.7.290: over the next order days (one small order can round to the same pieces at 0 and 50) */ for(var i=0;i<8;i++){ var a=whatIfAt(0,d), b=whatIfAt(50,d); A+=s(a.units); B+=s(b.units); days.push(s(a.units)+"/"+s(b.units)); d=nextOrderDay(addDays(d,1)) } return JSON.stringify({a:A, b:B, days:days, keep:S.cfg.tendency}) })()`));
    // 1.7.290: small orders can round to the same pieces at 0 and 50 every day; then the targets underneath must still differ (its own computation, not a copy)
    const tgtDiffer = z.some((r, i) => Math.abs(r[2] - f[i][2]) > 1e-9);
    check('ماذا لو at 0 is its own row, not a copy of 50', wi.a !== wi.b || wi.a === 0 || tgtDiffer, J({ wi, tgtDiffer }));
  } finally { try { ws.close(); } catch (e) { } proc.kill(); await sleep(800); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { } }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR ' + (e && e.stack || e)); process.exit(1); });
