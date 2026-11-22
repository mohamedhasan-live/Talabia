'use strict';
// pictures of the path at the top of a few screens (a check by eye): node tools/shot-path.js <outdir>
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.';
runReal(async (ev, send) => {
  const shot = async (n) => { await ev('__w(400)'); const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1600, height: 330, scale: 1 } }); fs.writeFileSync(path.join(OUT, n + '.png'), Buffer.from(s.result.data, 'base64')); };
  await ev('(function(){ document.querySelector(\'#tabs button[data-tab="order"]\').click(); return 1 })()'); await shot('p-order');
  await ev('(function(){ document.querySelector(\'#tabs button[data-tab="items"]\').click(); return 1 })()'); await shot('p-items');
  await ev('(function(){ document.querySelector(\'#tabs button[data-tab="branches"]\').click(); var P=panesLoad(); P.branches="tree"; stNavSet({lv:"brand",org:orgList()[0].id,brand:BRANDS[0].key}); render(); return 1 })()'); await shot('p-brand');
  const back = await ev('(async function(){ var b=document.querySelector("#view > .appCrumbs [data-cr=back]"); b.click(); await __w(300); return stNav().lv })()');
  console.log('back from a brand goes to', back);
});
