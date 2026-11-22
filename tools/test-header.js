'use strict';
// 1.7.290 (owner: «why is the header see-through»): the header is opaque and stays above what scrolls under it
//   node tools/test-header.js
const { runReal, check } = require('./real-app');
runReal(async (ev) => {
  const r = JSON.parse(await ev(`(async function(){ S.tab="stats"; render(); await __w(600); scrollTo(0,600); await __w(300);
    var h=document.querySelector("header.top"), cs=getComputedStyle(h), m=(cs.backgroundColor.match(/[\\d.]+/g)||[]), a=m.length>3?+m[3]:1;
    var r=h.getBoundingClientRect(), x=Math.round(innerWidth/2), y=Math.round(r.bottom-6), top=document.elementFromPoint(x,y);
    var res={bg:cs.backgroundColor, alpha:a, z:cs.zIndex, inHeader:!!(top&&top.closest("header.top")), at:top?top.tagName+"."+String(top.className).slice(0,30):""};
    S.tab="order"; render(); await __w(500); scrollTo(0,300); await __w(300); var f=document.getElementById("footbar"); if(f&&f.getClientRects().length){ var fs=getComputedStyle(f), fm=(fs.backgroundColor.match(/[\\d.]+/g)||[]), fr=f.getBoundingClientRect(), ft=document.elementFromPoint(Math.round(innerWidth/2),Math.round(fr.top+4)); res.footAlpha=fm.length>3?+fm[3]:1; res.inFoot=!!(ft&&ft.closest("#footbar")) } else { res.footAlpha=1; res.inFoot=true; res.noFoot=true }
    scrollTo(0,0); return JSON.stringify(res) })()`));
  check('the header is opaque (its colour has no see-through part)', r.alpha === 1, JSON.stringify(r));
  check('…and what scrolls under it never draws over it', r.inHeader, JSON.stringify(r));
  check('the footer bar too: opaque, nothing draws over it', r.footAlpha === 1 && r.inFoot, JSON.stringify(r));
  // 1.7.300 (owner): day and night change gradually: a cross-fade of the window, and the switch lands
  const tg = JSON.parse(await ev('(async function(){ var was=document.documentElement.getAttribute("data-theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"), vt=0, orig=document.startViewTransition; if(orig) document.startViewTransition=function(cb){ vt++; return orig.call(document,cb) }; document.getElementById("themeBtn").click(); await __w(2200); var now=document.documentElement.getAttribute("data-theme"); document.getElementById("themeBtn").click(); await __w(2200); if(orig) document.startViewTransition=orig; return JSON.stringify({was:was, now:now, back:document.documentElement.getAttribute("data-theme"), crossfade:vt}) })()'));
  check('day and night change through a smooth cross-fade, and back', tg.now !== tg.was && tg.back === tg.was && tg.crossfade === 2, JSON.stringify(tg));
});
