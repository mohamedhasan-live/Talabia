'use strict';
/*
 * The app on a copy of this computer's records (a throwaway profile; nothing is written back), for the checks that
 * need the shop's real figures (test-follow, test-rs, test-speed, test-audit). Not a test itself.
 *
 *   const { runReal } = require('./real-app');
 *   runReal(async (ev) => { ... ev('page expression') ... })
 */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const J = JSON.stringify, sleep = (ms) => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 900) : '')); }
}
async function runReal(body) {
  if (!fs.existsSync(path.join(DATA, 'branches'))) { console.log('  SKIP  no records on this computer'); process.exit(0); }
  const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
  const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-real-'));
  const PORT = 9300 + Math.floor(Math.random() * 600);
  fs.cpSync(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'), { recursive: true });
  for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) fs.cpSync(path.join(DATA, f), path.join(PROFILE, f), { recursive: true });
  for (const f of ['workspace.json', 'company.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));
  // DAFTAR_EXE=…\Talabia.exe runs the packaged app instead of the dev one
  const EXE = process.env.DAFTAR_EXE || null;
  const T0 = Date.now();
  const proc = spawn(EXE || ELECTRON, (EXE ? [] : ['.']).concat(['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT]), { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let t = null; for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) {} if (!t) await sleep(500); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const wait = new Map(); const errs = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errs.push((d.exception && d.exception.description || d.text || '').slice(0, 300)); } });
  const send = (method, params) => { const n = ++id; return new Promise(res => { wait.set(n, res); ws.send(J({ id: n, method, params: params || {} })); }); };
  const ev = async (x) => { if (/^\(async function/.test(String(x).trim())) x = 'window.__evp=(' + x + ')';   // a promise held by the page is never collected half-way (CDP: 'Promise was collected')
    const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, timeout: 900000 }); if (!r.result) throw new Error('the page did not answer: ' + J(r.error || r).slice(0, 400)); if (r.result.exceptionDetails) throw new Error(J(r.result.exceptionDetails).slice(0, 1200)); return r.result.result.value; };
  try {
    await send('Runtime.enable');
    for (let i = 0; i < 160; i++) { if (await ev('!!(window.S&&S.ready&&S.ws)').catch(() => false)) break; await sleep(250); }
    console.log('     cold start: ' + (Date.now() - T0) + ' ms to a ready app');
    await sleep(1500);
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    const INIT = '(function(){ var g=document.getElementById("gate"); if(g) g.hidden=true; window.__w=function(ms){return new Promise(function(r){setTimeout(r,ms)})};' +
      ' window.__idle=async function(){ for(var i=0;i<400;i++){ var v=document.getElementById("anView"); if(!STAT_T&&!(v&&v.classList.contains("anBusy"))) break; await __w(5) } await new Promise(function(r){requestAnimationFrame(function(){requestAnimationFrame(r)})}) }; return 1 })()';
    const init = async () => { for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws)').catch(() => false)) break; await sleep(500); } await sleep(800); await ev(INIT); };
    await ev(INIT);
    await body(ev, send, init, PROFILE);
    check('no page errors', !errs.length, errs.slice(0, 3).join(' | '));
  } catch (e) { fail++; console.log('  FAIL  harness: ' + e.message); }
  finally { ws.close(); proc.kill(); await sleep(800); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {} }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
module.exports = { runReal, check, J };
