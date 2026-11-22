'use strict';
/*
 * Screenshots of the expiry page's every tab inside Talabia, on a copy of this computer's records (nothing written back).
 *   node tools/shots-modules.js <out-dir> [dark|light] [width]
 */
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.', MODE = process.argv[3] || 'dark', W = +(process.argv[4] || 1600);
fs.mkdirSync(OUT, { recursive: true });
runReal(async (ev, send) => {
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: 1000, deviceScaleFactor: 1, mobile: false });
  for (let i = 0; i < 60 && !(await ev('!!(window.S&&S.ready&&S.branchId)')); i++) await new Promise(r => setTimeout(r, 500));
  await ev(`(function(){ localStorage.setItem("talabia.expReportSeen","1"); try{ var cur=document.documentElement.getAttribute("data-theme"); }catch(x){} S.tab="expiry"; render(); return 1 })()`);
  if (MODE === 'light') await ev('(function(){ var b=document.querySelector("[data-theme-toggle],#themeBtn"); return !!b })()');
  const shot = async (name) => { await new Promise(r => setTimeout(r, 900)); const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(s.result.data, 'base64')); };
  for (let i = 0; i < 80; i++) { if (await ev('(function(){ try{ var d=EXP.frame.contentDocument; return !!d.getElementById("talabia-look")&&d.body.innerText.length>50 }catch(x){ return false } })()')) break; await new Promise(r => setTimeout(r, 250)); }
  const tabs = JSON.parse(await ev('JSON.stringify(Array.prototype.filter.call(EXP.frame.contentDocument.querySelectorAll(".tab[data-view]"),function(t){ return !t.hidden&&getComputedStyle(t).display!=="none" }).map(function(t){ return t.dataset.view }))'));
  console.log('tabs', tabs);
  for (const t of tabs) {
    await ev(`(function(){ EXP.frame.contentDocument.querySelector('.tab[data-view="${t}"]').click(); return 1 })()`);
    await shot('expiry-' + t);
    // settings: every section
    if (t === 'settings') {
      const secs = JSON.parse(await ev('JSON.stringify(Array.prototype.map.call(EXP.frame.contentDocument.querySelectorAll("[data-sec]"),function(b){ return b.dataset.sec }))'));
      for (const s of secs.slice(0, 8)) { await ev(`(function(){ var b=EXP.frame.contentDocument.querySelector('[data-sec="${s}"]'); if(b) b.click(); return 1 })()`); await shot('expiry-settings-' + s); }
    }
  }
});
