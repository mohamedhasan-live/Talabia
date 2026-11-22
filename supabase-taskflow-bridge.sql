-- Task module: feeds the task tables from Talabia, so branches, brands and staff have one home (Talabia).
-- Paste into Supabase > SQL Editor of the Talabia project and Run, after supabase-taskflow.sql.
-- It only reads Talabia's tables. A failure inside the link never blocks a Talabia save.

begin;

create or replace function private.tf_uuid(p text) returns uuid
language sql immutable set search_path = '' as $$
  select extensions.uuid_generate_v5('6ba7b810-9dad-11d1-80b4-00c04fd430c8'::uuid, 'talabia:' || p)
$$;

create or replace function private.talabia_tasks_sync() returns void
language plpgsql security definer set search_path = public, app, private, pg_temp as $$
declare
  v_company uuid := private.tf_uuid('company');
  v_owner uuid;
  v_owner_m uuid;
  v_new boolean := false;
  u record;
  v_m uuid;
  v_primary uuid;
  v_role text;
  v_rid uuid;
begin
  perform set_config('app.org_lifecycle_write', 'on', true);
  select user_id into v_owner from private.talabia_users where is_owner order by added_at limit 1;
  if v_owner is null then return; end if;

  if not exists (select 1 from public.companies where id = v_company) then
    insert into public.companies (id, name, slug, time_zone, created_by)
    values (v_company, 'Cake Village', 'talabia', 'Asia/Riyadh', v_owner);
    v_new := true;
  end if;

  -- brands and branches
  -- every brand a branch names, also a deleted branch's (it stays archived)
  insert into public.brands (id, company_id, name, code, status)
  select private.tf_uuid('brand:' || b.brand), v_company,
         case b.brand when 'caneles' then 'CANELÉS' when 'chezzz' then 'CHEZZZ' else b.brand end, b.brand,
         case when bool_and(coalesce(b.deleted, false)) then 'archived' else 'active' end
  from public.daftar_branches b group by b.brand
  on conflict (id) do update set status = excluded.status, updated_at = now();

  insert into public.branches (id, company_id, brand_id, name, code, time_zone, status)
  select private.tf_uuid('branch:' || b.id), v_company, private.tf_uuid('brand:' || b.brand), b.name, b.id, 'Asia/Riyadh',
         case when coalesce(b.deleted, false) then 'archived' else 'active' end
  from public.daftar_branches b
  on conflict (id) do update set name = excluded.name, status = excluded.status, updated_at = now();

  insert into public.brand_branch_links (company_id, brand_id, branch_id, is_primary)
  select v_company, private.tf_uuid('brand:' || b.brand), private.tf_uuid('branch:' || b.id), true
  from public.daftar_branches b
  where not exists (select 1 from public.brand_branch_links l where l.branch_id = private.tf_uuid('branch:' || b.id));

  -- people
  insert into public.profiles (id, email, full_name)
  select a.id, a.email, coalesce(nullif(t.display_name, ''), split_part(a.email, '@', 1))
  from private.talabia_users t join auth.users a on a.id = t.user_id
  on conflict (id) do update set full_name = excluded.full_name, email = excluded.email, updated_at = now();

  for u in select t.*, a.email from private.talabia_users t join auth.users a on a.id = t.user_id order by t.is_owner desc, t.added_at loop
    v_m := private.tf_uuid('member:' || u.user_id);
    v_primary := case when u.branches is not null and array_length(u.branches, 1) > 0 then private.tf_uuid('branch:' || u.branches[1]) end;
    if v_primary is not null and not exists (select 1 from public.branches where id = v_primary) then v_primary := null; end if;
    insert into public.memberships (id, company_id, user_id, status, is_company_owner, primary_branch_id)
    values (v_m, v_company, u.user_id, case when u.active is false then 'suspended' else 'active' end, coalesce(u.is_owner, false), v_primary)
    on conflict (company_id, user_id) do update set status = excluded.status, is_company_owner = excluded.is_company_owner,
      primary_branch_id = coalesce(public.memberships.primary_branch_id, excluded.primary_branch_id), updated_at = now();
    if u.is_owner then v_owner_m := v_m; end if;
  end loop;

  if v_new and v_owner_m is not null then
    perform app.seed_company_defaults(v_company, v_owner, v_owner_m);
  end if;

  -- each person's first role (changed afterwards from the task module; never overwritten here), and their branches
  for u in select t.* from private.talabia_users t where not coalesce(t.is_owner, false) loop
    v_m := private.tf_uuid('member:' || u.user_id);
    if not exists (select 1 from public.memberships where id = v_m) then continue; end if;
    if not exists (select 1 from public.membership_roles where membership_id = v_m) then
      v_role := case u.role_id when 'manager' then 'branch_manager' when 'r-4f27078166' then 'brands_manager' when 'r-63e185ebcb' then 'hr_supervisor' when 'staff' then 'cashier' else 'worker' end;
      select id into v_rid from public.roles where company_id = v_company and key = v_role and deleted_at is null limit 1;
      if v_rid is not null then insert into public.membership_roles (membership_id, role_id, assigned_by) values (v_m, v_rid, v_owner); end if;
    end if;
    insert into public.membership_placements (company_id, membership_id, scope_type, scope_id, is_primary)
    select v_company, v_m, 'branch', private.tf_uuid('branch:' || x), false
    from unnest(coalesce(u.branches, '{}'::text[])) x
    where exists (select 1 from public.branches b where b.id = private.tf_uuid('branch:' || x))
    on conflict (membership_id, scope_type, scope_id) do update set deleted_at = null, deleted_by = null, deleted_reason = null;
    update public.membership_placements p set deleted_at = now(), deleted_reason = 'removed in Talabia'
    where p.membership_id = v_m and p.scope_type = 'branch' and p.deleted_at is null and not p.is_primary
      and not exists (select 1 from unnest(coalesce(u.branches, '{}'::text[])) x where private.tf_uuid('branch:' || x) = p.scope_id);
  end loop;
end $$;
revoke all on function private.talabia_tasks_sync() from public, anon, authenticated;

create or replace function private.talabia_tasks_sync_tg() returns trigger
language plpgsql security definer set search_path = private, pg_temp as $$
begin
  begin perform private.talabia_tasks_sync(); exception when others then null; end;   -- never blocks a Talabia save
  return null;
end $$;
revoke all on function private.talabia_tasks_sync_tg() from public, anon, authenticated;

drop trigger if exists talabia_tasks_users on private.talabia_users;
create trigger talabia_tasks_users after insert or update or delete on private.talabia_users
  for each statement execute function private.talabia_tasks_sync_tg();
drop trigger if exists talabia_tasks_branches on public.daftar_branches;
create trigger talabia_tasks_branches after insert or delete or update of name, deleted, brand on public.daftar_branches
  for each statement execute function private.talabia_tasks_sync_tg();

select private.talabia_tasks_sync();

commit;

-- What it did:
select (select count(*) from public.companies) companies, (select count(*) from public.branches) branches, (select count(*) from public.memberships) members, (select count(*) from public.roles where company_id is not null) roles;
