'use strict';
/*
 * The reserve menu on an order card (1.7.215, the owner: "I change the reserve and the number does not move"):
 *   - beside each level, the quantity it gives on the order being looked at (the real engine, nothing saved)
 *   - a level chosen moves the quantity as the menu said, and the toast says from what to what
 *   - an item its shelf life holds says so in the menu, and the toast says why the quantity stayed
 *   - نسبة أخرى is typed in the menu itself (window.prompt does not exist in the desktop app)
 *   - opening the menu changes nothing: the plan before and after is the same
 * The app runs hidden on a fresh profile (its own demo record).
 *
 *   node tools/test-reserve-menu.js
 */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-res-')), PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise(r => setTimeout(r, ms)), J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, ok, i) => { if (ok) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (i !== undefined ? '  <- ' + (typeof i === 'string' ? i : J(i)).slice(0, 500) : '')); } };
(async () => {
  const proc = spawn(require(path.join(ROOT, 'node_modules', 'electron')), ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore' });
  let ws;
  try {
    let t = null; for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) {} if (!t) await sleep(500); }
    ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
    let id = 0; const wait = new Map(), errors = [];
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(J(m.params.exceptionDetails).slice(0, 300)); });
    const send = (method, params) => { const n = ++id; return new Promise(res => { wait.set(n, res); ws.send(J({ id: n, method, params: params || {} })); }); };
    const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(J(r.result.exceptionDetails).slice(0, 500)); return r.result.result.value; };
    await send('Runtime.enable');
    for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready)').catch(() => false)) break; await sleep(500); }
    await sleep(1000);
    const R = JSON.parse(await ev(`(async function(){
      var w=function(ms){ return new Promise(function(r){setTimeout(r,ms)}) }, o={};
      var g=document.getElementById("gate"); if(g) g.hidden=true; document.documentElement.classList.remove("gate-on");
      S.cfg.itemReserve={}; S.cfg.trackStock=false; S.tab="order"; relearn(); render(); await w(300);
      var dd=resOrderDay(), ps=orderedProducts(dd).filter(function(p){ return planFor(p,dd).expected>3 });
      // a: an item its shelf life does not hold today (the data decides which; the first may be held)
      var a=ps.filter(function(p){ return !planFor(p,dd).capBinds })[0], b=ps.filter(function(p){ return p!==a })[0]; if(!a||!b) return JSON.stringify({none:true});
      b.shelfLife=1; relearn(); render(); await w(200);                    // b: held by a one-day shelf life
      o.planA0=planFor(a,dd).suggested;
      var da=document.querySelector('.cardResDrop[data-pid="'+CSS.escape(a.id)+'"]'); da.open=true; await w(150);
      o.menu={}; [].forEach.call(da.querySelectorAll(".cardResOpt[data-val]"),function(x){ var q=x.querySelector(".resQ"); if(q) o.menu[x.dataset.val]=q.lastChild?q.lastChild.textContent:""; if(x.dataset.val==="100"){ var pl=x.querySelector(".resR"); o.plus100=pl?pl.textContent:null } });
      o.planA1=planFor(a,dd).suggested; o.cols=!!da.querySelector(".resCols"); o.explain=/50٪ = الاحتياطي الإحصائي الكامل/.test((da.querySelector(".resExplain")||{}).textContent||""); o.cfgAfterOpen=JSON.stringify(S.cfg.itemReserve);
      da.querySelector('.cardResOpt[data-val="100"]').click(); await w(250);
      o.after100=planFor(a,dd).suggested; o.toast100=document.getElementById("toast").textContent; o.cfg100=S.cfg.itemReserve["p:"+a.id];
      da=document.querySelector('.cardResDrop[data-pid="'+CSS.escape(a.id)+'"]'); da.open=true; await w(100);
      var inp=da.querySelector(".resOtherIn"); inp.value="0"; inp.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true})); await w(250);
      o.cfg0=S.cfg.itemReserve["p:"+a.id]; o.after0=planFor(a,dd).suggested;
      var db=document.querySelector('.cardResDrop[data-pid="'+CSS.escape(b.id)+'"]'); db.open=true; await w(150);
      o.noteB=!!db.querySelector(".resCapNote"); o.capB=planFor(b,dd).capBinds;
      db.querySelector('.cardResOpt[data-val="200"]')||null; db.querySelector('.cardResOpt[data-val="100"]').click(); await w(250);
      o.toastB=document.getElementById("toast").textContent;
      // the owner lifts the shelf-life limit for b: its reserve counts in full; put back, the quantity is the held one again
      var heldB=planFor(b,dd).suggested; db=document.querySelector('.cardResDrop[data-pid="'+CSS.escape(b.id)+'"]'); db.open=true; await w(100);
      var tg=db.querySelector('.resCapToggle[data-on="1"]'); o.toggle=!!tg; if(tg) tg.click(); await w(250);
      var pB=planFor(b,dd); o.liftB={flag:!!(S.cfg.itemCapOff&&S.cfg.itemCapOff["p:"+b.id]), qty:pB.suggested, held:heldB, capBinds:pB.capBinds, capOff:pB.capOff, want:roundToPack(Math.max(0,pB.target-pB.usable),b), toast:document.getElementById("toast").textContent};
      db=document.querySelector('.cardResDrop[data-pid="'+CSS.escape(b.id)+'"]'); db.open=true; await w(100);
      o.liftNote=!!db.querySelector('.resCapToggle[data-on="0"]'); db.querySelector('.resCapToggle[data-on="0"]').click(); await w(250);
      o.backB={flag:!!(S.cfg.itemCapOff&&S.cfg.itemCapOff["p:"+b.id]), qty:planFor(b,dd).suggested};
      // an item the limit does not cut today can be let past it too, from its menu (1.7.217)
      da=document.querySelector('.cardResDrop[data-pid="'+CSS.escape(a.id)+'"]'); da.open=true; await w(100);
      var fr=da.querySelector('.resCapFree .resCapToggle[data-on="1"]'); o.freeToggle=!!fr; if(fr){ fr.click(); await w(250) }
      o.freeFlag=!!(S.cfg.itemCapOff&&S.cfg.itemCapOff["p:"+a.id]);
      // the reserve table: one select per item with a shelf life, the order now beside it, and every item at once
      S.tab="schedule"; render(); await w(200);
      o.tblSel=document.querySelectorAll("#resItemsTable .capPick").length; o.tblWithShelf=activeProducts().filter(function(p){return shelfDaysOf(p)&&!p.mto&&!(OFFER_DEMAND.on&&isOffer(p))}).length;
      var sel=document.querySelector('#resItemsTable .capPick[data-pid="'+CSS.escape(a.id)+'"]'); o.tblSelA=sel?sel.value:null;
      if(sel){ sel.value="on"; sel.dispatchEvent(new Event("change",{bubbles:true})); await w(250) }
      o.tblBack=!(S.cfg.itemCapOff&&S.cfg.itemCapOff["p:"+a.id]);
      var keepConfirm=window.confirm; window.confirm=function(){return true};
      var ca=document.querySelector('.capAll[data-on="1"]'); if(ca){ ca.click(); await w(250) }
      o.allOn=activeProducts().filter(function(p){return shelfDaysOf(p)&&!p.mto}).every(function(p){ return S.cfg.itemCapOff&&S.cfg.itemCapOff["p:"+p.id] });
      var cb=document.querySelector('.capAll[data-on="0"]'); if(cb){ cb.click(); await w(250) } window.confirm=keepConfirm;
      o.allOff=!S.cfg.itemCapOff||!Object.keys(S.cfg.itemCapOff).length;
      S.tab="order"; render();
      var rr=JSON.parse(JSON.stringify(payload())); rr.cfg.itemCapOff={"p:x":true,"p:y":"yes","bad key":true}; var sr=sanitizeRecord(rr); o.cleanCfg=sr&&sr.cfg?sr.cfg.itemCapOff:"null record";
      o.noteA=!!(document.querySelector('.cardResDrop[data-pid="'+CSS.escape(a.id)+'"] .resCapNote'));
      o.prompt=/prompt\\(/.test(cardResSelectHtml.toString()+resApply.toString());
      return JSON.stringify(o) })()`));
    if (R.none) throw new Error('no two products with demand in the demo record');
    check('opening the menu changes nothing (same plan, nothing saved)', R.planA0 === R.planA1 && R.cfgAfterOpen === '{}', R);
    check('each level shows its quantity: 0٪ ≤ 50٪ ≤ 100٪, the automatic one the plan of now', +R.menu['0'] <= +R.menu['50'] && +R.menu['50'] <= +R.menu['100'] && +R.menu[''] === R.planA0, R.menu);
    check('beside each level the reserve in pieces (+N) in its own column, and a line saying 50٪ is the full statistical reserve', /^\+\d/.test(R.plus100||'') && R.explain && R.cols, R);
    check('choosing 100٪ gives the quantity the menu showed for it', R.after100 === +R.menu['100'] && R.cfg100 === 100, R);
    check('the toast says what the quantity became', R.after100 === R.planA0 || (R.toast100.indexOf(String(R.after100)) >= 0 && /صار/.test(R.toast100)), R.toast100);
    check('نسبة أخرى typed in the menu (0) is saved and used', R.cfg0 === 0 && R.after0 === +R.menu['0'], R);
    check('an item its shelf life holds says so in the menu', R.capB && R.noteB, R);
    check('…and the toast says why its quantity stayed', /الصلاحية/.test(R.toastB) || /صار/.test(R.toastB), R.toastB);
    check('an item not held has no shelf-life note', !R.noteA, R);
    check('a held item offers to lift the limit, item by item (the owner\'s choice)', R.toggle, R);
    check('lifted: its reserve counts in full (target − usable), the limit no longer cuts it', R.liftB.flag && R.liftB.capOff && !R.liftB.capBinds && R.liftB.qty === R.liftB.want && R.liftB.qty >= R.liftB.held, R.liftB);
    check('…the toast warns that the extra may be thrown away', /قد يُرمى|قد يرمى/.test(R.liftB.toast), R.liftB.toast);
    check('the menu then offers to put the limit back, and putting it back restores the held quantity', R.liftNote && !R.backB.flag && R.backB.qty === R.liftB.held, R.backB);
    check('an item the limit does not cut today can be let past it from its menu too', R.freeToggle && R.freeFlag, R);
    check('the reserve table has the limit for every item with a shelf life, showing the item\'s choice', R.tblSel === R.tblWithShelf && R.tblSelA === 'off', R);
    check('…set back from the table', R.tblBack, R);
    check('…and for every item at once, both ways', R.allOn && R.allOff, R);
    check('only true on a well-formed item key is kept from a saved record', JSON.stringify(R.cleanCfg) === '{"p:x":true}', R.cleanCfg);
    check('no window.prompt (it does not exist in the desktop app)', !R.prompt);
    check('no page errors', errors.length === 0, errors);
  } catch (e) { fail++; console.log('HARNESS ERROR: ' + (e && e.stack || e)); }
  finally { try { ws && ws.close(); } catch (e) {} proc.kill(); await sleep(800); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {} }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
