'use strict';
/*
 * A copy of the shop's data is taken before an app update runs (1.7.141, prebackup.js):
 *   - backupData copies the records (workspace, branches, brands, catalogues, settings, the page's own storage) into
 *     <data>/backups/pre-update/<time>_<from>-to-<to>/, with info.json; it never deletes anything
 *   - the first start of a new version backs up before the branches are opened, once per version
 *   - pressing "restart into the update" backs up before the app restarts (main.js update:install)
 *   node tools/test-prebackup.js
 */
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d ? '  <- ' + String(d).slice(0, 600) : '')); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const same = (a, b) => fs.existsSync(a) && fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
const listBk = (root) => { const d = path.join(root, 'backups', 'pre-update'); return fs.existsSync(d) ? fs.readdirSync(d).sort() : []; };

function fakeData() {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-pbk-'));
  fs.mkdirSync(path.join(r, 'branches', 'caneles-1'), { recursive: true });
  fs.writeFileSync(path.join(r, 'branches', 'caneles-1', 'daftar.json'), JSON.stringify({ days: { '2026-10-01': { items: { a: { sold: 3 } } } } }));
  fs.writeFileSync(path.join(r, 'workspace.json'), JSON.stringify({ branches: [{ id: 'caneles-1', brand: 'caneles' }] }));
  fs.writeFileSync(path.join(r, 'company.json'), '{"company":"Cake Village"}');
  fs.mkdirSync(path.join(r, 'Local Storage', 'leveldb'), { recursive: true });
  fs.writeFileSync(path.join(r, 'Local Storage', 'leveldb', '000003.log'), 'coverage');
  fs.writeFileSync(path.join(r, 'ai-key-groq.bin'), 'secret');
  return r;
}

(async () => {
  let M = null;
  try { M = require(path.join(ROOT, 'prebackup.js')); } catch (e) { }
  check('prebackup.js exists with backupData and onVersionStart', M && typeof M.backupData === 'function' && typeof M.onVersionStart === 'function');
  if (M) {
    const r = fakeData();
    const res = M.backupData(r, { from: '1.7.140', to: '1.7.141', reason: 'install' });
    const bk = listBk(r);
    check('backupData writes one folder named <time>_1.7.140-to-1.7.141', res.ok && bk.length === 1 && /_1\.7\.140-to-1\.7\.141$/.test(bk[0]), JSON.stringify({ res, bk }));
    const d = path.join(r, 'backups', 'pre-update', bk[0] || 'x');
    check('records copied byte for byte: branch, workspace, company, page storage',
      same(path.join(r, 'branches', 'caneles-1', 'daftar.json'), path.join(d, 'branches', 'caneles-1', 'daftar.json')) &&
      same(path.join(r, 'workspace.json'), path.join(d, 'workspace.json')) && same(path.join(r, 'company.json'), path.join(d, 'company.json')) &&
      same(path.join(r, 'Local Storage', 'leveldb', '000003.log'), path.join(d, 'Local Storage', 'leveldb', '000003.log')));
    const info = fs.existsSync(path.join(d, 'info.json')) ? JSON.parse(fs.readFileSync(path.join(d, 'info.json'), 'utf8')) : {};
    check('info.json says from, to and why', info.from === '1.7.140' && info.to === '1.7.141' && info.reason === 'install', JSON.stringify(info));
    check('encrypted keys are not copied (bound to this Windows account anyway)', !fs.existsSync(path.join(d, 'ai-key-groq.bin')));
    check('the source is untouched', fs.existsSync(path.join(r, 'branches', 'caneles-1', 'daftar.json')) && fs.existsSync(path.join(r, 'ai-key-groq.bin')));

    const r2 = fakeData();
    const a = M.onVersionStart(r2, '1.7.141'), b = M.onVersionStart(r2, '1.7.141');
    check('first start of a version backs up, the second start does not', a && a.ok && a.dir && b && !b.dir && listBk(r2).length === 1, JSON.stringify({ a, b, l: listBk(r2) }));
    const c = M.onVersionStart(r2, '1.7.142');
    check('the next version backs up again, older backups kept', c && c.dir && listBk(r2).length === 2 && listBk(r2).some(n => /_1\.7\.141-to-1\.7\.142$/.test(n)), JSON.stringify(listBk(r2)));
    const r3 = fakeData(); M.backupData(r3, { from: '1.7.140', to: '1.7.141', reason: 'install' });
    const e = M.onVersionStart(r3, '1.7.141');
    check('a backup just taken by the restart button is not taken twice on that start', e && !e.dir && listBk(r3).length === 1, JSON.stringify({ e, l: listBk(r3) }));
    const r4 = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-pbk-'));
    const f = M.onVersionStart(r4, '1.7.141');
    check('a brand-new install with no records: nothing to copy, no folder', f && !f.dir && listBk(r4).length === 0, JSON.stringify(f));
    for (const x of [r, r2, r3, r4]) try { fs.rmSync(x, { recursive: true, force: true }); } catch (e) { }
  }

  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const iStart = main.indexOf('onVersionStart('), iWs = main.indexOf('makeWorkspace({');
  check('main.js backs up at start before the branches are opened', iStart > 0 && iStart < iWs);
  const inst = main.slice(main.indexOf("ipcMain.handle('update:install'"), main.indexOf("ipcMain.handle('update:install'") + 900);
  check('the restart-into-update button backs up before relaunching', /backupData\(/.test(inst) && inst.indexOf('backupData(') < inst.indexOf('app.relaunch'));
  const pkg = require(path.join(ROOT, 'package.json'));
  check('prebackup.js is packaged', pkg.build.files.indexOf('prebackup.js') >= 0);

  // the real app: a profile whose last run was an older version backs up on start
  const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
  const P = fakeData(); fs.mkdirSync(path.join(P, 'app-update'), { recursive: true });
  fs.writeFileSync(path.join(P, 'app-update', 'last-run.json'), JSON.stringify({ version: '1.7.0' }));
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + P], { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let got = []; for (let i = 0; i < 40 && !got.length; i++) { await sleep(500); got = listBk(P); }
  proc.kill(); await sleep(800);
  check('the app itself, started on a new version, made the backup 1.7.0-to-' + pkg.version, got.length === 1 && got[0].endsWith('_1.7.0-to-' + pkg.version), JSON.stringify(got));
  try { fs.rmSync(P, { recursive: true, force: true }); } catch (e) { }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR ' + (e && e.stack || e)); process.exit(1); });
