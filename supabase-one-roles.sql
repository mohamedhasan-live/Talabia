-- One source for roles, permissions and supervision (1.7.285): the task module's roles ARE Talabia's roles.
--   * every Talabia role is a role in the task module, with the same name;
--   * its task permissions are the role's "إدارة المهام" ticks in Talabia (tf.*), its supervision the "يشرف على" ticks (sup.*);
--   * every staff account holds, in the task module, exactly its Talabia role (the owner stays the module's administrator).
-- Changing a role or an account in Talabia changes the task module at once. Run after supabase-taskflow-bridge.sql.
-- First run only: a Talabia role with no task ticks yet gets the ticks of the task role it held until now, so nobody loses
-- what they could do; from then on Talabia's ticks are the only source.
-- Paste into Supabase > SQL Editor of the Talabia project and Run. A failure inside the link never blocks a Talabia save.

begin;

create or replace function private.talabia_roles_sync() returns void
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_company uuid := private.tf_uuid('company');
  r record; u record; v_rid uuid; v_m uuid;
begin
  if not exists (select 1 from public.companies where id = v_company) then return; end if;
  perform set_config('app.org_lifecycle_write', 'on', true);
  -- the roles
  for r in select * from private.talabia_roles loop
    v_rid := private.tf_uuid('trole:' || r.id);
    insert into public.roles (id, company_id, key, name, description, priority, is_system, is_platform_role, supervises_role_ids)
    values (v_rid, v_company, 'talabia_' || r.id, r.name, 'من أدوار طلبية', 60, false, false,
            coalesce((select array_agg(private.tf_uuid('trole:' || substr(k, 5))) from jsonb_each(coalesce(r.perms, '{}'::jsonb)) e(k, v)
                      where k like 'sup.%' and v = 'true'::jsonb and exists (select 1 from private.talabia_roles x where x.id = substr(k, 5))), '{}'::uuid[]))
    on conflict (id) do update set name = excluded.name, supervises_role_ids = excluded.supervises_role_ids, deleted_at = null, updated_at = now();
    delete from public.role_permissions p where p.role_id = v_rid
      and not exists (select 1 from jsonb_each(coalesce(r.perms, '{}'::jsonb)) e(k, v) where k = 'tf.' || p.permission_key and v = 'true'::jsonb);
    insert into public.role_permissions (role_id, permission_key)
    select v_rid, substr(k, 4) from jsonb_each(coalesce(r.perms, '{}'::jsonb)) e(k, v) where k like 'tf.%' and v = 'true'::jsonb
    on conflict (role_id, permission_key) do nothing;
  end loop;
  -- a role deleted in Talabia: archived in the module
  update public.roles set deleted_at = now() where company_id = v_company and key like 'talabia\_%' and deleted_at is null
    and not exists (select 1 from private.talabia_roles x where 'talabia_' || x.id = public.roles.key);
  -- each staff account: its Talabia role only
  for u in select * from private.talabia_users where not coalesce(is_owner, false) loop
    v_m := private.tf_uuid('member:' || u.user_id);
    if not exists (select 1 from public.memberships where id = v_m) then continue; end if;
    v_rid := case when u.role_id is not null and exists (select 1 from private.talabia_roles x where x.id = u.role_id) then private.tf_uuid('trole:' || u.role_id) end;
    delete from public.membership_roles where membership_id = v_m and (v_rid is null or role_id <> v_rid);
    if v_rid is not null then
      insert into public.membership_roles (membership_id, role_id) values (v_m, v_rid) on conflict (membership_id, role_id) do nothing;
    end if;
  end loop;
end $$;
revoke all on function private.talabia_roles_sync() from public, anon, authenticated;

create or replace function private.talabia_roles_sync_tg() returns trigger
language plpgsql security definer set search_path = private, pg_temp as $$
begin
  begin perform private.talabia_roles_sync(); exception when others then null; end;
  return null;
end $$;
revoke all on function private.talabia_roles_sync_tg() from public, anon, authenticated;

drop trigger if exists talabia_roles_link on private.talabia_roles;
create trigger talabia_roles_link after insert or update or delete on private.talabia_roles
  for each statement execute function private.talabia_roles_sync_tg();
-- after the tasks link has made the account's membership (triggers run in name order)
drop trigger if exists zz_talabia_roles_users on private.talabia_users;
create trigger zz_talabia_roles_users after insert or update on private.talabia_users
  for each statement execute function private.talabia_roles_sync_tg();

-- first run: a role with no task ticks gets those of the task role its people held until now
update private.talabia_roles t set perms = coalesce(t.perms, '{}'::jsonb) || coalesce((
    select jsonb_object_agg('tf.' || p.permission_key, true)
    from public.roles sr join public.role_permissions p on p.role_id = sr.id
    where sr.company_id = private.tf_uuid('company') and sr.key = case t.id when 'manager' then 'branch_manager' when 'r-4f27078166' then 'brands_manager'
                                                            when 'r-63e185ebcb' then 'hr_supervisor' when 'staff' then 'cashier' else 'worker' end), '{}'::jsonb)
  where not exists (select 1 from jsonb_object_keys(coalesce(t.perms, '{}'::jsonb)) k where k like 'tf.%');

select private.talabia_roles_sync();

commit;

-- What it did:
select r.name, (select count(*) from public.role_permissions p where p.role_id = r.id) task_rights,
       (select count(*) from public.membership_roles m where m.role_id = r.id) people
from public.roles r where r.key like 'talabia\_%' and r.deleted_at is null order by r.name;
