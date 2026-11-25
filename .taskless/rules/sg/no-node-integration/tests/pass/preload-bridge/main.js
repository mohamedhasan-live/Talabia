const { BrowserWindow } = require('electron');
const path = require('path');

function openPrintJob() {
  const PRINT_PAGE = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  PRINT_PAGE.loadFile(path.join(__dirname, 'app', 'print.html'));
  return PRINT_PAGE;
}

module.exports = { openPrintJob };