'use strict';
/*
 * 1.7.119 — a material's reserve: its products' spreads added as independent (in quadrature), not as if they all
 * missed together. One product: exactly as before. Proved on both brands (reports/1.7.119): materials ordered at about
 * twice their use; with this the excess falls (CHEZZZ 133% → 123% of use, CANELÉS 102% → 99%) and shortages do not rise.
 *
 *   node tools/test-mat-spread.js
 */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'daftar.html'), 'utf8');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const fnSrc = (name) => { const i = html.indexOf('function ' + name + '('); if (i < 0) return null; const j = html.indexOf('\n}', i); return html.slice(i, j + 2); };
const S = { model: {} };
const src = fnSrc('matSpread');
check('the helper matSpread exists', !!src);
if (src) {
  const matSpread = new Function('S', 'function sum(a){var s=0;for(var i=0;i<a.length;i++)s+=a[i];return s}\n' + src + '; return matSpread;')(S);
  const w = { days: [1, 2, 3], weights: [0.6, 1, 1] };
  const dem = (p) => p.d;                         // the same demand every day
  const u = (r) => r.u;
  S.model = { A: { base: 4, sigma: 2 }, B: { base: 4, sigma: 2 }, Z: { base: 0, sigma: 0 } };
  const one = { p: { id: 'A', d: 4 }, u: 10 };
  const exp1 = 0.5 * Math.sqrt([0.6, 1, 1].reduce((s, x) => s + Math.pow(4 * x * 10, 2), 0));
  check('one product: exactly the old spread (cv × the window demand)', Math.abs(matSpread([one], w, dem, u) - exp1) < 1e-9, matSpread([one], w, dem, u) + ' vs ' + exp1);
  const two = [one, { p: { id: 'B', d: 4 }, u: 10 }];
  check('two like products: √2 × one, not 2 × one (they do not all miss together)', Math.abs(matSpread(two, w, dem, u) - Math.SQRT2 * exp1) < 1e-9, matSpread(two, w, dem, u));
  check('a product with no record yet: the 0.45 spread assumed', Math.abs(matSpread([{ p: { id: 'Z', d: 4 }, u: 10 }], w, dem, u) - 0.45 * exp1 / 0.5) < 1e-9);
  check('no products: no spread', matSpread([], w, dem, u) === 0);
}
check('opMaterialOrder uses it', /var sigmaW=matSpread\(users,w,dem,u\)/.test(fnSrc('opMaterialOrder') || ''));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
