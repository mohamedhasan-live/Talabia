'use strict';
/* The home-screen icons of the web version (tools/build-web.js): the app's mark (icon.svg) drawn at 180, 192 and 512 px.
 *   electron tools/web-icons.js <folder with icon.svg> */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const dir = process.argv[process.argv.length - 1];
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
  const tmp = path.join(app.getPath('temp'), 'talabia-icon-' + process.pid + '.html');
  fs.writeFileSync(tmp, '<html><body style="margin:0;background:#1E1822;overflow:hidden">' + svg.replace('<svg ', '<svg style="display:block;width:100vw;height:100vh" ') + '</body></html>');
  const w = new BrowserWindow({ show: false, width: 512, height: 512, useContentSize: true, frame: false, paintWhenInitiallyHidden: true });
  try {
    await w.loadFile(tmp);
    for (const n of [512, 192, 180]) {
      w.setContentSize(n, n);
      await new Promise(r => setTimeout(r, 300));
      const img = await w.webContents.capturePage();
      fs.writeFileSync(path.join(dir, 'icon-' + n + '.png'), img.resize({ width: n, height: n }).toPNG());
    }
  } finally { try { fs.unlinkSync(tmp); } catch (e) { /* gone */ } w.destroy(); app.quit(); }
});
