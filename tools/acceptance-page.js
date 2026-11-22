/* 1.7.290: totals add every counted unit together (sumUnitOf); the checks group the same way */
var aggU=function(p){ return typeof sumUnitOf==="function"?sumUnitOf(p):unitOf(p) };
/* The in-page half of tools/test-full-acceptance.js (injected; not part of the app). window.ACC holds the checks.
   Every number is recomputed here from the raw record: each day's entries, hasSold / demandOf, the dates of the period. */
(function(){
var A=window.ACC={fails:[], counts:{}, examples:{}};
function area(a,ok,what){ A.counts[a]=A.counts[a]||{checks:0,passed:0}; A.counts[a].checks++; if(ok) A.counts[a].passed++; else if(A.fails.length<4000) A.fails.push(a+" · "+what); return ok }
A.area=area;
var w=function(ms){return new Promise(function(r){setTimeout(r,ms)})};
var frames=function(){ return new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r) }) }) };
A.idle=async function(){ for(var i=0;i<600;i++){ var v=document.getElementById("anView"); if(!STAT_T&&!(v&&v.classList.contains("anBusy"))&&!S.renderPending) break; await w(5) } await frames() };
var num=function(t){ if(t==null) return null; var m=String(t).replace(/,/g,"").match(/-?\d+(\.\d+)?/); return m?+m[0]:null };
var r1=function(v){ return Math.round(v*10)/10 };
var near=function(a,b,tol){ return a!=null&&b!=null&&Math.abs(a-b)<=(tol==null?0.051:tol) };

/* ---------- the raw record ---------- */
function inR(rng,k){ return (!rng.from||k>=rng.from)&&(!rng.to||k<=rng.to) }
function rawRange(rng){ var r=normRange(rng); return Object.keys(S.days).sort().filter(function(k){ return inR(r,k) }) }
function recorded(k){ var it=(S.days[k]||{}).items||{}; for(var pid in it) if(hasSold(it[pid])) return true; return false }
function rawSum(pl,ks){ var t={}, w=0, q=0, per={}; ks.forEach(function(k){ var it=(S.days[k]||{}).items||{}; pl.forEach(function(p){ var e=it[p.id]; if(!hasSold(e)) return; var d=demandOf(e), u=aggU(p); t[u]=(t[u]||0)+d; q+=d; w+=+e.waste||0; per[p.id]=(per[p.id]||0)+d }) }); return {byUnit:t, q:q, waste:w, per:per} }
function covered(k){ try{ var c=coverageOf(k); return !!(c&&c.complete) }catch(e){ return false } }
function rawAvgOver(p,ks){ var t=0,n=0; ks.forEach(function(k){ var e=((S.days[k]||{}).items||{})[p.id]; if(hasSold(e)){ t+=demandOf(e); n++ } else if(covered(k)&&p.active!==false){ n++ } }); return n?{avg:t/n,total:t,days:n}:null }
function pulseDay(pl,k){ var it=(S.days[k]||{}).items||{}, any=false, q=0; pl.forEach(function(p){ var e=it[p.id]; if(hasSold(e)){ any=true; q+=demandOf(e) } else if(covered(k)&&p.active!==false) any=true }); return {any:any,q:q} }

/* ---------- the period bar: what the fields say, what the state says, the day count ---------- */
A.checkBar=function(tag,kind){
  var sf=document.getElementById("statFrom"), st=document.getElementById("statTo"), dd=document.getElementById("statDays"); if(!sf||!st) return area("matrix",false,tag+": no period bar");
  var R=statRange(), ks=Object.keys(S.days).sort(), first=ks.length?ks[0]:ymd(today());
  if(anLevel()!=="branch") first=sf.value&&!R.from?sf.value:first;   // the levels above start at their own first day
  var f=R.from||first, t=R.to||ymd(today()), n=f&&t&&f<=t?datesBetween(f,t).length:0;
  area("matrix",!R.from||sf.value===R.from,tag+": From field "+sf.value+" vs state "+R.from);
  area("matrix",st.value===t,tag+": To field "+st.value+" vs "+t);
  area("matrix",(S.statFrom||null)===(kind==="custom"||kind==="preset"?R.from:S.statFrom),tag+": S.statFrom "+S.statFrom);
  var ddn=dd?(/يوم واحد/.test(dd.textContent)?1:/يومان/.test(dd.textContent)?2:num(dd.textContent)):null; area("matrix",!dd||!n||ddn===n,tag+": day count «"+(dd&&dd.textContent)+"» vs "+n);
  if(kind==="preset"&&(S.statPreset==="w0"||S.statPreset==="w1")) area("matrix",parseYmd(R.from).getDay()===WEEK_START,tag+": the week starts on "+DOW_AR[parseYmd(R.from).getDay()]+", the setting is "+DOW_AR[WEEK_START]);
  var v=document.getElementById("anView"); area("matrix",!(v&&v.classList.contains("anBusy")),tag+": the view is left dimmed");
};

