'use strict';
// what makes a screen wider than the window (a probe): node tools/probe-wide.js <tab> <card> [width]
const { runReal } = require('./real-app');
const TAB = process.argv[2] || 'stats', CARD = process.argv[3] || 'nextweek', W = +(process.argv[4] || 1600);
runReal(async (ev, send) => {
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: 1000, deviceScaleFactor: 1, mobile: false });
  const r = await ev(`(async function(){ S.tab=${JSON.stringify(TAB)}; AN.lv="branch"; render(); await __w(600); var s=document.querySelector('#view .paneSec[data-s=${JSON.stringify(CARD)}]'); if(s&&!s.classList.contains("on")) s.click(); await __w(900);
    var de=document.documentElement, out={sw:de.scrollWidth, iw:innerWidth, wide:[]};
    Array.prototype.forEach.call(document.querySelectorAll("body *"),function(e){ var b=e.getBoundingClientRect(); if((b.right>innerWidth+1||b.left<-1)&&e.getClientRects().length&&!e.closest("#nwTable")) out.wide.push(e.tagName+"#"+e.id+"."+String(e.className).slice(0,40)+" "+Math.round(b.left)+".."+Math.round(b.right)+" w"+Math.round(b.width)) });
    out.wide=out.wide.slice(0,15); return JSON.stringify(out) })()`);
  console.log(r);
});
