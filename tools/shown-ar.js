'use strict';
/*
 * 1.7.117 — what the Arabic screen shows for a source text: the page's own noTashkeel (marks kept only on the words that
 * read two ways without them). Tests that read the screen compare with shown('…the source words…') rather than the
 * source spelling, so they keep matching the page whichever words keep their marks.
 *
 *   const { shown, shownRe } = require('./shown-ar');
 */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'daftar.html'), 'utf8');
const a = html.indexOf('var TASHKEEL_RE='), b = html.indexOf('function noTashkeel(');
const e = html.indexOf('\n}', b);
const noTashkeel = new Function(html.slice(a, b) + html.slice(b, e + 2) + '; return noTashkeel;')();
const shown = (s) => noTashkeel(s);
const shownRe = (s, flags) => new RegExp(noTashkeel(s), flags);
module.exports = { shown, shownRe, noTashkeel };
