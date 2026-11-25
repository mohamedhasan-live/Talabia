function resetSheet() {
  if (!confirm('Reset this screen?')) return;
  localStorage.clear();
  location.reload();
}

export { resetSheet };