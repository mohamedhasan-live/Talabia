const fs = require('fs');
const s1 = fs.readFileSync('tools/style1.css', 'utf8').split('\n');
const s2 = fs.readFileSync('tools/style2.css', 'utf8').split('\n');

const set1 = new Set(s1.map(l => l.trim()));
const added = s2.filter(l => l.trim() && !set1.has(l.trim()));
console.log('Added lines count:', added.length);
fs.writeFileSync('tools/added_css.txt', added.slice(0, 200).join('\n'));
console.log('First 30 added lines:');
console.log(added.slice(0, 30).join('\n'));
