const VIEW_KEY = 'kayo.view.orders';
const DEFAULT_VIEW = { tab: 'orders', scroll: 0 };

function readView() {
  const raw = localStorage.getItem(VIEW_KEY);
  if (!raw) return DEFAULT_VIEW;
  try {
    return JSON.parse(raw);
  } catch (err) {
    return DEFAULT_VIEW;
  }
}

export { readView };