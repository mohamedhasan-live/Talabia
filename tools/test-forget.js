'use strict';
/*
 * A staff device drops the branches its account may not see (cloud.js, ws.forget).
 * A branch made on this device that never reached the cloud has no other copy:
 * when the cloud refuses to create it, or the right to add branches is taken
 * away before it syncs, its record must stay on this computer (in trash/),
 * not be erased. Branches the cloud holds still simply leave the device.
 *
 *   node tools/test-forget.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeWorkspace } = require('../workspace');
const { makeCloud } = require('../cloud');
const { makeStore } = require('../store');
const { startMock } = require('./mock-supabase');
const { makeAuth } = require('../auth');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail !== undefined ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const BRANDS = [
  { key: 'caneles', appName: 'daftar-altalabiya', productName: 'CANELÉS', branch: 'فرع النرجس' },
  { key: 'chezzz', appName: 'daftar-chezzz', productName: 'CHEZZZ', branch: 'فرع تشيززز' }
];
const KEY = 'test-anon-key';
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
const rec = (n, b, p) => ({ v: 1, cfg: { branch: b }, products: Array.from({ length: n }, (_, i) => ({ id: p + i, name: 'صنف ' + i })),
  days: { '2026-09-20': { date: '2026-09-20', items: { [p + '0']: { sold: 3 } } } }, stock: {}, events: [], orders: {} });
/** The record of a branch wherever it now is on this computer: its own folder, or trash/. */
function recordOf(ws, id) {
  const live = path.join(ws.branchesDir, id, 'daftar.json');
  if (fs.existsSync(live)) return JSON.parse(fs.readFileSync(live, 'utf8'));
  const t = ws.trashList().find(x => x.id === id);
  const f = t && t.folder ? path.join(t.folder, 'daftar.json') : null;
  return f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}
const soldOn = (r, day, item) => r && r.days && r.days[day] && r.days[day].items[item] ? r.days[day].items[item].sold : undefined;

