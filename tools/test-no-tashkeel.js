'use strict';
/*
 * 1.7.117 (owner) — little tashkeel (Arabic diacritics: fatha, damma, kasra, tanween, shadda, sukun) on screen: it made the
 * sentences hard to read. Refined the same day: the marks stay only where a word reads two ways
 * without them (سجلّ المبيعات, not سجّل; يُحضَّر بالطلب; حُفظ). The Arabic screen strips the rest from every text and title as it lands (a redraw, a toast, a
 * dialog, a message from the server or the assistant). English keeps its dictionary keys untouched: the filter only
 * runs in Arabic.
 *
 *   node tools/test-no-tashkeel.js
 */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'daftar.html'), 'utf8');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 300) : '')); }
}
const fnSrc = (name) => { const i = html.indexOf('function ' + name + '('); if (i < 0) return ''; const j = html.indexOf('\n}', i); return html.slice(i, j + 2); };
const C = (n) => String.fromCharCode(n);

const src = fnSrc('noTashkeel');
check('noTashkeel exists', !!src);
let noTashkeel = null;
const reLine = html.slice(html.indexOf('var TASHKEEL_RE='), html.indexOf('function noTashkeel('));
try { noTashkeel = new Function(reLine + src + '; return noTashkeel;')(); } catch (e) { check('noTashkeel compiles', false, e.message); }
if (noTashkeel) {
  const marked = 'يلزم تحويل' + C(0x64C) + ' ثان' + C(0x64D) + ' قبل الخميس';
  check('strips tanween', noTashkeel(marked) === 'يلزم تحويل ثان قبل الخميس', noTashkeel(marked));
  const all = 'م' + C(0x64F) + 'توق' + C(0x651) + C(0x64E) + 'ع';
  check('strips shadda, fatha, damma', noTashkeel(all) === 'متوقع', JSON.stringify(noTashkeel(all)));
  check('every mark from U+064B to U+0652', noTashkeel([...Array(8)].map((_, i) => C(0x64B + i)).join('')) === '');
  check('leaves letters, digits and isolation marks', noTashkeel('الثلاثاء ' + C(0x2068) + '15 سبتمبر' + C(0x2069)) === 'الثلاثاء ' + C(0x2068) + '15 سبتمبر' + C(0x2069));
  const keep = (a, b) => check('keeps ' + b, noTashkeel(a) === b && noTashkeel(b) === b, noTashkeel(a));
  keep('سجلّ المبيعات', 'سجلّ المبيعات');
  keep('سجل المبيعات', 'سجلّ المبيعات');
  keep('لا سجلّ بعد', 'لا سجلّ بعد');
  keep('يُحضَّر بالطلب', 'يُحضَّر بالطلب');
  keep('حُفظ PDF', 'حُفظ PDF');
  keep('عُدِّل', 'عُدِّل');
  check('strips what reads one way: المتوقَّع, كلّ, يوماً, والسجلّ', noTashkeel('المتوقَّع كلّ يوماً والسجلّ') === 'المتوقع كل يوما والسجل', noTashkeel('المتوقَّع كلّ يوماً والسجلّ'));
  check('ntNode writes only what changes (kept marks would loop the observer)', /noTashkeel\(v\)!==v/.test(fnSrc('ntNode')));
  check('the transfer line: يلزم تحويل إضافي قبل, no ثان', /'يلزم تحويل إضافي قبل '\+when/.test(html) && !/تحويل\S* ثان/.test(html));
  check('null-safe', noTashkeel(null) === '' && noTashkeel(undefined) === '');
}
const nt = fnSrc('ntNode');
check('ntNode walks text nodes and the title / placeholder / aria-label', /createTreeWalker/.test(nt) && /I18N_ATTRS|title/.test(nt), nt.slice(0, 200));
check('ntNode skips what is being typed (TEXTAREA)', /TEXTAREA/.test(nt));
check('the Arabic screen observes every change', /if\(LANG!=="en"\)\{[\s\S]{0,400}new MutationObserver[\s\S]{0,600}ntNode/.test(html));
check('English is left to its dictionary (filter not in English)', /function ntNode\(root\)\{\s*if\(LANG==="en"/.test(html));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
