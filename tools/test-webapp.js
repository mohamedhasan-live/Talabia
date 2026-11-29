'use strict';
/*
 * The web version (1.7.132), end to end, hidden, nothing real touched:
 *   - a stand-in for Supabase (tools/mock-supabase.js) holds a COPY of the shop's branches and catalogues,
 *   - the web build (tools/build-web.js, WEB_TEST) is served on this computer, the stand-in behind the same address,
 *   - a plain browser window opens it: no desktop bridge, the page makes window.desktop itself (src/web/desktop-web.js),
 *   - signs in with a test account, syncs, opens every branch: every order and forecast number is the desktop's
 *     (tools/diff-orders.js on the same records), digit for digit,
 *   - a save goes up to the cloud (the revision rule), a reload keeps the session and the records,
 *   - at phone size: ☰ and the side menu, the signature, no sideways scroll.
 *
 *   node tools/test-webapp.js          (builds app/ and the test web build first)
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { startMock } = require('./mock-supabase');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const DATA = path.join(process.env.APPDATA || '', 'daftar');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-webapp-'));
const OUT = path.join(TMP, 'web'), PROFILE = path.join(TMP, 'browser');
const PORT = 9300 + Math.floor(Math.random() * 600);
const KEY = 'test-anon-key-web';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 700) : '')); }
}

async function cdpConnect(port) {
  let t = null;
  for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) { /* booting */ } if (!t) await sleep(500); }
  if (!t) throw new Error('no debuggable page');
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  let id = 0; const wait = new Map(); const errors = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || 'exception'); });
  const send = (method, params) => new Promise(res => { const n = ++id; wait.set(n, res); ws.send(J({ id: n, method, params })); });
  await send('Runtime.enable', {});
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 600000 });
    if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || J(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
  return { ev, send, errors, close: () => ws.close() };
}
const VALUES = `(function(){ var v={}, d=isOrderDay(today())?today():nextOrderDay(today());
  for(var k=0;k<6;k++){ orderedProducts(d).forEach(function(p){ var pl=planFor(p,d), key=S.branchId+"|"+ymd(d)+"|"+p.id;
      v[key+"|q"]=String(pl.suggested); v[key+"|e"]=String(pl.expected); v[key+"|t"]=String(pl.target); v[key+"|s"]=String(pl.z*pl.sigmaW) }); d=nextOrderDay(addDays(d,1)) }
  activeProducts().forEach(function(p){ for(var i=0;i<14;i++) v[S.branchId+"|fc|"+p.id+"|"+i]=String(demandFc(p,addDays(today(),i))) });
  return JSON.stringify(v) })()`;

