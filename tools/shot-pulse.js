'use strict';
// a picture of the sales pulse and curve on the open branch (a check by eye): node tools/shot-pulse.js <outdir>
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.';
runReal(async (ev, send) => {
  await ev(`(async function(){ AN.lv="branch"; S.tab="stats"; render(); await __w(500); var b=document.querySelector('.paneSec[data-s="charts"]'); if(b&&!b.classList.contains("on")) b.click(); await __w(900); var k=document.querySelector("#chDash .chKpis")||document.querySelector(".chKpis"); if(k) k.scrollIntoView({block:"start"}); scrollBy(0,-120); return 1 })()`);
  await ev('__w(500)');
  let s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, 'pulse.png'), Buffer.from(s.result.data, 'base64'));
  await ev(`(function(){ var c=document.getElementById("chPerCard"); if(c) c.scrollIntoView({block:"center"}); return 1 })()`); await ev('__w(500)');
  s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, 'curve.png'), Buffer.from(s.result.data, 'base64'));
});
