'use strict';
/*
 * The acceptance gate (owner, 1.7.268: «اختبر التطبيق بالكامل… حل الأمر بشكل نهائي وقطعي»). Every release passes it.
 * On a copy of this computer's real records; DAFTAR_EXE=…\Talabia.exe runs it on the packaged app.
 *   1. matrix   every level (each establishment, each brand, every branch) × every preset × 3 typed/picked/past ranges:
 *               the fields, the state and the day count agree; the week starts on the shop's setting; under 300 ms; never left dimmed
 *   2. numbers  every figure on screen recomputed from the raw record over exactly the chosen days (tools/acceptance-page.js)
 *   3. words    no fixed window inside a period (alerts, accuracy, the comparisons hub and the bar itself say theirs), no
 *               percent that is not its two numbers' change, no best seller or «ممتاز» without sales, no NaN, no empty box,
 *               no English in the Arabic screen or Arabic in the English one (the shop's own names aside)
 *   4. function every tab, tab menu, section card, the branch picker, the date fields, عرض, Enter, Esc, the heat map's pin,
 *               the report buttons — in Arabic and English, light and dark, desktop, tablet and phone: under 150 ms (a tab
 *               or a branch under 300 ms), no page error, no sideways scroll, cards side by side the same height
 * Writes the counts per area to handoff-1.7.268/acceptance.json (ACCEPTANCE.md is written from it).
 *
 *   node tools/test-full-acceptance.js
 */
const fs = require('fs'), path = require('path');
const { runReal, check, J } = require('./real-app');
const LIB = fs.readFileSync(path.join(__dirname, 'acceptance-page.js'), 'utf8');
const OUT = path.join(__dirname, '..', 'handoff-1.7.268', 'acceptance.json');

