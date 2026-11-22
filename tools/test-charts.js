'use strict';
/*
 * لوحة الرسوم (1.7.141), hidden, on a COPY of the records — the analysis screen's interactive charts:
 *   - KPI cards (value, change vs the week before, a small trend line), a weekday x week heat map, the forecast against
 *     what sold with its expected range (and the next 7 days), the brand's branches side by side with trend lines, and
 *     how one item's order is built (forecast + reserve - stock, shelf-life cut, pack = the suggested quantity)
 *   - one item filter for all of them; a press on a cell, a day or a branch shows its detail (tap tooltips)
 *   - numbers read from the record only, checked here against an independent sum; a zero shows as "-"; an empty range
 *     says so in Arabic; colours are the theme's (light/dark, both brands); no horizontal scroll at 390 px; English too
 *   - nothing of the order changes
 *   node tools/test-charts.js     (build app/ first: node tools/build-unified.js --no-package)
 */
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), ELECTRON = require(path.join(ROOT, 'node_modules', 'electron')), DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-chr-')), PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise(r => setTimeout(r, ms)), J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d ? '  <- ' + String(d).slice(0, 700) : '')); } };
fs.cpSync(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'), { recursive: true });
for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) fs.cpSync(path.join(DATA, f), path.join(PROFILE, f), { recursive: true });
for (const f of ['workspace.json', 'company.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));
const SHOT = process.env.CHART_SHOTS || null;
(async () => {
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let t = null; for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) { } if (!t) await sleep(500); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r)); let id = 0; const wait = new Map();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
  const cdp = (method, params) => new Promise(res => { const n = ++id; wait.set(n, res); ws.send(J({ id: n, method, params: params || {} })); });
  const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(J(r.result.exceptionDetails).slice(0, 500)); return r.result.result.value; };
  const shot = async (name) => { if (!SHOT) return;
    await ev(`(function(){ document.getElementById("chDash").scrollIntoView(); window.scrollBy(0,-150); return 1 })()`); await sleep(300);
    const r = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOT, name + '.png'), Buffer.from(r.result.data, 'base64')); };
  const ready = async () => { for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); } await ev('try{localStorage.setItem("talabia.paneEager","1")}catch(e){} 1'); await sleep(1500); };
  const openCharts = async () => { await ev(`(function(){ AN.lv="branch"; S.tab="stats"; render(); var b=document.querySelector('.paneSec[data-s="charts"]'); if(b&&!b.classList.contains("on")) b.click(); return 1 })()`); await sleep(400); };
  try {
    await ready();
    // 1.7.290: the totals are read on a branch whose items share one unit (a branch of cups and pieces shows no single total, by rule); the shop may have any branch open
    await ev('(async function(){ if(commonUnit(chProducts(null))) return S.branchId; var L=branchList().slice().sort(function(a,b){ return (b.id==="chezzz-1")-(a.id==="chezzz-1") }); for(var b of L){ if(b.id===S.branchId) continue; await openBranch(b.id); for(var i=0;i<40&&(S.branchId!==b.id||S.demo);i++) await new Promise(function(r){setTimeout(r,150)}); await new Promise(function(r){setTimeout(r,400)}); if(commonUnit(chProducts(null))) return b.id } return S.branchId })()'); await sleep(600);
    const SNAP = `(function(){ var d=isOrderDay(today())?today():nextOrderDay(today()), o=[]; orderedProducts(d).forEach(function(p){ var pl=planFor(p,d); o.push([p.id,pl.suggested,pl.target]) }); return JSON.stringify(o) })()`;
    const before = await ev(SNAP);
    check('chartsHtml exists', await ev('typeof chartsHtml==="function"&&typeof chartData==="function"'));
    await openCharts();
    // let the brand's other branches load, then draw again
    for (let i = 0; i < 20; i++) { if (await ev('!!(BRCMP.data&&BRCMP.sig===branchCompareSig())').catch(() => false)) break; await sleep(400); }
    await openCharts();
    const menu = JSON.parse(await ev(`JSON.stringify({first:(document.querySelector('.paneSec')||{dataset:{}}).dataset.s, title:((document.querySelector('.paneSec[data-s="charts"] b')||{}).textContent||""), open:!!document.querySelector('.pane[data-s="charts"]:not([hidden]) #chDash')})`));
    check('the analysis menu has نبض المبيعات, and it opens', /نبض المبيعات|لوحة الرسوم/.test(menu.title) && menu.open, J(menu));

    // independent sums, written here, not taken from the page
    const IND = `function(pid){ var sp=recordSpan(), end=parseYmd(sp.to), pl=activeProducts().filter(function(p){ return pid?p.id===pid:!(OFFER_DEMAND.on&&isOffer(p)) });
      var day=function(k){ var any=false,t=0; pl.forEach(function(p){ var o=obsOf(p,k); if(o.state!=="missing"){ any=true; t+=o.qty } }); return any?t:null };
      var A=[],B=[]; for(var i=0;i<7;i++){ A.push(ymd(addDays(end,-i))); B.push(ymd(addDays(end,-7-i))) }
      var s=function(ks){ return ks.map(day).reduce(function(a,b){return a+(b||0)},0) };
      return {a:s(A), b:s(B), day:day, end:sp.to} }`;
    const kp = JSON.parse(await ev(`(function(){ var I=(${IND})(null), D=chartData(statRange(),null), k=D.kpis.filter(function(x){return x.k==="sales"})[0];
      var cells=document.querySelectorAll('#chDash .chKpi'), sp=document.querySelectorAll('#chDash .chKpi svg.chSpark');
      var su=function(f){ return k?(k[f]!=null?k[f]:(k.byUnit||[]).reduce(function(a,x){return a+(x[f]||0)},0)):null };   /* 1.7.290: units side by side when they mix */ return JSON.stringify({ind:I.a, prevInd:I.b, v:su("v"), prev:su("prev"), cards:cells.length, sparks:sp.length, byUnit:!!(k&&k.byUnit)}) })()`));
    check('KPI sales, last 7 days, equals an independent sum of the record', kp.v != null && Math.abs(kp.v - kp.ind) < 1e-6 && Math.abs(kp.prev - kp.prevInd) < 1e-6, J(kp));
    check('3+ KPI cards, each with its trend line', kp.cards >= 3 && kp.sparks === kp.cards, J(kp));

    const hm = JSON.parse(await ev(`(function(){ var I=(${IND})(null), cells=[].slice.call(document.querySelectorAll('#chHeat .chCell[data-k]')), bad=[], zeroDash=true, n=0;
      cells.forEach(function(c){ var k=c.dataset.k, v=I.day(k); n++; if(v==null){ if(c.dataset.v!=="") bad.push(k+":missing "+c.dataset.v) } else { if(Math.abs(+c.dataset.v-v)>1e-6) bad.push(k+":"+c.dataset.v+"!="+v); if(v===0&&!/^-$|^$/.test((c.textContent||"").trim())) zeroDash=false } });
      return JSON.stringify({n:n, rows:document.querySelectorAll('#chHeat .chDow').length, bad:bad.slice(0,5), zeroDash:zeroDash}) })()`));
    check('heat map: 7 weekday rows, every cell equals the record for that date', hm.rows === 7 && hm.n >= 7 && !hm.bad.length, J(hm));
    check('heat map: a zero day shows "-"', hm.zeroDash, J(hm));

    const fc = JSON.parse(await ev(`(function(){ var s=document.querySelector('#chFc'); if(!s) return JSON.stringify({none:true, empty:!!document.querySelector('#chFcCard .chEmpty')});
      var D=chartData(statRange(),null).fc; return JSON.stringify({band:!!s.querySelector('path.chBand'), act:!!s.querySelector('path.chAct'), line:!!s.querySelector('path.chFcLine'), fut:D.future.length,
        ok:D.past.every(function(x){return x.lo<=x.f+1e-9&&x.f<=x.hi+1e-9&&x.lo>=0}), hits:document.querySelectorAll('#chFc .chHit[data-tip]').length, n:D.past.length+D.future.length}) })()`));
    check('forecast chart: actual, forecast and its range, plus the next 7 days', fc.band && fc.act && fc.line && fc.fut === 7 && fc.ok && fc.hits === fc.n, J(fc));
    const fx = JSON.parse(await ev(`(function(){ var D=chartData(statRange(),null).fc, x=D.past[D.past.length-1]; if(!x) return "{}"; var a=0,f=0;
      activeProducts().filter(function(p){return !(OFFER_DEMAND.on&&isOffer(p))}).forEach(function(p){ fmAccRows(p.id).forEach(function(r){ if(r.k===x.k){ a+=r.a; f+=r.f } }) });
      return JSON.stringify({k:x.k, a:x.a, ia:a, f:x.f, if:f}) })()`));
    check('forecast chart: a past day is the replayed morning forecast and what sold', fx.k && Math.abs(fx.a - fx.ia) < 1e-6 && Math.abs(fx.f - fx['if']) < 1e-6, J(fx));

    const br = JSON.parse(await ev(`(function(){ var cb=curBranch(), mine=branchesOf(cb.brand).map(function(b){return b.name});
      var rows=[].map.call(document.querySelectorAll('#chBr .chBrRow'),function(r){return {name:r.dataset.name, spark:!!r.querySelector('svg.chSpark')}});
      return JSON.stringify({rows:rows, mine:mine, empty:!!document.querySelector('#chBrCard .chEmpty')}) })()`));
    // 1.7.213: the branches side by side moved up to the brand's page (التحليلات ← البراند), a branch's charts are its own
    check("branches: no other branch inside a branch's charts (compared on the brand's page)", br.rows.length === 0 && !br.empty, J(br));

    const wf = JSON.parse(await ev(`(function(){ var d=isOrderDay(today())?today():nextOrderDay(today()), id=(document.querySelector('#chWf')||{dataset:{}}).dataset.pid; if(!id) return JSON.stringify({none:true, empty:!!document.querySelector('#chWfCard .chEmpty')});
      var p=S.products.filter(function(x){return x.id===id})[0], pl=planFor(p,d), st=[].map.call(document.querySelectorAll('#chWf .chStep'),function(s){return {k:s.dataset.k, d:+s.dataset.d, v:+s.dataset.v}});
      var run=0; st.forEach(function(s){ if(s.k!=="total") run+=s.d });
      return JSON.stringify({sug:pl.suggested, last:st.length?st[st.length-1]:null, run:run, n:st.length, exp:st[0]&&st[0].v, e:pl.expected}) })()`));
    check('waterfall: forecast first, the steps add up to the suggested quantity of the order screen',
      wf.empty || (wf.n >= 3 && wf.last.k === 'total' && Math.abs(wf.last.v - wf.sug) < 1e-6 && Math.abs(wf.run - wf.sug) < 1e-6 && Math.abs(wf.exp - wf.e) < 1e-6), J(wf));

    // the item filter: one product, every chart follows
    const pid = await ev(`(function(){ var r=periodReport(statRange()).ranked.filter(function(x){return x.total>0&&!(OFFER_DEMAND.on&&isOffer(x.p))})[0]; return r?r.p.id:"" })()`);
    await ev(`(function(){ var s=document.getElementById("chItem"); s.value=${J(pid)}; s.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()`); await sleep(500);
    const it = JSON.parse(await ev(`(function(){ var I=(${IND})(${J(pid)}), k=chartData(statRange(),${J(pid)}).kpis.filter(function(x){return x.k==="sales"})[0];
      return JSON.stringify({sel:(document.getElementById("chItem")||{}).value, ind:I.a, v:k&&k.v, wf:(document.querySelector('#chWf')||{dataset:{}}).dataset.pid, open:!!document.querySelector('.pane[data-s="charts"]:not([hidden]) #chDash')}) })()`));
    check("choosing an item: the KPIs are that item's own sums, the waterfall is that item, the pane stays open", it.sel === pid && Math.abs(it.v - it.ind) < 1e-6 && (it.wf === pid || it.wf === undefined) && it.open, J(it));
    await shot('charts-item');

    // a press shows the detail
    const tip = JSON.parse(await ev(`(function(){ var c=document.querySelector('#chHeat .chCell[data-tip]'); c.click(); var t=document.getElementById("chTip"), dr=document.getElementById("chHeatDrill"), useDr=dr&&!dr.hidden;
      return JSON.stringify({shown:useDr||(!!t&&!t.hidden), text:useDr?dr.textContent:(t?t.textContent:""), k:c.dataset.k}) })()`));
    check('a press on a heat-map day shows its date and quantity', tip.shown && tip.text.length > 3 && /\d/.test(tip.text), J(tip));
    await ev(`(function(){ var s=document.getElementById("chItem"); s.value=""; s.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()`); await sleep(500);
    const brc = JSON.parse(await ev(`(function(){ var r=document.querySelector('#chBr .chBrRow'); if(!r) return "{}"; r.click(); return JSON.stringify({on:r.classList.contains("on")||!!document.querySelector('#chBr .chBrRow.on'), det:!!document.querySelector('#chBr .chBrDet:not([hidden])')}) })()`));
    check('a press on a branch opens its detail', !Object.keys(brc).length || (brc.on && brc.det), J(brc));

    // the second group (1.7.142)
    await openCharts();
    await ev(`(async function(){ var html=''; for(var i=0;i<3;i++){ chGroupOpen(i); await new Promise(function(r){setTimeout(r,600)}); var g=document.getElementById('chG'+(i+1)); html+=g?g.innerHTML:'' } html+=chPaneCharts(['risk','wf','stock','whatif','mat'],statRange()); var x=document.getElementById('chAll')||document.createElement('div'); x.id='chAll'; x.innerHTML=html; x.style.cssText='position:absolute;left:0;top:0;width:1200px;height:1px;overflow:hidden;visibility:hidden;pointer-events:none'; document.body.appendChild(x); chGroupOpen(0); return 1 })()`); await sleep(400);
    const g2 = JSON.parse(await ev(`(function(){ var d=document.getElementById("chAll"), keys=insightRange(statRange()).dates;
      var groups=3, nav=document.querySelectorAll("#chDash .chTab").length, broken=/تعذّر حساب/.test(d.innerHTML);
      var tiles=[].map.call(d.querySelectorAll("#chTree .chTile"),function(t){ return {pid:t.dataset.pid, v:+t.dataset.v, a:parseFloat(t.style.width)*parseFloat(t.style.height)} });
      var area=tiles.reduce(function(s,t){return s+t.a},0), vsum=tiles.reduce(function(s,t){return s+t.v},0), t0=tiles[0], ok0=true;
      if(t0){ var p=S.products.filter(function(x){return x.id===t0.pid})[0], q=0; keys.forEach(function(k){ var o=obsOf(p,k); if(o.state!=="missing") q+=o.qty });
        var v=tiles.every(function(t){ var pp=S.products.filter(function(x){return x.id===t.pid})[0]; return +pp.price>0 })?q*p.price:q; ok0=Math.abs(v-t0.v)<1e-6 && Math.abs(t0.a/area-t0.v/vsum)<0.02 }
      var dots=[].map.call(d.querySelectorAll("#chRisk .chDot"),function(x){return {pid:x.dataset.pid, w:+x.dataset.w, o:+x.dataset.o}}), okD=true;
      if(dots[0]){ var p1=S.products.filter(function(x){return x.id===dots[0].pid})[0], s=0,w=0,o=0,n=0; keys.forEach(function(k){ var b=obsOf(p1,k); if(b.state==="missing") return; n++; var e=S.days[k]&&S.days[k].items?S.days[k].items[p1.id]:null; if(hasSold(e)){ s+=+e.sold||0; w+=+e.waste||0; if(e.stockout) o++ } });
        okD=Math.abs(w/(s+w)-dots[0].w)<1e-9&&Math.abs(o/n-dots[0].o)<1e-9 }
      var yc=[].slice.call(d.querySelectorAll("#chYear .chYd")), badY=yc.filter(function(c){ var k=c.dataset.k, t=0, any=false; chProducts(null).forEach(function(p){ var b=obsOf(p,k); if(b.state!=="missing"){ any=true; t+=b.qty } }); return any?Math.abs(+c.dataset.v-t)>1e-6:c.dataset.v!=="" }).length;
      var vs=d.querySelector("#chVsSay"), r=vs?vs.dataset.r:null;
      return JSON.stringify({groups:groups, nav:nav, broken:broken, tiles:tiles.length, area:Math.round(area), ok0:ok0, dots:dots.length, okD:okD, emptyRisk:!!d.querySelector("#chRiskCard .chEmpty"),
        years:yc.length, yearsWant:Math.min(371,keys.length), badY:badY, month:d.querySelectorAll("#chMonth .chHit").length, emptyMonth:!!d.querySelector("#chMonthCard .chEmpty"),
        vs:!!document.getElementById("chA")&&!!document.getElementById("chB"), r:r, ev:d.querySelectorAll("#chEv .chEvG").length, emptyEv:!!d.querySelector("#chEvCard .chEmpty"),
        wi:!!document.getElementById("chWiR"), mat:d.querySelectorAll("#chMat .chMatR").length, emptyMat:!!d.querySelector("#chMatCard .chEmpty"), money:d.querySelectorAll("#chMoney .chStep").length, emptyMoney:!!d.querySelector("#chMoneyCard .chEmpty")}) })()`));
    check('the groups: 3 tabs, nothing failed to draw', g2.nav === 3 && !g2.broken, J(g2));
    check('item map: tiles fill the box, each tile\'s area is its share, its value the record\'s', g2.tiles >= 2 && Math.abs(g2.area - 10000) < 25 && g2.ok0, J(g2));
    check('risk map: each dot\'s waste and stock-out shares are the record\'s (or a clear empty state)', g2.emptyRisk || (g2.dots >= 2 && g2.okD), J(g2));
    check('year: one square per day of the range (up to 53 weeks), each the record\'s total', g2.years === g2.yearsWant && g2.badY === 0, J(g2));
    check('month 1–31: 31 days to press (or a clear empty state)', g2.emptyMonth || g2.month === 31, J(g2));
    check('item against item: two choices and a verdict from -1 to 1', g2.vs && (g2.r === '' || (Math.abs(+g2.r) <= 1)), J(g2));
    check('occasions: up to 6, before / during / after (or a clear empty state)', g2.emptyEv || (g2.ev >= 1 && g2.ev <= 6), J(g2));
    check('materials: up to 6 (or a clear empty state); money: 4 steps (or a clear empty state)', (g2.emptyMat || (g2.mat >= 1 && g2.mat <= 6)) && g2.money === 0, J(g2));   // no money chart (1.7.219)
    const wi = JSON.parse(await ev(`(function(){ var r=document.getElementById("chWiR"); if(!r) return JSON.stringify({none:true}); var t0=S.cfg.tendency, a=document.getElementById("chWiOut").textContent;
      r.value="0"; r.dispatchEvent(new Event("input",{bubbles:true})); var b=document.getElementById("chWiOut").textContent;
      var dd=isOrderDay(today())?today():nextOrderDay(today()), w=whatIfAt(0,dd), units=Object.keys(w.units).reduce(function(s,u){return s+w.units[u]},0);
      return JSON.stringify({changed:a!==b, same:S.cfg.tendency===t0, units:chNum(units), shown:b, has:b.indexOf(chNum(units))>=0}) })()`));
    check('what if: the slider moves the numbers, the tendency itself untouched, the order at 0 is whatIfAt\'s', wi.none || (wi.changed && wi.same && wi.has), J(wi));
    const vsSel = JSON.parse(await ev(`(async function(){ var b=document.getElementById("chB"), o=[].filter.call(b.options,function(x){return x.value!==b.value&&x.value!==document.getElementById("chA").value})[0]; if(!o) return "{}";
      b.value=o.value; b.dispatchEvent(new Event("change",{bubbles:true})); await new Promise(function(r){setTimeout(r,400)}); return JSON.stringify({want:o.value, now:(document.getElementById("chB")||{}).value}) })()`));
    check('item against item: choosing the second item redraws with it', !vsSel.want || vsSel.want === vsSel.now, J(vsSel));
    const tp = JSON.parse(await ev(`(async function(){ var t=document.querySelector("#chTree .chTile"); if(!t) return "{}"; var id=t.dataset.pid; t.click(); var tip=!document.getElementById("chTip").hidden;
      t.click(); await new Promise(function(r){setTimeout(r,400)}); var sel=CHART.item; CHART.item=null; render(); return JSON.stringify({id:id, tip:tip, sel:sel}) })()`));
    check('a tile: one press shows its detail, a second press follows that item everywhere', !tp.id || (tp.tip && tp.sel === tp.id), J(tp));

    // stock line, forecast accuracy, weather (1.7.142)
    await openCharts();
    await ev(`(async function(){ var html=''; for(var i=0;i<3;i++){ chGroupOpen(i); await new Promise(function(r){setTimeout(r,600)}); var g=document.getElementById('chG'+(i+1)); html+=g?g.innerHTML:'' } html+=chPaneCharts(['risk','wf','stock','whatif','mat'],statRange()); var x=document.getElementById('chAll')||document.createElement('div'); x.id='chAll'; x.innerHTML=html; x.style.cssText='position:absolute;left:0;top:0;width:1200px;height:1px;overflow:hidden;visibility:hidden;pointer-events:none'; document.body.appendChild(x); chGroupOpen(0); return 1 })()`); await sleep(400);
    const g3 = JSON.parse(await ev(`(function(){ var d=document.getElementById("chAll"), o={};
      o.stockEmpty=!!d.querySelector("#chStockCard .chEmpty"); var hs=[].slice.call(d.querySelectorAll("#chStock .chHit"));
      if(hs.length){ var nm=d.querySelector("#chStockCard .chWfName").textContent, dd=isOrderDay(today())?today():nextOrderDay(today()), p=S.products.filter(function(x){return x.name===nm})[0], pl=planFor(p,dd), lv=pl.onHand;
        (pl.pre.days||[]).forEach(function(x,i){ lv=Math.max(0,lv-demandFc(p,x)*(pl.pre.weights[i]==null?1:pl.pre.weights[i])) }); lv+=pl.suggested; pl.fc.forEach(function(f){ lv=Math.max(0,lv-f) });
        o.stockLast=+hs[hs.length-1].dataset.v; o.stockWant=lv; o.stockN=hs.length; o.stockN0=1+(pl.pre.days||[]).length+1+pl.win.days.length }
      var ab=[].slice.call(d.querySelectorAll("#chAcc .chAccB")); o.accN=ab.length; o.accCard=((d.querySelector("#chAccCard")||{}).outerHTML||"none").replace(/<[^>]+>/g," ").slice(0,200); o.item=CHART.item; o.accHidden=(uiOf("charts").v.hidden||[]).indexOf("acc")>=0; o.accEmpty=!!d.querySelector("#chAccCard .chEmpty");
      if(ab.length){ var rows=[]; chProducts(null).forEach(function(p){ fmAccRows(p.id).forEach(function(r){ rows.push(r) }) }); var last=rows.reduce(function(m,r){return r.k>m?r.k:m},""), fr=ymd(addDays(parseYmd(last),-6)), E=0, A=0;
        rows.forEach(function(r){ if(r.k>=fr&&r.k<=last){ E+=Math.abs(r.a-r.f); A+=r.a } }); o.accLast=+ab[ab.length-1].dataset.v; o.accWant=A>0?Math.max(0,1-E/A):null }
      o.wx=!!d.querySelector("#chWxCard"); o.wxState=d.querySelector("#chWx")?"chart":d.querySelector("#chWxCard .chEmpty")?"empty":d.querySelector("#chWxCard .muted")?"loading":"none";
      o.broken=/تعذّر حساب/.test(d.innerText); return JSON.stringify(o) })()`));
    check('stock line: from the shelf, each day less its forecast, the order on its day — the last point is planFor\'s own arithmetic (or a clear empty state)',
      g3.stockEmpty || (g3.stockN === g3.stockN0 && Math.abs(g3.stockLast - g3.stockWant) < 1e-6), J(g3));
    check('forecast accuracy: up to 8 weeks, the latest week the replay\'s own 1 − error / sold (unless the owner switched the card off)', g3.accEmpty || g3.accHidden || (g3.accN >= 1 && g3.accN <= 8 && Math.abs(g3.accLast - g3.accWant) < 1e-9), J(g3));
    check('weather: a chart, or a clear Arabic note when it cannot be fetched (no internet in this run); nothing failed to draw', g3.wx && g3.wxState !== 'none' && !g3.broken, J(g3));
    // the gradient themes: 5 day + 5 night, readable, and a day gradient never shows at night
    const th = JSON.parse(await ev(`(async function(){ var low=99, who="", n={light:0,dark:0};
      ["light","dark"].forEach(function(m){ THEMES[m].filter(function(t){return t.g!=null}).forEach(function(t){ if(!t.tf) n[m]++;   /* the task manager's gradient themes (1.7.285) are read too, counted apart */ var p=makePalette(m,t.h,t.s,t.t,t.g), cols=(p["bg-grad"].match(/#[0-9a-f]{6}/ig)||[]);
        cols.concat([p.bg]).forEach(function(c){ [p.ink,p["ink-2"]].forEach(function(i){ var k=contrast(i,c); if(k<low){low=k; who=m+"/"+t.id} }) }) }) });
      S.tab="setup"; render(); var P=themePrefs(), was=JSON.stringify(P);
      P.light="g-dawn"; P.dark="graphite"; themePrefsSave(P); applyBrand(CUR_BRAND); document.documentElement.setAttribute("data-theme","light"); await new Promise(function(r){setTimeout(r,200)});
      var day=getComputedStyle(document.body).backgroundImage; document.documentElement.setAttribute("data-theme","dark"); await new Promise(function(r){setTimeout(r,200)});
      var night=getComputedStyle(document.body).backgroundImage; P.dark="g-galaxy"; themePrefsSave(P); applyBrand(CUR_BRAND); await new Promise(function(r){setTimeout(r,200)});
      var night2=getComputedStyle(document.body).backgroundImage; localStorage.setItem("dq-pal-"+CUR_BRAND,was); applyBrand(CUR_BRAND); S.tab="stats"; render();
      return JSON.stringify({n:n, low:Math.round(low*100)/100, who:who, day:/gradient/.test(day), night:night, night2:/gradient/.test(night2)}) })()`));
    check('gradient themes: 5 for the day and 5 for the night, text readable on every part of each ground (≥ 4.5; lowest ' + th.low + ')', th.n.light === 5 && th.n.dark === 5 && th.low >= 4.5, J(th));
    check('a day gradient shows by day, and never through a plain night theme; a night gradient by night', th.day && th.night === 'none' && th.night2, J(th));

    // 1.7.144: one group at a time, each chart says its point on top, the side menu lists the groups
    const tabs = JSON.parse(await ev(`(async function(){ var o={}; var vis=function(){ return [].map.call(document.querySelectorAll("#chDash .chGroup"),function(g){return !g.hidden}) };
      o.start=vis(); document.querySelector('#chDash .chTab[data-g="2"]').click(); await new Promise(function(r){setTimeout(r,200)}); o.after=vis(); o.kept=localStorage.getItem("talabia.chGroup.v1");
      o.side=[].map.call(document.querySelectorAll("#sideSecs .sbSec.sub"),function(b){return b.classList.contains("on")});
      var cards=[].slice.call(document.querySelectorAll("#chDash .chCard")); o.cards=cards.length;
      o.noSay=cards.filter(function(c){ return !c.querySelector(".chSay")&&!c.querySelector(".chEmpty")&&!c.querySelector(".muted") }).map(function(c){return c.id});
      var sb=document.querySelectorAll("#sideSecs .sbSec.sub")[0]; if(sb){ sb.click(); await new Promise(function(r){setTimeout(r,300)}) } o.back=vis(); localStorage.removeItem("talabia.chGroup.v1");
      return JSON.stringify(o) })()`));
    check('the three groups are tabs: one shown at a time, the choice kept', JSON.stringify(tabs.start) === '[true,false,false]' && JSON.stringify(tabs.after) === '[false,false,true]' && tabs.kept === '2', J(tabs));
    check('every chart says its point in one sentence on top (or a clear empty note)', tabs.cards >= 3 && !tabs.noSay.length, J(tabs));   // the open group's cards only (one group drawn at a time)
    check('the side menu lists the three groups under the charts, and a press opens one', tabs.side.length === 3 && tabs.side[2] && JSON.stringify(tabs.back) === '[true,false,false]', J(tabs));
    await ev('S.tab="stats"; render(); 1'); await sleep(300);

    // 1.7.145: one card a row (no empty space beside a card), the sales curve, and full freedom to hide / show any card
    await openCharts();
    const lay = JSON.parse(await ev(`(async function(){ var o={}, d=document.getElementById("chDash");
      var cards=[].filter.call(d.querySelectorAll(".chGroup:not([hidden]) .chCard"),function(c){return c.getClientRects().length}), W=d.getBoundingClientRect().width;
      o.n=cards.length; o.full=cards.every(function(c,i){ var w=c.getBoundingClientRect().width, alone=i===cards.length-1&&cards.length%2===1; return alone?w>W*0.97:(w>W*0.45&&w<W*0.55) });
      var per=d.querySelector("#chPerCard"); o.per=!!per; o.dots=d.querySelectorAll("#chPer .chPDot").length;
      if(per&&per.querySelector('.chSegB[data-per="y"]')){ var b=per.querySelector('.chSegB[data-per="y"]'); b.click(); await new Promise(function(r){setTimeout(r,500)}); o.perY=document.querySelectorAll("#chPer .chPDot").length; o.keptY=localStorage.getItem("talabia.chPer.v1");
        var w=document.querySelector('#chPerCard .chSegB[data-per="w"]'); w.click(); await new Promise(function(r){setTimeout(r,500)}); o.perW=document.querySelectorAll("#chPer .chPDot").length; localStorage.removeItem("talabia.chPer.v1"); }
      return JSON.stringify(o) })()`));
    check('two cards a row, each half the width; one alone on its line takes the whole line (nothing empty beside a card)', lay.n >= 2 && lay.full, J(lay));   // hours and apps hide until the files carry them (1.7.223)
    check('sales curve: drawn from the record, up to 30 points (its span follows the period bar)', lay.per && lay.dots >= 2 && lay.dots <= 30 && (lay.perY === undefined || (lay.perY >= 1 && lay.perY <= 12)), J(lay));
    await openCharts();
    const hide = JSON.parse(await ev(`(async function(){ var o={}; var b=document.querySelector('#chDash .chCard[data-ck="heat"] .chHide'); o.btn=!!b; if(!b) return JSON.stringify(o);
      b.click(); await new Promise(function(r){setTimeout(r,500)}); o.gone=!document.querySelector('#chDash .chCard[data-ck="heat"]'); o.saved=(uiOf("charts").v.hidden||[]).indexOf("heat")>=0;
      document.getElementById("chCustBtn").click(); await new Promise(function(r){setTimeout(r,400)}); var sw=document.querySelector('#chCust .uiShow[data-k="heat"]'); o.panel=!!sw; o.unchecked=sw&&!sw.checked;
      o.all=document.querySelectorAll("#chCust .uiShow").length;
      sw.checked=true; sw.dispatchEvent(new Event("change",{bubbles:true})); await new Promise(function(r){setTimeout(r,500)}); o.back=!!document.querySelector('#chDash .chCard[data-ck="heat"]');
      CHART.cust=false; S.tab="settings"; return JSON.stringify(o) })()`));
    check('each card hides with its own button, at once, and is remembered', hide.btn && hide.gone && hide.saved, J(hide));
    check('«تخصيص البطاقات» lists every card with its switch; switching one on brings it back', hide.panel && hide.unchecked && hide.all >= 10 && hide.back, J(hide));   // the order's charts left for their cards (1.7.221)
    const setg = JSON.parse(await ev(`(async function(){ S.tab="setup"; render(); await new Promise(function(r){setTimeout(r,500)}); return JSON.stringify({reg:(PANE_REG.charts||[]).length, name:UI_GROUP_NAMES.charts}) })()`));
    check('the same switches in الإعدادات ← تخصيص الواجهة ← لوحة الرسوم', setg.reg >= 10 && /لوحة الرسوم|نبض المبيعات/.test(setg.name), J(setg));
    await ev('S.tab="stats"; render(); 1'); await sleep(300);

    const empty = await ev(`(function(){ var h=chartsHtml({from:"2000-01-01",to:"2000-01-07"}); return /chEmpty/.test(h)&&/لا توجد بيانات كافية/.test(h) })()`);
    check('an empty range says so in Arabic', empty);
    const colors = await ev(`(function(){ var h=document.getElementById("chDash").outerHTML; return (h.match(/(fill|stroke|background|color)\\s*[:=]\\s*"?#[0-9a-f]{3,8}/ig)||[]).slice(0,3) })()`);
    check("no fixed colours: the theme's tokens only (light, dark, both brands)", !colors.length, J(colors));
    // 1.7.300: day and night change smoothly (half a second), so the colour is read once the change has settled
    const dark = JSON.parse(await ev(`(async function(){ var w=function(ms){ return new Promise(function(r){setTimeout(r,ms)}) }; var c=document.querySelector('#chHeat .chCell.l4,#chHeat .chCell.l3,#chHeat .chCell.l2'); if(!c) return "{}"; var a=getComputedStyle(c).backgroundColor;
      var k=c.dataset.k; document.getElementById("themeBtn").click(); await w(1300); var c2=document.querySelector('#chHeat .chCell[data-k="'+k+'"]')||c, b=getComputedStyle(c2).backgroundColor; document.getElementById("themeBtn").click(); await w(1300); return JSON.stringify({a:a,b:b}) })()`));
    check('dark mode changes the chart colours with the theme', dark.a && dark.a !== dark.b, J(dark));
    if (SHOT) { await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1700, deviceScaleFactor: 1, mobile: false }); await sleep(500); await openCharts(); await shot('charts-desktop'); }

    // the phone: 390 px, nothing wider than the screen
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(600);
    await openCharts(); await sleep(400);
    const ph = JSON.parse(await ev(`(function(){ var d=document.getElementById("chDash"), over=[].filter.call(d.querySelectorAll("*"),function(e){ var r=e.getBoundingClientRect(); return r.width>0&&(r.right>window.innerWidth+1||r.left<-1) }).map(function(e){return e.tagName+"."+e.className}).slice(0,5);
      return JSON.stringify({sw:document.documentElement.scrollWidth, w:window.innerWidth, over:over}) })()`));
    check('390 px: no horizontal scroll, every chart inside the screen', ph.sw <= ph.w + 1 && !ph.over.length, J(ph));
    if (SHOT) { await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 2600, deviceScaleFactor: 1, mobile: true }); await sleep(500); await shot('charts-phone'); }
    await cdp('Emulation.clearDeviceMetricsOverride', {});

    check('none of it changes the order', await ev(SNAP) === before, '');

    // English, in sync: nothing Arabic left in the dashboard but the shop's own names
    await ev('document.getElementById("langBtn").click(); 1'); for (let i = 0; i < 60; i++) { await sleep(500); if (await ev('!!(window.S&&S.ready&&LANG==="en")').catch(() => false)) break; } await sleep(1500);
    await openCharts(); await sleep(500);
    const en = JSON.parse(await ev(`(function(){ i18nKeepRefresh(); var d=document.getElementById("chDash"); if(!d) return JSON.stringify({none:true}); var txt=d.innerText;
      I18N_KEEP.forEach(function(k){ txt=txt.split(k).join("") }); var left=(txt.match(/[\\u0600-\\u06FF][\\u0600-\\u06FF\\s]*/g)||[]).map(function(s){return s.trim()}).filter(Boolean);
      return JSON.stringify({dir:document.documentElement.dir, left:left.slice(0,12)}) })()`));
    check('English: left-to-right, no Arabic left in the dashboard', en.dir === 'ltr' && !en.none && !en.left.length, J(en));
    await shot('charts-en');
  } finally { try { ws.close(); } catch (e) { } proc.kill(); await sleep(800); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { } }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR ' + (e && e.stack || e)); process.exit(1); });