(async () => {
  /* the stand-in, holding a copy of every branch and catalogue */
  const mock = await startMock({ key: KEY, withCatalog: true });
  const wsj = JSON.parse(fs.readFileSync(path.join(DATA, 'workspace.json'), 'utf8'));
  for (const b of wsj.branches) {
    const f = path.join(DATA, 'branches', b.id, 'daftar.json'); if (!fs.existsSync(f)) continue;
    mock.rows().set(b.id, { id: b.id, brand: b.brand, name: b.name, rev: +b.rev || 1, updated_at: new Date().toISOString(), deleted: false, device: 'desktop', data: JSON.parse(fs.readFileSync(f, 'utf8')) });
  }
  for (const f of fs.readdirSync(path.join(DATA, 'brands')).filter(f => /^[a-z0-9]+\.json$/.test(f))) {
    const c = JSON.parse(fs.readFileSync(path.join(DATA, 'brands', f), 'utf8')); if (!c || !c.data) continue;
    mock.catalogs().set(f.replace('.json', ''), { brand: f.replace('.json', ''), rev: +c.rev || 1, updated_at: new Date().toISOString(), device: 'desktop', data: c.data });
  }
  // 1.7.485: the brands the owner added on the desktop reach the web through the cloud's structure, as in the real cloud
  try { const co = JSON.parse(fs.readFileSync(path.join(DATA, 'company.json'), 'utf8')) || {};
    mock.setStructure({ orgs: [{ id: 'main', name: co.company || 'main' }], brands: (co.brands || []).map(b => ({ key: b.key, org: 'main', wordmark: b.wordmark, look: b.look, custom: true, paused: false, deleted: false })) }); } catch (e) { /* no company file: the built-in brands only */ }
  const EMAIL = 'owner@test.local', PASSWORD = 'test-pass-' + Date.now().toString(36);
  const uid = mock.addUser(EMAIL, PASSWORD, true, 'admin', []);
  try { const m = mock.member(EMAIL); if (m) m.owner = true; } catch (e) { /* older stand-in */ }
  console.log('stand-in: ' + mock.rows().size + ' branches, ' + mock.catalogs().size + ' catalogues');

  /* the page and the stand-in behind one address */
  // the relay (supabase/functions/talabia-ai) stand-in: signed-in only; holds a Groq key; answers as Groq would
  const RELAY = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/functions/v1/talabia-ai') {
      let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
        const signed = /^Bearer at-/.test(req.headers.authorization || '');
        RELAY.push({ method: req.method, signed, body: body ? JSON.parse(body) : null });
        if (!signed) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end('{"error":"signin"}'); return; }
        if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(J({ ok: true, providers: ['groq'] })); return; }
        const o = JSON.parse(body), inner = o.body ? JSON.parse(o.body) : {};
        if (/\/models$/.test(o.url)) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(J({ data: [{ id: 'openai/gpt-oss-120b' }] })); return; }
        const text = 'الحمد لله يا صاحبي، تحب أساعدك في إيه؟';
        if (inner.stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.end('data: ' + J({ model: inner.model, choices: [{ delta: { content: text }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n'); return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(J({ model: inner.model, choices: [{ message: { content: text }, finish_reason: 'stop' }] }));
      }); return;
    }
    if (/^\/(rest|auth)\/v1\//.test(u.pathname)) {
      const p = http.request(mock.url + req.url, { method: req.method, headers: Object.assign({}, req.headers, { host: new URL(mock.url).host }) }, (pr) => { res.writeHead(pr.statusCode, pr.headers); pr.pipe(res); });
      p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return;
    }
    let f = path.join(OUT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
    if (!f.startsWith(OUT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type }); fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const SITE = 'http://127.0.0.1:' + server.address().port;
  const b = spawnSync(process.execPath, [path.join(__dirname, 'build-web.js'), '--no-page'], { env: Object.assign({}, process.env, { WEB_TEST: '1', WEB_OUT: OUT, WEB_CLOUD_URL: SITE, WEB_CLOUD_KEY: KEY }), encoding: 'utf8' });
  check('the web build is made from the same page', b.status === 0 && fs.existsSync(path.join(OUT, 'index.html')) && fs.existsSync(path.join(OUT, 'desktop-web.js')), (b.stdout || '') + (b.stderr || ''));
  const html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8'), app = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
  check('…the page itself is the desktop\'s, only its head differs (CSP, manifest, the web bridge)', html.split('</head>')[1] === app.split('</head>')[1], '');
  const rt = fs.readFileSync(path.join(OUT, 'desktop-web.js'), 'utf8');
  check('…and the desktop\'s own modules are in it, unchanged', ['store', 'workspace', 'catalog', 'cloud', 'auth'].every(m => rt.indexOf(fs.readFileSync(path.join(ROOT, m + '.js'), 'utf8')) >= 0), '');

  /* a plain browser (no preload, no desktop bridge) */
  const MAIN = path.join(TMP, 'browser-main.js');
  fs.writeFileSync(MAIN, `const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('remote-debugging-port', '${PORT}');
app.setPath('userData', ${J(PROFILE)});
app.whenReady().then(() => { const w = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { contextIsolation: true, sandbox: true } }); w.loadURL(${J(SITE + '/')}); });`);
  const proc = spawn(ELECTRON, [MAIN], { stdio: 'ignore' });
  let cdp;
  try {
    cdp = await cdpConnect(PORT);
    const ev = cdp.ev;
    for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&window.desktop)').catch(() => false)) break; await sleep(500); }
    check('the page runs in a plain browser, its bridge made in the page', await ev('!!(window.desktop&&window.desktop.web&&typeof require==="undefined")'), '');
    check('…no AI keys handled on the web (no key settings) and no internet sources', await ev('!window.desktop.aiSetKey&&!window.desktop.aiSetConfig&&!window.desktop.webGet'), '');
    const si = await ev(`window.desktop.signIn(${J(EMAIL)}, ${J(PASSWORD)})`);
    check('sign-in with the account, through Supabase\'s own sign-in', si && si.ok, J(si));
    let st = null;
    for (let i = 0; i < 60; i++) { st = await ev('window.desktop.cloudState()'); if (st && st.status === 'ok') break; await sleep(500); }
    check('the cloud syncs', st && st.status === 'ok', J(st));
    await ev('location.reload(); 1').catch(() => {}); await sleep(3000);
    for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); }
    for (let i = 0; i < 60; i++) { st = await ev('window.desktop.cloudState()').catch(() => null); if (st && st.status === 'ok') break; await sleep(500); }
    const ids = await ev('branchList().map(function(b){return b.id})');
    check('after a reload: still signed in, every branch of the cloud here', st && st.status === 'ok' && ids.length === mock.rows().size, J({ st: st && st.status, ids }));
    const values = {};
    for (const id of ids) {
      await ev('openBranch(' + J(id) + ').then(function(){return 1})');
      for (let i = 0; i < 60; i++) { if (await ev('S.branchId===' + J(id) + '&&S.ready&&S.catBrand===CUR_BRAND').catch(() => false)) break; await sleep(250); }
      await sleep(400);
      Object.assign(values, JSON.parse(await ev(VALUES)));
    }
    fs.writeFileSync(path.join(TMP, 'web-values.json'), J({ label: 'web', branches: ids.length, values }));
    const dd = spawnSync(process.execPath, [path.join(__dirname, 'diff-orders.js'), 'dump', path.join(TMP, 'desk-values.json')], { encoding: 'utf8', timeout: 600000 });
    const cmp = spawnSync(process.execPath, [path.join(__dirname, 'diff-orders.js'), 'compare', path.join(TMP, 'desk-values.json'), path.join(TMP, 'web-values.json')], { encoding: 'utf8' });
    console.log('     ' + (cmp.stdout || '').trim().split('\n').slice(0, 4).join('\n     '));
    check('every order and forecast number on the web is the desktop\'s, digit for digit', cmp.status === 0 && / 0 differences/.test(cmp.stdout || ''), (dd.stderr || '') + (cmp.stdout || '') + (cmp.stderr || ''));

    // a save goes up (the revision rule): a harmless setting changed and put back
    const first = ids[0], rev0 = mock.rows().get(first).rev;
    await ev('openBranch(' + J(first) + ').then(function(){return 1})'); await sleep(800);
    await ev('S.cfg.webTestMark=Date.now(); saveCfg(); 1');
    for (let i = 0; i < 40; i++) { if (mock.rows().get(first).rev > rev0) break; await sleep(500); }
    check('a save goes up to the cloud, its revision one more', mock.rows().get(first).rev > rev0 && mock.rows().get(first).data.cfg.webTestMark > 0, J({ rev0, rev: mock.rows().get(first).rev }));
    await ev('delete S.cfg.webTestMark; saveCfg(); 1'); await sleep(2500);

    // at phone size
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(800);
    // 1.7.280 (owner): the phone has a header and a footer, no tab bar and no side menu
    for (let i = 0; i < 20 && !(await ev('!!document.querySelector("#mNav button")')); i++) await sleep(250);
    const ph = JSON.parse(await ev(`(async function(){ var m=document.querySelector('#mNav button[data-go="menu"]'); m.click(); await new Promise(function(r){setTimeout(r,450)});
      return JSON.stringify({nav:document.querySelectorAll("#mNav button").length, open:document.body.classList.contains("ms-open"), screens:document.querySelectorAll("#mSheet .msGo").length,
        sign:(document.getElementById("drawerSign")||{}).innerText||"", inSheet:!!document.querySelector("#mSheet #drawerSign"), sw:document.documentElement.scrollWidth, w:innerWidth, zoom:document.documentElement.style.zoom}) })()`));
    check('at phone size: the footer holds the main screens and القائمة, which opens a sheet with every screen', ph.nav >= 4 && ph.open && ph.screens >= 5, J(ph));
    check('…the developer\'s signature at the foot of the sheet', ph.inSheet && /Mohamed Hasan/.test(ph.sign) && /Concept/.test(ph.sign), J(ph));
    check('…the page at its own size (not scaled), no sideways scroll', ph.zoom === '' && ph.sw <= ph.w, J(ph));
    await ev('document.querySelector(\'#mSheet .msX\').click(); 1'); await sleep(300);
    check('× closes the sheet', await ev('!document.body.classList.contains("ms-open")'), '');
    const row = JSON.parse(await ev(`(function(){ var ids=["mTitle","branchPick","asstBtn","langBtn","themeBtn"], out={};
      ids.forEach(function(id){ var e=document.getElementById(id); out[id]=e&&getComputedStyle(e).display!=="none"&&e.closest("header.top")?Math.round(e.getBoundingClientRect().top+e.getBoundingClientRect().height/2):null });
      out.noBar=!document.getElementById("tabs").getClientRects().length; out.noToggle=getComputedStyle(document.getElementById("navToggle")).display==="none"; return JSON.stringify(out) })()`));
    const mids = ['mTitle', 'branchPick', 'asstBtn', 'langBtn', 'themeBtn'].map(k => row[k]);
    check('the header at phone size: the screen\'s name, the branch picker, ✨, the language and the theme in one row, no tab bar, no ☰', mids.every(v => v != null && Math.abs(v - mids[0]) <= 6) && row.noBar && row.noToggle, J(row));
    // a phone's own calendar opens for a date field; the app's would open on top of it
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await cdp.send('Emulation.setEmitTouchEventsForMouse', { enabled: true });
    await ev('S.tab="order"; render(); 1'); await sleep(600);
    const dp = await ev(`(function(){ var i=document.querySelector('input[type="date"]'); if(!i) return "no field"; i.click(); return matchMedia("(pointer:coarse)").matches+"|"+!!document.getElementById("dpBox") })()`);
    check('a finger on a date field: the phone\'s calendar only (the app\'s does not open over it)', dp === 'true|false', dp);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }); await cdp.send('Emulation.setEmitTouchEventsForMouse', { enabled: false });
    await cdp.send('Emulation.clearDeviceMetricsOverride', {});

    console.log('\nرشيد on the web, through the relay');
    for (let i = 0; i < 40; i++) { if (await ev('!!(S.aiState&&S.aiState.enabled)').catch(() => false)) break; await ev('S.aiState=null; aiLoadState(); 1').catch(() => {}); await sleep(500); }
    check('the services the relay holds a key for are on (Groq here)', await ev('!!(S.aiState&&S.aiState.enabled&&S.aiState.provider==="groq")'), J(await ev('S.aiState')));
    const ans = JSON.parse(await ev(`(async function(){ S.asst=[]; RS_DIRECT=false; await asstPost("الحمدلله بخير"); for(var i=0;i<200&&(S.asst[S.asst.length-1]||{}).pending;i++) await new Promise(function(r){setTimeout(r,50)});
      return JSON.stringify({text:S.asst[S.asst.length-1].text, log:RS_LOG[RS_LOG.length-1]||null}) })()`));
    check('رشيد answers through the relay', /الحمد لله يا صاحبي/.test(ans.text) && ans.log && ans.log.provider === 'groq', J(ans));
    const posts = RELAY.filter(x => x.method === 'POST' && x.body);
    check('…each request signed in, to the service\'s own address, with no key in it', posts.length > 0 && posts.every(x => x.signed && /^https:\/\/api\.groq\.com\//.test(x.body.url) && !Object.keys(x.body.headers || {}).some(k => /authorization|api-key/i.test(k))), J(posts.map(x => ({ s: x.signed, u: x.body.url, h: Object.keys(x.body.headers || {}) }))));
    const stored = await ev(`(async function(){ var out=[]; await new Promise(function(res){ var r=indexedDB.open("talabia-web"); r.onsuccess=function(){ var tx=r.result.transaction("files"), c=tx.objectStore("files").openCursor(); c.onsuccess=function(){ var x=c.result; if(x){ if(/ai-key/.test(x.key)) out.push(x.value.text); x.continue() } else res() } } }); return out })()`);
    check('…and the browser holds no key, only a stand-in', stored.length > 0 && stored.every(t => /relay-groq-standin/.test(t)), J(stored));

    // ↻: saves, syncs, opens the page afresh, still signed in, the same branch
    const bid0 = await ev('S.branchId');
    await ev('(function(){ var b=document.getElementById("refreshBtn"); window.__beforeRefresh=1; b.click(); return !!b })()');
    await sleep(4000);
    for (let i = 0; i < 60; i++) { if (await ev('!!(window.S&&S.ready&&S.ws&&!S.demo&&!window.__beforeRefresh)').catch(() => false)) break; await sleep(500); }
    const rf = JSON.parse(await ev('JSON.stringify({fresh:!window.__beforeRefresh, ready:!!(S&&S.ready), branch:S.branchId})'));
    check('↻ opens the page afresh, still signed in, on the same branch', rf.fresh && rf.ready && rf.branch === bid0, J(rf));
    // a newer build published (version.json): the page offers it
    fs.writeFileSync(path.join(OUT, 'version.json'), JSON.stringify({ version: '9.9.9' }));
    await ev('window.desktop.checkUpdate()'); await sleep(400);
    const ub = await ev('(function(){ var b=document.getElementById("updBar"); return b&&!b.hidden?b.innerText:"" })()');
    check('a newer web build published: the page says so, with حدّث الآن', /9\.9\.9/.test(ub) && /حد/.test(ub), ub);

    const manifest = await ev('fetch("manifest.webmanifest").then(function(r){return r.json()})');
    check('the home-screen manifest: standalone, its icons', manifest.display === 'standalone' && manifest.icons.length >= 2, J(manifest));
    check('no page errors', cdp.errors.length === 0, J(cdp.errors));
  } finally {
    try { cdp && cdp.close(); } catch (e) { /* closing */ }
    proc.kill(); await sleep(800); server.close(); await mock.close();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* windows file locks */ }
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nERROR: ' + (e && e.stack || e)); process.exit(1); });
