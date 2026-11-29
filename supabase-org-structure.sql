-- KAYO 1.7.470 — الهيكل التنظيمي: أقسام وظيفية ومجموعات وظيفية (owner's yes: 2026-11-28 "نفذ طبعا")
-- Additions only: no table dropped, no column removed. Existing rows keep their values; new columns take defaults.
-- The request engine is untouched: a department's head fills the employee's manager_id when it is empty or was
-- filled automatically before; a manager set by hand is never overwritten (manual first).

-- 1) القسم الوظيفي = private.hr_departments, extended
alter table private.hr_departments add column if not exists scope text not null default 'central';
alter table private.hr_departments drop constraint if exists hr_departments_scope_chk;
alter table private.hr_departments add constraint hr_departments_scope_chk check (scope in ('central','all_branches','branches'));
alter table private.hr_departments add column if not exists branches text[] not null default '{}';   -- names, as HR keeps them
alter table private.hr_departments add column if not exists source text not null default 'manual';
alter table private.hr_departments drop constraint if exists hr_departments_source_chk;
alter table private.hr_departments add constraint hr_departments_source_chk check (source in ('manual','auto'));
alter table private.hr_departments add column if not exists sort int not null default 100;

-- the employee: where his manager and his department came from (existing values count as set by hand)
alter table private.hr_employees add column if not exists manager_source text not null default 'manual';
alter table private.hr_employees add column if not exists department_source text not null default 'manual';

-- 2) رئيس القسم: one per department and branch ('' = the department's central head)
create table if not exists private.org_department_heads (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references private.hr_departments(id) on delete cascade,
  branch         text not null default '',
  person_id      uuid not null references private.talabia_people(id) on delete cascade,
  source         text not null default 'manual' check (source in ('manual','auto')),
  updated_at     timestamptz not null default now(),
  updated_by     text,
  unique (department_id, branch)
);

-- 3) المجموعة الوظيفية
create table if not exists private.org_groups (
  id          uuid primary key default gen_random_uuid(),
  est_id      text not null default 'est-main',
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  rule        jsonb not null default '{}'::jsonb,
  active      boolean not null default true,
  sort        int not null default 100,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);
create table if not exists private.org_group_members (
  group_id    uuid not null references private.org_groups(id) on delete cascade,
  person_id   uuid not null references private.talabia_people(id) on delete cascade,
  source      text not null default 'manual' check (source in ('manual','rule')),
  excluded    boolean not null default false,
  added_at    timestamptz not null default now(),
  added_by    text,
  primary key (group_id, person_id)
);
alter table private.org_department_heads enable row level security;
alter table private.org_groups enable row level security;
alter table private.org_group_members enable row level security;

-- a change to manager_id / department_id made by anything but the automatic pass is a change by hand
create or replace function private.org_mark_manual() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('org.auto', true), '') <> '1' then
    if new.manager_id is distinct from old.manager_id then new.manager_source := 'manual'; end if;
    if new.department_id is distinct from old.department_id then new.department_source := 'manual'; end if;
  end if;
  return new;
end $$;
drop trigger if exists hr_employees_org_manual on private.hr_employees;
create trigger hr_employees_org_manual before update of manager_id, department_id on private.hr_employees
  for each row execute function private.org_mark_manual();

