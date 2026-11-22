'use strict';
// a picture of the tracker's settings inside Talabia's settings (a check by eye): node tools/shot-expset.js <outdir>
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.';
runReal(async (ev, send) => {
  await ev(`(async function(){ if(!EXP.has){ await expImport(); await __w(900) } S.tab="setup"; var P=panesLoad(); P.setup="expiry"; localStorage.setItem("talabia.panes.v1",JSON.stringify(P)); render(); await __w(3500); return 1 })()`);
  const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, 'expset.png'), Buffer.from(s.result.data, 'base64'));
});
