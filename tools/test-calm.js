'use strict';
/*
 * 1.7.115 — a calm order screen (owner: easy on the eyes, no visual noise): one accent and one muted warning
 * colour, everything else grey; red is not used on the order cards; no coloured card frames, no orange day letters.
 * Static checks on src/daftar.html; the numbers are checked elsewhere (test-order-card, the dump comparison).
 *
 *   node tools/test-calm.js
 */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'daftar.html'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const fnBody = (name) => { const i = html.indexOf('function ' + name + '('); if (i < 0) return ''; const j = html.indexOf('\nfunction ', i + 10); return html.slice(i, j < 0 ? undefined : j); };

check('one muted warning colour is defined', /--mwarn:\s*color-mix\(/.test(html));
check('.chip.mw exists', /\.chip\.mw\{/.test(html));
check('runs-out-before-transfer chips are muted, not red', !/chip c">ينفد قبل التحويل/.test(html) && (html.match(/chip mw">ينفد قبل التحويل/g) || []).length === 2);
check('a flagged card keeps the plain frame', !/\.row\.flag\{border-color:var\(--warn-line\)\}/.test(html));
check('the day letters under the bars are grey (no orange Thu/Fri)', !/isPeak\?"var\(--warn\)"/.test(html));
check('shelf chips carry no red', !/s<=5\?"c"/.test(fnBody('shelfChip')));
const orderCard = fnBody('renderOrder') + fnBody('orderReason') + fnBody('matCardHtml');
check('no red in the order card and its why', !/var\(--crit\)/.test(orderCard), (orderCard.match(/.{40}var\(--crit\).{20}/) || [''])[0]);
check('no plain orange in the order card and its why', !/style="color:var\(--warn\)"/.test(orderCard), (orderCard.match(/.{40}color:var\(--warn\).{20}/) || [''])[0]);
check('similar-days notes are normal weight', /\.sim \.simNo\{color:var\(--ink-3\); font-weight:400\}/.test(html));
check('secondary line is smaller', /\.sim\{font-size:12px;/.test(html));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
