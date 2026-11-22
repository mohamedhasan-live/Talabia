'use strict';
/*
 * 1.7.253 (owner): one rule for every reading in the app, now and for any card added later
 *   - every reading (.anSay, .pane-hero-say, .chSay) is laid out as short lines (.sayList), even a single sentence
 *   - any other explanation of two sentences or more (p.muted, p.hint, div.hint, a banner) is split into lines too
 *   - the readings share one look (the same box, edge and size)
 * Walks every screen and every level of the sales analysis with every section opened, on a copy of this computer's
 * records (a throwaway profile; nothing is written back). A new card that skips the rule fails here.
 *
 *   node tools/test-readings.js
 */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-read-'));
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

const SCAN = `(async function(){
  var w=function(ms){return new Promise(function(r){setTimeout(r,ms)})}; var g=document.getElementById("gate"); if(g) g.hidden=true;
  var errs=[]; window.addEventListener("error",function(e){errs.push(e.message)});
  var bad=[], seen=0, looks={}, words=[];
  // exaggeration, figures of speech, and the app talking about itself
  var WORDS=/الحصان|الرابح|ذهبي|ذهبية|استراتيجي|مذهل|هائل|ضخم|قفز|انفجار|صاروخ|بصمة|نبض|استشراف|القصوى|الكبرى|ممتاز جد|جداً|جدا|يضمن|ضمان|النظام|الخوارزمية|تلقائياً|تلقائيا|بكل تأكيد|حتماً|دائماً وأبداً|ثقل الطلب|يستحوذ|تستحوذ/;
  var READ=".anSay,.pane-hero-say,.chSay", MORE="p.muted,p.hint,div.hint,.banner .grow";
  var SKIP="table,label,button,.section-head,.paneSec,.cp-sec,.whyBody,.why,details,.ocard,.row";
  function scan(where){
    try{ sayLines(document.getElementById("view")) }catch(e){}
    Array.prototype.forEach.call(document.querySelectorAll("#view "+READ.split(",").join(",#view ")),function(el){
      if(el.querySelector("table,button,input,select")&&!el.classList.contains("sayList")) return;   // a reading that holds a control
      seen++; var cs=getComputedStyle(el); looks[cs.borderInlineStartWidth+"|"+cs.fontSize]=1;
      if(!el.classList.contains("sayList")) bad.push(where+": "+(el.textContent||"").replace(/\\s+/g," ").slice(0,90));
      // the words themselves (owner, 1.7.254): the first line opens with the action or the takeaway, not a title before a colon;
      // no exaggeration, no figures of speech, no talk about what the app does by itself
      var lines=Array.prototype.map.call(el.querySelectorAll(".sayL"),function(s){return (s.textContent||"").replace(/\\s+/g," ").trim()});
      if(lines.length){
        if(/^[^:،.]{2,40}:\\s/.test(lines[0])&&!/^(ادعم|حافظ على|جرّب أن تزيد|راجع أو قلّل)/.test(lines[0])) words.push(where+" (opens with a title): "+lines[0].slice(0,80));
        lines.slice(1).forEach(function(l){ if(/^[^:،.]{2,14}:\\s/.test(l)) words.push(where+" (a line opens with a title): "+l.slice(0,80)) });
        lines.forEach(function(l){ var m=l.match(WORDS); if(m) words.push(where+" ("+m[0]+"): "+l.slice(0,80)) });
      }
    });
    Array.prototype.forEach.call(document.querySelectorAll("#view "+MORE.split(",").join(",#view ")),function(el){
      if(el.classList.contains("sayList")||el.closest(SKIP)||el.querySelector("div,p,ul,table,button,input,select,label,svg")) return;
      var t=(el.textContent||""); if(t.length<90) return;
      var n=(t.match(/[.؛](\\s+)(?=[^0-9٠-٩\\s])/g)||[]).length; if(n<1) return;
      bad.push(where+" (explanation): "+t.replace(/\\s+/g," ").slice(0,90));
    });
    // hover tips on the figures: what they hold, never how to use the screen; and numbers with their right word
    Array.prototype.forEach.call(document.querySelectorAll("#view [title]"),function(el){ var tt=el.getAttribute("title")||"";
      if(/مرّر|مرر لترى|مرّر لترى/.test(tt)&&el.closest("table")) words.push(where+" (a usage tip on a figure): "+tt.slice(0,70)) });
    var txt=(document.getElementById("view").innerText||"")+" "+Array.prototype.map.call(document.querySelectorAll("#view [title]"),function(e){return e.getAttribute("title")}).join(" ");
    var g=txt.match(/(^|[^\\d.,٫])(?:[3-9]|10) (?:يوماً|يوما|صنفاً|صنفا|فرعاً|فرعا|منتجاً|منتجا|مادةً|ملفّاً|ملفا)(?![ء-ي])/g); if(g) g.forEach(function(m){ words.push(where+" (number and word): "+m.trim()) });
    // one family for fields and buttons (owner, 1.7.258): one corner everywhere
    Array.prototype.forEach.call(document.querySelectorAll("#view button.btn, #view select, #view input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), #view textarea"),function(el){
      if(!el.offsetParent) return; var r=getComputedStyle(el).borderTopLeftRadius; if(r!=="10px") words.push(where+" (a field or button with another corner "+r+"): "+(el.id||el.className||el.tagName));
    });
    // a new kind of reading, under a class of its own ("...say..."), must take the rule's class
    Array.prototype.forEach.call(document.querySelectorAll('#view [class*="say"],#view [class*="Say"]'),function(el){
      if(el.matches(READ+",.sayL,.sayList,.cp-sec-say,.cp-sec-say *")||el.closest(READ)||el.closest(".cp-sec-say")) return;
      var t=(el.textContent||""); if(t.length<40) return;
      bad.push(where+" (new reading class "+String(el.className).split(" ")[0]+"): "+t.replace(/\\s+/g," ").slice(0,70));
    });
  }
  var tabs=["order","entry","items","recipes","schedule","calendar","setup","branches"];
  for(const tb of tabs){ S.tab=tb; render(); await w(900);
    if(typeof paneFillAll==="function") paneFillAll(document.getElementById("view"));   // sections built when opened (1.7.267)
    document.querySelectorAll("#view .pane[hidden],#view [hidden].pane-idle").forEach(function(p){p.hidden=false}); await w(250); scan(tb) }
  // the sales analysis, every level, every section open
  S.tab="stats"; var E=anEsts()[0];
  var lv=[["home",function(){AN.lv="home"}]];
  if(E){ lv.push(["est",function(){AN.lv="est";AN.est=E.id}]); if(E.brands&&E.brands[0]) lv.push(["brand",function(){AN.lv="brand";AN.est=E.id;AN.brand=E.brands[0].key}]) }
  lv.push(["branch",function(){AN.lv="branch"}]);
  for(const L of lv){ L[1](); render(); await w(2500); render(); await w(900);
    if(typeof paneFillAll==="function") paneFillAll(document.getElementById("view"));
    document.querySelectorAll("#view .pane,#view #chAll,#view [hidden]").forEach(function(p){ if(p.closest("#view")) p.hidden=false }); await w(700); scan("stats/"+L[0]) }
  return JSON.stringify({seen:seen, bad:bad, words:words.filter(function(x,i,a){return a.indexOf(x)===i}), looks:Object.keys(looks), errs:errs});
})()`;

