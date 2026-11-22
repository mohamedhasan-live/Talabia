'use strict';
/*
 * رشيد on the web, phase 2 (tools/enable-web-ai.ps1 runs this): the AI keys the desktop app keeps encrypted for this
 * Windows user go to the shop's Supabase project as secrets (TALABIA_<SERVICE>_KEY), where only the relay function
 * talabia-ai reads them. No key is printed, logged or left on disk: they pass through a temporary file that is deleted
 * at once, whatever happens.
 *   node tools/web-ai-secrets.js <project-ref> [--check]     --check: only says which services have a key here
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const REF = process.argv[2];
const CHECK = process.argv.includes('--check');
if (!/^[a-z0-9]{20}$/.test(REF || '')) { console.error('usage: node tools/web-ai-secrets.js <project-ref> [--check]'); process.exit(1); }
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'talabia-ws-'));
const ENV = path.join(TMP, 'secrets.env');
const MAIN = path.join(TMP, 'read-keys.js');
// the keys are read in Electron (Windows' own encryption for this user), on a copy of the app's key to them
fs.writeFileSync(MAIN, `const { app, safeStorage } = require('electron'); const fs = require('fs'), path = require('path');
const DATA = ${JSON.stringify(DATA)}, P = ${JSON.stringify(path.join(TMP, 'profile'))};
fs.mkdirSync(P, { recursive: true }); fs.copyFileSync(path.join(DATA, 'Local State'), path.join(P, 'Local State')); app.setPath('userData', P);
app.whenReady().then(() => { const out = [];
  for (const p of ['gemini', 'groq', 'openrouter', 'github', 'openai']) { const f = path.join(DATA, 'ai-key-' + p + '.bin'); if (!fs.existsSync(f)) continue;
    try { const k = String(safeStorage.decryptString(fs.readFileSync(f)) || '').trim(); if (/^\\S{8,300}$/.test(k)) out.push('TALABIA_' + p.toUpperCase() + '_KEY=' + k); } catch (e) {} }
  fs.writeFileSync(${JSON.stringify(ENV)}, out.join('\\n') + '\\n', { mode: 0o600 }); app.quit(); });`);
try {
  const r = spawnSync(require(path.join(ROOT, 'node_modules', 'electron')), [MAIN], { encoding: 'utf8', timeout: 60000 });
  if (!fs.existsSync(ENV)) { console.error('could not read the keys (' + String(r.stderr || '').slice(0, 200) + ')'); process.exit(1); }
  const names = fs.readFileSync(ENV, 'utf8').split('\n').filter(Boolean).map(l => l.split('=')[0].replace(/^TALABIA_|_KEY$/g, '').toLowerCase());
  console.log('keys on this computer: ' + (names.join(', ') || 'none'));
  if (CHECK || !names.length) process.exit(names.length ? 0 : 1);
  const s = spawnSync('npx', ['--yes', 'supabase@2', 'secrets', 'set', '--env-file', ENV, '--project-ref', REF], { encoding: 'utf8', shell: true, timeout: 180000 });
  const said = String((s.stdout || '') + (s.stderr || '')).split('\n').filter(l => !/=/.test(l)).join('\n').trim();   // never a line with a value
  console.log(said.slice(0, 600));
  process.exit(s.status === 0 ? 0 : 1);
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* gone */ }
}
