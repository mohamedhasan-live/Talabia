'use strict';
// pictures of the tracker screen as it opens (a check by eye): node tools/shot-expiry.js <outdir> [dark]
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.', DARK = process.argv[3] === 'dark';
runReal(async (ev, send) => {
  const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n + '.png'), Buffer.from(s.result.data, 'base64')); };
  if (DARK) await ev('(function(){ var b=document.querySelector("#themeToggle,[data-act=theme],.thToggle"); if(typeof setMode==="function") setMode("dark"); else if(b) b.click(); return 1 })()');
  await ev('(async function(){ if(!EXP.has){ await expImport(); await __w(900) } return 1 })()');
  await ev('(function(){ S.tab="order"; render(); return 1 })()'); await ev('__w(600)');
  await ev('(function(){ S.tab="expiry"; render(); return 1 })()');
  for (const ms of [60, 250, 700, 1500]) { await ev('__w(' + ms + ')'); await shot('exp-' + ms); }
  const info = await ev('JSON.stringify((function(){ var f=EXP.frame, d=f&&f.contentDocument; var g=function(e){ return e?getComputedStyle(e).backgroundColor:null }; return {page:g(document.body), host:g(document.getElementById("expiryHost")), fbody:d&&g(d.body), fmain:d&&g(d.querySelector("main")), look:!!(d&&d.getElementById("talabia-look")), view:(document.getElementById("view")||{}).innerText.slice(0,80)} })())');
  console.log(info);
});
