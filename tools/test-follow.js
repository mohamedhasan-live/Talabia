'use strict';
/*
 * 1.7.267 (owner): the Pulse KPIs, the trend card and the smart summary follow the chosen period.
 * On a copy of this computer's records (a throwaway profile; nothing is written back), at branch level.
 *
 *   node tools/test-follow.js
 */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-follow-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 600) : '')); }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms)), J = JSON.stringify;
if (!fs.existsSync(path.join(DATA, 'branches'))) { console.log('  SKIP  no records on this computer'); process.exit(0); }
fs.cpSync(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'), { recursive: true });
for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) fs.cpSync(path.join(DATA, f), path.join(PROFILE, f), { recursive: true });
for (const f of ['workspace.json', 'company.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));

const RUN = `(async function(){
  var w=function(ms){return new Promise(function(r){setTimeout(r,ms)})}; var g=document.getElementById("gate"); if(g) g.hidden=true;
  var errs=[]; window.addEventListener("error",function(e){errs.push(e.message)});
  S.tab="stats"; AN.lv="branch"; render(); await w(1500);
  var idle=async function(){ for(var i=0;i<60;i++){ var v=document.getElementById("anView"); if(!STAT_T&&!(v&&v.classList.contains("anBusy"))) return; await w(100) } };
  var read=async function(k){ var b=document.querySelector('.statPreset[data-k="'+k+'"]'); if(!b) return {missing:k}; b.click(); await w(100); await idle();
    var rng=statRange(), D=chartData(rng,null), R=insightRange(rng), pl=chProducts(null), t=0;
    R.dates.forEach(function(x){ var d=chDay(pl,x); if(d.any) t+=d.q });
    var T=periodTrend(rng);
    return {from:R.from,to:R.to, kpi:D.empty?null:Math.round((D.kpis[0].v!=null?D.kpis[0].v:(D.kpis[0].byUnit||[]).reduce(function(a,x){return a+x.v},0))), label:D.empty?'':D.kpis[0].label, total:Math.round(t), all:D.pp&&D.pp.all,
      trendHint:T.P.all?'all':'period', smart:(smartSummary(rng).match(/مبيعات الفرع[^<]*/)||[''])[0]} };
  var m1=await read('m1'), m0=await read('m0'), w0=await read('w0');
  var p0=document.querySelector('.statPeriod[data-p="0"]'); if(p0){ p0.click(); await w(100); await idle() }
  var D=chartData(statRange(),null), all={label:D.kpis[0].label, all:D.pp.all};
  return JSON.stringify({m1:m1,m0:m0,w0:w0,all:all,errs:errs});
})()`;

(async () => {
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let t = null; for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) {} if (!t) await sleep(500); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const wait = new Map(); ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
  const ev = async (x) => { const n = ++id; const r = await new Promise(res => { wait.set(n, res); ws.send(J({ id: n, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true, timeout: 600000 } })); }); if (r.result.exceptionDetails) throw new Error(J(r.result.exceptionDetails).slice(0, 800)); return r.result.result.value; };
  try {
    for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws)').catch(() => false)) break; await sleep(500); }
    await sleep(1500);
    { const n0 = ++id; await new Promise(res => { wait.set(n0, res); ws.send(J({ id: n0, method: 'Emulation.setDeviceMetricsOverride', params: { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false } })); }); }
    await ev('(async function(){ if(commonUnit(chProducts(null))) return S.branchId; var L=branchList().slice().sort(function(a,b){ return (b.id==="chezzz-1")-(a.id==="chezzz-1") }); for(var b of L){ if(b.id===S.branchId) continue; await openBranch(b.id); for(var i=0;i<40&&(S.branchId!==b.id||S.demo);i++) await new Promise(function(r){setTimeout(r,150)}); await new Promise(function(r){setTimeout(r,400)}); if(commonUnit(chProducts(null))) return b.id } return S.branchId })()'); await sleep(600);   // 1.7.290: a branch whose items share one unit (a mixed one has no single total, by rule)
    const R = JSON.parse(await ev(RUN)); const { m1, m0, all } = R;
    console.log(J({ m1, m0, w0: R.w0, all }));
    check('last month: Pulse sales = the period total (' + m1.kpi + ' / ' + m1.total + ')', m1.kpi === m1.total);
    check('this month: Pulse sales = the period total (' + m0.kpi + ' / ' + m0.total + ')', m0.kpi === m0.total);
    check('Pulse sales change between last month and this month', m1.kpi !== m0.kpi);
    check('label says in the period, not last 7 days', /في الفترة/.test(m1.label), m1.label);
    check('trend card compares the period with the days before it', m1.trendHint === 'period');
    check('smart summary speaks of the period: ' + m1.smart, !m1.smart || /في الفترة/.test(m1.smart));
    check('whole record keeps the last 7 days with a label saying so', all.all && /آخر 7 أيام/.test(all.label), all.label);
    check('no page errors', !R.errs.length, R.errs.slice(0, 2).join(' | '));
  } catch (e) { fail++; console.log('  FAIL  harness: ' + e.message); }
  finally { ws.close(); proc.kill(); await sleep(800); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {} }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