runReal(async (ev, send, init) => {
  const inject = async () => { await ev(LIB + ';1'); await ev('(async function(){ for(var t=0;t<80;t++){ var miss=0; S.ws.branches.forEach(function(b){ if(!anRec(b)) miss++ }); if(!miss) break; await new Promise(function(r){setTimeout(r,150)}) } return 1 })()'); await ev(`(function(){ var n={}; S.ws.branches.forEach(function(b){ n[b.name]=1; n[brandWord(b.brand)]=1; var rc=b.id===S.branchId?{products:S.products}:anRec(b); ((rc&&rc.products)||[]).forEach(function(p){ if(p&&p.name) n[p.name]=1 }) }); (S.events||[]).forEach(function(e){ if(e&&e.name) n[e.name]=1 }); ((S.cat&&S.cat.items)||[]).forEach(function(i){ if(i&&i.name) n[i.name]=1; if(i&&i.unit) n[i.unit]=1 }); I18N_KEEP.forEach(function(k){ n[k]=1 });
      ["CANELÉS","Canelés","Chezzz","CHEZZZ","Cake","Village","Talabia","KAYO","PDF","ABC","Open-Meteo","Excel","Odoo","WhatsApp","Groq","Gemini","OpenAI","OpenRouter","Claude","Supabase","Google","Meta","Llama","Mistral","DeepSeek","Qwen","Anthropic","Cloudflare","Workers","Cerebras","Together","Hugging","Face","Nager","Date","OpenStreetMap","Nominatim","Open-Meteo","ROAS","PNG","JPG","SVG","Cyber","Monday","EN","SKU","CSV","RTL"].forEach(function(x){ n[x]=1 });
      var n0=n; n={}; Object.keys(n0).forEach(function(k){ n[k]=1; n[String(k).replace(/[\\u064B-\\u0652]/g,"")]=1 }); var words=[]; Object.keys(n).forEach(function(x){ String(x).split(/[^A-Za-zÀ-ÿ؀-ۿ0-9]+/).forEach(function(y){ if(y) words.push(y.replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&")) }) });
      ACC.nameList=Object.keys(n); ACC.names=new RegExp("^("+words.join("|")+")$|"+Object.keys(n).map(function(x){return String(x).replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&")}).join("|"),"i"); return 1 })()`); };
  const metrics = (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
  const merged = { counts: {}, fails: [] };
  const collect = async () => { const x = JSON.parse(await ev('JSON.stringify({counts:ACC.counts, fails:ACC.fails})'));
    Object.keys(x.counts).forEach(k => { const m = merged.counts[k] || (merged.counts[k] = { checks: 0, passed: 0 }); m.checks += x.counts[k].checks; m.passed += x.counts[k].passed; }); merged.fails = merged.fails.concat(x.fails); };
  await inject();
  // every establishment, brand and branch's record read before timing anything
  await ev(`(async function(){ for(var t=0;t<80;t++){ var miss=0; S.ws.branches.forEach(function(b){ if(!anRec(b)) miss++ }); if(!miss) break; await __w(150) } return 1 })()`);
  await inject();   // the shop's own names, now that every branch's record is read
  const levels = JSON.parse(await ev(`JSON.stringify([].concat(anEsts().map(function(e){return {lv:"est", id:e.id, name:e.name}}), anBrands().map(function(b){return {lv:"brand", id:b.key, name:brandWord(b.key)}}), S.ws.branches.map(function(b){return {lv:"branch", id:b.id, name:b.name}})))`));
  console.log('levels: ' + levels.map(l => l.lv + ':' + l.id).join(', '));

  /* ---------- 1–3: the period matrix, its numbers and its words ---------- */
  const ONLY = process.env.ACC_ONLY || '';
  for (const L of (ONLY && ONLY !== 'matrix' ? [] : levels)) {
    const r = await ev(`(async function(){
      var L=${J(L)}, w=__w;
      if(L.lv==="branch"){ if(S.branchId!==L.id){ await openBranch(L.id); await w(300) } AN.lv="branch" } else if(L.lv==="est"){ AN.lv="est"; AN.est=L.id } else { AN.lv="brand"; AN.brand=L.id }
      localStorage.setItem("talabia.chGroup.v1","0");
      S.tab="stats"; render(); await w(300); for(var t=0;t<60&&document.querySelector("#view .anSkel");t++) await w(100);
      var list=L.lv==="brand"?anBranchesOf(L.id):L.lv==="est"?anEstBranches(anEsts().filter(function(e){return e.id===L.id})[0]):null;
      var P=AN_PRESETS.map(function(o){return o[0]}), times=[];
      var after=async function(tag,kind){ await ACC.idle(); ACC.checkBar(tag,kind);
        if(L.lv==="branch"){ paneFillAll(document.getElementById("view")); await w(60); ACC.checkBranchNumbers(tag) } else { await w(700); ACC.checkGroupNumbers(tag,list);
          var parts=L.lv==="est"?anEsts().filter(function(e){return e.id===L.id})[0].brands.map(function(b){ return {name:brandWord(b.key), list:anBranchesOf(b.key)} }):anBranchesOf(L.id).map(function(b){ return {name:b.name, list:[b]} });
          ACC.checkPartsLine(tag,parts) }   // the KPI figures count up for 550 ms
        ACC.checkWords(tag,"ar",ACC.names) };
      for(var i=0;i<P.length;i++){ var p=P[i], tag=L.lv+" "+L.name+" · "+p;
        var b=typeof p==="number"?document.querySelector('.statPeriod[data-p="'+p+'"]'):document.querySelector('.statPreset[data-k="'+p+'"]');
        if(!ACC.area("matrix",!!b,tag+": no button")) continue;
        var t0=performance.now(); b.click(); await ACC.idle(); var dt=performance.now()-t0; times.push(Math.round(dt));
        ACC.area("speed",dt<300,tag+": the redraw took "+Math.round(dt)+" ms");
        await after(tag,typeof p==="number"?"period":"preset") }
      // typed by hand, digit by digit, then Enter
      var typeIn=function(el,v){ el.focus(); v.split("").forEach(function(c){ el.dispatchEvent(new KeyboardEvent("keydown",{key:c,bubbles:true})) }); el.value=v; el.dispatchEvent(new Event("input",{bubbles:true})) };
      var rec=Object.keys(S.days).sort(), lastK=rec.length?rec[rec.length-1]:ymd(today()), mid=ymd(addDays(parseYmd(lastK),-20));
      var sf=document.getElementById("statFrom"), st=document.getElementById("statTo");
      if(sf&&st){
        typeIn(sf,mid); typeIn(st,lastK); var t1=performance.now(); st.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true})); await ACC.idle();
        ACC.area("speed",performance.now()-t1<300,L.lv+" "+L.name+" · typed: "+Math.round(performance.now()-t1)+" ms");
        ACC.area("matrix",S.statFrom===mid&&S.statTo===lastK,L.lv+" "+L.name+" · typed "+mid+"→"+lastK+" landed as "+S.statFrom+"→"+S.statTo); await after(L.lv+" "+L.name+" · typed","custom");
        // picked from the calendar: a decision, applied with عرض
        sf=document.getElementById("statFrom"); st=document.getElementById("statTo"); var cf=ymd(addDays(parseYmd(lastK),-9));
        sf.value=cf; sf.dispatchEvent(new Event("input",{bubbles:true})); sf.dispatchEvent(new Event("change",{bubbles:true})); st.value=lastK; st.dispatchEvent(new Event("input",{bubbles:true})); st.dispatchEvent(new Event("change",{bubbles:true})); await w(60);
        var ap=document.getElementById("statApply"); if(ap&&!ap.disabled){ var t2=performance.now(); ap.click(); await ACC.idle(); ACC.area("speed",performance.now()-t2<300,L.lv+" "+L.name+" · picked: "+Math.round(performance.now()-t2)+" ms") }
        ACC.area("matrix",S.statFrom===cf&&S.statTo===lastK,L.lv+" "+L.name+" · picked "+cf+"→"+lastK+" landed as "+S.statFrom+"→"+S.statTo); await after(L.lv+" "+L.name+" · picked","custom");
        // a range that ends in the past
        sf=document.getElementById("statFrom"); st=document.getElementById("statTo"); var pf=ymd(addDays(parseYmd(lastK),-40)), pt=ymd(addDays(parseYmd(lastK),-25));
        typeIn(sf,pf); typeIn(st,pt); st.dispatchEvent(new Event("change",{bubbles:true})); await w(40); var ap2=document.getElementById("statApply"); if(ap2&&!ap2.disabled) ap2.click(); else st.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
        await ACC.idle(); ACC.area("matrix",S.statFrom===pf&&S.statTo===pt,L.lv+" "+L.name+" · past "+pf+"→"+pt+" landed as "+S.statFrom+"→"+S.statTo); await after(L.lv+" "+L.name+" · past","custom");
      }
      var b0=document.querySelector('.statPeriod[data-p="0"]'); if(b0){ b0.click(); await ACC.idle() }
      times.sort(function(a,b){return a-b});
      return JSON.stringify({median:times[Math.floor(times.length/2)], max:times[times.length-1]});
    })()`);
    console.log('     ' + L.lv + ' ' + L.name + ': period clicks median ' + JSON.parse(r).median + ' ms, slowest ' + JSON.parse(r).max + ' ms');
  }


  /* ---------- the language on every screen, folded parts and tips included (1.7.269) ---------- */
  const langPass = async (lang) => { await ev(`(async function(){ var w=__w;
      var fill=async function(){ var v=document.getElementById("view"); try{ var ids={}; Array.prototype.forEach.call(v.querySelectorAll("[data-fold]"),function(b){ ids[b.dataset.fold]=1 }); if(Object.keys(ids).length){ orderFoldsSet(ids); render(); await w(250) } }catch(e){}
        paneFillAll(document.getElementById("view")); Array.prototype.forEach.call(document.querySelectorAll("#view details"),function(d){ d.open=true }); await w(120) };
      var tabs=["order","entry","count","items","recipes","schedule","calendar","finance","setup","branches","admin"].filter(function(t){ return typeof tabAllowed!=="function"||tabAllowed(t) });
      for(var i=0;i<tabs.length;i++){ S.tab=tabs[i]; render(); await w(350); await fill(); ACC.checkLangAll("${lang} tab "+tabs[i],"${lang}",ACC.names) }
      var lv=[["branch",null]].concat(anEsts().map(function(e){return ["est",e.id]}),anBrands().map(function(b){return ["brand",b.key]}));
      for(var j=0;j<lv.length;j++){ AN.lv=lv[j][0]; if(lv[j][0]==="est") AN.est=lv[j][1]; if(lv[j][0]==="brand") AN.brand=lv[j][1];
        for(var g=0;g<3;g++){ localStorage.setItem("talabia.chGroup.v1",String(g)); S.tab="stats"; render(); await w(350);
          for(var p of ["m1","yday",0]){ var b=typeof p==="number"?document.querySelector('.statPeriod[data-p="0"]'):document.querySelector('.statPreset[data-k="'+p+'"]'); if(b){ b.click(); await ACC.idle() } await fill(); ACC.checkLangAll("${lang} "+lv[j].join(" ")+" g"+g+" "+p,"${lang}",ACC.names) } } }
      localStorage.setItem("talabia.chGroup.v1","0"); orderFoldsSet({}); return 1 })()`); };


  /* ---------- the whole app (1.7.271): every tab, both languages, four widths, every theme; screenshots of every screen ---------- */
  const SHOTS = path.join(__dirname, '..', 'handoff-1.7.271', 'screens');
  const appPass = async (lang) => {
    fs.mkdirSync(SHOTS, { recursive: true });
    const tabs = JSON.parse(await ev('JSON.stringify(["order","schedule","count","entry","items","recipes","calendar","stats","finance","setup","branches","admin"].filter(function(t){ return typeof tabAllowed!=="function"||tabAllowed(t) }))'));
    const themes = JSON.parse(await ev('JSON.stringify([].concat(THEMES.light.map(function(t){return ["light",t.id]}),THEMES.dark.map(function(t){return ["dark",t.id]})))'));
    const show = async (tab, fill) => ev(`(async function(){ S.tab=${J(tab)}; if(S.tab==="stats") AN.lv="branch"; render(); await __w(250); if(${fill?1:0}){ paneFillAll(document.getElementById("view")); Array.prototype.forEach.call(document.querySelectorAll("#view details"),function(d){ d.open=true }); await __w(120) } return 1 })()`);
    for (const [nm, w, h, mob] of [['1920', 1920, 1080, false], ['1366', 1366, 768, false], ['tablet', 820, 1180, true], ['phone', 390, 844, true]]) {
      await metrics(w, h, mob);
      for (const mode of ['light', 'dark']) {
        await ev(`(function(){ document.documentElement.setAttribute("data-theme",${J(mode)}); try{ localStorage.setItem(themeKey(),${J(mode)}) }catch(e){} applyBrand(CUR_BRAND); return 1 })()`);
        for (const tab of tabs) {
          await show(tab, true);
          await ev(`(function(){ ACC.checkLayoutDeep(${J(lang+' '+nm+' '+mode+' '+tab)}); ACC.checkText(${J(lang+' '+nm+' '+mode+' '+tab)},${J(lang)}); return 1 })()`);
          if (nm === '1366' || nm === 'phone') { await show(tab, false); const s = await send('Page.captureScreenshot', { format: 'png' }); if (s.result && s.result.data) fs.writeFileSync(path.join(SHOTS, lang + '-' + nm + '-' + mode + '-' + tab + '.png'), Buffer.from(s.result.data, 'base64')); }
        }
      }
    }
    // every theme, at 1366, on every tab
    await metrics(1366, 768, false);
    for (const [mode, id] of themes) {
      await ev(`(function(){ var P=themePrefs(); P[${J(mode)}]=${J(id)}; themePrefsSave(P); document.documentElement.setAttribute("data-theme",${J(mode)}); try{ localStorage.setItem(themeKey(),${J(mode)}) }catch(e){} applyBrand(CUR_BRAND); return 1 })()`);
      for (const tab of tabs) { await show(tab, true); await ev(`(function(){ ACC.checkLayoutDeep(${J(lang+' theme '+id+' '+tab)}); return 1 })()`); }
    }
    await ev('(function(){ var P=themePrefs(); P.light="brand"; P.dark="brand"; themePrefsSave(P); document.documentElement.setAttribute("data-theme","light"); applyBrand(CUR_BRAND); S.tab="stats"; render(); return 1 })()');
    await metrics(1600, 1000, false);
  };

  /* ---------- 4: function, at three widths, light and dark ---------- */
  const SIZES = [['desktop', 1600, 1000, false], ['tablet', 820, 1180, true], ['phone', 390, 844, true]];
  const funcPass = async (lang) => {
    // 1.7.290: the module pages are made ready a few seconds after start (one at a time, at idle); the timings start once that is done
    await ev('(async function(){ for(var i=0;i<80&&!(MOD_WARM>=3);i++) await __w(250); await __w(2500); return 1 })()');
    for (const [nm, w, h, mob] of SIZES) for (const theme of ['light', 'dark']) {
      await metrics(w, h, mob);
      await ev(`(async function(){ var cur=document.documentElement.getAttribute("data-theme")||"light"; if(cur!==${J(theme)}) document.getElementById("themeBtn").click(); await __w(2000); return 1 })()`);   // 1.7.291: the module pages take the new look too (same window thread); timings start after
      await ev(`(async function(){
        var tag=${J(lang + ' ' + nm + ' ' + theme)}, w=__w;
        var tabs=function(){ return Array.prototype.slice.call(document.querySelectorAll("#tabs button[data-tab]")).filter(function(b){return !b.hidden}) };
        if(!tabs().length){ S.tab="stats"; render(); await w(200) }
        var list=tabs().length?tabs().map(function(b){return b.dataset.tab}):["order","entry","items","recipes","schedule","calendar","stats","setup"];
        for(var pass=0;pass<2;pass++) for(var i=0;i<list.length;i++){ var b=document.querySelector('#tabs button[data-tab="'+list[i]+'"]');
          var dt=await ACC.timed(function(){ if(b&&b.getClientRects().length) b.click(); else { S.tab=list[i]; render() } });
          if(pass&&dt>=300){ for(var rt2=0;rt2<2&&dt>=300;rt2++){ S.tab=list[(i+1)%list.length]; render(); await w(80); dt=Math.min(dt,await ACC.timed(function(){ if(b&&b.getClientRects().length) b.click(); else { S.tab=list[i]; render() } })) } }   // 1.7.290: measured again when slow once
          if(pass){ ACC.area("function",dt<300,tag+": tab "+list[i]+" "+Math.round(dt)+" ms"); ACC.checkLayout(tag+" "+list[i]);
            // every section card of this screen: open, then close
            var secs=Array.prototype.slice.call(document.querySelectorAll("#view .paneSec")).filter(function(x){return x.getClientRects().length});
            for(var j=0;j<secs.length;j++){ var s=document.querySelector('#view .paneSec[data-g="'+secs[j].dataset.g+'"][data-s="'+secs[j].dataset.s+'"]'); if(!s) continue; var was=s.classList.contains("on");
              var ds=await ACC.timed(function(){ s.click() });
              /* 1.7.290: a single slow press (the computer busy, a clean-up of memory) is measured again, up to twice; a card slow every time still fails */
              for(var rt=0;rt<2&&ds>=150;rt++){ s.click(); await w(500); s=document.querySelector('#view .paneSec[data-g="'+secs[j].dataset.g+'"][data-s="'+secs[j].dataset.s+'"]'); if(!s) break; if(s.classList.contains("on")!==was){ s.click(); await w(60) } s=document.querySelector('#view .paneSec[data-g="'+secs[j].dataset.g+'"][data-s="'+secs[j].dataset.s+'"]'); ds=Math.min(ds,await ACC.timed(function(){ s.click() })) }
              ACC.area("function",ds<150,tag+" "+list[i]+": card «"+s.dataset.s+"» "+Math.round(ds)+" ms");
              if(!was){ ACC.checkLayout(tag+" "+list[i]+" · "+s.dataset.s); var em=Array.prototype.filter.call(document.querySelectorAll('#view .pane[data-s="'+s.dataset.s+'"] .card'),function(c){ return c.getClientRects().length&&!c.textContent.trim()&&!c.querySelector("svg,canvas,img,input,select,button") }); ACC.area("function",!em.length,tag+" "+list[i]+" · "+s.dataset.s+": "+em.length+" empty boxes"); s.click() } await w(20) }
            await w(60) } }
        // the analysis at branch level: Pulse, its heat map pin, the report buttons, the date fields, Esc
        S.tab="stats"; AN.lv="branch"; render(); await w(200); var pc=document.querySelector('#view .paneSec[data-s="charts"]'); if(pc&&!pc.classList.contains("on")) pc.click(); await w(200);
        var cell=document.querySelector("#chHeat .chCell[data-k]"); if(cell){ var dp=await ACC.timed(function(){ cell.click() }); var dr=document.getElementById("chHeatDrill");
          ACC.area("function",dp<150&&dr&&!dr.hidden&&dr.textContent.trim().length>0,tag+": heat map pin "+Math.round(dp)+" ms");
          await ACC.timed(function(){ cell.click() }); ACC.area("function",dr.hidden,tag+": heat map unpin leaves no box") }
        var keepOut=window.desktop&&window.desktop.docOut, called=0; if(window.desktop) window.desktop.docOut=function(){ called++; return Promise.resolve({ok:true}) };
        var rp=document.getElementById("anRepPdf"); if(rp){ var d1=await ACC.timed(function(){ rp.click() }); ACC.area("function",d1<150,tag+": تقرير PDF "+Math.round(d1)+" ms") }
        var rc=document.getElementById("anRepCopy"); if(rc){ var d2=await ACC.timed(function(){ rc.click() }); ACC.area("function",d2<150,tag+": انسخ التقرير "+Math.round(d2)+" ms") }
        if(window.desktop) window.desktop.docOut=keepOut;
        var sf=document.getElementById("statFrom"); if(sf){ var d3=await ACC.timed(function(){ sf.focus(); sf.click() }); ACC.area("function",d3<150,tag+": the date field "+Math.round(d3)+" ms");
          document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); sf.blur() }
        ACC.checkLayout(tag+" stats");
        // the tab menu: resting on a tab with sections shows them; a choice opens it
        var tb=document.querySelector('#tabs button[data-tab="schedule"]');
        if(tb&&tb.getClientRects().length&&window.matchMedia("(pointer:fine)").matches){ tb.dispatchEvent(new MouseEvent("mouseover",{bubbles:true})); tb.dispatchEvent(new MouseEvent("mouseenter",{bubbles:false})); await w(420);
          var tm=document.getElementById("tabMenu"), it=tm&&!tm.hidden?tm.querySelector("button,[data-s]"):null;
          if(it){ var d4=await ACC.timed(function(){ it.click() }); ACC.area("function",d4<300,tag+": tab menu choice "+Math.round(d4)+" ms") } tb.dispatchEvent(new MouseEvent("mouseout",{bubbles:true})) }
        // the branch picker
        var bp=document.getElementById("branchPick"); if(bp&&bp.options&&bp.options.length>1){ var other=Array.prototype.filter.call(bp.options,function(o){return o.value&&o.value!==S.branchId})[0], back=S.branchId;
          if(other){ var t0=performance.now(); bp.value=other.value; bp.dispatchEvent(new Event("change",{bubbles:true})); for(var z=0;z<300&&S.branchId!==other.value;z++) await w(5); await ACC.idle();
            ACC.area("function",performance.now()-t0<300,tag+": branch picker "+Math.round(performance.now()-t0)+" ms"); await openBranch(back); await w(200) } }
        return 1 })()`);
    }
    await metrics(1600, 1000, false);
  };
  if (!ONLY || ONLY === 'lang') await langPass('ar');
  if (!ONLY || ONLY === 'app') await appPass('ar');
  if (!ONLY || ONLY === 'func') await funcPass('ar');

  /* ---------- the English screens: the words, every level, two periods ---------- */
  if (!ONLY || ONLY === 'en' || ONLY === 'lang' || ONLY === 'app') {
  await collect(); await ev('document.getElementById("langBtn").click(); 1'); await new Promise(r => setTimeout(r, 2500)); await init(); await inject();
  await ev(`(async function(){ var w=__w;
    var lv=[["branch",null]].concat(anEsts().map(function(e){return ["est",e.id]}),anBrands().map(function(b){return ["brand",b.key]}));
    for(var i=0;i<lv.length;i++){ AN.lv=lv[i][0]; if(lv[i][0]==="est") AN.est=lv[i][1]; if(lv[i][0]==="brand") AN.brand=lv[i][1]; S.tab="stats"; render(); await w(400);
      ["m1",0].forEach(function(){}); for(var p of ["m1",0]){ var b=typeof p==="number"?document.querySelector('.statPeriod[data-p="0"]'):document.querySelector('.statPreset[data-k="m1"]'); if(b){ b.click(); await ACC.idle() } paneFillAll(document.getElementById("view")); await w(80); ACC.checkWords("en "+lv[i].join(" ")+" "+p,"en",ACC.names) } }
    var tabs=Array.prototype.slice.call(document.querySelectorAll("#tabs button[data-tab]")).filter(function(b){return !b.hidden});
    for(var j=0;j<tabs.length;j++){ tabs[j].click(); await w(300); paneFillAll(document.getElementById("view")); await w(60); ACC.checkWords("en tab "+tabs[j].dataset.tab,"en-basic",ACC.names) }
    return 1 })()`);
  if (ONLY !== 'app') await langPass('en');
  if (!ONLY || ONLY === 'app') await appPass('en');
  if (!ONLY) await funcPass('en');
  }
  await collect();

  // the Odoo link (1.7.272): the same report by link and by file, a day the shop wrote, the key: tools/test-odoo.js
  if (!ONLY || ONLY === 'odoo') {
    const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'test-odoo.js')], { encoding: 'utf8', env: process.env, timeout: 600000, windowsHide: true });
    const out = String(r.stdout || ''), m = /(\d+) passed, (\d+) failed/.exec(out), p = m ? +m[1] : 0, f = m ? +m[2] : 1;
    merged.counts.odoo = { checks: p + f, passed: p };
    out.split('\n').filter(l => /^\s*FAIL/.test(l)).forEach(l => merged.fails.push('odoo · ' + l.trim().slice(0, 300)));
  }

  // the expiry module (1.7.274): no record lost, the tracker untouched, forecasts unmoved: tools/test-expiry.js
  if (!ONLY || ONLY === 'expiry') {
    const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'test-expiry.js')], { encoding: 'utf8', env: process.env, timeout: 600000, windowsHide: true });
    const out = String(r.stdout || ''), m = /(\d+) passed, (\d+) failed/.exec(out), p = m ? +m[1] : 0, f = m ? +m[2] : 1;
    merged.counts.expiry = { checks: p + f, passed: p };
    out.split('\n').filter(l => /^\s*FAIL/.test(l)).forEach(l => merged.fails.push('expiry · ' + l.trim().slice(0, 300)));
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, J(merged, null, 1), 'utf8');
  Object.keys(merged.counts).forEach(k => console.log('     ' + k + ': ' + merged.counts[k].passed + ' / ' + merged.counts[k].checks));
  if (merged.fails.length) console.log(merged.fails.slice(0, 60).map(f => '     · ' + f).join('\n'));
  Object.keys(merged.counts).forEach(k => check(k + ': every check passes (' + merged.counts[k].passed + ' / ' + merged.counts[k].checks + ')', merged.counts[k].passed === merged.counts[k].checks));
});
