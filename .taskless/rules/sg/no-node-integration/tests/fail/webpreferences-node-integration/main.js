const { BrowserWindow } = require('electron');
const path = require('path');

function openSheet(BRAND) {
  const win = new BrowserWindow({
    minWidth: 380,
    minHeight: 520,
    backgroundColor: BRAND.windowBg,
    show: false,
    title: BRAND.wordmark,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: true,
      sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  return win;
}

module.exports = { openSheet };