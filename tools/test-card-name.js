'use strict';
/*
 * 1.7.116 (owner) — the product name on an order card is larger and in a calm colour of the brand (not plain ink),
 * and the يحضّر بالطلب cards fill a wide window in three columns.
 *
 *   node tools/test-card-name.js
 */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'daftar.html'), 'utf8');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const nameRule = (html.match(/\n\.row \.name\{[^}]*\}/) || [''])[0];
const px = +((nameRule.match(/font-size:(\d+)px/) || [])[1] || 0);
check('the card name is larger than 16px', px >= 18, nameRule);
check('the card name has a brand colour', /color:[^;]*--accent-ink/.test(nameRule), nameRule);
check('the colour is softened toward the ink (calm)', /color-mix\(in srgb, var\(--accent-ink\)[^;]*var\(--ink\)/.test(nameRule), nameRule);
check('no new red or warning colour on the name', !/--bad|--warn|red/.test(nameRule), nameRule);
// #mtoNote left the order screen (its cards are the product cards now): it is checked only where it still is
check('يحضّر بالطلب cards: three columns on a wide window', !/#mtoNote/.test(html) || /#mtoNote(, \.rows\.one)?(, \.rows)?\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(html));
check('the product cards: two columns, three from about 1200px of page (1.7.119; by the width beside the menu since 1.7.280)', /\.rows\{display:grid; grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(html) &&
  /@(media \(min-width:1200px\)|container view \(min-width:1160px\))\{\s*(#mtoNote, \.rows\.one, )?\.rows\{grid-template-columns:repeat\(3/.test(html));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
