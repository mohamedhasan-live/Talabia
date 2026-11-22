'use strict';
/*
 * جرد المخزون in the cloud: the counts (data.counts) travel with the branch row — a device uploads them,
 * another downloads them, each branch keeps its own and a user sees only the branches given to them, so
 * brands never mix. With supabase-counts.sql run (talabia_guard_counts), only a role with الجرد
 * (order.stock) — or a restore, data.import — may change the counts, and only a role with
 * ما يُسجَّل يومياً (setup.tracking) may switch the count screen (cfg.stockCountOn) on or off.
 * Without the SQL the server does not stop such a change (stated, not hidden).
 *
 *   node tools/test-count-sync.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeWorkspace } = require('../workspace');
const { makeCloud } = require('../cloud');
const { startMock } = require('./mock-supabase');
const { makeAuth } = require('../auth');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail !== undefined ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const BRANDS = [
  { key: 'caneles', appName: 'daftar-altalabiya', productName: 'CANELÉS', branch: 'فرع النرجس' },
  { key: 'chezzz', appName: 'daftar-chezzz', productName: 'CHEZZZ', branch: 'فرع الملقا' }
];
const KEY = 'test-anon-key';
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
const COUNT = { '2026-10-16': { at: '2026-10-16T21:00:00.000Z', file: 'count.xlsx', items: { a: 15, b: 3 } } };
const record = (name, counts) => ({ v: 1, cfg: { branch: name }, products: [{ id: 'a', name: 'أ' }, { id: 'b', name: 'ب' }],
  days: {}, stock: {}, counts, events: [], orders: {}, imports: [] });

async function signed(url, email, pw) { const a = makeAuth({ url, key: KEY, file: null }); const r = await a.signIn(email, pw); if (!r.ok) throw new Error('sign in failed'); return a; }
async function patch(url, tok, id, body) {
  return fetch(url + '/rest/v1/daftar_branches?id=eq.' + id, { method: 'PATCH',
    headers: { apikey: KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify(body) });
}
const clone = o => JSON.parse(JSON.stringify(o));

async function run(withCountsGuard) {
  console.log('\n--- ' + (withCountsGuard ? 'with' : 'WITHOUT') + ' supabase-counts.sql ---');
  const mock = await startMock({ key: KEY, withCountsGuard });
  mock.addUser('owner@shop.sa', 'correct-horse');
  mock.addUser('staff@shop.sa', 'staff-pass-1', true, 'user', ['caneles-1']);
  mock.addUser('clerk@shop.sa', 'clerk-pass-1', true, 'user', ['caneles-1']);
  mock.addUser('boss@shop.sa', 'boss-pass-1', true, 'user', ['caneles-1']);
  mock.roles().set('clerk', { id: 'clerk', name: 'كاتب', perms: { 'view.entry': true, 'entry.record': true } });   // no الجرد
  mock.roles().set('counter', { id: 'counter', name: 'جرد', perms: { 'view.order': true, 'order.stock': true } });   // الجرد, not setup.tracking
  mock.roles().set('boss', { id: 'boss', name: 'مدير', perms: { 'view.order': true, 'order.stock': true, 'setup.tracking': true } });
  mock.member('staff@shop.sa').roleId = 'counter';
  mock.member('clerk@shop.sa').roleId = 'clerk';
  mock.member('boss@shop.sa').roleId = 'boss';
  const owner = await signed(mock.url, 'owner@shop.sa', 'correct-horse');

  const wsA = makeWorkspace({ root: tmp('cn-a-'), brands: BRANDS });
  wsA.save('caneles-1', record('فرع النرجس', COUNT), wsA.load('caneles-1').rev);
  wsA.save('chezzz-1', record('فرع الملقا', { '2026-10-16': { at: '2026-10-16T21:00:00.000Z', file: 'z.xlsx', items: { a: 99 } } }), wsA.load('chezzz-1').rev);
  const A = makeCloud({ url: mock.url + '/rest/v1/', key: KEY, ws: wsA, brands: BRANDS, onUpdate: () => {}, auth: owner });
  let v = await A.sync();
  check('sync ok', v.status === 'ok', JSON.stringify(v));
  const row = mock.rows().get('caneles-1'), zrow = mock.rows().get('chezzz-1');
  check('the cloud row carries the branch\'s count', row && row.data.counts && row.data.counts['2026-10-16'].items.a === 15, row && JSON.stringify(row.data.counts));
  check('each brand keeps its own count (no mixing)', zrow && zrow.data.counts['2026-10-16'].items.a === 99 && !('b' in zrow.data.counts['2026-10-16'].items), zrow && JSON.stringify(zrow.data.counts));

  const wsB = makeWorkspace({ root: tmp('cn-b-'), brands: BRANDS });
  const B = makeCloud({ url: mock.url + '/rest/v1/', key: KEY, ws: wsB, brands: BRANDS, onUpdate: () => {}, auth: await signed(mock.url, 'owner@shop.sa', 'correct-horse') });
  await B.sync();
  const got = wsB.load('caneles-1');
  check('a second device downloads the count', got && got.data && got.data.counts && got.data.counts['2026-10-16'].items.b === 3, got && JSON.stringify(got.data && got.data.counts));

  // a user given only the CANELÉS branch never sees the CHEZZZ count
  const staffA = await signed(mock.url, 'staff@shop.sa', 'staff-pass-1');
  const tokS = await staffA.token();
  const seen = await (await fetch(mock.url + '/rest/v1/daftar_branches?select=id,data', { headers: { apikey: KEY, Authorization: 'Bearer ' + tokS } })).json();
  check('a user of one branch sees only that branch\'s count', Array.isArray(seen) && seen.length === 1 && seen[0].id === 'caneles-1', JSON.stringify(seen && seen.map(r => r.id)));

  const clerk = await signed(mock.url, 'clerk@shop.sa', 'clerk-pass-1');
  const tokC = await clerk.token();
  const edited = clone(row.data); edited.counts['2026-10-16'].items.a = 2;
  let res = await patch(mock.url, tokC, 'caneles-1', { data: edited });
  if (withCountsGuard) check('with the SQL: a role without الجرد cannot change a count', res.status === 403, res.status);
  else check('without the SQL: the server does not stop that change (counts unprotected server-side)', res.status === 200, res.status);

  const wiped = clone(mock.rows().get('caneles-1').data); wiped.counts = {};
  res = await patch(mock.url, tokC, 'caneles-1', { data: wiped });
  if (withCountsGuard) check('with the SQL: a role without الجرد cannot erase the counts', res.status === 403, res.status);

  if (withCountsGuard) {
    const ok = clone(mock.rows().get('caneles-1').data); ok.counts['2026-10-17'] = { at: '2026-10-17T21:00:00.000Z', file: 'c2.xlsx', items: { a: 4 } };
    res = await patch(mock.url, tokS, 'caneles-1', { data: ok });
    check('a role with الجرد (order.stock) may add a count', res.status === 200, res.status);

    // the defaults a device fills in on load are not edits: a missing counts = {}, at/file are not the count, a number as text is the same number
    const same = clone(mock.rows().get('caneles-1').data);
    same.counts['2026-10-16'].at = ''; same.counts['2026-10-16'].file = ''; same.counts['2026-10-16'].items.b = '3';
    res = await patch(mock.url, tokC, 'caneles-1', { data: same });
    check('re-saving the same count (defaults filled in) is not an edit', res.status === 200, res.status);
    const noKey = clone(mock.rows().get('caneles-1').data); const rowNow = mock.rows().get('caneles-1');
    rowNow.data = Object.assign(clone(rowNow.data), { counts: undefined }); delete rowNow.data.counts;
    noKey.counts = {};
    res = await patch(mock.url, tokC, 'caneles-1', { data: noKey });
    check('a record without counts saved as {} is not an edit', res.status === 200, res.status);

    // other edits by a role without الجرد still go through when the counts are untouched
    const sale = clone(mock.rows().get('caneles-1').data); sale.days['2026-10-17'] = { date: '2026-10-17', items: { a: { sold: 3 } } };
    res = await patch(mock.url, tokC, 'caneles-1', { data: sale });
    check('the counts guard does not block a sale by a role allowed to record it', res.status === 200, res.status);

    // the switch
    const on = clone(mock.rows().get('caneles-1').data); on.cfg.stockCountOn = true;
    res = await patch(mock.url, tokS, 'caneles-1', { data: on });
    check('switching the count screen on needs ما يُسجَّل يومياً (setup.tracking)', res.status === 403, res.status);
    const boss = await signed(mock.url, 'boss@shop.sa', 'boss-pass-1');
    res = await patch(mock.url, await boss.token(), 'caneles-1', { data: on });
    check('a role with setup.tracking may switch it on', res.status === 200, res.status);
    const off = clone(mock.rows().get('caneles-1').data); delete off.cfg.stockCountOn;
    res = await patch(mock.url, tokS, 'caneles-1', { data: off });
    check('…and a role without it cannot switch it off', res.status === 403, res.status);

    // through the app: a device of a role without الجرد edits a count, the server refuses, the cloud copy comes back
    const wsC = makeWorkspace({ root: tmp('cn-c-'), brands: BRANDS });
    const seenC = []; const C = makeCloud({ url: mock.url + '/rest/v1/', key: KEY, ws: wsC, brands: BRANDS, onUpdate: u => seenC.push(u), auth: clerk });
    await C.sync();
    const mine = wsC.load('caneles-1'), before = JSON.stringify(mock.rows().get('caneles-1').data.counts);
    const d = clone(mine.data); d.counts = Object.assign({}, d.counts, { '2026-10-18': { at: '', file: 'x.xlsx', items: { a: 1 } } });
    wsC.save('caneles-1', d, mine.rev);
    v = await C.sync();
    const ref = seenC.map(u => u.refused).filter(Boolean).pop();
    check('the app sync is refused and says so', ref && /جرد المخزون/.test(ref.message), JSON.stringify(ref));
    check('…the cloud count is unchanged', JSON.stringify(mock.rows().get('caneles-1').data.counts) === before);
    check('…and the device gets the cloud count back', JSON.stringify(wsC.load('caneles-1').data.counts) === before, JSON.stringify(wsC.load('caneles-1').data.counts));

    // the owner is never stopped
    const own = clone(mock.rows().get('caneles-1').data); own.counts = {};
    res = await patch(mock.url, await owner.token(), 'caneles-1', { data: own });
    check('the owner may change anything', res.status === 200, res.status);
  }
  await mock.close();
}

(async () => {
  await run(false);
  await run(true);
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nHARNESS ERROR: ' + (e && e.stack || e)); process.exit(1); });