/* ---------- branch level: every figure on screen against the raw record ---------- */
A.checkBranchNumbers=function(tag){
  var rng=statRange(), ks=rawRange(rng), act=activeProducts(), rec=ks.filter(recorded), X=rawSum(act,ks), units=Object.keys(X.byUnit).filter(function(u){return X.byUnit[u]>0});
  var view=document.getElementById("view"), note=(view.querySelector(".section-head .note")||{}).textContent||"";
  if(!rec.length){ area("numbers",/لا أيام مسجلة|لا توجد أيام|سجل يوما واحدا/.test(view.innerText.replace(/[\u064B-\u0652]/g,"")),tag+": no recorded day, and the screen does not say so"); return }
  var nd0=/(^|[^ء-ي])يوم واحد/.test(note)?1:/(^|[^ء-ي])يومان/.test(note)?2:num((note.match(/(\d+)\s*(يوم|أيام)/)||[])[1]);
  area("numbers",nd0===rec.length,tag+": recorded days «"+note+"» vs "+rec.length);
  var cards=view.querySelectorAll(".cards .card .val");
  var totT=cards[0]?cards[0].textContent:"", avgT=cards[1]?cards[1].textContent:"";
  units.forEach(function(u){ var m=totT.replace(/,/g,"").match(new RegExp("([\\d.]+)\\s*"+u)), m2=avgT.replace(/,/g,"").match(new RegExp("([\\d.]+)\\s*"+u));
    area("numbers",m&&near(+m[1],r1(X.byUnit[u])),tag+": total «"+totT+"» vs "+r1(X.byUnit[u])+" "+u);
    area("numbers",m2&&near(+m2[1],r1(X.byUnit[u]/rec.length)),tag+": daily average «"+avgT+"» vs "+r1(X.byUnit[u]/rec.length)+" "+u) });
  var sold=act.filter(function(p){return (X.per[p.id]||0)>0}).length, sv=cards[2]?cards[2].textContent.replace(/\s/g,""):"";
  area("numbers",sv===sold+"/"+act.length,tag+": items sold «"+sv+"» vs "+sold+"/"+act.length);
  // best and worst sellers: the names the summary gives
  var best=null, worst=null; act.forEach(function(p){ var t=X.per[p.id]||0; if(t>0&&(!best||t>X.per[best.id])) best=p; if(t>0&&(!worst||t<X.per[worst.id])) worst=p });
  var txt=view.innerText.replace(/[\u064B-\u0652]/g,""), bl=(txt.match(/الأكثر مبيعا:\s*([^\n،]+)/)||[])[1], wl=(txt.match(/الأقل مبيعا:\s*([^\n،]+)/)||[])[1]; var nt=function(x){ return String(x||"").replace(/[\u064B-\u0652]/g,"").trim() };
  if(best) area("numbers",bl&&act.some(function(p){ return (X.per[p.id]||0)===X.per[best.id]&&nt(bl)===nt(p.name) }),tag+": best seller «"+bl+"» vs "+best.name);
  if(worst&&best&&worst.id!==best.id) area("numbers",wl&&act.some(function(p){ return (X.per[p.id]||0)===X.per[worst.id]&&nt(wl)===nt(p.name) }),tag+": worst seller «"+wl+"» vs "+worst.name);
  var wm=txt.match(/الهدر:[^\n]*\(([\d.]+)٪ من المباع\)/); if(wm&&X.q>0) area("numbers",near(+wm[1],r1(X.waste/X.q*100)),tag+": waste «"+wm[1]+"٪» vs "+r1(X.waste/X.q*100));
  // Pulse (نبض المبيعات) when its first group is drawn
  var PP=periodPair(rng), pl=chProducts(null), kv=view.querySelector('.chKpi[data-k="sales"] .chKv'), ka=view.querySelector('.chKpi[data-k="avg"] .chKv');
  if(kv){ var s=0, na=0; PP.A.forEach(function(k){ var d=pulseDay(pl,k); if(d.any){ s+=d.q; na++ } });
    var one=!!commonUnit(pl);
    area("numbers",one?near(num(kv.textContent),Math.round(s*10)/10,0.051)||(!(s>0.049)&&/-/.test(kv.textContent)):/-/.test(kv.textContent),tag+": Pulse sales «"+kv.textContent+"» vs "+r1(s));
    if(ka&&one&&na) area("numbers",near(num(ka.textContent),r1(s/na)),tag+": Pulse daily average «"+ka.textContent+"» vs "+r1(s/na)) }
  var cs=view.querySelector("#chPerCard .chSay");
  if(cs){ var IR=insightRange(rng), ct=0; IR.dates.forEach(function(k){ var d=pulseDay(pl,k); if(d.any) ct+=d.q }); area("numbers",near(num(cs.textContent.replace(/^[^\d]*/,"")),r1(ct),0.6),tag+": the curve «"+cs.textContent.slice(0,40)+"» vs "+r1(ct)) }
  Array.prototype.forEach.call(view.querySelectorAll("#chHeat .chCell[data-k]"),function(c){ var d=pulseDay(pl,c.dataset.k), v=c.dataset.v===""?null:+c.dataset.v;
    area("numbers",d.any?near(v,d.q,1e-6):v==null,tag+": heat map "+c.dataset.k+" «"+c.dataset.v+"» vs "+(d.any?d.q:"none")) });
  // ABC: each product's class, rising and idle, recomputed
  var rows=view.querySelectorAll("#abcTable tbody tr[data-pid]");
  if(rows.length){ var R=insightRange(rng), keys=R.dates, PPa=periodPair(rng), short=!PPa.all&&PPa.A.length<7, plist=activeProducts().filter(function(p){return !(OFFER_DEMAND.on&&isOffer(p))});
    var rr=plist.map(function(p){ var a=rawAvgOver(p,keys); return {p:p, total:a?a.total:0, l:PPa.all?rawAvgOver(p,keys.slice(-14)):rawAvgOver(p,PPa.A), b:PPa.all?rawAvgOver(p,keys.slice(-28,-14)):rawAvgOver(p,PPa.B)} });
    var byU={}; rr.forEach(function(r){ var u=aggU(r.p); byU[u]=(byU[u]||0)+r.total }); rr.forEach(function(r){ r.share=byU[aggU(r.p)]>0?r.total/byU[aggU(r.p)]:0 });
    rr.sort(function(a,b){return b.share-a.share}); Object.keys(byU).forEach(function(u){ var cum=0; rr.filter(function(r){return aggU(r.p)===u}).forEach(function(r){ cum+=r.share; r.cls=cum-r.share<0.7?"A":cum-r.share<0.9?"B":"C" }) });
    var by={}; rr.forEach(function(r){ by[r.p.id]=r });
    Array.prototype.forEach.call(rows,function(tr){ var r=by[tr.dataset.pid]; if(!r) return;
      var star=!short&&!!(r.l&&r.b&&r.b.avg>0&&(PPa.all||(r.l.days>=4&&r.b.days>=4))&&(r.l.avg-r.b.avg)/r.b.avg>0.15), sleep=!short&&(!r.l||r.l.total===0);
      area("numbers",tr.dataset.cls===r.cls,tag+": ABC class of "+r.p.name+" «"+tr.dataset.cls+"» vs "+r.cls);
      area("numbers",(tr.dataset.star==="1")===star,tag+": «صاعد» for "+r.p.name+" shown "+tr.dataset.star+" vs "+star);
      area("numbers",(tr.dataset.sleep==="1")===sleep,tag+": «راكد» for "+r.p.name+" shown "+tr.dataset.sleep+" vs "+sleep);
      area("numbers",near(+tr.dataset.share,Math.round(r.share*10000)/10000,0.00011),tag+": share of "+r.p.name+" "+tr.dataset.share+" vs "+r.share.toFixed(4)) }) }
  // materials per day: over the days of the period that have sales
  try{ if(catHasRules(S.cat)){ var O=opReport(rng); O.rows.forEach(function(r){ area("numbers",near(r.dailyAvg*O.days,r.total,1e-6)&&O.days===ks.length,tag+": materials «"+r.item.name+"» per day over "+O.days+" days, the period has "+ks.length) }) } }catch(e){ area("numbers",false,tag+": materials "+e) }
  // the comparison with the same number of days before: the smart summary and the trend card
  var sm=(smartSummary(rng).match(/مبيعات الفرع[^<]*/)||[""])[0];
  if(sm&&!PP.all){ var pa=0,na2=0,pb=0,nb=0; PP.A.forEach(function(k){ var d=pulseDay(pl,k); if(d.any){ pa+=d.q; na2++ } }); PP.B.forEach(function(k){ var d=pulseDay(pl,k); if(d.any){ pb+=d.q; nb++ } });
    if(na2&&nb&&pb>0){ var pc=Math.round(((pa/na2)-(pb/nb))/(pb/nb)*100), shown=num((sm.match(/(\d+)٪/)||[])[1]); area("numbers",/ثابتة/.test(sm)?Math.abs(pc)<=3:shown===Math.abs(pc),tag+": «"+sm+"» vs "+pc+"٪") } }
  // the branch compare table: each branch's daily average over the period
  Array.prototype.forEach.call(view.querySelectorAll("#brcmpTable tbody tr"),function(tr){ var name=(tr.cells[0].querySelector("b")||tr.cells[0]).textContent.trim(), b=S.ws.branches.filter(function(x){return x.name===name})[0]; if(!b) return;
    var rc=anRec(b); if(!rc) return; var keysB=Object.keys(rc.days||{}).sort().filter(function(k){ var it=rc.days[k].items||{}; for(var p in it) if(hasSold(it[p])) return true; return false });
    var use=PP.all?keysB.slice(-28):keysB.filter(function(k){ return PP.A.indexOf(k)>=0 }), t=0; use.forEach(function(k){ var it=rc.days[k].items||{}; for(var p in it) if(hasSold(it[p])) t+=demandOf(it[p]) });
    var shown=num(tr.cells[2].textContent); area("numbers",use.length?near(shown,r1(t/use.length)):/-/.test(tr.cells[2].textContent),tag+": compare table "+name+" «"+tr.cells[2].textContent+"» vs "+(use.length?r1(t/use.length):"-")) });
};

