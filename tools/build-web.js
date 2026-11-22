'use strict';
/*
 * The web version (1.7.132): the desktop page itself, in web/ — for any browser, and a phone's home screen (PWA).
 *   node tools/build-web.js            builds app/index.html first (tools/build-unified.js --no-package), then web/
 *   node tools/build-web.js --no-page  web/ from the app/index.html already built
 *
 * Nothing in the page is written twice: web/index.html is app/index.html with
 *   - src/web/desktop-web.js in front of every script (window.desktop made in the browser from the desktop's own
 *     modules: workspace, store, catalog, cloud, auth — copied in unchanged, so the web follows any change to them),
 *   - a Content-Security-Policy for the web (the page's inline scripts pinned by hash as on the desktop; the network
 *     open to the shop's Supabase project only),
 *   - the home-screen manifest, its icons and a service worker that brings each new build in by itself.
 * A feature added to the page or to those modules is in the web version on its next build: one source, three ways in
 * (the desktop app, the browser, the phone's home screen).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
// a test build (tools/test-webapp.js) names its own folder and its own stand-in for Supabase; the shop's build never does
const TEST = process.env.WEB_TEST === '1';
const OUT = TEST && process.env.WEB_OUT ? process.env.WEB_OUT : path.join(ROOT, 'web');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version;

if (!process.argv.includes('--no-page')) {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'build-unified.js'), '--no-package'], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
}
const pagePath = path.join(ROOT, 'app', 'index.html');
if (!fs.existsSync(pagePath)) { console.error('app/index.html is missing: build it first'); process.exit(1); }
let page = fs.readFileSync(pagePath, 'utf8');

/* ---------- the cloud, the brands, the company: what the main process reads from its own files ---------- */
const cloud = TEST && process.env.WEB_CLOUD_URL ? { url: process.env.WEB_CLOUD_URL, anonKey: process.env.WEB_CLOUD_KEY, pollSeconds: 5 }
  : JSON.parse(fs.readFileSync(path.join(ROOT, 'cloud.json'), 'utf8'));
if (!TEST && !/^https:\/\/[a-z0-9-]{10,40}\.supabase\.co$/.test(String(cloud.url || '').replace(/\/+$/, ''))) { console.error('cloud.json has no Supabase project address'); process.exit(1); }
const brands = require(path.join(ROOT, 'brands.js'));
const config = { version: VERSION, notes: process.env.TALABIA_NOTES || null, cloud: { mode: 'cloud', url: cloud.url.replace(/\/+$/, ''), anonKey: cloud.anonKey, pollSeconds: cloud.pollSeconds || 60 },
  brands, company: { company: 'Cake Village', paused: [] } };

/* ---------- the runtime, with the desktop's modules in it, unchanged ---------- */
const MODS = ['store', 'workspace', 'catalog', 'cloud', 'auth', 'ai'];
let runtime = fs.readFileSync(path.join(ROOT, 'src', 'web', 'desktop-web.js'), 'utf8');
const modules = MODS.map(m => {
  const src = fs.readFileSync(path.join(ROOT, m + '.js'), 'utf8');
  return '  SRC[' + JSON.stringify(m) + '] = function (module, exports, require, Buffer) {\n' + src + '\n};';
}).join('\n');
const cfgRe = /\/\*CONFIG\*\/[\s\S]*?\/\*\/CONFIG\*\//;
if (!cfgRe.test(runtime) || runtime.indexOf('/*MODULES*/') < 0) { console.error('src/web/desktop-web.js lost its CONFIG or MODULES marker'); process.exit(1); }
runtime = runtime.replace(cfgRe, () => JSON.stringify(config)).replace('/*MODULES*/', () => modules);

