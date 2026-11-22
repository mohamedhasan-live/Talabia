'use strict';
// a picture of the path while the screen is scrolled (a check by eye): node tools/shot-sticky.js <outdir>
const { runReal, check } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.';
runReal(async (ev, send) => {
  await ev('(function(){ document.querySelector(\'#tabs button[data-tab="order"]\').click(); document.querySelector(\'#tabs button[data-tab="items"]\').click(); return 1 })()'); await ev('__w(600)');
  const r = JSON.parse(await ev('(async function(){ scrollTo(0,900); await __w(400); var c=document.querySelector("#view > .appCrumbs"), h=document.querySelector("header.top"); var cb=c.getBoundingClientRect(), hb=h.getBoundingClientRect(), bk=c.querySelector(".anBack"), st=c.querySelector(".anCrumb"); return JSON.stringify({crumbTop:Math.round(cb.top), headerBottom:Math.round(hb.bottom), seen:cb.bottom>0&&cb.top>=hb.bottom-2, back:bk?Math.round(bk.getBoundingClientRect().height):0, step:st?Math.round(st.getBoundingClientRect().height):0}) })()'));
  const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1600, height: 300, scale: 1 } }); fs.writeFileSync(path.join(OUT, 'sticky.png'), Buffer.from(s.result.data, 'base64'));
  check('the path stays under the header while the screen scrolls', r.seen, JSON.stringify(r));
  check('رجوع is no taller than the steps beside it (within 6px)', r.back && r.step && r.back - r.step <= 6, JSON.stringify(r));
  await ev('scrollTo(0,0); 1');
});