-- the head of a department for a branch: the branch's head, else the central head, else up the parents
create or replace function private.org_head_employee(p_dept uuid, p_branch text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare d uuid := p_dept; v uuid; n int := 0;
begin
  while d is not null and n < 12 loop
    select e.id into v from private.org_department_heads h join private.hr_employees e on e.person_id = h.person_id
      where h.department_id = d and h.branch = coalesce(p_branch, '') and e.archived_at is null limit 1;
    if v is not null then return v; end if;
    select e.id into v from private.org_department_heads h join private.hr_employees e on e.person_id = h.person_id
      where h.department_id = d and h.branch = '' and e.archived_at is null limit 1;
    if v is not null then return v; end if;
    select parent_id into d from private.hr_departments where id = d; n := n + 1;
  end loop;
  return null;
end $$;

-- managers from the heads: only where the manager is empty or was set automatically
create or replace function private.org_apply_managers(p_est text) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare n int := 0; r record; h uuid;
begin
  perform set_config('org.auto', '1', true);
  for r in select id, department_id, branch, manager_id, manager_source from private.hr_employees
           where (p_est is null or est_id = p_est) and archived_at is null and department_id is not null
             and (manager_id is null or manager_source = 'auto') loop
    h := private.org_head_employee(r.department_id, r.branch);
    if h = r.id then h := private.org_head_employee((select parent_id from private.hr_departments where id = r.department_id), r.branch); end if;
    if h is distinct from r.manager_id then
      update private.hr_employees set manager_id = h, manager_source = 'auto', updated_at = now() where id = r.id; n := n + 1;
    end if;
  end loop;
  perform set_config('org.auto', '', true);
  return n;
end $$;

-- a group's members from its rule (keys AND-ed, values in a key OR-ed); by-hand rows and the excluded stay as they are
create or replace function private.org_apply_group(p_group uuid) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare g private.org_groups; n int := 0;
  r_dep text[]; r_pos text[]; r_tit text[]; r_br text[]; r_brand text[]; r_job text[];
begin
  select * into g from private.org_groups where id = p_group; if not found then return 0; end if;
  select coalesce(array(select jsonb_array_elements_text(g.rule -> 'departments')), '{}'), coalesce(array(select jsonb_array_elements_text(g.rule -> 'positions')), '{}'),
         coalesce(array(select jsonb_array_elements_text(g.rule -> 'titles')), '{}'), coalesce(array(select jsonb_array_elements_text(g.rule -> 'branches')), '{}'),
         coalesce(array(select jsonb_array_elements_text(g.rule -> 'brands')), '{}'), coalesce(array(select jsonb_array_elements_text(g.rule -> 'job_roles')), '{}')
    into r_dep, r_pos, r_tit, r_br, r_brand, r_job;
  create temp table if not exists org_tmp_match (person_id uuid primary key) on commit drop; delete from pg_temp.org_tmp_match;
  if g.active and (cardinality(r_dep) + cardinality(r_pos) + cardinality(r_tit) + cardinality(r_br) + cardinality(r_brand) + cardinality(r_job)) > 0 then
    insert into pg_temp.org_tmp_match
    select distinct e.person_id from private.hr_employees e left join private.hr_positions p on p.id = e.position_id
     where e.person_id is not null and e.archived_at is null and e.est_id = g.est_id and e.status in ('new','probation','active','on_leave','suspended')
       and (cardinality(r_dep) = 0 or e.department_id::text = any(r_dep))
       and (cardinality(r_pos) = 0 or e.position_id::text = any(r_pos))
       and (cardinality(r_tit) = 0 or exists (select 1 from unnest(r_tit) t where coalesce(p.title, e.job_title, '') ilike '%' || t || '%'))
       and (cardinality(r_br) = 0 or e.branch = any(r_br))
       and (cardinality(r_brand) = 0 or e.brand_key = any(r_brand))
       and (cardinality(r_job) = 0 or exists (select 1 from private.talabia_person_links l where l.person_id = e.person_id and l.active and l.role_id = any(r_job)));
  end if;
  insert into private.org_group_members (group_id, person_id, source)
    select p_group, m.person_id, 'rule' from pg_temp.org_tmp_match m
     where not exists (select 1 from private.org_group_members x where x.group_id = p_group and x.person_id = m.person_id);
  get diagnostics n = row_count;
  delete from private.org_group_members x where x.group_id = p_group and x.source = 'rule' and not x.excluded
     and not exists (select 1 from pg_temp.org_tmp_match m where m.person_id = x.person_id);
  return n;
end $$;

-- departments suggested from the job titles, for employees with no department yet (only when asked)
create or replace function private.org_suggest(p_est text) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare n int := 0; r record; k text; d uuid; sc text;
begin
  perform set_config('org.auto', '1', true);
  for r in select e.id, e.est_id, coalesce(p.title, e.job_title, '') t from private.hr_employees e left join private.hr_positions p on p.id = e.position_id
           where e.est_id = p_est and e.archived_at is null and e.department_id is null loop
    k := case when r.t ~* '(شيف|طباخ|طاه|مطبخ|حلوان|خباز|chef|cook)' then 'المطبخ'
              when r.t ~* '(كاشير|باريستا|نادل|صالة|خدمة|cashier|barista|waiter)' then 'تشغيل الفرع'
              when r.t ~* '(مخزن|مستودع|سائق|توصيل|مشتريات|driver|store)' then 'المخازن والتوريد'
              when r.t ~* '(صيانة|فني|كهربا|سباك|maint)' then 'الصيانة'
              when r.t ~* '(محاسب|مالي|موارد|إدار|مدير عام|مالك|account|hr)' then 'الإدارة'
              else null end;
    if k is null then continue; end if;
    sc := case when k in ('المطبخ','تشغيل الفرع') then 'all_branches' else 'central' end;
    d := null;
    select id into d from private.hr_departments where est_id = r.est_id and name = k and parent_id is null and active limit 1;
    if d is null then
      insert into private.hr_departments (est_id, kind, name, scope, source, updated_by) values (r.est_id, 'department', k, sc, 'auto', 'auto') returning id into d;
    end if;
    update private.hr_employees set department_id = d, department_source = 'auto', updated_at = now() where id = r.id; n := n + 1;
  end loop;
  perform set_config('org.auto', '', true);
  return n;
end $$;

-- 4) the functions the page calls (same checks as platform_hr_*: actor, permission, scope, audit)
create or replace function public.platform_org_tree(p_token text default null, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not (private.pf_can(a,'hr.view') or private.pf_can(a,'hr.org') or private.pf_can(a,'org.view') or private.pf_can(a,'org.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', json_build_object(
    'departments', coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'est_id',d.est_id,'parent_id',d.parent_id,'kind',d.kind,'name',d.name,'scope',d.scope,'branches',d.branches,'source',d.source,'sort',d.sort,
        'people',(select count(*) from private.hr_employees e where e.department_id = d.id and e.archived_at is null and e.status in ('new','probation','active','on_leave','suspended')))
        order by d.sort, d.name) from private.hr_departments d where d.active and (p_est is null or d.est_id = p_est)), '[]'::jsonb),
    'heads', coalesce((select jsonb_agg(jsonb_build_object('department_id',h.department_id,'branch',h.branch,'person_id',h.person_id,'name',p.full_name,'source',h.source))
        from private.org_department_heads h join private.talabia_people p on p.id = h.person_id join private.hr_departments d on d.id = h.department_id
        where (p_est is null or d.est_id = p_est)), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'rule',g.rule,'active',g.active,'sort',g.sort,
        'members',(select coalesce(jsonb_agg(jsonb_build_object('person_id',m.person_id,'name',p.full_name,'source',m.source,'excluded',m.excluded) order by p.full_name),'[]'::jsonb)
                   from private.org_group_members m join private.talabia_people p on p.id = m.person_id where m.group_id = g.id)) order by g.sort, g.name)
        from private.org_groups g where (p_est is null or g.est_id = p_est)), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('person_id',e.person_id,'employee_id',e.id,'name',e.full_name,'branch',e.branch,'brand_key',e.brand_key,'department_id',e.department_id,
        'department_source',e.department_source,'manager_id',e.manager_id,'manager_source',e.manager_source,'title',coalesce(p.title,e.job_title)) order by e.full_name)
        from private.hr_employees e left join private.hr_positions p on p.id = e.position_id
        where e.person_id is not null and e.archived_at is null and e.status in ('new','probation','active','on_leave','suspended') and (p_est is null or e.est_id = p_est)
          and (e.branch is null or private.pf_in_scope(a, e.est_id, e.branch) or private.pf_can(a,'org.view') or private.pf_can(a,'org.edit'))), '[]'::jsonb)));