/* ---------- establishment and brand: the KPI cards against the raw records of their branches ---------- */
A.checkGroupNumbers=function(tag,list){
  var rng=statRange(), r=normRange(rng), t=0, days={}, units={};
  list.forEach(function(b){ var rc=anRec(b); if(!rc) return; var by={}; (rc.products||[]).forEach(function(p){ if(p&&p.active!==false) by[p.id]=p });
    Object.keys(rc.days||{}).forEach(function(k){ if(!inR(r,k)||(r.to==null&&k>ymd(today()))) return; var it=rc.days[k].items||{}, any=false; for(var p in it){ if(!hasSold(it[p])) continue; any=true; if(by[p]){ t+=demandOf(it[p]); var uu=aggU(by[p]); units[uu]=(units[uu]||0)+demandOf(it[p]) } } if(any) days[k]=1 }) });
  var nd=Object.keys(days).length, k=document.querySelectorAll("#view .anKpis .anKpi");
  if(!k.length){ area("numbers",!nd,tag+": no KPI cards though there are "+nd+" recorded days"); return }
  var tv=num((k[0].querySelector(".val")||{}).textContent), dv=num((k[2].querySelector(".val")||{}).textContent);
  var UK=Object.keys(units), totTxt=((k[0].querySelector(".val")||{}).textContent||"").replace(/,/g,"");
  if(UK.length>1){ UK.forEach(function(u){ var m=totTxt.match(new RegExp("([\\d.]+)\\s*"+u)); area("numbers",!!m&&near(+m[1],r1(units[u])),tag+": total «"+totTxt+"» "+u+" vs "+r1(units[u])) }) }   /* 1.7.290: units side by side, each its own */
  else area("numbers",near(tv,Math.round(t*10)/10)||(!t&&/-/.test(k[0].textContent)),tag+": total «"+(k[0].querySelector(".val")||{}).textContent+"» vs "+r1(t));
  area("numbers",dv===nd||(!nd&&/-/.test(k[2].textContent)),tag+": recorded days «"+(k[2].querySelector(".val")||{}).textContent+"» vs "+nd);
  if(Object.keys(units).length===1&&nd) area("numbers",near(num((k[1].querySelector(".val")||{}).textContent),r1(t/nd)),tag+": daily average «"+(k[1].querySelector(".val")||{}).textContent+"» vs "+r1(t/nd));
};

