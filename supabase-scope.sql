-- An account's reach (1.7.287, the ERP brief): the whole establishment, some brands (every branch of them, new ones too),
-- or a list of branches (as until now). The database decides it in talabia_can, which every branch read and write and
-- every catalogue check already goes through, so hiding a screen is never the only guard.
-- Paste into Supabase > SQL Editor of the Talabia project and Run. It only adds; every account keeps its branch list.

begin;

alter table private.talabia_users add column if not exists scope text not null default 'branches';
alter table private.talabia_users drop constraint if exists talabia_users_scope_chk;
alter table private.talabia_users add constraint talabia_users_scope_chk check (scope in ('org', 'brands', 'branches'));
alter table private.talabia_users add column if not exists scope_brands text[] not null default '{}';

/** The branches an account reaches, from its reach. */
create or replace function private.talabia_reach(u private.talabia_users) returns text[]
language sql stable security definer set search_path = '' as $$
  select case u.scope
    when 'org' then coalesce((select array_agg(b.id order by b.id) from public.daftar_branches b where not coalesce(b.deleted, false)), '{}'::text[])
    when 'brands' then coalesce((select array_agg(b.id order by b.id) from public.daftar_branches b where not coalesce(b.deleted, false) and b.brand = any(coalesce(u.scope_brands, '{}'::text[]))), '{}'::text[])
    else coalesce(u.branches, '{}'::text[]) end
$$;
revoke all on function private.talabia_reach(private.talabia_users) from public, anon, authenticated;

create or replace function private.talabia_can(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.talabia_users t
                 where t.user_id = (select auth.uid()) and t.active and (t.role = 'admin' or p_id = any(private.talabia_reach(t))));
$$;

create or replace function public.talabia_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case when not t.active then jsonb_build_object('member', false, 'disabled', true)
            else jsonb_build_object(
              'member', true, 'role', t.role, 'owner', t.is_owner, 'name', t.display_name,
              'branches', to_jsonb(private.talabia_reach(t)), 'role_id', t.role_id,
              'role_name', r.name, 'perms', coalesce(r.perms, '{}'::jsonb),
              'scope', t.scope, 'scope_brands', to_jsonb(coalesce(t.scope_brands, '{}'::text[]))) end
       from private.talabia_users t left join private.talabia_roles r on r.id = t.role_id
      where t.user_id = (select auth.uid())),
    jsonb_build_object('member', false));
$$;

/** Each account's reach, for the owner's users screen. */
create or replace function public.talabia_admin_scopes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.talabia_is_admin() then
    coalesce((select jsonb_agg(jsonb_build_object('user_id', t.user_id, 'scope', t.scope, 'scope_brands', to_jsonb(coalesce(t.scope_brands, '{}'::text[])))) from private.talabia_users t), '[]'::jsonb)
  else '[]'::jsonb end
$$;
revoke all on function public.talabia_admin_scopes() from public, anon;
grant execute on function public.talabia_admin_scopes() to authenticated;

/** The owner sets an account's reach (never the owner's own: the owner reaches everything). */
create or replace function public.talabia_admin_set_scope(p_user uuid, p_scope text, p_brands text[]) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.talabia_is_admin() then return jsonb_build_object('ok', false, 'error', 'للمالك فقط'); end if;
  if p_scope not in ('org', 'brands', 'branches') then return jsonb_build_object('ok', false, 'error', 'نطاق غير معروف'); end if;
  if exists (select 1 from private.talabia_users where user_id = p_user and is_owner) then return jsonb_build_object('ok', false, 'error', 'المالك يصل إلى كل شيء'); end if;
  update private.talabia_users set scope = p_scope,
    scope_brands = case when p_scope = 'brands' then coalesce((select array_agg(distinct x) from unnest(coalesce(p_brands, '{}'::text[])) x where x ~ '^[a-z0-9-]{2,40}$'), '{}'::text[]) else '{}'::text[] end
  where user_id = p_user;
  return jsonb_build_object('ok', found);
end $$;
revoke all on function public.talabia_admin_set_scope(uuid, text, text[]) from public, anon;
grant execute on function public.talabia_admin_set_scope(uuid, text, text[]) to authenticated;

commit;

select t.display_name, t.scope, t.scope_brands, array_length(private.talabia_reach(t), 1) reach from private.talabia_users t order by t.display_name;
