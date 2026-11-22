'use strict';
/*
 * 1.7.112: the screen إقفال اليوم is now called المبيعات (English "Sales").
 * The button inside it is now تسجيل (was أقفل اليوم), and a closed day reads مُسجَّل (was مُقفل).
 * The permission is تسجيل اليوم وفتحه للتعديل, and the server says تسجيل اليوم أو فتحه (supabase-day-label.sql).
 *
 *   node tools/test-sales-name.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'src', 'daftar.html'), 'utf8');
const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'i18n-en.json'), 'utf8'));

let failed = 0;
function check(name, cond, detail) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || detail === undefined ? '' : '\n     ' + detail));
  if (!cond) failed++;
}
function grab(re) { const m = html.match(re); return m ? m[1] : null; }

check('the tab is المبيعات', /data-tab="entry"[^>]*>(?:<svg[\s\S]*?<\/svg>)المبيعات<\/button>/.test(html));
check('the screen heading is المبيعات', /section-head"><h2>المبيعات<\/h2><div class="note">سجِّل المباع والمهدور/.test(html));
check('notes name the screen المبيعات', grab(/var NOTE_TABS=\{[^}]*entry:"([^"]*)"/) === 'المبيعات');
check('the assistant names the screen المبيعات', grab(/var ASST_SCREENS=\{[^}]*entry:"([^"]*)"/) === 'المبيعات');
check('screen settings group is المبيعات', grab(/var UI_GROUP_NAMES=\{[^}]*entry:"([^"]*)"/) === 'المبيعات');
check('the activity log area is المبيعات', grab(/var AL=\{[^}]*entry:"([^"]*)"/) === 'المبيعات');
check('the screen permission is المبيعات', /\["view\.entry","المبيعات","المبيعات"\]/.test(html));
check('the permission group is المبيعات', /\{title:"المبيعات",items:\[\["entry\.record"/.test(html));
check('the close-day permission is تسجيل اليوم وفتحه للتعديل', /\["entry\.close","تسجيل اليوم وفتحه للتعديل","تسجيل اليوم"\]/.test(html));
const roles = fs.readFileSync(path.join(ROOT, 'supabase-roles.sql'), 'utf8');
const patchFile = path.join(ROOT, 'supabase-day-label.sql');
const patch = fs.existsSync(patchFile) ? fs.readFileSync(patchFile, 'utf8') : '';
const fn = s => { const i = s.indexOf('create or replace function private.talabia_edit_violation('); return i < 0 ? '' : s.slice(i, s.indexOf('end $$;', i) + 7); };
check('the server says تسجيل اليوم أو فتحه, not إقفال', /'تسجيل اليوم أو فتحه'/.test(roles) && !/إقفال اليوم أو فتحه/.test(roles));
check('supabase-day-label.sql holds exactly the function in supabase-roles.sql', fn(patch) !== '' && fn(patch) === fn(roles));
const mock = fs.readFileSync(path.join(ROOT, 'tools', 'mock-supabase.js'), 'utf8');
check('the test server says the same', /'تسجيل اليوم أو فتحه'/.test(mock) && !/إقفال/.test(mock));
check('the button inside is تسجيل, and مُسجَّل ✓ once done', /id="closeDay">'\+\(rec\.closed\?"مُسجَّل ✓":"تسجيل"\)/.test(html));
check('a closed day reads مُسجَّل in the day list and the summary', /<span class="chip a">مُسجَّل<\/span>/.test(html) && /rec\.closed\?'<b style="color:var\(--accent-ink\)">مُسجَّل<\/b>/.test(html));
check('the confirm and the toast say تسجيل', /أتُسجِّل اليوم على ما أُدخل؟/.test(html) && /"سُجِّل "\+fmtLong/.test(html));
check('import marks days مُسجَّلة', (html.match(/مُسجَّلة<\/label>/g) || []).length === 2);
check('no أقفل اليوم / مُقفل / أتُقفل left on screen', !/أقفل اليوم|مُقفل|أتُقفل|"أُقفل "/.test(html));
const en2 = [["تسجيل","Record"],["مُسجَّل ✓","Recorded ✓"],["مُسجَّل","Recorded"],["علّم هذه الأيام مُسجَّلة","Mark these days recorded"],["علّم كلّ الأيام مُسجَّلة","Mark every day recorded"]];
const bad2 = en2.filter(([k, v]) => en[k] !== v).map(([k]) => k);
check('the new words have their English', bad2.length === 0, bad2.join(", "));

const left = html.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /إقفال/.test(l));
check('the word إقفال is gone from the page', left.length === 0, left.map(([n, l]) => n + ': ' + l.trim().slice(0, 140)).join('\n     '));
check('no شاشة الإقفال left', !/شاشة الإقفال/.test(html));

check('المبيعات is "Sales" in English', en['المبيعات'] === 'Sales');
// single words kept so activity-log lines written before the rename (إقفال يوم …) still read in English
const keep = new Set(['إقفال', 'الإقفال']);
const oldEn = Object.keys(en).filter(k => !keep.has(k) && /Close the day|Daily Close|close of day|closing screen/i.test(en[k]));
check('no English string calls the screen "Close the day"', oldEn.length === 0, oldEn.map(k => en[k].slice(0, 120)).join('\n     '));
const oldAr = Object.keys(en).filter(k => !keep.has(k) && /إقفال/.test(k));
check('no translation key still holds the old screen name', oldAr.length === 0, oldAr.join('\n     '));

// every Arabic sentence that now names المبيعات as the screen is on the page and has its English
// (1.7.115: no quote marks around the screen name any more, so it is told apart by the words before it)
const named = Object.keys(en).filter(k => /(?:(?<!شيئاً )في|من|شاشة) المبيعات(?![ء-ي])|الطلبية والمبيعات/.test(k));
const off = named.filter(k => !html.includes(k.replace(/^\. /, '')) || !/sales/i.test(en[k]));
check('the ' + named.length + ' translated sentences naming the screen match the page', named.length >= 12 && off.length === 0, off.join('\n     '));

console.log(failed ? '\n' + failed + ' FAILED' : '\nall passed');
process.exit(failed ? 1 : 0);