/* ---------- the words on screen ---------- */
var OK_WINDOW='.accBox,.alertRow,.statStickyBar,.anSticky,#anAlerts,[data-s="alerts"],#statAlerts,#accSection,#chAccCard,#chFcCard,#cmpHub,#cmpSection,[data-s="compare"],#wkSection,.cardResMenu,#tabs,#tabMenu,.sideSecs,#asstWin,.paneSec[data-s="alerts"],.paneSec[data-s="accuracy"],.paneSec[data-s="compare"]';
A.checkWords=function(tag,lang,names){
  var view=document.getElementById("view"); if(!view) return;
  var rng=statRange(), PP=periodPair(rng), all=PP.all, total=rawSum(activeProducts(),rawRange(rng)).q;
  var tw=document.createTreeWalker(view,NodeFilter.SHOW_TEXT,null), n, seen={};
  while((n=tw.nextNode())){ var el=n.parentElement; if(!el||!el.getClientRects().length&&!el.closest(".pane")) continue; var s=(n.nodeValue||"").trim(); if(!s) continue;
    s=s.replace(/[\u064B-\u0652]/g,""); var line=(el.closest("li,p,.sayL,td,div")||el).textContent.replace(/\s+/g," ").trim().slice(0,160);
    if(/\bNaN\b|undefined|Infinity/.test(s)) area("words",false,tag+": «"+line+"»");
    if(/نمو إيجابي/.test(s)) area("words",false,tag+": نمو إيجابي «"+line+"»");
    if(/(^|[^\d])-\d+\s*(يوم|أيام|يوماً|صنف|أصناف|صنفاً)/.test(s)) area("words",false,tag+": a negative count «"+line+"»");
    if(lang==="ar"&&/(آخر 7 أيام|آخر 14 يوم|آخر 12 شهر|آخر أسبوعين|آخر 28 يوم|هذا الأسبوع|الأسبوع قبله|السبعة قبلها)/.test(s)&&!el.closest(OK_WINDOW)&&!all&&!seen[line]){ seen[line]=1; area("words",false,tag+": a fixed window inside the period «"+line+"»") }
    if(lang==="ar"){ var lat=s.match(/[A-Za-zÀ-ÿ]{3,}/g); if(lat) lat.forEach(function(x){ if(!names.test(x)) area("words",false,tag+": English inside the Arabic screen «"+x+"» in «"+line+"»") }) }
    if(lang==="en"&&/[؀-ۿ]{2,}/.test(s)&&!names.test(s)) area("words",false,tag+": Arabic inside the English screen «"+s.slice(0,60)+"»");
  }
  // a percent beside two numbers must be their change: «X مقابل Y (+Z٪)» and «X في اليوم مقابل Y (+Z٪)»
  var txt=view.innerText.replace(/,/g,"");
  var re=/([\d.]+)[^\d٪\n]{0,24}?مقابل\s*([\d.]+)[^\d٪\n(]{0,24}\(\s*([+−-]?)(\d+)٪\)/g, m;
  while((m=re.exec(txt))){ var a=+m[1], b=+m[2], z=+m[4]*(m[3]==="−"||m[3]==="-"?-1:1); if(b>0) area("words",Math.abs(Math.round((a-b)/b*100)-z)<=2||Math.abs(z)<=2&&Math.abs(a-b)/b<0.05,tag+": «"+m[0].slice(0,80)+"» the percent is not the change of its two numbers") }
  if(!(total>0)){ area("words",!/الأكثر مبيعاً[^\n]{0,30}0٪|الأكثر مبيعاً:/.test(view.innerText),tag+": a best seller named in a period with no sales"); area("words",!/ممتاز/.test(view.innerText),tag+": «ممتاز» with no sales") }
  // empty cards
  Array.prototype.forEach.call(view.querySelectorAll(".card"),function(c){ if(!c.getClientRects().length||c.closest("[hidden]")) return; var r=c.getBoundingClientRect(); if(r.height<24) return;
    if(!c.textContent.trim()&&!c.querySelector("svg,canvas,img,input,select,button")) area("words",false,tag+": an empty box ("+(c.id||c.className).slice(0,40)+")") });
  area("words",true,tag+": words scanned");
};

/* ---------- the layout at this width: no sideways scroll, no empty boxes, cards side by side the same height ---------- */
A.checkLayout=function(tag){
  var de=document.documentElement; area("function",de.scrollWidth<=window.innerWidth+1,tag+": sideways scroll "+de.scrollWidth+" > "+window.innerWidth);
  Array.prototype.forEach.call(document.querySelectorAll("#view .chGrid"),function(g){ var rows={}; Array.prototype.forEach.call(g.children,function(c){ if(!c.getClientRects().length) return; var r=c.getBoundingClientRect(); var k=Math.round(r.top); (rows[k]=rows[k]||[]).push(Math.round(r.height)) });
    Object.keys(rows).forEach(function(k){ var hs=rows[k]; if(hs.length>1) area("function",Math.max.apply(null,hs)-Math.min.apply(null,hs)<=2,tag+": cards side by side differ in height "+hs.join("/")) }) });
};


/* ---------- the language, everywhere: every text and every tip, shown or folded away (1.7.269) ----------
   English screens: no Arabic letter but the shop's own names. Arabic screens: no English sentence (three English words). */
A.checkLangAll=function(tag,lang,names){
  var strip=function(t){ t=String(t||"").replace(/\u2068[^\u2069]*\u2069/g," ").replace(/[\u2068\u2069\u200e\u200f]/g,"").replace(/[\u064B-\u0652]/g,""); return t.replace(ng,function(){ return " " }) }; var kept=(typeof I18N_KEEP!=="undefined"?I18N_KEEP:[]).map(function(k){ return String(k).replace(/[\u064B-\u0652]/g,"").replace(/[.*+?^${}()|[\]\\]/g,"\\$&") }).filter(Boolean); var NM=(ACC.nameList||[]).map(function(k){ return String(k).replace(/[ً-ْ]/g,"").replace(/[.*+?^${}()|[\]\\]/g,"\\$&") }).concat(kept).filter(function(k){ return String(k).replace(/[^A-Za-zÀ-ÿء-ي]/g,"").length>=2 }).sort(function(a,b){ return b.length-a.length });
  var ng=new RegExp("(?<![\\p{L}])(?:"+NM.join("|")+")(?![\\p{L}])","giu");
  var bw=((window.S&&S.ws&&S.ws.branches)||[]).map(function(b){ return String(b.name).split(/\s+/) }).reduce(function(a,b){ return a.concat(b) },[]).filter(function(w){ return w.length>=4 }).map(function(w){ return w.replace(/[\u064B-\u0652]/g,"") });
  var left=""; var bad=function(t){ var s=strip(t).replace(/\S+\.(xlsx|xls|csv|pdf)\b/gi," ").replace(/العربية/g," ").replace(/\b(Google|Gemini|Groq|OpenRouter|GitHub|Models|Cloudflare|Workers|OpenAI|Claude|Mistral|Meta|Llama|Ollama|Hugging|Face|Inference|Together|Cerebras|SambaNova|Cohere|DeepSeek|Qwen|Kimi|Gemma|AI|API|Flash|Pro|Mini|Lite)\b/g," "); bw.forEach(function(w){ s=s.split(w).join(" ") }); if(lang==="ar"&&/^About the App$/.test(s.trim())) return false; left=(lang==="en"?(s.match(/[ء-ي]+/g)||[]).join(" "):((s.match(/[A-Za-z]{2,}[,.]?\s+[A-Za-z]{2,}[,.]?\s+[A-Za-z]{2,}/)||[""])[0])).slice(0,80); return lang==="en"?/[ء-ي]/.test(s):/[A-Za-z]{2,}[,.]?\s+[A-Za-z]{2,}[,.]?\s+[A-Za-z]{2,}/.test(s) };
  var seen={}, roots=[document.getElementById("view"),document.getElementById("hdr")||document.querySelector("header"),document.getElementById("tabs"),document.getElementById("footbar"),document.getElementById("tabMenu")].filter(Boolean);
  roots.forEach(function(root){
    var tw=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:function(n){ var p=n.parentNode; return p&&/^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(p.nodeName)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT }}), n;
    while((n=tw.nextNode())){ var s=(n.nodeValue||"").trim(); if(!s||seen[s]) continue; seen[s]=1; if(n.parentNode&&n.parentNode.closest&&n.parentNode.closest("#langBtn,.langPick,input,select"+(lang==="ar"?",.about,.sideCredit,.navCredit":""))) continue;   // the credits card is written in English on purpose
      if(s.length<2||/\.(xlsx|xls|csv)\s*$/i.test(s)) continue; if(bad(s)) area("language",false,tag+": «"+s.slice(0,600)+"» ⟶ "+left) }
    Array.prototype.forEach.call(root.querySelectorAll("[title],[data-tip],[aria-label],[placeholder]"),function(e){ if(e.closest("#langBtn,.langPick")) return; ["title","data-tip","aria-label","placeholder"].forEach(function(a){ var v=e.getAttribute(a); if(!v||seen[v]) return; seen[v]=1; if(bad(v)) area("language",false,tag+" ["+a+"]: «"+v.slice(0,600)+"»") }) });
  });
  area("language",true,tag+": scanned");
};


