'use strict';
// a picture of a section's list shown on hover (a check by eye): node tools/shot-hover.js <outdir> [section]
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.', G = process.argv[3] || 'ops';
runReal(async (ev, send) => {
  await ev(`(async function(){ S.tab="items"; render(); await __w(500); var t=document.querySelector('#secNav .snTab[data-g="${G}"]'); t.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})); await __w(700); return 1 })()`);
  const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1600, height: 520, scale: 1 } }); fs.writeFileSync(path.join(OUT, 'hover-' + G + '.png'), Buffer.from(s.result.data, 'base64'));
});
