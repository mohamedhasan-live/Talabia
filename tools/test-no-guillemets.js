'use strict';
/*
 * 1.7.115 — the owner does not want the « » marks anywhere in the app: not in the Arabic screens, not in the
 * English dictionary, not in messages, tooltips, the print window or the assistant's instructions. Text the shop
 * saved before (the activity log) and the assistant's answers are shown without them too.
 *
 *   node tools/test-no-guillemets.js
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 400) : '')); }
}

const FILES = ['src/daftar.html', 'src/i18n-en.json', 'src/print.html', 'src/print.js', 'main.js', 'ai.js', 'cloud.js',
  'workspace.js', 'preload.js', 'auth.js', 'store.js', 'catalog.js'];
for (const f of FILES) {
  const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const hits = [];
  t.split('\n').forEach((l, i) => { if (/[«»]/.test(l)) hits.push((i + 1) + ': ' + l.trim().slice(0, 120)); });
  check(f + ' has no « »', !hits.length, hits.length + ' lines, first ' + hits.slice(0, 3).join(' | '));
}

const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'i18n-en.json'), 'utf8'));
check('the English dictionary has no empty key', !Object.keys(en).some(k => !k.trim()));

// stored text from before 1.7.115 (the activity log) and the assistant's answers are shown without the marks
const html = fs.readFileSync(path.join(ROOT, 'src', 'daftar.html'), 'utf8');
const m = html.match(/function noGuill\(s\)\{[^\n]*\}/);
check('noGuill() exists', !!m);
if (m) {
  const noGuill = new Function(m[0] + '; return noGuill')();
  const marked = 'حذف الصنف «كيكة»';
  check('noGuill strips the marks', noGuill(marked) === 'حذف الصنف كيكة', noGuill(marked));
  check('noGuill leaves other text', noGuill('5 - 3') === '5 - 3');
}
check('the activity log passes its text through noGuill', html.includes('esc(noGuill(a.detail'));
check('the assistant answers pass through noGuill', html.split('noGuill(r.text)').length - 1 >= 3 && html.includes('noGuill(d.t)'));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
