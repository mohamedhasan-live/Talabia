/* The Talabia page around this frame gives the signed-in account's token; nothing is signed in here. */
let seq = 0;
const wait = new Map<number, (v: unknown) => void>();
window.addEventListener('message', (e) => {
  if (e.source !== window.parent || !e.data || e.data.talr !== 2) return;
  const w = wait.get(e.data.id);
  if (w) { wait.delete(e.data.id); w(e.data.v); }
});
function call(m: string): Promise<unknown> {
  return new Promise((res) => { const id = ++seq; wait.set(id, res); window.parent.postMessage({ tal: 2, id, m }, '*'); });
}
// 1.7.293 (owner: «موظف (6614fe)» in the messages): the names Talabia knows for its accounts, by user id
void call('people').then((m) => { if (m && typeof m === 'object') (window as unknown as { __talPeople?: Record<string, string> }).__talPeople = m as Record<string, string>; });
// 1.7.471: the departments and groups of Talabia's structure, each with the user ids of its people (null without the right to see it)
export function talabiaOrg(): Promise<unknown> { return call('org'); }
export async function talabiaToken(): Promise<string | null> {
  const r = (await call('token')) as { token?: string } | null;
  return r && r.token ? r.token : null;
}
/* Talabia's look: its colours, font and corners replace this app's own, and its header and menus give way to
   Talabia's (the sections are drawn by the Talabia page above this frame and sent here as addresses). */
const MAP: Record<string, string[]> = {
  bg: ['--bg'], surface: ['--surface', '--topbar-bg', '--sidebar-bg'], 'surface-2': ['--surface-2', '--surface-3', '--sidebar-hover'],
  ink: ['--text', '--sidebar-text'], 'ink-2': ['--text-2', '--sidebar-link'], 'ink-3': ['--muted', '--muted-2', '--sidebar-muted'],
  line: ['--border', '--sidebar-border'], 'line-strong': ['--border-strong'], accent: ['--primary', '--accent', '--info'],
  'accent-ink': ['--primary-strong', '--sidebar-active-text'], 'accent-soft': ['--primary-soft', '--accent-soft', '--info-soft', '--sidebar-active-bg'],
  crit: ['--danger'], warn: ['--warning'], r: ['--radius-md', '--radius-lg'],
};
const look = document.createElement('style');
// 1.7.288 (owner: "every detail of TaskFlow"): its own side bar, top bar (breadcrumb, search, notifications) and top menu stay as they are;
// only its name and logo, its account menu (the account is Talabia's) and its phone bar (Talabia's footer serves the phone) are left out
// 1.7.290 (owner's screenshot: two menus and two bars, one dark): Talabia's side menu carries every section and screen of the task
// manager, so its own side bar and top menu go; its top bar stays for the path, notifications, messages and its refresh (not its day/night switch)
// 1.7.291 (owner: an empty white bar with three round buttons): its top bar goes too; its messages, notifications and the rest are in Talabia's side menu
look.textContent = '.topbar,.sidebar,.desktop-topnav,.sidebar-rail-toggle,.sidebar-collapse-toggle,.sidebar-brand,.topbar-brand-wrap,.topbar-brand-emblem,.topbar-brand-logo,.topbar-brand-name,.topbar-collapsed-brand,.user-menu,.sidebar-meta-version,.developer-credit-sidebar,.mobile-bottom-nav,.mobile-bottom-sheet,.mobile-sheet-backdrop,.topbar-circle-btn[aria-label^="التبديل إلى الوضع"]{display:none!important}' +
  /* 1.7.291 (owner's video: moving between its screens trembles): its pages and cards no longer fade and slide in on every move */
  '.page-content-wrapper,.pe-stagger>*,.stat-grid>*,.stats-grid>*{animation:none!important}' +
  '.app-shell{display:block!important;background:transparent!important}html body .main{background:transparent!important;margin:0!important;width:auto!important;padding-inline:0!important}html body .content{max-width:none!important;padding-inline:0!important;margin-inline:0!important}html body .page-content-wrapper{padding-inline:0!important;margin-inline:0!important;max-width:none!important}' +
  'html,body{background:var(--bg)!important}.boot-screen{background:transparent!important}';
document.head.appendChild(look);
let want = (new URLSearchParams(window.location.search).get('t') === 'dark') ? 'dark' : (new URLSearchParams(window.location.search).get('t') === 'light' ? 'light' : '');
// 1.7.299 (owner's video: the task page flashed dark and light by itself): its own day/night engine follows the system clock and its
// stored choice; inside Talabia both answer with Talabia's mode, so it never switches on its own (the observer below was fighting it)
{
  const mm = window.matchMedia ? window.matchMedia.bind(window) : null;
  if (mm) window.matchMedia = ((q: string) => {
    if (!/prefers-color-scheme/.test(q)) return mm(q);
    const dark = want ? want === 'dark' : mm('(prefers-color-scheme: dark)').matches, hit = /dark/.test(q) ? dark : !dark;
    return { matches: hit, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
  const gi = Storage.prototype.getItem;
  Storage.prototype.getItem = function (this: Storage, k: string) { return /themeMode/i.test(String(k)) ? null : gi.call(this, k); };
}
new MutationObserver(() => { if (want && document.documentElement.getAttribute('data-theme') !== want) document.documentElement.setAttribute('data-theme', want); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
function applyLook(t: { vars: Record<string, string>; dark: boolean; font: string }) {
  // a style sheet with !important outranks the values this app's own theme engine writes on the page later
  want = t.dark ? 'dark' : 'light';
  if (document.documentElement.getAttribute('data-theme') !== want) document.documentElement.setAttribute('data-theme', want);   // a look sent again with the same mode leaves the page alone
  let css = '';
  Object.keys(MAP).forEach((k) => { const v = t.vars[k]; if (v && /^[#\w\s(),.%-]+$/.test(v)) MAP[k].forEach((n) => { css += n + ':' + v + ' !important;'; }); });
  if (t.font && /^[\w\s",'-]+$/.test(t.font)) css += '--font:' + t.font + ' !important;';
  // 1.7.288: the ground is what Talabia's page really paints, its gradient too
  const g = t.vars['bg-grad'], grad = g && g !== 'none' && /^[#\w\s(),.%-]+$/.test(g) ? 'html,body{background-image:' + g + '!important;background-attachment:fixed!important}' : '';
  let el = document.getElementById('talabia-look');
  if (!el) { el = document.createElement('style'); el.id = 'talabia-look'; document.head.appendChild(el); }
  el.textContent = ':root,:root[data-theme]{' + css + 'color-scheme:' + (t.dark ? 'dark' : 'light') + '}' + grad;
}
void call('theme').then((t) => { if (t) applyLook(t as { vars: Record<string, string>; dark: boolean; font: string }); });
// 1.7.288 (owner: the screens flicker): Talabia's look reaches this page as it changes; the page is never rebuilt for it
window.addEventListener('message', (e) => { if (e.source === window.parent && e.data && e.data.talLook === 1 && e.data.look) applyLook(e.data.look); });
window.addEventListener('message', (e) => {
  if (e.source !== window.parent || !e.data || typeof e.data.talgo !== 'string') return;
  if (/^\/[\w/:-]*(\?[^#<>]{0,2400})?$/.test(e.data.talgo)) window.location.hash = '#' + e.data.talgo;   // a query too: a task opened from another section (1.7.287)
});
export function tokenClaims(t: string): { sub: string; email: string; exp: number } {
  try {
    const b = String(t).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(b))));
  } catch {
    return { sub: '', email: '', exp: Math.floor(Date.now() / 1000) + 300 };
  }
}