// the words in the app's own text, wherever a reading may be built (a branch's data may not show every reading on screen)
{ const src = fs.readFileSync(path.join(ROOT, 'src', 'daftar.html'), 'utf8');
  const BAN = /الحصان|الرابح|يستحوذ|تستحوذ|الذروة القصوى|الكبرى|بصمة(?!\s*(?:ال)?وجه)|استشراف|مذهل|هائل|قفزت|ثقل الطلب|الذروة الذهبية|أصناف ذهبية|السنة الذهبية|توقع ذكي|توازن رشيد|جرأة دفاعية/g;
  const hits = (src.match(BAN) || []); check('no exaggeration or figure of speech anywhere in the app\'s text', !hits.length, Array.from(new Set(hits)).join('، ')); }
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
    const R = JSON.parse(await ev(SCAN));
    console.log('readings seen: ' + R.seen);
    check('there are readings to check', R.seen > 10, R.seen);
    check('every reading and every longer explanation, on every screen, is in short lines', !R.bad.length, R.bad.slice(0, 8).join(' ‖ '));
    check('all readings share one look (one edge, one size)', R.looks.length === 1, R.looks.join(' , '));
    if (R.words.length) console.log(R.words.map(x => '     · ' + x).join('\n'));
    check('every reading opens with the action or the takeaway, with no exaggeration, figure of speech or talk about the app itself', !R.words.length, R.words.length + ' lines');
    check('no page errors', !R.errs.length, R.errs.join(';'));
  } catch (e) { fail++; console.log('  FAIL  harness: ' + e.message); }
  finally { ws.close(); proc.kill(); await sleep(800); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {} }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