/* ---------- the parts line at the establishment and brand levels (1.7.270): each part's change in the day's average against the
   same number of days before, recomputed from the raw records of its branches; the named best and weakest must be the real ones */
A.checkPartsLine=function(tag,parts){
  /* 1.7.290: a part whose items mix units (pieces and trays) has no single daily average, so no line compares the parts then */
  var uSet={}; parts.forEach(function(x){ (x.list||[]).forEach(function(b){ var rc=anRec(b); ((rc&&rc.products)||[]).forEach(function(p){ if(p&&p.active!==false) uSet[aggU(p)]=1 }) }) });
  if(Object.keys(uSet).length>1){ var el0=Array.prototype.filter.call(document.querySelectorAll("#view .sayL,#view li"),function(e){ var t=e.textContent.replace(/[ً-ْ]/g,""); return /عن المدة نفسها قبلها/.test(t)&&/في متوسط اليوم/.test(t) })[0]; area("numbers",!el0,tag+": the parts line shows though the parts mix units"); return }
  var R=normRange(statRange()); if(!R.from){ var none=Array.prototype.some.call(document.querySelectorAll("#view .sayL,#view li"),function(e){ return /في متوسط اليوم/.test(e.textContent.replace(/[\u064B-\u0652]/g,"")) && /عن المدة نفسها قبلها/.test(e.textContent) }); area("numbers",!none,tag+": the parts line shows on the whole record"); return }
  var to=R.to&&R.to<ymd(today())?R.to:ymd(today()), n=datesBetween(R.from,to).length, pf=ymd(addDays(parseYmd(R.from),-n)), pt=ymd(addDays(parseYmd(R.from),-1));
  var avg=function(list,f,t){ var q=0, days={}; list.forEach(function(b){ var rc=anRec(b); if(!rc) return; var by={}; (rc.products||[]).forEach(function(p){ if(p&&p.active!==false) by[p.id]=1 });
      Object.keys(rc.days||{}).forEach(function(k){ if(k<f||k>t) return; var it=rc.days[k].items||{}, any=false; for(var pid in it){ if(!hasSold(it[pid])) continue; any=true; if(by[pid]) q+=demandOf(it[pid]) } if(any) days[k]=1 }) });
    var d=Object.keys(days).length; return {q:q, d:d, avg:d?q/d:null} };
  var raw=parts.map(function(x){ var c=avg(x.list,R.from,to), b=avg(x.list,pf,pt); var ok=c.d>0&&b.d>=Math.max(1,c.d/2)&&b.avg>0; return {name:x.name, ok:ok, pc:ok?(c.avg-b.avg)/b.avg:null, cur:c, prev:b} });
  var comp=raw.filter(function(x){return x.ok});
  var el=Array.prototype.filter.call(document.querySelectorAll("#view .sayL,#view li"),function(e){ var t=e.textContent.replace(/[\u064B-\u0652]/g,""); return /عن المدة نفسها قبلها/.test(t)&&/في متوسط اليوم/.test(t) })[0];
  if(comp.length<2){ area("numbers",!el,tag+": the parts line shows with fewer than two comparable parts ("+comp.length+")"); return }
  if(!area("numbers",!!el,tag+": no parts line though "+comp.length+" parts are comparable "+JSON.stringify(raw.map(function(x){return x.name+":"+(x.pc==null?"-":Math.round(x.pc*100))})))) return;
  var bs=Array.prototype.map.call(el.querySelectorAll("b"),function(b){return b.textContent.trim()}), pairs=[];
  for(var i=0;i<bs.length-1;i++){ if(!/٪$/.test(bs[i])&&/٪$/.test(bs[i+1])){ pairs.push({name:bs[i], pc:+bs[i+1].replace(/[٪+]/g,"").replace("−","-")}); i++ } }
  pairs.forEach(function(pr){ var r=raw.filter(function(x){ return x.name.trim()===pr.name })[0];
    area("numbers",!!r&&r.ok&&Math.abs(Math.round(r.pc*100)-pr.pc)<=1,tag+": parts line "+pr.name+" "+pr.pc+"٪ vs raw "+(r&&r.pc!=null?Math.round(r.pc*100):"-")) });
  comp.sort(function(a,b){return b.pc-a.pc});
  area("numbers",pairs.some(function(p){return p.name===comp[0].name.trim()})&&pairs.some(function(p){return p.name===comp[comp.length-1].name.trim()}),tag+": the parts line names "+pairs.map(function(p){return p.name}).join("/")+", the real best and weakest are "+comp[0].name+" / "+comp[comp.length-1].name);
  var t=el.textContent; if(comp.every(function(x){return x.pc<0})) area("words",/نزل/.test(t),tag+": all fell, and the line does not say so");
  if(comp.every(function(x){return x.pc>=0})) area("words",/صعد/.test(t),tag+": all rose, and the line does not say so");
};


