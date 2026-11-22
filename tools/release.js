'use strict';
/*
 * One release for all three ways in (1.7.139): the desktop app, the web, the phone's home screen.
 *   node tools/release.js [--notes "…"] [--no-deploy]
 *
 *   1. builds the page (tools/build-unified.js --no-package) and the web version (tools/build-web.js --no-page);
 *   2. puts the desktop app's update beside it: web/desktop/<version>/ holds the app's own files (main.js and its
 *      modules, the page in app/: package.json build.files, less the loader that stays in the installer), and
 *      web/desktop/manifest.json lists each with its size and SHA-256, signed with the release key
 *      (%USERPROFILE%\.talabia\release-key.pem, never uploaded) → manifest.sig;
 *   3. deploys web/ to Cloudflare Pages (the project talabia). Open desktop apps fetch and verify the update by
 *      themselves (updater.js) and offer «حدّث الآن»; open web pages see version.json and offer the same.
 * A change to the loader (boot.js), to the installed modules (node_modules) or to Electron needs a new installer:
 * raise "talabiaMinShell" in package.json to that installer's version, and the apps say a full install is needed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version, MIN_SHELL = PKG.talabiaMinShell || '1.7.139';
const KEY = process.env.TALABIA_RELEASE_KEY || path.join(os.homedir(), '.talabia', 'release-key.pem');
const run = (cmd, args, env) => { const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' && cmd === 'npx', env: Object.assign({}, process.env, env || {}) }); if (r.status !== 0) { console.error('failed: ' + cmd + ' ' + args.join(' ')); process.exit(r.status || 1); } };

if (!fs.existsSync(KEY)) { console.error('no release key at ' + KEY); process.exit(1); }
const priv = crypto.createPrivateKey(fs.readFileSync(KEY, 'utf8'));
const pub = crypto.createPublicKey(priv).export({ type: 'spki', format: 'pem' });
if (fs.readFileSync(path.join(ROOT, 'update-key.pub'), 'utf8').trim() !== String(pub).trim()) { console.error('update-key.pub is not the release key\'s public half'); process.exit(1); }

run(process.execPath, [path.join(__dirname, 'build-unified.js'), '--no-package']);
run(process.execPath, [path.join(__dirname, 'build-web.js'), '--no-page'], { TALABIA_NOTES: arg('--notes') || '' });   // 1.7.354: the web knows what changed

/* the app's own files, as the installer ships them, less what stays with the installer */
const SHELL_ONLY = new Set(['boot.js', 'update-key.pub']);
function expand(pattern) {
  if (!/\*/.test(pattern)) return fs.existsSync(path.join(ROOT, pattern)) ? [pattern] : [];
  const baseDir = pattern.split('/**')[0], out = [];
  (function walk(rel) { for (const e of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) { const r = rel + '/' + e.name; if (e.isDirectory()) walk(r); else out.push(r); } })(baseDir);
  return out;
}
const files = [...new Set([].concat(...PKG.build.files.map(expand)))].filter(f => !SHELL_ONLY.has(f)).sort();
for (const need of ['main.js', 'preload.js', 'updater.js', 'app/index.html']) if (files.indexOf(need) < 0) { console.error('the update lacks ' + need); process.exit(1); }

const OUT = path.join(ROOT, 'web', 'desktop'), VDIR = path.join(OUT, VERSION);
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(VDIR, { recursive: true });
const list = files.map(f => {
  const b = fs.readFileSync(path.join(ROOT, f));
  if (b.length > 24 * 1024 * 1024) { console.error(f + ' is over the web host\'s 25 MB a file'); process.exit(1); }
  fs.mkdirSync(path.dirname(path.join(VDIR, f)), { recursive: true }); fs.writeFileSync(path.join(VDIR, f), b);
  return { path: f, size: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') };
});
const manifest = Buffer.from(JSON.stringify({ version: VERSION, minShell: MIN_SHELL, at: new Date().toISOString(), notes: arg('--notes') || null, files: list }, null, 1), 'utf8');
const sig = crypto.sign(null, manifest, priv).toString('base64');
if (!crypto.verify(null, manifest, pub, Buffer.from(sig, 'base64'))) { console.error('the signature does not verify'); process.exit(1); }
fs.writeFileSync(path.join(OUT, 'manifest.json'), manifest); fs.writeFileSync(path.join(OUT, 'manifest.sig'), sig);
const total = list.reduce((s, f) => s + f.size, 0);
console.log('desktop -> web/desktop/' + VERSION + ' (' + list.length + ' files, ' + Math.round(total / 1024) + ' KB), signed; needs installer ' + MIN_SHELL + ' or newer');

if (process.argv.includes('--no-deploy')) { console.log('not deployed (--no-deploy)'); process.exit(0); }
run('npx', ['--yes', 'wrangler@4', 'pages', 'deploy', 'web', '--project-name', 'talabia', '--branch', 'main', '--commit-dirty=true']);
// 1.7.337 (owner): the same signed update on the spare address (Supabase storage), for networks that block the first one
spawnSync(process.execPath, [path.join(__dirname, 'mirror-supabase.js')], { cwd: ROOT, stdio: 'inherit' });
console.log('released ' + VERSION + ': the desktop apps and the web pages that are open offer it by themselves');
