'use strict';
/* 1.7.480 (owner: "Could not find the function public.talabia_people_link_save(p_link)"): every people / job-role / org
   call the admin pages make reaches its server function. The writes take p_token first with no default, so the desktop
   and the browser send it (as null; the server reads the account from the request). Each call is sent the way the app
   sends it, with no sign-in: the server must answer itself (a refusal), never "function not found".
   node tools/test-admin-token.js */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), cloud = JSON.parse(fs.readFileSync(path.join(ROOT, 'cloud.json'), 'utf8'));
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('  PASS  ' + n) } else { fail++; console.log('  FAIL  ' + n + '  <- ' + (d || '')) } };
const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const block = src.slice(src.indexOf('const ADMIN_OPS'), src.indexOf("ipcMain.handle('activity:log'"));
const ADMIN_OPS = new Function('return ' + block.slice(block.indexOf('{'), block.lastIndexOf('}') + 1))();
const inject = (fn, args) => { if (/^talabia_(people|roles|org)_/.test(fn) && !('p_token' in args)) args.p_token = null; return args };
check('the desktop and the browser both send p_token to the people, job-role and org functions', /talabia_\(people\|roles\|org\)_/.test(src) && /talabia_\(people\|roles\|org\)_/.test(fs.readFileSync(path.join(ROOT, 'src', 'web', 'desktop-web.js'), 'utf8')));
const sample = { id: '00000000-0000-0000-0000-000000000000', link: '00000000-0000-0000-0000-000000000000', person: {}, role: {}, rule: {} };
(async () => {
  const base = String(cloud.url).replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const ops = Object.keys(ADMIN_OPS).filter((k) => /^talabia_(people|roles|org)_/.test(ADMIN_OPS[k][0]));
  const missing = [];
  for (const op of ops) {
    const [fn, map] = ADMIN_OPS[op], args = inject(fn, map(op === 'linkSave' ? { link: {} } : sample));
    const r = await fetch(base + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: cloud.anonKey, Authorization: 'Bearer ' + cloud.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    const tx = await r.text(); if (/PGRST202|Could not find the function/.test(tx)) missing.push(op + ' → ' + fn);
  }
  check('every one of the ' + ops.length + ' calls reaches its function (none answers "function not found")', ops.length > 10 && !missing.length, missing.join('; '));
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