(async () => {
  const mock = await startMock({ key: KEY, withTable: true, withRoles: true });
  mock.addUser('boss@shop.sa', 'boss-pass-123', true, 'admin');
  const bossAuth = makeAuth({ url: mock.url, key: KEY, file: null });
  await bossAuth.signIn('boss@shop.sa', 'boss-pass-123');
  const leg = tmp('fg-leg-');
  makeStore(path.join(leg, 'daftar-chezzz')).save(rec(4, 'فرع تشيززز', 'z'));
  const wsBoss = makeWorkspace({ root: tmp('fg-boss-'), brands: BRANDS, legacyRoot: leg });
  await makeCloud({ url: mock.url, key: KEY, ws: wsBoss, brands: BRANDS, auth: bossAuth }).sync();
  check('the cloud holds chezzz-1 only (no Canelés branch yet)', mock.rows().has('chezzz-1') && ![...mock.rows().values()].some(r => r.brand === 'caneles'));

  mock.roles().set('r-add', { name: 'يضيف فروعاً', perms: { 'branches.add': true } });
  mock.addUser('staff@shop.sa', 'Staff-pass-1', true, 'staff', ['chezzz-1']);
  mock.member('staff@shop.sa').roleId = 'r-add';
  const staffAuth = makeAuth({ url: mock.url, key: KEY, file: null });
  check('staff signs in', (await staffAuth.signIn('staff@shop.sa', 'Staff-pass-1')).ok);
  const wsS = makeWorkspace({ root: tmp('fg-staff-'), brands: BRANDS, legacyRoot: null });
  const STAFF = makeCloud({ url: mock.url, key: KEY, ws: wsS, brands: BRANDS, auth: staffAuth });
  let v = await STAFF.sync();
  check('staff sync ok, with branches.add', v.status === 'ok' && v.access.perms && v.access.perms['branches.add'] === true, JSON.stringify(v.access));

  console.log('--- the cloud refuses the new branch: its record stays on this computer ---');
  const a = wsS.add({ brand: 'caneles', name: 'فرع جديد', data: rec(2, 'فرع جديد', 'n') });
  check('a new branch made here', a.ok, a.error);
  let d = wsS.load(a.id).data; d.days['2026-10-01'] = { date: '2026-10-01', items: { n0: { sold: 11 } } }; wsS.save(a.id, d, wsS.load(a.id).rev);
  v = await STAFF.sync();
  check('the cloud did not take it (unknown brand)', !mock.rows().has(a.id));
  const r1 = recordOf(wsS, a.id);
  check('its sales are still on this computer', soldOn(r1, '2026-10-01', 'n0') === 11, JSON.stringify(r1 && r1.days));
  check('the branch it may see is untouched', wsS.entries().some(e => e.id === 'chezzz-1') && fs.existsSync(path.join(wsS.branchesDir, 'chezzz-1')));

  console.log('--- the right to add branches is taken away before it syncs: same ---');
  const b = wsS.add({ brand: 'chezzz', name: 'فرع ثانٍ', data: rec(2, 'فرع ثانٍ', 'm') });
  d = wsS.load(b.id).data; d.days['2026-10-02'] = { date: '2026-10-02', items: { m0: { sold: 5 } } }; wsS.save(b.id, d, wsS.load(b.id).rev);
  mock.roles().get('r-add').perms = {};
  v = await STAFF.sync();
  check('sync still ok', v.status === 'ok', JSON.stringify(v));
  check('not uploaded', !mock.rows().has(b.id));
  check('its sales are still on this computer', soldOn(recordOf(wsS, b.id), '2026-10-02', 'm0') === 5);

  console.log('--- a branch the cloud holds still simply leaves the device ---');
  mock.member('staff@shop.sa').branches = [];
  v = await STAFF.sync();
  check('chezzz-1 left this computer (the cloud keeps it)', !wsS.entries().some(e => e.id === 'chezzz-1') && !fs.existsSync(path.join(wsS.branchesDir, 'chezzz-1')));
  check('…and was not put in trash', !wsS.trashList().some(t => t.id === 'chezzz-1'));
  check('no delete was sent for any of them', !mock.rows().get('chezzz-1').deleted);

  console.log('--- copies of the old app on a staff device ---');
  mock.member('staff@shop.sa').branches = ['chezzz-1'];
  const leg2 = tmp('fg-leg2-');
  makeStore(path.join(leg2, 'daftar-altalabiya')).save(rec(3, 'فرع قديم', 'q'));
  const wsL = makeWorkspace({ root: tmp('fg-staff2-'), brands: BRANDS, legacyRoot: leg2 });
  d = wsL.load('caneles-1').data; d.days['2026-10-03'] = { date: '2026-10-03', items: { q0: { sold: 9 } } }; wsL.save('caneles-1', d, wsL.load('caneles-1').rev);
  await makeCloud({ url: mock.url, key: KEY, ws: wsL, brands: BRANDS, auth: staffAuth }).sync();
  check('an old-app copy edited here keeps its edits on this computer', soldOn(recordOf(wsL, 'caneles-1'), '2026-10-03', 'q0') === 9);
  check('…and it left the branch list', !wsL.entries().some(e => e.id === 'caneles-1') && !fs.existsSync(path.join(wsL.branchesDir, 'caneles-1')));
  const leg3 = tmp('fg-leg3-');
  makeStore(path.join(leg3, 'daftar-altalabiya')).save(rec(3, 'فرع قديم', 'q'));
  const wsU = makeWorkspace({ root: tmp('fg-staff3-'), brands: BRANDS, legacyRoot: leg3 });
  await makeCloud({ url: mock.url, key: KEY, ws: wsU, brands: BRANDS, auth: staffAuth }).sync();
  check('an untouched old-app copy simply leaves (the old app still has it)', !fs.existsSync(path.join(wsU.branchesDir, 'caneles-1')) && !wsU.trashList().some(t => t.id === 'caneles-1'));

  await mock.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
