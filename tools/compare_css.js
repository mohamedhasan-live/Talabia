const fs = require('fs');
const f1 = fs.readFileSync('backups/reserve-control-2026-10-28-0610/daftar.html', 'utf8');
const f2 = fs.readFileSync('src/daftar.html', 'utf8');

// Find all style blocks
function getStyles(html) {
  const matches = [...html.matchAll(/<style(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/style>/g)];
  return matches.map(m => m[1]).join('\n');
}

const s1 = getStyles(f1);
const s2 = getStyles(f2);

fs.writeFileSync('tools/style1.css', s1);
fs.writeFileSync('tools/style2.css', s2);
console.log('Saved style1.css (' + s1.length + ') and style2.css (' + s2.length + ')');
