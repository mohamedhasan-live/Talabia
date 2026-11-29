'use strict';
// a picture of a local HTML page: electron tools/render-html.js <in.html> <out.png> [width]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const [inp, out, w] = process.argv.slice(2).filter(a => !/^--/.test(a)).slice(-3);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: +w || 1580, height: 1000, webPreferences: { offscreen: true } });
  await win.loadFile(path.resolve(inp));
  const h = await win.webContents.executeJavaScript('document.documentElement.scrollHeight');
  win.setContentSize(+w || 1580, Math.min(h + 10, 8000));
  await new Promise(r => setTimeout(r, 600));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.resolve(out), img.toPNG());
  console.log('saved', out); app.quit();
});
