'use strict';
// a card's open time as the gate measures it (press → painted), median of 8: node tools/time-card.js <tab> <card>
const { runReal } = require('./real-app');
const TAB = process.argv[2] || 'order', CARD = process.argv[3] || 'products';
runReal(async (ev, send) => {
  if (process.env.TC_W) await send('Emulation.setDeviceMetricsOverride', { width: +process.env.TC_W, height: 1000, deviceScaleFactor: 1, mobile: false });
  const r = await ev(`(async function(){ var fr=function(){ return new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r) }) }) };
    S.tab=${JSON.stringify(TAB)}; render(); await __w(800); var out=[];
    for(var i=0;i<8;i++){ var s=document.querySelector('#view .paneSec[data-s=${JSON.stringify(CARD)}]'); if(!s) return "no card"; var was=s.classList.contains("on");
      var t=performance.now(); s.click(); await fr(); var d=performance.now()-t; if(!was) out.push(Math.round(d)); s=document.querySelector('#view .paneSec[data-s=${JSON.stringify(CARD)}]'); if(s.classList.contains("on")) s.click(); await __w(150) }
    out.sort(function(a,b){return a-b}); return JSON.stringify({all:out, median:out[Math.floor(out.length/2)]}) })()`);
  console.log(TAB + '/' + CARD + ' ' + r);
});
