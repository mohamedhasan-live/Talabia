'use strict';
/*
 * Builds the task module from a COPY of the task manager (modules/taskflow), joined to Talabia: Talabia's sign-in and
 * cloud, no platform screens. The result goes to src/tasks/, which the app's build ships. The original folder is only read.
 *   node tools/import-taskflow.js ["D:\My Project\Taskflow"]
 */
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), FROM = process.argv[2] || 'D:\\My Project\\Taskflow', TO = path.join(ROOT, 'modules', 'taskflow'), OUT = path.join(ROOT, 'src', 'tasks');
const cloud = JSON.parse(fs.readFileSync(path.join(ROOT, 'cloud.json'), 'utf8'));

// 1) the copy: source only; never its env files, builds or releases
for (const d of ['src', 'public']) { fs.rmSync(path.join(TO, d), { recursive: true, force: true }); fs.cpSync(path.join(FROM, d), path.join(TO, d), { recursive: true }); }
for (const f of ['index.html', 'tsconfig.json', 'package.json', 'package-lock.json']) fs.copyFileSync(path.join(FROM, f), path.join(TO, f));
const P = (rel) => path.join(TO, rel), read = (rel) => fs.readFileSync(P(rel), 'utf8').replace(/\r\n/g, '\n');
function patch(rel, pairs) { let s = read(rel); for (const [a, b] of pairs) { if (typeof a === 'string' ? !s.includes(a) : !a.test(s)) { console.error('cannot place in ' + rel + ': ' + a); process.exit(1); } s = typeof a === 'string' ? s.split(a).join(b) : s.replace(a, b); } fs.writeFileSync(P(rel), s, 'utf8'); }

// 2) the bridge to the Talabia page around it
fs.writeFileSync(P('src/data/supabase/talabia-bridge.ts'), `/* The Talabia page around this frame gives the signed-in account's token; nothing is signed in here. */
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
  Object.keys(MAP).forEach((k) => { const v = t.vars[k]; if (v && /^[#\\w\\s(),.%-]+$/.test(v)) MAP[k].forEach((n) => { css += n + ':' + v + ' !important;'; }); });
  if (t.font && /^[\\w\\s",'-]+$/.test(t.font)) css += '--font:' + t.font + ' !important;';
  // 1.7.288: the ground is what Talabia's page really paints, its gradient too
  const g = t.vars['bg-grad'], grad = g && g !== 'none' && /^[#\\w\\s(),.%-]+$/.test(g) ? 'html,body{background-image:' + g + '!important;background-attachment:fixed!important}' : '';
  let el = document.getElementById('talabia-look');
  if (!el) { el = document.createElement('style'); el.id = 'talabia-look'; document.head.appendChild(el); }
  el.textContent = ':root,:root[data-theme]{' + css + 'color-scheme:' + (t.dark ? 'dark' : 'light') + '}' + grad;
}
void call('theme').then((t) => { if (t) applyLook(t as { vars: Record<string, string>; dark: boolean; font: string }); });
// 1.7.288 (owner: the screens flicker): Talabia's look reaches this page as it changes; the page is never rebuilt for it
window.addEventListener('message', (e) => { if (e.source === window.parent && e.data && e.data.talLook === 1 && e.data.look) applyLook(e.data.look); });
window.addEventListener('message', (e) => {
  if (e.source !== window.parent || !e.data || typeof e.data.talgo !== 'string') return;
  if (/^\\/[\\w/:-]*(\\?[^#<>]{0,2400})?$/.test(e.data.talgo)) window.location.hash = '#' + e.data.talgo;   // a query too: a task opened from another section (1.7.287)
});
export function tokenClaims(t: string): { sub: string; email: string; exp: number } {
  try {
    const b = String(t).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(b))));
  } catch {
    return { sub: '', email: '', exp: Math.floor(Date.now() / 1000) + 300 };
  }
}
`, 'utf8');

fs.writeFileSync(P('src/data/supabase/auth.ts'), `/* Sign-in belongs to Talabia: this reads who is signed in there, and everything else about accounts is done there. */
import type { AuthGateway, AuthSession, SignInResult, SignUpInput } from '../types';
import { AppError } from '@/domain/errors';
import { talabiaToken, tokenClaims } from './talabia-bridge';

const managed = () => AppError.validation('تُدار الحسابات من طلبية.');

export class SupabaseAuthGateway implements AuthGateway {
  async getSession(): Promise<AuthSession | null> {
    const t = await talabiaToken();
    if (!t) return null;
    const c = tokenClaims(t);
    return { userId: c.sub, email: c.email || '', expiresAt: new Date(c.exp * 1000).toISOString() };
  }
  async signIn(_e: string, _p: string): Promise<SignInResult> { throw managed(); }
  async signUp(_i: SignUpInput): Promise<SignInResult> { throw managed(); }
  async signOut(): Promise<void> { /* Talabia's sign-out covers it */ }
  async changePassword(): Promise<void> { throw managed(); }
  async requestPasswordReset(): Promise<void> { throw managed(); }
  async requestPasswordResetCode(): Promise<void> { throw managed(); }
  async verifyPasswordResetCode(): Promise<void> { throw managed(); }
  async completePasswordReset(): Promise<void> { throw managed(); }
  async requestEmailChange(): Promise<void> { throw managed(); }
  onAuthStateChange(): () => void { return () => undefined; }
}
`, 'utf8');