end $$;

create or replace function public.platform_org_dept_save(p_token text, p_d jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); v_id uuid := nullif(p_d ->> 'id','')::uuid; r private.hr_departments; v_parent uuid := nullif(p_d ->> 'parent_id','')::uuid;
  v_scope text := coalesce(nullif(p_d ->> 'scope',''),'central'); v_br text[] := coalesce(array(select jsonb_array_elements_text(p_d -> 'branches')), '{}');
begin
  if not (private.pf_can(a,'hr.org') or private.pf_can(a,'org.edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_d ->> 'name'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اسم القسم مطلوب'); end if;
  if v_scope not in ('central','all_branches','branches') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'نطاق غير معروف'); end if;
  if v_scope = 'branches' and cardinality(v_br) = 0 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اختر فرعاً واحداً على الأقل'); end if;
  if v_parent is not null and v_id is not null and exists (with recursive up as (select id, parent_id from private.hr_departments where id = v_parent
      union all select d.id, d.parent_id from private.hr_departments d join up on d.id = up.parent_id) select 1 from up where id = v_id) then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'لا يكون القسم تحت نفسه'); end if;
  if v_id is null then
    insert into private.hr_departments (est_id, parent_id, kind, name, name_en, scope, branches, source, sort, updated_by)
    values (coalesce(nullif(p_d ->> 'est_id',''),'est-main'), v_parent, coalesce(nullif(p_d ->> 'kind',''),'department'), trim(p_d ->> 'name'), nullif(p_d ->> 'name_en',''),
            v_scope, case when v_scope = 'branches' then v_br else '{}' end, 'manual', coalesce((p_d ->> 'sort')::int, 100), a ->> 'id') returning * into r;
  else
    update private.hr_departments set parent_id = v_parent, kind = coalesce(nullif(p_d ->> 'kind',''), kind), name = trim(p_d ->> 'name'), name_en = nullif(p_d ->> 'name_en',''),
      scope = v_scope, branches = case when v_scope = 'branches' then v_br else '{}' end, source = 'manual', sort = coalesce((p_d ->> 'sort')::int, sort),
      active = coalesce((p_d ->> 'active')::boolean, active), updated_at = now(), updated_by = a ->> 'id'
     where id = v_id returning * into r;
    if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  perform private.pf_audit(a, case when v_id is null then 'create' else 'update' end, 'org_department', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'يوجد قسم بنفس الاسم في نفس المستوى');
