'use strict';
// frames of the window while moving between screens (a check by eye for flicker): node tools/shot-switch.js <outdir>
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.';
runReal(async (ev, send) => {
  let n = 0, rec = false; const t0 = Date.now(); const log = [];
  const grab = async (tag) => { const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 50 }); const f = 'f' + String(n++).padStart(3, '0') + '-' + tag + '.jpg'; fs.writeFileSync(path.join(OUT, f), Buffer.from(s.result.data, 'base64')); log.push(f); };
  const go = async (js, tag) => { await ev(js); for (let i = 0; i < 6; i++) { await grab(tag + i); } await ev('__w(600)'); };
  await ev('(function(){ S.tab="order"; render(); return 1 })()'); await ev('__w(1200)');
  await go('(function(){ document.querySelector(\'.snTab[data-g="an"],#tabs button[data-tab="stats"]\')&&0; S.tab="stats"; render(); return 1 })()', 'stats');
  await go('(function(){ S.tab="items"; render(); return 1 })()', 'items');
  await go('(function(){ S.tab="setup"; render(); return 1 })()', 'setup');
  await go('(function(){ var b=document.querySelectorAll(".paneSec")[1]; if(b) b.click(); return 1 })()', 'card');
  await go('(function(){ S.tab="order"; render(); return 1 })()', 'order');
  console.log(log.length + ' frames in ' + (Date.now() - t0) + 'ms');
});