let c = read('src/data/supabase/client.ts');
c = c.replace(/client = createClient\(url, key, \{[\s\S]*?\n  \}\);\n  return client;/, `client = createClient(url, key, {
    accessToken: () => talabiaToken() as Promise<string>,
    global: { headers: { 'x-application-name': 'talabia-tasks' } },
  });
  return client;`);
c = c.replace("import { env } from '@/config/env';", "import { env } from '@/config/env';\nimport { talabiaToken } from './talabia-bridge';");
if (!c.includes('accessToken')) { console.error('client not patched'); process.exit(1); }
fs.writeFileSync(P('src/data/supabase/client.ts'), c, 'utf8');

// 3) a hash router (the page is a file), no installable-app shell, and the platform's addresses closed
fs.writeFileSync(P('src/talabia-gate.tsx'), `import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
const CLOSED = /^\\/(signup|forgot-password|auth|bootstrap|register|invite|platform|about|theming|admin\\/(companies|structure|branches|brands|users|roles|supervision|theming))(\\/|$)/;
export function TalabiaGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  if (pathname === '/login') return <p style={{ padding: 32, textAlign: 'center' }}>سجّل الدخول في طلبية ليظهر هذا القسم.</p>;
  if (CLOSED.test(pathname)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
`, 'utf8');
patch('src/main.tsx', [
  ["import { BrowserRouter } from 'react-router-dom';", "import { HashRouter } from 'react-router-dom';\nimport { TalabiaGate } from './talabia-gate';"],
  ["import { PwaUpdateBanner } from './app/pwa';\n", ''],
  ['<BrowserRouter>', '<HashRouter>'], ['</BrowserRouter>', '</HashRouter>'],
  ['<App />\n                <PwaUpdateBanner />', '<TalabiaGate><App /></TalabiaGate>'],
]);
fs.writeFileSync(P('src/app/pwa.tsx'), 'export function PwaUpdateBanner() { return null; }\n', 'utf8');
// the menu lines that are Talabia's own now
let L = read('src/components/AppLayout.tsx');
for (const to of ['/admin/branches', '/admin/brands', '/admin/users', '/admin/roles', '/admin/supervision', '/about']) {   // roles and supervision: Talabia's (1.7.285)
  const re = new RegExp("[ \\t]*(admin\\.push\\()?\\{ to: '" + to.replace(/\//g, '\\/') + "'[^\\n]*\\n");
  if (!re.test(L)) { console.error('menu line not found: ' + to); process.exit(1); }
  L = L.replace(re, (m) => /admin\.push/.test(m) ? '        void 0;\n' : '');
}
// no other name or logo inside Talabia: the start and error screens carry Talabia's words only
patch('src/App.tsx', [
  ['        <div className="boot-logo-wrap">\n          <BrandIcon size={76} className="boot-logo" />\n        </div>\n        <div className="boot-wordmark">TaskFlow</div>\n', ''],
  ['<div className="brand-name">TaskFlow</div>', '<div className="brand-name">إدارة المهام</div>'],
]);
// the look, the account and the language are Talabia's (owner, 1.7.285: one source): the module's own settings keep the rest
patch('src/pages/settings-page.tsx', [
  ["  const validTabs: SettingsTab[] = [\n    'theme',\n", "  const validTabs: SettingsTab[] = [\n"],
  ["    'account',\n    'language',\n    'system',", "    'system',"],
  ["    return 'theme';\n  });", "    return validTabs[0];\n  });"],
  ["    { key: 'theme', label: t('المظهر والثيمات'), icon: 'theme' },\n", ''],
  ["    { key: 'account', label: t('الحساب والجلسة'), icon: 'user' },\n    { key: 'language', label: t('اللغة'), icon: 'globe' as IconName },\n", ''],
]);
// a task opened from any section of Talabia (1.7.287): its title and description come in the address (?title=…&desc=…)
patch('src/pages/task-form-page.tsx', [
  ["  const [form, setForm] = useState<FormState>({\n    title: '',\n    titleEn: '',\n    description: '',",
   "  const talQ = new URLSearchParams((window.location.hash.split('?')[1] || ''));\n  const [form, setForm] = useState<FormState>({\n    title: taskId ? '' : (talQ.get('title') || '').slice(0, 200),\n    titleEn: '',\n    description: taskId ? '' : (talQ.get('desc') || '').slice(0, 2000),"],
]);
// 1.7.471 (owner edit 7): a task goes to a department or a group of Talabia's structure (الأقسام والمجموعات); every
// member who has an account in the tasks becomes an assignee, and any of them can still be taken off in the list below
patch('src/pages/task-form-page.tsx', [
  ["import { useOrgLookups } from '@/app/lookups';\n", "import { useOrgLookups } from '@/app/lookups';\nimport { talabiaOrg } from '@/data/supabase/talabia-bridge';\n"],
  ["    () => lookups.members.filter((member) => member.status === 'active'),\n    [lookups.members],\n  );\n",
   "    () => lookups.members.filter((member) => member.status === 'active'),\n    [lookups.members],\n  );\n" +
   "  type TalUnit = { id: string; name: string; userIds: string[] };\n" +
   "  const [talOrg, setTalOrg] = useState<{ departments: TalUnit[]; groups: TalUnit[] } | null>(null);\n" +
   "  useEffect(() => { let on = true; void talabiaOrg().then((o) => { const v = o as { departments?: TalUnit[]; groups?: TalUnit[] } | null; if (on && v && Array.isArray(v.departments) && Array.isArray(v.groups)) setTalOrg({ departments: v.departments, groups: v.groups }); }); return () => { on = false; }; }, []);\n" +
   "  const unitMembers = (u: TalUnit) => selectableMembers.filter((m) => u.userIds.includes(m.userId)).map((m) => m.id);\n" +
   "  function toggleUnit(u: TalUnit) {\n    const ids = unitMembers(u);\n    if (ids.length === 0) return;\n    setForm((current) => {\n      const all = ids.every((id) => current.assigneeIds.includes(id));\n      const next = all ? current.assigneeIds.filter((id) => !ids.includes(id)) : Array.from(new Set([...current.assigneeIds, ...ids]));\n      return { ...current, assigneeIds: next, assignmentMode: next.length > 1 && current.assignmentMode === 'single' ? 'group' : current.assignmentMode };\n    });\n  }\n"],
  ["            <div className=\"field\">\n              <span className=\"label\">المسؤولون</span>\n",
   "            {talOrg && !form.isPersonal && talOrg.departments.length + talOrg.groups.length > 0 ? (\n" +
   "              <div className=\"field\" data-tal-units=\"\">\n                <span className=\"label\">إسناد إلى قسم أو مجموعة</span>\n                <div className=\"row wrap\" style={{ gap: 8 }}>\n" +
   "                  {[...talOrg.departments.map((u) => ({ u, k: 'قسم' })), ...talOrg.groups.map((u) => ({ u, k: 'مجموعة' }))].map(({ u, k }) => {\n" +
   "                    const ids = unitMembers(u);\n                    const on = ids.length > 0 && ids.every((id) => form.assigneeIds.includes(id));\n" +
   "                    const missing = u.userIds.length - ids.length;\n" +
   "                    return (\n                      <Button key={k + u.id} type=\"button\" size=\"sm\" variant={on ? 'primary' : 'outline'} data-tal-unit={u.id} aria-pressed={on} disabled={ids.length === 0} title={missing > 0 ? `${missing} بلا حساب في المهام` : undefined} onClick={() => toggleUnit(u)}>\n" +
   "                        {k} {u.name} · {ids.length}\n                      </Button>\n                    );\n                  })}\n                </div>\n" +
   "                <span className=\"hint\">يُضاف كل من في القسم أو المجموعة وله حساب في المهام، ويمكن إزالة أي منهم من القائمة أدناه.</span>\n              </div>\n            ) : null}\n\n" +
   "            <div className=\"field\">\n              <span className=\"label\">المسؤولون</span>\n"],
]);
// 1.7.292 (owner: the welcome showed the e-mail's start): the name Talabia knows (?n= on the page address); never an e-mail-like name
patch('src/pages/dashboard-page.tsx', [
  ["  const firstName = actor?.isPlatformSupport ? 'دعم المنصة' : snapshot?.membershipProfile?.fullName?.split(' ')[0] ?? 'بك';",
   "  const talName = (new URLSearchParams(window.location.search).get('n') || '').trim();\n  const rawName = (snapshot?.membershipProfile?.fullName || '').trim();\n  const firstName = actor?.isPlatformSupport ? 'دعم المنصة' : ((talName || (/[@.]/.test(rawName) ? '' : rawName)).split(' ')[0] || 'بك');"],
]);
// 1.7.293: a colleague without a profile name is called by the name Talabia knows for the account (or its e-mail), never by a code
patch('src/pages/chat-page.tsx', [
  ["            fullName: mp.fullName || 'عضو منشأة',", "            fullName: mp.fullName || (window as unknown as { __talPeople?: Record<string, string> }).__talPeople?.[mp.userId] || 'عضو منشأة',"],
  ['              fullName: `موظف (${m.employeeNo ?? m.id.slice(0, 6)})`,', '              fullName: (window as unknown as { __talPeople?: Record<string, string> }).__talPeople?.[m.userId] || `موظف (${m.employeeNo ?? m.id.slice(0, 6)})`,'],
]);
// 1.7.293 (owner: a code «bmv1kx8yr» shown as a brand in the operations guide): an archived brand is not a tab there
patch('src/pages/store-manual-page.tsx', [
  ["      setBrands(brandList);", "      setBrands(brandList.filter((b) => (b as { status?: string }).status !== 'archived'));"],
]);
// the menu goes up to the Talabia page, which draws it in its own style
const anchor = '  const visibleFooterItems = platformMode ? footerItems : applyNavPrefs(footerItems, navPrefs);\n';
if (!L.includes(anchor)) { console.error('menu anchor not found'); process.exit(1); }
L = L.replace(anchor, anchor + `  const talNav = JSON.stringify({
    path: location.pathname,
    // 1.7.291: its notifications (they lived in its top bar, now hidden) are a screen in Talabia's side menu
    sections: visibleSections.map((s) => ({ label: s.label, items: s.items.map((i) => ({ to: i.to, label: i.label, badge: Number(i.badge) || 0 })) })).concat([{ label: 'التنبيهات', items: [{ to: '/notifications', label: 'الإشعارات', badge: 0 }] }]),
    footer: visibleFooterItems.map((i) => ({ to: i.to, label: i.label, badge: Number(i.badge) || 0 })),
  });
  useEffect(() => { window.parent.postMessage({ tal: 2, id: 0, m: 'nav', nav: talNav }, '*'); }, [talNav]);
`);
fs.writeFileSync(P('src/components/AppLayout.tsx'), L, 'utf8');

// 4) the build: one classic script, so it runs from a file like the rest of the app
fs.writeFileSync(P('vite.config.mjs'), `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  base: './', plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 20000, modulePreload: false, rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } } },
});
`, 'utf8');
fs.writeFileSync(P('.env.production'), 'VITE_DATA_MODE=supabase\nVITE_SUPABASE_URL=' + cloud.url + '\nVITE_SUPABASE_ANON_KEY=' + cloud.anonKey + '\n', 'utf8');   // the public key only
if (!fs.existsSync(P('node_modules'))) execSync('npm ci --ignore-scripts --no-audit --no-fund', { cwd: TO, stdio: 'ignore', windowsHide: true });
execSync('node node_modules/vite/bin/vite.js build --config vite.config.mjs', { cwd: TO, stdio: 'inherit', windowsHide: true });

// 5) into src/tasks
fs.rmSync(OUT, { recursive: true, force: true }); fs.cpSync(P('dist'), OUT, { recursive: true });
// nothing of the other app's own shell travels with it (1.7.287): its Android installer (16 MB), its intro pictures, its
// splash screens and install files; the page loads lighter and carries Talabia's identity only
for (const x of ['TaskFlow-Android-latest.apk', 'android-version.json', 'intro', '_headers', '_redirects', 'favicon.svg', 'icon.ico']) fs.rmSync(path.join(OUT, x), { recursive: true, force: true });
for (const f of fs.existsSync(path.join(OUT, 'icons')) ? fs.readdirSync(path.join(OUT, 'icons')) : []) if (/splash/i.test(f)) fs.rmSync(path.join(OUT, 'icons', f), { force: true });
let h = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
const m = /<script[^>]*type="module"[^>]*src="([^"]+)"[^>]*><\/script>\s*/.exec(h);
if (!m) { console.error('no module script'); process.exit(1); }
// its own start-up splash (name, logo, dark navy) gives way to nothing: the page draws in Talabia's colours as it loads
h = h.replace(/<div id="intro"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>\s*/, '').replace(/#intro\{[^}]*\}/g, '').replace('html,body{background-color:var(--bg,#061226)', 'html,body{background-color:transparent');
h = h.replace(m[0], '').replace('</body>', '<script src="' + m[1] + '"></script>\n</body>').replace(/\scrossorigin/g, '');
// the install and splash links of the other app (an installable phone app of its own) are not Talabia's
h = h.replace(/<link rel="(apple-touch-startup-image|apple-touch-icon|manifest)"[^>]*>\s*/g, '').replace(/<link rel="preload" as="image"[^>]*>\s*/g, '').replace(/<link rel="icon"[^>]*>\s*/g, '');
fs.writeFileSync(path.join(OUT, 'index.html'), h, 'utf8');
const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log('task module built into src/tasks (' + Math.round(size(OUT) / 1048576) + ' MB)');
