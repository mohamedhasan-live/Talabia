function startImport() {
  const asked = window.confirm('Import a sales file?');
  if (!asked) return;
  window.localStorage.clear();
  openImportDialog();
}

function openImportDialog() {
  document.getElementById('import-file').click();
}

export { startImport };