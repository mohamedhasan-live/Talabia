'use strict';
/*
 * Nothing sits on top of anything (owner, 1.7.289: «تراكب»): on every screen and every card of it, at the computer's,
 * the tablet's and the phone's width, no button, field, chip, card or heading covers another one that is not its own part.
 *   node tools/test-overlap.js [only-tab]
 */
const { runReal, check } = require('./real-app');
const ONLY = process.argv[2] || '';
const SIZES = [['desktop', 1440, 900, false], ['tablet', 820, 1180, true], ['phone', 390, 844, true]];
const SCAN = `(function(tag){
  var SEL="button,input,select,textarea,.chip,.paneSec,.stCard,.card,h1,h2,h3,.kpi,label,.snTab,.pane-badge,table";
  var vis=function(e){ if(!e.getClientRects().length) return false; var dd=e.closest("details:not([open])"); if(dd&&!e.closest("summary")) return false; var s=getComputedStyle(e); if(s.visibility==="hidden"||+s.opacity<0.05) return false;
    for(var p=e;p&&p!==document.body;p=p.parentElement){ var ps=getComputedStyle(p); if(ps.display==="none"||+ps.opacity<0.05||ps.visibility==="hidden") return false; if(p.hidden) return false } return true };
  var floats=function(e){ for(var p=e;p&&p!==document.body;p=p.parentElement){ var ps=getComputedStyle(p).position; if(ps==="fixed") return true; if(p.matches&&p.matches(".tpk,.bpMenu,#tabMenu,.snPanel,.simFloat,#simFloat,.tip,.pop,[role=tooltip],[role=menu],.toast,#toast,.outBox,#gate,#intro")) return true } return false };
  var roots=["#view","header.top","#footbar"].map(function(s){return document.querySelector(s)}).filter(Boolean), els=[];
  roots.forEach(function(r){ Array.prototype.forEach.call(r.querySelectorAll(SEL),function(e){ if(vis(e)&&!floats(e)) els.push(e) }) });
  var R=els.map(function(e){ return e.getBoundingClientRect() }), bad=[];
  for(var i=0;i<els.length;i++) for(var j=i+1;j<els.length;j++){ var a=els[i], b=els[j];
    if(a.contains(b)||b.contains(a)) continue;
    var ra=R[i], rb=R[j], w=Math.min(ra.right,rb.right)-Math.max(ra.left,rb.left), h=Math.min(ra.bottom,rb.bottom)-Math.max(ra.top,rb.top);
    if(w>3&&h>3){ var name=function(e){ return e.tagName.toLowerCase()+(e.id?"#"+e.id:"")+(e.className&&typeof e.className==="string"?"."+e.className.trim().split(/\\s+/).slice(0,2).join("."):"")+" «"+(e.textContent||e.value||"").trim().slice(0,24)+"»" };
      bad.push(name(a)+" ⟂ "+name(b)+" ("+Math.round(w)+"×"+Math.round(h)+")"); if(bad.length>=6) break } }
  return JSON.stringify({tag:tag, n:els.length, bad:bad}) })`;
runReal(async (ev, send) => {
  const tabs = JSON.parse(await ev('JSON.stringify(Array.prototype.filter.call(document.querySelectorAll("#tabs button[data-tab]"),function(b){ return !b.hidden }).map(function(b){ return b.dataset.tab }).filter(function(t){ return ["expiry","tasks","hr"].indexOf(t)<0 }))'));
  for (const [nm, w, h, mobile] of SIZES) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    await ev('__w(600)');
    const found = [];
    for (const t of tabs) {
      if (ONLY && t !== ONLY) continue;
      await ev(`(function(){ S.tab=${JSON.stringify(t)}; var P=panesLoad(); delete P[${JSON.stringify(t)}]; render(); scrollTo(0,0); return 1 })()`); await ev('__w(350)');
      const cards = JSON.parse(await ev('JSON.stringify(Array.prototype.filter.call(document.querySelectorAll("#view .paneSec"),function(x){return x.getClientRects().length}).map(function(x){return x.dataset.s}))'));
      const views = [''].concat(cards);
      for (const k of views) {
        if (k) { await ev(`(function(){ var s=document.querySelector('#view .paneSec[data-s="${k}"]'); if(s&&!s.classList.contains("on")) s.click(); scrollTo(0,0); return 1 })()`); await ev('__w(250)'); }
        const r = JSON.parse(await ev(SCAN + '(' + JSON.stringify(nm + ' ' + t + (k ? ' · ' + k : '')) + ')'));
        if (r.bad.length) found.push(r.tag + ': ' + r.bad.join(' | '));
      }
    }
    check(nm + ': nothing covers anything on any screen or card', !found.length, found.slice(0, 12).join('\n        '));
  }
  await send('Emulation.clearDeviceMetricsOverride');
});
