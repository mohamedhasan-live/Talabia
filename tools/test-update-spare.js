'use strict';
/*
 * The spare update address (1.7.337): when the first address does not answer, the updater takes the same signed update
 * from the second; and a file the running app already has (same hash) is copied, not fetched.
 *   node tools/test-update-spare.js
 */
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { makeUpdater } = require('../updater.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('  PASS  ' + n) } else { fail++; console.log('  FAIL  ' + n + '  <- ' + (d || '')) } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tal-spare-')), SITE = path.join(tmp, 'site'), RUN = path.join(tmp, 'run'), UPD = path.join(tmp, 'upd');
const key = crypto.generateKeyPairSync('ed25519'), V = '9.9.9';
const files = { 'a.js': 'console.log("same")', 'b.js': 'console.log("new in ' + V + '")' };
fs.mkdirSync(RUN, { recursive: true }); fs.writeFileSync(path.join(RUN, 'a.js'), files['a.js']); fs.writeFileSync(path.join(RUN, 'b.js'), 'console.log("old")');
const list = Object.keys(files).map(f => { fs.mkdirSync(path.join(SITE, 'desktop', V), { recursive: true }); fs.writeFileSync(path.join(SITE, 'desktop', V, f), files[f]); return { path: f, size: files[f].length, sha256: crypto.createHash('sha256').update(files[f]).digest('hex') } });
const man = Buffer.from(JSON.stringify({ version: V, files: list }));
fs.writeFileSync(path.join(SITE, 'desktop', 'manifest.json'), man); fs.writeFileSync(path.join(SITE, 'desktop', 'manifest.sig'), crypto.sign(null, man, key.privateKey).toString('base64'));
const got = [];
const server = http.createServer((req, res) => { const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); got.push(p); const f = path.join(SITE, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return } res.writeHead(200); fs.createReadStream(f).pipe(res) });
server.listen(0, '127.0.0.1', async () => {
  const good = 'http://127.0.0.1:' + server.address().port + '/desktop', dead = 'http://127.0.0.1:1/desktop';
  const boot = { pub: key.publicKey, dir: RUN, updDir: UPD, cmpVer: (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0 },
    verifyBundle: (d) => fs.existsSync(path.join(d, 'manifest.json')) && list.every(f => fs.existsSync(path.join(d, f.path)) && crypto.createHash('sha256').update(fs.readFileSync(path.join(d, f.path))).digest('hex') === f.sha256) };
  try {
    const u = makeUpdater({ urls: [dead, good], current: '1.0.0', boot, fetchImpl: (x, o) => fetch(x, o) });
    const st = await u.check();
    check('the first address does not answer: the update comes from the spare one, verified', st.ready && st.ready.version === V && st.url === good && !st.lastError, JSON.stringify(st));
    check('a file the running app already has is copied, only the changed one is fetched', got.indexOf('/desktop/' + V + '/b.js') >= 0 && got.indexOf('/desktop/' + V + '/a.js') < 0, JSON.stringify(got));
    check('the update folder holds every file with its hash', boot.verifyBundle(path.join(UPD, V)), '');
  } catch (e) { check('harness', false, e.message) }
  server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exitCode = fail ? 1 : 0;
});
