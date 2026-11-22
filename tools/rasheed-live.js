'use strict';
/*
 * رشيد live (1.7.127): real questions through the owner's real service (his key stays encrypted for this Windows user),
 * on a temporary COPY of the records. Prints each answer, the tools he asked for and how much was sent.
 *   node tools/rasheed-live.js ["سؤال" ...]          (no questions = the standard set)
 *   RS_PROBE=1 → only lists the biggest fallers per branch with data (to pick a real "why did it drop" question)
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-rlive-'));
const PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;

fs.cpSync(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'), { recursive: true });
for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) fs.cpSync(path.join(DATA, f), path.join(PROFILE, f), { recursive: true });
for (const f of ['workspace.json', 'company.json', 'Local State', 'ai-config.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));
for (const f of fs.readdirSync(DATA).filter(f => /^ai-key.*\.bin$/.test(f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));

if (process.env.RS_MODEL) fs.writeFileSync(path.join(PROFILE, 'ai-config.json'), J(Object.assign({ provider: process.env.RS_PROVIDER || 'groq', model: process.env.RS_MODEL, fallback: false }, process.env.RS_REASON ? { reasoning: process.env.RS_REASON } : {})));

const QUESTIONS =process.argv.slice(2).length ? process.argv.slice(2) : [
  'إيه أحسن وأوحش صنف الأسبوع اللي فات في كل فرع؟',
  'ليه الكرواسون قل؟',
  'إيه أكتر ساعة فيها بيع؟',
  'الطلبية الجاية في تشيززز النرجس فيها إيه؟'
];

async function cdpConnect() {
  let t = null;
  for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) { /* booting */ } if (!t) await sleep(500); }
  if (!t) throw new Error('the app never exposed a debuggable page');
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  let id = 0; const wait = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
  const ev = async (expr) => { const n = ++id; const r = await new Promise(res => { wait.set(n, res); ws.send(J({ id: n, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true, timeout: 600000 } })); });
    if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || J(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
  return { ev, close: () => ws.close() };
}

(async () => {
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore' });
  let cdp;
  const out = [];
  try {
    cdp = await cdpConnect();
    for (let i = 0; i < 80; i++) { if (await cdp.ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); }
    await sleep(1500);
    if (process.env.RS_PROBE) {
      console.log(await cdp.ev(`(async function(){ var o=[]; for(var id of ["caneles-1","chezzz-1"]){ var r=await RS.run("change",{branch:id,days:7}); o.push(id+": "+JSON.stringify({fallers:r.fallers, branch:r.branchChangePct})) } return o.join("\\n") })()`));
      return;
    }
    await cdp.ev('S.aiState=null; aiLoadState(); 1');
    for (let i = 0; i < 40; i++) { if (await cdp.ev('!!(S.aiState&&S.aiState.enabled)').catch(() => false)) break; await sleep(250); }
    const st = await cdp.ev('JSON.stringify({p:S.aiState.provider, m:S.aiState.model, on:S.aiState.enabled})');
    console.log('service: ' + st + '\n');
    for (const q of QUESTIONS) {
      const t0 = Date.now();
      const r = JSON.parse(await cdp.ev(`(async function(){ S.asst=[]; await asstPost(${J(q)}); for(var i=0;i<600&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,100)});
        return JSON.stringify({a:S.asst[S.asst.length-1].text, log:RS_LOG[RS_LOG.length-1]||null}) })()`));
      const row = { q, answer: r.a, ms: Date.now() - t0, tools: r.log ? r.log.tools.map((n, i) => n + J(r.log.args[i])) : [], sent: r.log ? r.log.sent : null, steps: r.log ? r.log.steps : null, tokens: r.log ? r.log.tokens : null, provider: r.log && r.log.provider, model: r.log && r.log.model, mode: r.log && r.log.mode, fellBack: r.log && r.log.fellBack };
      out.push(row);
      console.log('Q: ' + q + '\nA: ' + r.a + '\n   tools: ' + row.tools.join(' , ') + '\n   sent: ' + row.sent + ' chars (' + row.tokens + ' tokens) in ' + row.steps + ' steps, ' + Math.round(row.ms / 1000) + ' s, ' + row.provider + ' ' + row.model + ' ' + row.mode + (row.fellBack ? ' (fell back from ' + row.fellBack + ')' : '') + '\n');
      await sleep(Number(process.env.RS_GAP || 15000));
    }
    const dir = path.join(ROOT, 'reports', 'rasheed-live-' + new Date().toISOString().slice(0, 10));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'answers-' + Date.now() + '.json'), J(out, null, 1), 'utf8');
  } finally {
    try { cdp && cdp.close(); } catch (e) { /* closing */ }
    proc.kill(); await sleep(800);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  }
})().catch(e => { console.error('\nERROR: ' + (e && e.stack || e)); process.exit(1); });