/* ---------- the page for the web ---------- */
const hashes = [...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
  .map(m => "'sha256-" + crypto.createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
const CSP = [
  "default-src 'self'",
  "script-src " + hashes.join(' ') + " 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "connect-src 'self' " + config.cloud.url,
  "worker-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "frame-src 'self' about:", "base-uri 'none'", "form-action 'none'"
].join('; ');
const cspRe = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/;
if (!cspRe.test(page)) { console.error('app/index.html has no CSP meta'); process.exit(1); }
const head = [
  '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">',
  '<link rel="manifest" href="manifest.webmanifest">',
  '<meta name="theme-color" content="#1E1822">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  '<meta name="apple-mobile-web-app-title" content="KAYO">',
  '<link rel="apple-touch-icon" href="icons/icon-180.png">',
  '<link rel="icon" href="icons/icon.svg" type="image/svg+xml">',
  '<script src="desktop-web.js?v=' + VERSION + '"></script>'
].join('\n');
page = page.replace(cspRe, () => head);

/* ---------- web/ ---------- */
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'icons'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), page, 'utf8');
fs.writeFileSync(path.join(OUT, 'desktop-web.js'), runtime, 'utf8');
fs.cpSync(path.join(ROOT, 'app', 'vendor'), path.join(OUT, 'vendor'), { recursive: true });
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" rx="56" fill="#1E1822"/>' +
  '<rect x="62" y="80" width="132" height="20" rx="10" fill="#C9A2DC"/><rect x="62" y="124" width="104" height="20" rx="10" fill="#8FB4D9"/>' +
  '<rect x="62" y="168" width="68" height="20" rx="10" fill="#EFE9F2"/></svg>';
fs.writeFileSync(path.join(OUT, 'icons', 'icon.svg'), ICON, 'utf8');
const icons = spawnSync(require(path.join(ROOT, 'node_modules', 'electron')), [path.join(__dirname, 'web-icons.js'), path.join(OUT, 'icons')], { encoding: 'utf8', timeout: 60000 });
if (!fs.existsSync(path.join(OUT, 'icons', 'icon-512.png'))) console.warn('icons: PNGs not made (' + (icons.stderr || icons.error || '').toString().slice(0, 200) + '), the SVG serves');
fs.writeFileSync(path.join(OUT, 'manifest.webmanifest'), JSON.stringify({
  name: 'KAYO', short_name: 'KAYO', description: 'Order Planning System', lang: 'ar', dir: 'rtl',
  start_url: './', scope: './', display: 'standalone', orientation: 'portrait', background_color: '#151119', theme_color: '#1E1822',
  icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }, { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' }]
}, null, 1), 'utf8');
// the service worker: the page and its files from the network first (a new build shows at once), the last copy when
// offline; the shop's data never passes through it (Supabase is another origin)
fs.writeFileSync(path.join(OUT, 'sw.js'), `'use strict';
const CACHE = 'talabia-${VERSION}';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', 'index.html', 'desktop-web.js?v=${VERSION}', 'manifest.webmanifest', 'icons/icon.svg']).catch(() => {}))); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request).then((m) => m || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined))));
});
`, 'utf8');
// the version this build is (1.7.139): an open page compares it with its own and offers the new one
fs.writeFileSync(path.join(OUT, 'version.json'), JSON.stringify({ version: VERSION, notes: process.env.TALABIA_NOTES || null }), 'utf8');
// Cloudflare Pages: the page and the service worker are always asked for again; the fonts and the reader cached long
fs.writeFileSync(path.join(OUT, '_headers'), [
  '/*', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: no-referrer', '  X-Frame-Options: DENY', '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
  '/', '  Cache-Control: no-cache', '/index.html', '  Cache-Control: no-cache', '/sw.js', '  Cache-Control: no-cache', '/desktop-web.js', '  Cache-Control: no-cache',
  '/version.json', '  Cache-Control: no-cache', '/desktop/manifest.json', '  Cache-Control: no-cache', '/desktop/manifest.sig', '  Cache-Control: no-cache',
  '/vendor/*', '  Cache-Control: public, max-age=604800', ''].join('\n'), 'utf8');
const size = (f) => Math.round(fs.statSync(path.join(OUT, f)).size / 1024) + ' KB';
console.log('web    -> web/index.html (' + size('index.html') + '), desktop-web.js (' + size('desktop-web.js') + '), version ' + VERSION);
