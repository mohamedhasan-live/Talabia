-- One staff list (1.7.282): every Talabia account is a person in the HR staff file, and the two stay as one.
--   * an account added or changed in Talabia (name, branches, stopped or active) shows in HR at once;
--   * a name or phone changed in HR is the account's name in Talabia and in the tasks module.
-- Matching is by the account (user id), else by email. Staff with no account (workers without a sign-in) stay in HR only.
-- Paste into Supabase > SQL Editor of the Talabia project and Run. It changes no Talabia account other than its name,
-- and a failure inside the link never blocks a Talabia save.

begin;

alter table private.hr_employees add column if not exists user_id uuid;
create unique index if not exists hr_employees_user_uq on private.hr_employees (user_id) where user_id is not null;

create or replace function private.talabia_staff_sync() returns void
language plpgsql security definer set search_path = private, public, pg_temp as $$
declare u record; v_id uuid; v_brand text; v_branch text; v_name text;
begin
  for u in select t.*, a.email from private.talabia_users t join auth.users a on a.id = t.user_id loop
    select case b.brand when 'chezzz' then 'تشيززز' when 'caneles' then 'كانوليه' else b.brand end, b.name
      into v_brand, v_branch
      from public.daftar_branches b where b.id = (coalesce(u.branches, '{}'::text[]))[1] and not coalesce(b.deleted, false);
    v_name := coalesce(nullif(trim(u.display_name), ''), split_part(u.email, '@', 1));
    select id into v_id from private.hr_employees where user_id = u.user_id;
    if v_id is null then
      select id into v_id from private.hr_employees where user_id is null and lower(email) = lower(u.email) order by created_at limit 1;
    end if;
    if v_id is null then
      insert into private.hr_employees (est_id, brand_key, branch, full_name, email, status, user_id, created_by, updated_by)
      values ('est-main', v_brand, v_branch, v_name, u.email,
              case when u.active is false then 'suspended' else 'active' end, u.user_id, 'talabia', 'talabia');
    else
      update private.hr_employees e set
        user_id = u.user_id,
        email = u.email,
        full_name = case when nullif(trim(u.display_name), '') is not null then u.display_name else e.full_name end,
        brand_key = coalesce(e.brand_key, v_brand),
        branch = coalesce(e.branch, v_branch),
        status = case when e.status in ('active', 'suspended') then (case when u.active is false then 'suspended' else 'active' end) else e.status end,
        updated_at = now(), updated_by = 'talabia'
      where e.id = v_id and (e.user_id is distinct from u.user_id or e.email is distinct from u.email
        or (nullif(trim(u.display_name), '') is not null and e.full_name is distinct from u.display_name)
        or (e.status in ('active', 'suspended') and e.status is distinct from (case when u.active is false then 'suspended' else 'active' end))
        or (e.branch is null and v_branch is not null));
    end if;
  end loop;
end $$;
revoke all on function private.talabia_staff_sync() from public, anon, authenticated;

create or replace function private.talabia_staff_sync_tg() returns trigger
language plpgsql security definer set search_path = private, pg_temp as $$
begin
  begin perform private.talabia_staff_sync(); exception when others then null; end;   -- never blocks a Talabia save
  return null;
end $$;
revoke all on function private.talabia_staff_sync_tg() from public, anon, authenticated;

drop trigger if exists talabia_staff_users on private.talabia_users;
create trigger talabia_staff_users after insert or update on private.talabia_users
  for each statement execute function private.talabia_staff_sync_tg();

-- a name or phone edited in HR: the account's name in Talabia (and, through the tasks link, in the tasks module)
create or replace function private.hr_to_talabia_tg() returns trigger
language plpgsql security definer set search_path = private, public, pg_temp as $$
begin
  if pg_trigger_depth() > 1 or new.user_id is null then return new; end if;   -- only an edit made in HR itself
  begin
    update private.talabia_users set display_name = new.full_name
      where user_id = new.user_id and display_name is distinct from new.full_name;
    update public.profiles set full_name = new.full_name, phone = coalesce(new.phone, phone), updated_at = now()
      where id = new.user_id and (full_name is distinct from new.full_name or (new.phone is not null and phone is distinct from new.phone));
  exception when others then null; end;
  return new;
end $$;
revoke all on function private.hr_to_talabia_tg() from public, anon, authenticated;

drop trigger if exists hr_to_talabia on private.hr_employees;
create trigger hr_to_talabia after update of full_name, phone on private.hr_employees
  for each row execute function private.hr_to_talabia_tg();

select private.talabia_staff_sync();

commit;

-- What it did:
select full_name, email, branch, status from private.hr_employees where user_id is not null order by full_name;
