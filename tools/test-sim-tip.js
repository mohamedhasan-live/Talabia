'use strict';
/*
 * 1.7.116 — الأسبوع الماضي / الشهر الماضي on an order card.
 *  - The month part compares the order's days with ONE run of days last month: the first coverage day goes to the
 *    same weekday of the same week last month, the others follow it day by day. Before, each day was mapped on its
 *    own (the nth weekday), so an order Mon 19 – Fri 23 Oct read 21, 15, 16, 24, 25 Sep: two weeks mixed, out of order.
 *  - The tooltip: a heading line, then one line per day sorted by date (weekday, day, month name: figure unit),
 *    لا توجد بيانات for a gap, "-" for a zero; every date and figure bidi-isolated, no "21 / 9".
 * Display only: nothing here feeds the forecast or the order.
 *
 *   node tools/test-sim-tip.js
 */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'daftar.html'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 600) : '')); }
}
const fnSrc = (name) => { const i = html.indexOf('function ' + name + '('); const j = html.indexOf('\nfunction ', i + 10); return i < 0 ? '' : html.slice(i, j); };
const varSrc = (name) => { const m = html.match(new RegExp('var ' + name + '=\\[[^\\]]*\\];')); return m ? m[0] : ''; };

const DOW_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const env = 'var DOW_AR=' + JSON.stringify(DOW_AR) + ';' + varSrc('GREG_MONTHS') +
  'var S={days:{},events:[]};' +
  'function parseYmd(s){var p=s.split("-");return new Date(+p[0],+p[1]-1,+p[2])}' +
  'function ymd(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}' +
  'function addDays(d,n){var x=new Date(d);x.setDate(x.getDate()+n);return x}' +
  'function today(){return new Date(2026,9,18)}' +
  'function eventsOn(){return []}' +
  'function esc(s){return String(s==null?"":s).replace(/[&<>"\']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",\'"\':"&quot;","\'":"&#39;"}[c]})}' +
  fnSrc('monthSameWeek') + fnSrc('similarSales') + fnSrc('similarLine') +
  '; return {similarSales:similarSales, similarLine:similarLine};';
const F = new Function(env)();
const fmt = (v) => String(Math.round(v * 10) / 10);
const FSI = '\u2068', PDI = '\u2069';
const plain = (s) => s.replace(/[\u2066-\u2069\u200E\u200F]/g, '');

// --- the month days: one run, same weekdays, in order ---
const cov = [19, 20, 21, 22, 23].map(d => new Date(2026, 9, d));   // Mon 19 – Fri 23 Oct 2026
const r = F.similarSales(cov, null, () => 5);
check('month days are one run Mon 21 – Fri 25 Sep', JSON.stringify(r.month.days) === JSON.stringify(['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25']), JSON.stringify(r.month.days));
check('week days are the same days a week earlier', JSON.stringify(r.week.days) === JSON.stringify(['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16']), JSON.stringify(r.week.days));
const wds = r.month.days.map(k => { const p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).getDay(); });
check('each month day has its coverage day\'s weekday', JSON.stringify(wds) === JSON.stringify(cov.map(d => d.getDay())), JSON.stringify(wds));
// a 5th weekday last month does not have → its last one (unchanged rule for the first day)
const r5 = F.similarSales([new Date(2026, 9, 29), new Date(2026, 9, 30)], null, () => 1);   // Thu 29, Fri 30 Oct (5th)
check('a 5th weekday falls back to last month\'s last one, the rest follow', JSON.stringify(r5.month.days) === JSON.stringify(['2026-09-24', '2026-09-25']), JSON.stringify(r5.month.days));

// --- the tooltip ---
const x = {
  week: { total: 7, missing: ['2026-10-12'], events: [], days: ['2026-10-13', '2026-10-11', '2026-10-12'], vals: { '2026-10-11': 7, '2026-10-12': null, '2026-10-13': 0 } },
  month: { total: 125, missing: ['2026-09-21'], events: ['اليوم الوطني السعودي'], days: ['2026-09-21', '2026-09-15'], vals: { '2026-09-21': null, '2026-09-15': 120 } },
};
const out = F.similarLine(x, fmt, 'حبة');
// 1.7.218: the days sit in a card of the app's own beside the figure (simPop): a heading, one row per day by date
// (weekday day month, a bar, the figure), لا بيانات for a gap, "-" for a zero; dates bidi-isolated
const pops = [...out.matchAll(/<span class="simPop"[^>]*>([\s\S]*?)<\/span><\/span>(?=<\/span>|$|<)/g)].map(m => m[0]);
const rowsOf = (p) => [...p.matchAll(/<span class="simPopD">([\s\S]*?)<\/span>[\s\S]*?<span class="simPopV">([\s\S]*?)<\/span>(?:<\/span>)?<\/span>/g)].map(m => plain(m[1]) + ': ' + plain(m[2].replace(/<[^>]+>/g, '')));
const heads = [...out.matchAll(/<b class="simPopH">([^<]*)<\/b>/g)].map(m => m[1]);
check('two cards, one per part', heads.length === 2, JSON.stringify(heads));
check('week heading line', heads[0] === 'الأسبوع الماضي', heads[0]);
check('month heading line', heads[1] === 'الشهر الماضي', heads[1]);
const wkStart = out.indexOf(heads[0]), moStart = out.indexOf('<b class="simPopH">' + heads[1]);
const wkL = rowsOf(out.slice(wkStart, moStart)), moL = rowsOf(out.slice(moStart));
check('month line: weekday day month: figure', moL.indexOf('الثلاثاء 15 سبتمبر: 120') >= 0, JSON.stringify(moL));
check('a gap reads لا بيانات', moL.indexOf('الاثنين 21 سبتمبر: لا بيانات') >= 0, JSON.stringify(moL));
check('days sorted by date', wkL[0] === 'الأحد 11 أكتوبر: 7' && wkL[1] === 'الاثنين 12 أكتوبر: لا بيانات' && wkL[2] === 'الثلاثاء 13 أكتوبر: -' && moL[0].startsWith('الثلاثاء 15'), JSON.stringify(wkL) + ' | ' + JSON.stringify(moL));
check('a zero reads -', wkL[2] === 'الثلاثاء 13 أكتوبر: -', wkL[2]);
check('an occasion is still named', /اليوم الوطني السعودي/.test(plain(out.slice(moStart))), out.slice(moStart, moStart + 600));
check('dates are bidi-isolated', out.includes(FSI + '11 أكتوبر' + PDI), out.slice(0, 300));
check('no slashed dates in the card', !/\d\s*\/\s*\d/.test(plain(out.replace(/<[^>]+>/g, ' '))));
check('no guillemet marks', !/[\u00AB\u00BB]/.test(out));
check('similarSales keeps each day\'s figure (vals)', /vals/.test(fnSrc('similarSales')) && r.month.vals && r.month.vals['2026-09-21'] === 5, JSON.stringify(r.month.vals));
check('the card passes the product unit', /similarLine\(similarSales\([^;]*\),function\(v\)\{return numText\(qtyRound\(p,v\)\)\},(u|unitOf\(p\))\)/.test(html));
check('similarSales is display only (no use in planFor / opMaterialOrder)', !/similarSales|matSimilar/.test(fnSrc('planFor') + fnSrc('opMaterialOrder')));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
