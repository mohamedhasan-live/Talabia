const { BrowserWindow } = require('electron');

function openChequeWindow() {
  const win = new BrowserWindow({
    width: 900,
    height: 1200,
    show: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false }
  });
  return win;
}

module.exports = { openChequeWindow };