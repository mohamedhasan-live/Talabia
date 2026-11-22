import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
const R = 'C:/Users/moham/Talabia System/';
const roles = fs.readFileSync(R+'supabase-roles.sql','utf8');
const grab = name => { const i = roles.indexOf('create or replace function private.'+name+'('); const e = roles.indexOf('$$;', roles.indexOf('$$', roles.indexOf('$$', i)+2)) ; return roles.slice(i, e+3); };
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create schema private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true),'')::uuid $$;
create table private.talabia_roles(id text primary key, perms jsonb);
create table private.talabia_users(user_id uuid primary key, role_id text);
create function private.talabia_is_admin() returns boolean language sql stable as $$ select current_setting('t.admin', true)='1' $$;
create table public.daftar_branches(id text primary key, data jsonb);`);
for (const n of ['tp','tnum','tobj']) await db.exec(grab(n));
const sql = fs.readFileSync(R+'supabase-counts.sql','utf8');
await db.exec(sql); await db.exec(sql);   // twice: safe to re-run
await db.exec(`insert into private.talabia_roles values ('clerk','{"entry.record":true}'),('counter','{"order.stock":true}'),('boss','{"order.stock":true,"setup.tracking":true}'),('restore','{"data.import":true}');
insert into private.talabia_users values ('00000000-0000-0000-0000-000000000001','clerk'),('00000000-0000-0000-0000-000000000002','counter'),('00000000-0000-0000-0000-000000000003','boss'),('00000000-0000-0000-0000-000000000004','restore');
insert into public.daftar_branches values ('b1','{"cfg":{"branch":"x"},"counts":{"2026-10-16":{"at":"t","file":"f","items":{"a":15,"b":3}}},"days":{}}');`);
let pass=0, fail=0;
async function tryUpd(user, admin, expr){ await db.exec(`select set_config('t.uid','${user}',false), set_config('t.admin','${admin?1:0}',false)`);
  await db.exec('begin'); try { await db.exec(`update public.daftar_branches set data=${expr} where id='b1'`); await db.exec('rollback'); return 'ok'; } catch(e){ await db.exec('rollback'); return e.message; } }
const U = n => '00000000-0000-0000-0000-00000000000'+n;
async function check(name, got, want){ const ok = want==='ok' ? got==='ok' : got.includes(want); ok?pass++:fail++; console.log((ok?'  PASS  ':'  FAIL  ')+name+(ok?'':'  <- '+got)); }
const editA = `jsonb_set(data,'{counts,2026-10-16,items,a}','2')`;
await check('clerk cannot change a count', await tryUpd(U(1),0,editA), 'جرد المخزون');
await check('clerk cannot erase counts', await tryUpd(U(1),0,`data-'counts'`), 'جرد المخزون');
await check('counter may change a count', await tryUpd(U(2),0,editA), 'ok');
await check('restore role may change a count', await tryUpd(U(4),0,editA), 'ok');
await check('owner may', await tryUpd(U(1),1,editA), 'ok');
await check('SQL editor (no uid) may', await tryUpd('',0,editA), 'ok');
await check('at/file + number-as-text is not an edit', await tryUpd(U(1),0,`jsonb_set(jsonb_set(jsonb_set(data,'{counts,2026-10-16,at}','""'),'{counts,2026-10-16,file}','""'),'{counts,2026-10-16,items,b}','"3"')`), 'ok');
await check('3 vs 3.0 is the same', await tryUpd(U(1),0,`jsonb_set(data,'{counts,2026-10-16,items,b}','3.0')`), 'ok');
await check('a sale by clerk passes the counts guard', await tryUpd(U(1),0,`jsonb_set(data,'{days}','{"2026-10-17":{"items":{"a":{"sold":3}}}}')`), 'ok');
await check('counter cannot switch screen on', await tryUpd(U(2),0,`jsonb_set(data,'{cfg,stockCountOn}','true')`), 'شاشة جرد المخزون');
await check('boss may switch it on', await tryUpd(U(3),0,`jsonb_set(data,'{cfg,stockCountOn}','true')`), 'ok');
await check('stockCountOn:false = missing', await tryUpd(U(1),0,`jsonb_set(data,'{cfg,stockCountOn}','false')`), 'ok');
await db.exec(`select set_config('t.uid','',false)`); await db.exec(`update public.daftar_branches set data=data-'counts'`);
await check('missing counts saved as {} is not an edit', await tryUpd(U(1),0,`jsonb_set(data,'{counts}','{}')`), 'ok');
console.log(pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
