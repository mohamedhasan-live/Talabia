'use strict';
/*
 * 1.7.119 — days before a product's first sale are not observations. A sales import writes 0 for every active product
 * the report does not list, so a product added to the catalogue before it reached the counter (تشيززز البيكان: 21 days
 * of 0 before its first sale) learned a level near zero and an error spread from days it was not on sale. The model now
 * starts at the product's first day with a sale; a confirmed 0 after that is still a 0. The order backtest on both
 * brands (tools/backtest-orders.js) proved it: CHEZZZ shortages 34.3 → 25.7, excess 13.5 → 12.9; CANELÉS excess 203 → 197.
 *
 *   node tools/test-prelaunch.js
 */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'daftar.html'), 'utf8');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const fnSrc = (name) => { const i = html.indexOf('function ' + name + '('); if (i < 0) throw new Error('no ' + name); const j = html.indexOf('\n}', i); return html.slice(i, j + 2); };
const S = { products: [], days: {}, dowIndex: [1, 1, 1, 1, 1, 1, 1], events: [], model: {} };
const learnProducts = new Function('S',
  'function sum(a){var s=0;for(var i=0;i<a.length;i++)s+=a[i];return s}\n' +
  'function parseYmd(s){var p=String(s).split("-");return new Date(+p[0],+p[1]-1,+p[2])}\n' +
  'function payFactor(){return 1} function eventFactor(){return 1}\n' +
  fnSrc('demandOf') + fnSrc('hasSold') + fnSrc('historyAsc') + fnSrc('learnHist') + fnSrc('learnProducts') + '; return learnProducts;')(S);

function day(i) { const d = new Date(2026, 8, 1 + i); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function run(series) {   // series: array of numbers or null (missing) per day, product "A"; product "B" sells 5 daily
  S.products = [{ id: 'A' }, { id: 'B' }]; S.days = {};
  series.forEach((v, i) => { const it = { B: { sold: 5 } }; if (v != null) it.A = { sold: v }; S.days[day(i)] = { date: day(i), items: it }; });
  learnProducts(); return S.model.A;
}

const pre = run([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3]);
const clean = run([null, null, null, null, null, null, null, null, null, null, 3, 3, 3, 3]);
check('zeros before the first sale are not observations: n counts from the first sale (4)', pre.n === 4, JSON.stringify(pre));
check('…so the level is what a product with no such zeros learns (3)', Math.abs(pre.base - clean.base) < 1e-9 && Math.abs(pre.base - 3) < 1e-9, pre.base + ' vs ' + clean.base);
check('…and the error spread too', Math.abs(pre.sigma - clean.sigma) < 1e-9, pre.sigma + ' vs ' + clean.sigma);
check('…and its replayed history starts at the first sale', (pre.past || []).every(x => x.k >= day(10)), JSON.stringify(pre.past));

const after = run([null, 4, 0, 4, 0]);
check('a confirmed 0 after the first sale still counts (4 observations)', after.n === 4, JSON.stringify(after));
check('…and pulls the level below 4', after.base < 4 && after.base > 0, after.base);

const never = run([0, 0, 0, 0]);
check('a product that has never sold has no level and no observations', never.base === 0 && never.n === 0, JSON.stringify(never));

check('the other product is untouched (5 a day, 3 observations)', run([0, 0, 1]) && Math.abs(S.model.B.base - 5) < 1e-9 && S.model.B.n === 3, JSON.stringify(S.model.B));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