end $$;

create or replace function public.platform_org_head_save(p_token text, p_dept uuid, p_branch text, p_person uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); d private.hr_departments; n int;
begin
  if not (private.pf_can(a,'hr.org') or private.pf_can(a,'org.edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into d from private.hr_departments where id = p_dept; if not found then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if p_person is null then delete from private.org_department_heads where department_id = p_dept and branch = coalesce(p_branch,'');
  else insert into private.org_department_heads (department_id, branch, person_id, source, updated_by) values (p_dept, coalesce(p_branch,''), p_person, 'manual', a ->> 'id')
       on conflict (department_id, branch) do update set person_id = excluded.person_id, source = 'manual', updated_at = now(), updated_by = excluded.updated_by;
  end if;
  n := private.org_apply_managers(d.est_id);
  perform private.pf_audit(a, 'head', 'org_department', p_dept::text, d.est_id, jsonb_build_object('branch', p_branch, 'person', p_person, 'managers_updated', n));
  return json_build_object('ok', true, 'data', jsonb_build_object('managers_updated', n));
end $$;

create or replace function public.platform_org_group_save(p_token text, p_g jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); v_id uuid := nullif(p_g ->> 'id','')::uuid; g private.org_groups; n int;
begin
  if not (private.pf_can(a,'hr.org') or private.pf_can(a,'org.edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_g ->> 'name'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اسم المجموعة مطلوب'); end if;
  if v_id is null then
    insert into private.org_groups (est_id, name, rule, active, sort, updated_by) values (coalesce(nullif(p_g ->> 'est_id',''),'est-main'), trim(p_g ->> 'name'),
      coalesce(p_g -> 'rule','{}'::jsonb), coalesce((p_g ->> 'active')::boolean, true), coalesce((p_g ->> 'sort')::int, 100), a ->> 'id') returning * into g;
  else
    update private.org_groups set name = trim(p_g ->> 'name'), rule = coalesce(p_g -> 'rule', rule), active = coalesce((p_g ->> 'active')::boolean, active),
      sort = coalesce((p_g ->> 'sort')::int, sort), updated_at = now(), updated_by = a ->> 'id' where id = v_id returning * into g;
    if g.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  n := private.org_apply_group(g.id);
  perform private.pf_audit(a, case when v_id is null then 'create' else 'update' end, 'org_group', g.id::text, g.est_id, to_jsonb(g));
  return json_build_object('ok', true, 'data', jsonb_build_object('id', g.id, 'added', n));
end $$;

create or replace function public.platform_org_group_member(p_token text, p_group uuid, p_person uuid, p_in boolean)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); g private.org_groups;
begin
  if not (private.pf_can(a,'hr.org') or private.pf_can(a,'org.edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into g from private.org_groups where id = p_group; if not found then return json_build_object('ok', false, 'code', 'not_found'); end if;
  insert into private.org_group_members (group_id, person_id, source, excluded, added_by) values (p_group, p_person, 'manual', not coalesce(p_in, true), a ->> 'id')
    on conflict (group_id, person_id) do update set source = 'manual', excluded = not coalesce(p_in, true), added_at = now(), added_by = excluded.added_by;
  perform private.pf_audit(a, case when p_in then 'member_in' else 'member_out' end, 'org_group', p_group::text, g.est_id, jsonb_build_object('person', p_person));
  return json_build_object('ok', true);
end $$;

create or replace function public.platform_org_recompute(p_token text, p_est text default 'est-main', p_suggest boolean default false)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); s int := 0; m int; g int := 0; x uuid;
begin
  if not (private.pf_can(a,'hr.org') or private.pf_can(a,'org.edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_suggest then s := private.org_suggest(coalesce(p_est,'est-main')); end if;
  m := private.org_apply_managers(coalesce(p_est,'est-main'));
  for x in select id from private.org_groups where est_id = coalesce(p_est,'est-main') loop g := g + private.org_apply_group(x); end loop;
  perform private.pf_audit(a, 'recompute', 'org', coalesce(p_est,'est-main'), coalesce(p_est,'est-main'), jsonb_build_object('suggested', s, 'managers', m, 'members_added', g));
  return json_build_object('ok', true, 'data', jsonb_build_object('suggested', s, 'managers', m, 'members_added', g));
end $$;

revoke all on function public.platform_org_tree(text, text) from public, anon;
revoke all on function public.platform_org_dept_save(text, jsonb) from public, anon;
revoke all on function public.platform_org_head_save(text, uuid, text, uuid) from public, anon;
revoke all on function public.platform_org_group_save(text, jsonb) from public, anon;
revoke all on function public.platform_org_group_member(text, uuid, uuid, boolean) from public, anon;
revoke all on function public.platform_org_recompute(text, text, boolean) from public, anon;
grant execute on function public.platform_org_tree(text, text) to authenticated;
grant execute on function public.platform_org_dept_save(text, jsonb) to authenticated;
grant execute on function public.platform_org_head_save(text, uuid, text, uuid) to authenticated;
grant execute on function public.platform_org_group_save(text, jsonb) to authenticated;
grant execute on function public.platform_org_group_member(text, uuid, uuid, boolean) to authenticated;
grant execute on function public.platform_org_recompute(text, text, boolean) to authenticated;
revoke all on function private.org_head_employee(uuid, text) from public, anon, authenticated;
revoke all on function private.org_apply_managers(text) from public, anon, authenticated;
revoke all on function private.org_apply_group(uuid) from public, anon, authenticated;
revoke all on function private.org_suggest(text) from public, anon, authenticated;

-- 1.7.470 (owner, 2026-11-28: "انجزني انت وخلص كل حاجة"): the suggestion also reads the account's role name when the job
-- title is empty, and a branches manager or the owner becomes the department's central head when it has none (automatic).
-- Applied as migration org_suggest_from_account_roles; then run once for est-main: 8 employees placed, 5 managers filled.
-- (the function body is the one in that migration; it replaces private.org_suggest above)