/* ---------- the whole app (1.7.271): every screen's text and layout ---------- */
A.checkText=function(tag,lang){
  var root=document.getElementById("view"); if(!root) return; var seen={};
  var bad=[[/[«»]/,"guillemets «»"],[/—/,"a long dash"],[/\bundefined\b|\bNaN\b|\[object|\bnull\b|\bInfinity\b/,"debug text"],[/\b(Lorem|lorem|TODO|FIXME|Demo|demo|placeholder)\b|\?\?\?/,"placeholder or demo text"],[/سِجل/,"the record written with a kasra"],[/أودو|\bodoo\b/i,"the POS system named on screen"]];
  var tw=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:function(n){ var p=n.parentNode; return p&&/^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT }}), n;
  while((n=tw.nextNode())){ var s=(n.nodeValue||"").trim(); if(!s||seen[s]) continue; seen[s]=1; if(n.parentNode.closest&&n.parentNode.closest("input,select,option,.about,#drawerSign")) continue;
    bad.forEach(function(b){ if(b[0].test(s)) area("text",false,tag+": "+b[1]+" «"+s.slice(0,140)+"»") });
    // a count and its noun agree (1.7.272): 1 and 2 are said in words, 3–10 take the plural, 11+ the singular
    if(lang!=="en"&&!n.parentNode.closest("td.num,.num")){ var plain=s.replace(/[ً-ْ]/g,""), SG="حساب|دور|صنف|يوم|عنصر|مادة|فرع|ملف|وصفة|مناسبة|تنبيه|طلبية|براند|قسم|عملية", PL="حسابات|أدوار|أصناف|أيام|عناصر|مواد|فروع|ملفات|وصفات|مناسبات|تنبيهات|طلبيات|براندات|أقسام|عمليات", head="(?:^|[^\\d.,/:])";
      if(new RegExp(head+"(?:[3-9]|10) (?:"+SG+")(?![ء-ي\\d])").test(plain)&&!/يوم بيع/.test(plain)) area("text",false,tag+": 3-10 with a singular noun «"+s.slice(0,140)+"»");
      if(new RegExp(head+"[12] (?:"+SG+"|"+PL+")(?![ء-ي\\d])").test(plain)) area("text",false,tag+": 1 or 2 written as a figure with its noun «"+s.slice(0,140)+"»");
      if(new RegExp(head+"(?:1[1-9]|[2-9]\\d|\\d{3,}) (?:"+PL+")(?![ء-ي\\d])").test(plain)&&!/أيام بيع/.test(plain)) area("text",false,tag+": 11+ with a plural noun «"+s.slice(0,140)+"»") }
  }
  Array.prototype.forEach.call(root.querySelectorAll("[title],[data-tip],[aria-label],[placeholder]"),function(e){ ["title","data-tip","aria-label","placeholder"].forEach(function(a){ var v=e.getAttribute(a); if(!v||seen[v]) return; seen[v]=1;
    bad.forEach(function(b){ if(b[0].test(v)) area("text",false,tag+" ["+a+"]: "+b[1]+" «"+v.slice(0,140)+"»") }) }) });
  area("text",true,tag+": scanned");
};
A.checkLayoutDeep=function(tag){
  var de=document.documentElement; area("layout",de.scrollWidth<=window.innerWidth+1,tag+": sideways scroll "+de.scrollWidth+" > "+window.innerWidth);
  var clip=0, ex=[];
  Array.prototype.forEach.call(document.querySelectorAll("#view *"),function(el){ if(!el.getClientRects().length||el.children.length) return; var t=(el.textContent||"").trim(); if(t.length<3) return;
    var cs=getComputedStyle(el); if(cs.textOverflow==="ellipsis"||cs.webkitLineClamp&&cs.webkitLineClamp!=="none") return;
    var ox=cs.overflowX, oy=cs.overflowY;
    if((ox==="hidden"||ox==="clip")&&el.scrollWidth>el.clientWidth+2){ clip++; if(ex.length<3) ex.push(t.slice(0,40)) }
    else if((oy==="hidden"||oy==="clip")&&el.scrollHeight>el.clientHeight+3&&cs.position!=="absolute"){ clip++; if(ex.length<3) ex.push(t.slice(0,40)) } });
  area("layout",!clip,tag+": "+clip+" clipped texts: "+ex.join(" | "));
  Array.prototype.forEach.call(document.querySelectorAll("#view .card"),function(c){ if(!c.getClientRects().length||c.closest("[hidden]")) return; var r=c.getBoundingClientRect(); if(r.height<24) return;
    if(!c.textContent.trim()&&!c.querySelector("svg,canvas,img,input,select,button")) area("layout",false,tag+": an empty box ("+(c.id||c.className).slice(0,40)+")") });
  Array.prototype.forEach.call(document.querySelectorAll("#view .chGrid,#view .cards,#view .cmpGrid"),function(g){ var rows={}; Array.prototype.forEach.call(g.children,function(c){ if(!c.getClientRects().length) return; var r=c.getBoundingClientRect(); (rows[Math.round(r.top)]=rows[Math.round(r.top)]||[]).push(Math.round(r.height)) });
    Object.keys(rows).forEach(function(k){ var hs=rows[k]; if(hs.length>1) area("layout",Math.max.apply(null,hs)-Math.min.apply(null,hs)<=2,tag+": cards side by side differ in height "+hs.join("/")+" ("+(g.className||"").slice(0,30)+")") }) });
  area("layout",true,tag+": checked");
};

/* ---------- a click and the frame after it ---------- */
A.timed=async function(fn){ var t0=performance.now(); fn(); await frames(); return performance.now()-t0 };
})();
