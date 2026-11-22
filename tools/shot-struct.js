'use strict';
// look at المنشآت's three levels on a copy of the records (for a check by eye): node tools/shot-struct.js <outdir>
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.';
runReal(async (ev, send) => {
  const shot = async (n) => { await ev('__w(500)'); const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n + '.png'), Buffer.from(s.result.data, 'base64')); };
  await ev('(function(){ S.tab="branches"; var P=panesLoad(); P.branches="tree"; stNavSet({lv:"orgs"}); render(); scrollTo(0,0); return 1 })()'); await shot('lv0');
  await ev('(function(){ document.querySelector(".stOrgCard").click(); return 1 })()'); await shot('lv1');
  await ev('(function(){ document.querySelector(".stBrandCard").click(); return 1 })()'); await shot('lv2');
});
