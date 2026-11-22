'use strict';
/*
 * HR and branch documents for Talabia (supabase-hr.sql): the expiry tracker's staff, contracts, documents and
 * obligations tables and functions, with who-is-calling answered by Talabia's accounts instead of its own.
 * The expiry tracker's folder is only read. One transaction: on any error nothing is applied.
 *   node tools/make-hr-sql.js ["D:\My Project\Expirytrack System"]
 */
const fs = require('fs'), path = require('path');
const dir = path.join(process.argv[2] || 'D:\\My Project\\Expirytrack System', 'supabase', 'migrations');
let core = fs.readFileSync(path.join(dir, '20261106000001_platform_core.sql'), 'utf8').replace(/\r\n/g, '\n');
let files = fs.readFileSync(path.join(dir, '20261106000002_platform_files.sql'), 'utf8').replace(/\r\n/g, '\n');
const strip = (s) => s.replace(/^\s*(begin|commit)\s*;\s*$/gim, '');

function swap(src, name, body) {
  const start = src.indexOf('create or replace function ' + name + '(');
  if (start < 0) { console.error('not found: ' + name); process.exit(1); }
  const open = src.indexOf('$$', start), close = src.indexOf('$$;', open + 2);
  return src.slice(0, start) + body.trim() + '\n' + src.slice(close + 3);
}
// Who is calling: Talabia's owner or admin, or a Talabia account with its role's rights and branches (by name)
core = swap(core, 'private.pf_actor', `
create or replace function private.pf_actor(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u private.talabia_users; r jsonb;
begin
  if (select auth.uid()) is null then return null; end if;
  if private.talabia_is_admin() then
    return jsonb_build_object('kind', 'owner', 'id', (select auth.uid())::text, 'all', true, 'perms', '{}'::jsonb, 'branches', '[]'::jsonb);
  end if;
  select * into u from private.talabia_users where user_id = (select auth.uid()) and coalesce(active, true);
  if not found then return null; end if;
  select perms into r from private.talabia_roles where id = u.role_id;
  return jsonb_build_object('kind', 'employee', 'id', u.user_id::text, 'all', false, 'perms', coalesce(r, '{}'::jsonb),
    'branches', coalesce((select jsonb_agg(b.name) from public.daftar_branches b where b.id = any(coalesce(u.branches, '{}'::text[]))), '[]'::jsonb));
end $$;`);
// The organisation is Talabia's: one establishment, its branches by name
core = swap(core, 'private.pf_branch_est', `
create or replace function private.pf_branch_est(s jsonb, p_branch text) returns text
language sql stable set search_path = '' as $$ select 'est-main'::text $$;`);
core = swap(core, 'private.pf_check_org', `
create or replace function private.pf_check_org(p_est text, p_brand text, p_branch text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(p_est, '') = '' then return 'المنشأة مطلوبة'; end if;
  if p_branch is not null and not exists (select 1 from public.daftar_branches b where b.name = p_branch and not coalesce(b.deleted, false)) then
    return 'فرع غير موجود';
  end if;
  return null;
end $$;`);
// its own check that the old app's sign-in functions exist does not apply here
const pre = /do \$\$\s*begin\s*if to_regprocedure\('private\.is_app_user\(\)'\)[\s\S]*?end \$\$;/;
if (!pre.test(core)) { console.error('the old prerequisite check moved'); process.exit(1); }
core = core.replace(pre, '');
const left = (core + files).replace(/--[^\n]*/g, '').match(/public\.app_state|is_app_user|session_employee|system_on\(|ex_perms\(/g);
if (left) { console.error('still pointing at the old app: ' + [...new Set(left)].join(', ')); process.exit(1); }

const head = `-- HR and branch documents for Talabia: the expiry tracker's staff, contracts, documents and obligations, on Talabia's accounts.
-- Paste into Supabase > SQL Editor of the Talabia project and Run. New objects only; one transaction: on any error nothing is applied.

begin;

-- a right in a role (Talabia roles keep rights as {"hr.view": true, ...})
create or replace function private.ex_tp(p jsonb, k text) returns boolean
language sql immutable set search_path = '' as $$ select coalesce((p ->> k)::boolean, false) $$;
`;
const storage = `
-- the documents' files: Talabia's owner and admins reach them directly with their own sign-in
drop policy if exists "talabia hr files read" on storage.objects;
create policy "talabia hr files read" on storage.objects for select to authenticated using (bucket_id = 'et-docs' and private.talabia_is_admin());
drop policy if exists "talabia hr files write" on storage.objects;
create policy "talabia hr files write" on storage.objects for insert to authenticated with check (bucket_id = 'et-docs' and private.talabia_is_admin());
`;
const out = head + '\n-- ===== platform_core =====\n' + strip(core) + '\n-- ===== platform_files =====\n' + strip(files) + storage + '\ncommit;\n';
fs.writeFileSync(path.join(__dirname, '..', 'supabase-hr.sql'), out, 'utf8');
console.log('supabase-hr.sql ' + Math.round(out.length / 1024) + ' KB');
