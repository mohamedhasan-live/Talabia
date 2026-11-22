'use strict';
// how long the page is busy while the module pages are made ready behind it (owner: no freeze): node tools/prof-warm.js
const { runReal, check } = require('./real-app');
runReal(async (ev) => {
  const r = JSON.parse(await ev(`(async function(){ var L=[]; var po=new PerformanceObserver(function(l){ l.getEntries().forEach(function(e){ L.push(Math.round(e.duration)) }) }); po.observe({entryTypes:["longtask"]});
    var t0=performance.now(), gaps=[], last=performance.now(); var iv=setInterval(function(){ var n=performance.now(); gaps.push(Math.round(n-last)); last=n },16);
    for(var i=0;i<60&&!MOD_WARM;i++) await __w(100); if(!EXP.has&&typeof expImport==="function"){ await expImport(); await __w(900); } expReset(); S.tab="order"; render(); var tf=document.createElement("iframe"); tf.src="tasks/index.html"; var th=document.getElementById("tasksHost"); th.hidden=true; th.appendChild(tf); await __w(6000); tf.remove(); clearInterval(iv); po.disconnect();
    return JSON.stringify({warm:MOD_WARM, frames:{exp:!!EXP.frame, tsk:!!TSK.frame, hr:!!HR.frame}, longest:Math.max.apply(null,L.concat([0])), long:L.length, worstGap:Math.max.apply(null,gaps)}) })()`));
  console.log(JSON.stringify(r));
  check('making the module pages ready never holds the page for long (longest task under 400 ms)', r.longest < 400, JSON.stringify(r));
});
