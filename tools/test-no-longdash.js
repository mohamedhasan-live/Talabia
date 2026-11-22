'use strict';
/*
 * 1.7.271 (owner, before the demo: «كل كلمة وكل حرف»): no long dash (—) in any text the app shows, in Arabic or English.
 * Scans the string literals of src/daftar.html (comments and the AI services' own English prompts aside) and the values of
 * src/i18n-en.json. The full-acceptance gate checks the rendered screens too.
 *
 *   node tools/test-no-longdash.js
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + detail : '')); } };
const L = fs.readFileSync(path.join(ROOT, 'src', 'daftar.html'), 'utf8').split('\n');
const hits = [];
L.forEach((l, i) => {
  if (/^\s*(\/\/|\*|\/\*|<!--)/.test(l)) return;
  const code = l.replace(/\/\/[^'"]*$/, '');
  (code.match(/'[^'\n]*—[^'\n]*'|"[^"\n]*—[^"\n]*"/g) || []).forEach(x => {
    if (!/[ء-يA-Za-z]/.test(x)) return;
    if (/Analyse this summary|Do not propose quantity numbers|USE FOR|you are|You are/.test(x)) return;   // prompts to the AI service, not UI
    if (/replace\(/.test(code) && /\[—–\]/.test(code)) return;   // the code that strips dashes from AI answers
    hits.push((i + 1) + ': ' + x.slice(0, 100));
  });
});
check('no long dash in the app\'s text (' + hits.length + ')', !hits.length, hits.slice(0, 5).join(' | '));
const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'i18n-en.json'), 'utf8'));
const bad = Object.entries(d).filter(([k, v]) => /—/.test(v));
check('no long dash in the English text (' + bad.length + ')', !bad.length, bad.slice(0, 3).map(x => x[1]).join(' | '));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
