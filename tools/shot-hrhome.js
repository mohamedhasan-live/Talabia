'use strict';
// a picture of the HR Home screen: node tools/shot-hrhome.js <outdir>
// (the throwaway profile has no cloud session, so HR is off there: switch the accounts on for this copy only, and
//  keep the sign-in gate out of the picture — its CSS forces display:flex over the hidden attribute)
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.';
runReal(async (ev, send) => {
  await ev(`(function(){ S.cloud=Object.assign({},S.cloud||{},{enabled:true}); S.tab="hrhome"; render(); return 1 })()`);
  await ev('__w(700)');
  await ev(`(function(){ var st=document.createElement("style"); st.id="_noGate"; st.textContent="#gate{display:none !important}"; document.head.appendChild(st); return 1 })()`);
  await ev('__w(300)');
  const s = await send('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(s.result.data, 'base64');
  const fp = path.join(OUT, 'shot-hrhome.png');
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, buf);
  console.log('  saved', fp, `(${Math.round(buf.length/1024)} KB)`);
});
