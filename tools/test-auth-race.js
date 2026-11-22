'use strict';
/*
 * Signing out (or in as someone else) while a token refresh is still on its way
 * must win: the late answer of the old refresh never brings the old session back.
 *
 *   node tools/test-auth-race.js
 */
const { makeAuth } = require('../auth');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail !== undefined ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const json = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
const tok = (email, n) => ({ access_token: 'a-' + email + '-' + n, refresh_token: 'r-' + email + '-' + n, expires_in: 3600, user: { id: 'u-' + email, email } });

/** A stand-in for GoTrue whose refresh answers only when release() is called. */
function fakeServer() {
  let n = 0, pending = [];
  const fetchImpl = (url, opts) => {
    const body = JSON.parse(opts.body || '{}');
    if (/grant_type=password/.test(url)) return Promise.resolve(json(200, tok(body.email, ++n)));
    if (/grant_type=refresh_token/.test(url)) {
      const email = String(body.refresh_token).split('-')[1];
      return new Promise(r => pending.push(() => r(json(200, tok(email, ++n)))));
    }
    if (/logout/.test(url)) return Promise.resolve(json(204, {}));
    return Promise.resolve(json(404, {}));
  };
  return { fetchImpl, release: () => { const p = pending; pending = []; p.forEach(f => f()); }, waiting: () => pending.length };
}
const tick = () => new Promise(r => setTimeout(r, 10));

(async () => {
  console.log('--- sign-out during a refresh ---');
  let s = fakeServer();
  let a = makeAuth({ url: 'http://x', key: 'k', file: null, fetchImpl: s.fetchImpl });
  check('signed in', (await a.signIn('one@shop.sa', 'pw')).ok);
  a.invalidate();
  const t = a.token(); await tick();
  check('a refresh is on its way', s.waiting() === 1);
  await a.signOut();
  s.release();
  const got = await t;
  check('the late refresh gives no token', got === null, got);
  check('still signed out after the late refresh', !a.state().signedIn, JSON.stringify(a.state()));
  check('no token afterwards either', (await a.token()) === null);

  console.log('--- sign-in as another account during a refresh ---');
  s = fakeServer();
  a = makeAuth({ url: 'http://x', key: 'k', file: null, fetchImpl: s.fetchImpl });
  await a.signIn('one@shop.sa', 'pw');
  a.invalidate();
  const t2 = a.token(); await tick();
  await a.signOut();
  check('the other account signs in', (await a.signIn('two@shop.sa', 'pw')).ok);
  s.release(); await t2;
  check('the new account stays signed in', a.state().signedIn && a.state().email === 'two@shop.sa', JSON.stringify(a.state()));

  console.log('--- a refresh with nothing in its way still works ---');
  s = fakeServer();
  a = makeAuth({ url: 'http://x', key: 'k', file: null, fetchImpl: s.fetchImpl });
  await a.signIn('one@shop.sa', 'pw');
  a.invalidate();
  const t3 = a.token(); await tick(); s.release();
  const got3 = await t3;
  check('a fresh token after the refresh', /^a-one@shop\.sa-/.test(String(got3)) && a.state().signedIn, got3);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
