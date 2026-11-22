'use strict';
/*
 * Joins the task manager's database migrations, in order, into one file for Talabia's cloud (supabase-taskflow.sql).
 * One transaction: if any statement fails, nothing is applied. The task manager's own folder is only read.
 *   node tools/make-taskflow-sql.js ["D:\My Project\Taskflow"]
 */
const fs = require('fs'), path = require('path');
const dir = path.join(process.argv[2] || 'D:\\My Project\\Taskflow', 'supabase', 'migrations');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
let out = '-- Task module for Talabia: the task manager\'s schema, beside Talabia\'s tables. It creates new objects only.\n' +
  '-- Paste into Supabase > SQL Editor of the Talabia project and Run. One transaction: on any error nothing is applied.\n\n' +
  'create extension if not exists pg_cron;\n\nbegin;\n';
for (const f of files) {
  const sql = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n').replace(/^\s*(begin|commit)\s*;\s*$/gim, '');
  if (/eyJ[A-Za-z0-9_-]{20,}|sb_secret_/.test(sql)) { console.error('a key is inside ' + f); process.exit(1); }
  out += '\n-- ===== ' + f + ' =====\n' + sql + '\n';
}
out += '\ncommit;\n';
fs.writeFileSync(path.join(__dirname, '..', 'supabase-taskflow.sql'), out, 'utf8');
console.log(files.length + ' migrations, ' + Math.round(out.length / 1024) + ' KB -> supabase-taskflow.sql');
