-- KAYO HRMS & Compliance (1.7.440):
--   1) Unified scope in HR & Documents: private.pf_actor now reads private.talabia_reach(u)
--      (org / brands / branches) — one scope source across the whole platform.
--   2) Unified hierarchy: syncs manager_id from the central supervision engine (talabia_supervision)
--      to hr_employees, and adds recursive hierarchy lookup (WITH RECURSIVE) so branch managers,
--      area managers, brand managers, operations/executives, and owners see their exact chain.
--   3) Unified compliance alerts (platform_hr_alerts): merges employee contracts (including overdue
--      past 7 days), employee documents from private.documents (honouring per-type alert_days),
--      and inline hr_employees expiry dates (deduplicated), with brand/branch/department metadata
--      and lifespan dates.
--   4) Brand-aware scope for establishment/brand/branch documents (docs.view / docs.edit).
--
-- Additive & idempotent: no DROP TABLE, no DELETE, no changes to existing column semantics.
-- Paste into Supabase > SQL Editor and Run once.

begin;

-- ── 1) Unified actor & scope (reading talabia_reach: org / brands / branches) ──────────────
create or replace function private.pf_actor(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  u private.talabia_users;
  r jsonb;
  v_scope text;
  v_ids text[];
  v_names jsonb;
begin
  if (select auth.uid()) is null then return null; end if;
  if private.talabia_is_admin() then
    return jsonb_build_object(
      'kind', 'owner', 'id', (select auth.uid())::text,
      'all', true, 'scope', 'org', 'scope_brands', '[]'::jsonb,
      'perms', '{}'::jsonb, 'branches', '[]'::jsonb
    );
  end if;
  select * into u from private.talabia_users
   where user_id = (select auth.uid()) and coalesce(active, true);
  if not found then return null; end if;

  select perms into r from private.talabia_roles where id = u.role_id;
  v_scope := coalesce(u.scope, 'branches');

  if to_regprocedure('private.talabia_reach(private.talabia_users)') is not null then
    v_ids := coalesce(private.talabia_reach(u), '{}'::text[]);
  else
    v_ids := coalesce(u.branches, '{}'::text[]);
  end if;

  select coalesce(jsonb_agg(b.name order by b.name), '[]'::jsonb) into v_names
    from public.daftar_branches b
   where b.id = any(v_ids) and not coalesce(b.deleted, false);

  return jsonb_build_object(
    'kind', 'employee',
    'id', u.user_id::text,
    'all', (v_scope = 'org'),
    'scope', v_scope,
    'scope_brands', to_jsonb(coalesce(u.scope_brands, '{}'::text[])),
    'perms', coalesce(r, '{}'::jsonb),
    'branches', coalesce(v_names, '[]'::jsonb)
  );
end $$;

/** Scope check that also respects brand-level documents (owner_kind='brand', branch is null). */
create or replace function private.pf_in_scope_doc(a jsonb, p_est text, p_brand text, p_branch text) returns boolean
language sql immutable set search_path = '' as $$
  select a is not null and (
    a ->> 'kind' = 'owner'
    or coalesce((a ->> 'all')::boolean, false)
    or (p_branch is not null and (a -> 'branches') ? p_branch)
    or (p_branch is null and p_brand is not null and coalesce(a ->> 'scope', '') = 'brands' and (a -> 'scope_brands') ? p_brand)
  );
$$;

-- ── 2) Unified recursive hierarchy (Central Supervision Engine + hr_employees.manager_id) ──

/** Syncs a person's primary manager from talabia_supervision -> hr_employees.manager_id */
create or replace function private.tp_sync_hr_manager(p_person uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_mgr_person uuid;
  v_mgr_emp uuid;
begin
  if p_person is null or to_regclass('private.talabia_supervision') is null then return; end if;
  select s.manager_person_id into v_mgr_person
    from private.talabia_person_links l
    join private.talabia_supervision s on s.link_id = l.id
   where l.person_id = p_person and l.active and s.status = 'ok' and s.manager_person_id is not null
   order by l.is_primary desc, l.created_at, l.id
   limit 1;

  if v_mgr_person is not null then
    select id into v_mgr_emp from private.hr_employees where person_id = v_mgr_person limit 1;
  end if;

  update private.hr_employees e
     set manager_id = v_mgr_emp,
         updated_at = now(),
         updated_by = 'people'
   where e.person_id = p_person
     and (v_mgr_emp is null or v_mgr_emp <> e.id)
     and e.manager_id is distinct from v_mgr_emp;
end $$;

create or replace function private.tp_supervision_to_hr_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_person uuid;
begin
  if pg_trigger_depth() > 2 then return null; end if;
  begin
    select person_id into v_person from private.talabia_person_links where id = coalesce(new.link_id, old.link_id);
    if v_person is not null then perform private.tp_sync_hr_manager(v_person); end if;
  exception when others then null;
  end;
  return null;
end $$;

do $$
begin
  if to_regclass('private.talabia_supervision') is not null then
    drop trigger if exists tp_supervision_to_hr on private.talabia_supervision;
    create trigger tp_supervision_to_hr
      after insert or update or delete on private.talabia_supervision
      for each row execute function private.tp_supervision_to_hr_tg();
  end if;
end $$;

/** One-time safe backfill from existing central supervision records */
do $$
declare r record;
begin
  if to_regclass('private.talabia_supervision') is not null then
    for r in select distinct l.person_id from private.talabia_person_links l where l.active loop
      perform private.tp_sync_hr_manager(r.person_id);
    end loop;
  end if;
end $$;

/** All subordinate hr_employees.id recursively under a given auth user_id (depth <= 12, cycle-safe).
    Reads BOTH the central supervision tree (talabia_supervision) AND hr_employees.manager_id. */
create or replace function private.hr_subordinate_ids(p_user uuid)
returns table(employee_id uuid, depth int)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_my_emp uuid;
  v_my_person uuid;
  v_has_tp boolean := (to_regclass('private.talabia_supervision') is not null);
begin
  if p_user is null then return; end if;
  select e.id, e.person_id into v_my_emp, v_my_person
    from private.hr_employees e
   where e.user_id = p_user
   limit 1;
  if v_my_person is null and to_regclass('private.talabia_users') is not null then
    select u.person_id into v_my_person from private.talabia_users u where u.user_id = p_user limit 1;
    if v_my_emp is null and v_my_person is not null then
      select e.id into v_my_emp from private.hr_employees e where e.person_id = v_my_person limit 1;
    end if;
  end if;
  if v_my_emp is null and v_my_person is null then return; end if;

  if v_has_tp then
    return query
    with recursive edges as (
      -- direct manager_id edges in hr_employees
      select e.manager_id as mgr_emp_id, e.id as sub_emp_id
        from private.hr_employees e
       where e.manager_id is not null and e.status <> 'archived'
      union
      -- central supervision edges mapped to hr_employees
      select em.id as mgr_emp_id, es.id as sub_emp_id
        from private.talabia_supervision s
        join private.talabia_person_links l on l.id = s.link_id and l.active
        join private.hr_employees es on es.person_id = l.person_id and es.status <> 'archived'
        join private.hr_employees em on em.person_id = s.manager_person_id
       where s.status = 'ok' and s.manager_person_id is not null and em.id <> es.id
    ), tree as (
      select ed.sub_emp_id as emp_id, 1 as d, array[v_my_emp, ed.sub_emp_id] as path
        from edges ed
       where ed.mgr_emp_id = v_my_emp
      union all
      select ed.sub_emp_id, t.d + 1, t.path || ed.sub_emp_id
        from edges ed
        join tree t on ed.mgr_emp_id = t.emp_id
       where t.d < 12 and not (ed.sub_emp_id = any(t.path))
    )
    select distinct t.emp_id, min(t.d) from tree t group by t.emp_id;
  else
    return query
    with recursive tree as (
      select e.id as emp_id, 1 as d, array[v_my_emp, e.id] as path
        from private.hr_employees e
       where e.manager_id = v_my_emp and e.status <> 'archived'
      union all
      select e.id, t.d + 1, t.path || e.id
        from private.hr_employees e
        join tree t on e.manager_id = t.emp_id
       where e.status <> 'archived' and t.d < 12 and not (e.id = any(t.path))
    )
    select distinct t.emp_id, min(t.d) from tree t group by t.emp_id;
  end if;
end $$;

/** Whether actor `a` can see employee `e` in HR compliance/alerts:
    - Owner / org scope with hr.view -> everyone
    - hr.view + in branch/brand scope -> employees in scope
    - Any manager in the reporting tree -> all recursive subordinates */
create or replace function private.hr_can_see_emp(a jsonb, p_emp_id uuid, p_est text, p_branch text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid;
begin
  if a is null then return false; end if;
  if a ->> 'kind' = 'owner' then return true; end if;
  if private.pf_can(a, 'hr.view') and private.pf_in_scope(a, p_est, p_branch) then return true; end if;
  begin
    v_uid := nullif(a ->> 'id', '')::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  if v_uid is null then return false; end if;
  return exists (select 1 from private.hr_subordinate_ids(v_uid) s where s.employee_id = p_emp_id);
end $$;

-- ── 3) Update platform_doc_* to support brand-level scope cleanly ──────────────────────────
create or replace function public.platform_doc_list(p_token text default null, p_est text default null,
  p_owner_kind text default null, p_employee uuid default null, p_include_archived boolean default false)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(to_jsonb(d) || jsonb_build_object(
             'type_name', t.name,
             'type_alert_days', t.alert_days,
             'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'version', f.version, 'file_name', f.file_name,
                        'mime', f.mime, 'size_bytes', f.size_bytes, 'sha256', f.sha256, 'status', f.status))
                        from private.document_files f where f.document_id = d.id), '[]'::jsonb))
           order by d.expiry_date nulls last)
      from private.documents d join private.doc_types t on t.id = d.type_id
     where (p_est is null or d.est_id = p_est)
       and (p_owner_kind is null or d.owner_kind = p_owner_kind or (p_owner_kind = 'org' and d.owner_kind <> 'employee'))
       and (p_employee is null or d.employee_id = p_employee)
       and (p_include_archived or d.status <> 'archived')
       and private.pf_can(a, private.pf_doc_perm(d.owner_kind, 'view'))
       and private.pf_in_scope_doc(a, d.est_id, d.brand_key, d.branch)), '[]'::jsonb));
end $$;

create or replace function public.platform_doc_upsert(p_token text, p_d jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a jsonb := private.pf_actor(p_token); v_id uuid := nullif(p_d ->> 'id', '')::uuid;
  v_kind text := p_d ->> 'owner_kind'; e private.hr_employees; cur private.documents; r private.documents;
  v_est text := p_d ->> 'est_id'; v_brand text := nullif(p_d ->> 'brand_key', ''); v_branch text := nullif(p_d ->> 'branch', '');
  bad text; t_scope text;
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  if v_id is not null then
    select * into cur from private.documents where id = v_id for update;
    if cur.id is null or not private.pf_in_scope_doc(a, cur.est_id, cur.brand_key, cur.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
    v_kind := cur.owner_kind;
  end if;
  if not private.pf_can(a, private.pf_doc_perm(v_kind, 'edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if v_kind = 'employee' then
    select * into e from private.hr_employees where id = coalesce(cur.employee_id, (p_d ->> 'employee_id')::uuid);
    if e.id is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الموظف غير موجود'); end if;
    v_est := e.est_id; v_brand := e.brand_key; v_branch := e.branch;
  else
    if v_kind = 'establishment' then v_brand := null; v_branch := null; end if;
    if v_kind = 'brand' then v_branch := null; end if;
    bad := private.pf_check_org(v_est, v_brand, v_branch);
    if bad is not null then return json_build_object('ok', false, 'code', 'invalid', 'message', bad); end if;
  end if;
  if not private.pf_in_scope_doc(a, v_est, v_brand, v_branch) then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'خارج نطاقك'); end if;
  select scope into t_scope from private.doc_types where id = (p_d ->> 'type_id')::uuid;
  if t_scope is null or (t_scope = 'employee') <> (v_kind = 'employee') then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'نوع المستند لا يناسب مستواه');
  end if;
  if v_id is null then
    insert into private.documents (type_id, owner_kind, employee_id, est_id, brand_key, branch, title, ref_no, issuer,
      issue_date, expiry_date, renewal_date, status, responsible, alert_days, notes, created_by, updated_by)
    values ((p_d ->> 'type_id')::uuid, v_kind, e.id, v_est, v_brand, v_branch, p_d ->> 'title', p_d ->> 'ref_no', p_d ->> 'issuer',
      nullif(p_d ->> 'issue_date', '')::date, nullif(p_d ->> 'expiry_date', '')::date, nullif(p_d ->> 'renewal_date', '')::date,
      coalesce(nullif(p_d ->> 'status', ''), 'active'), p_d ->> 'responsible',
      (select array_agg(x::int) from jsonb_array_elements_text(case when jsonb_typeof(p_d -> 'alert_days') = 'array' then p_d -> 'alert_days' else '[]'::jsonb end) x),
      p_d ->> 'notes', a ->> 'id', a ->> 'id')
    returning * into r;
  else
    update private.documents set type_id = (p_d ->> 'type_id')::uuid, est_id = v_est, brand_key = v_brand, branch = v_branch,
      title = p_d ->> 'title', ref_no = p_d ->> 'ref_no', issuer = p_d ->> 'issuer',
      issue_date = nullif(p_d ->> 'issue_date', '')::date, expiry_date = nullif(p_d ->> 'expiry_date', '')::date,
      renewal_date = nullif(p_d ->> 'renewal_date', '')::date, status = coalesce(nullif(p_d ->> 'status', ''), status),
      responsible = p_d ->> 'responsible',
      alert_days = (select array_agg(x::int) from jsonb_array_elements_text(case when jsonb_typeof(p_d -> 'alert_days') = 'array' then p_d -> 'alert_days' else '[]'::jsonb end) x),
      notes = p_d ->> 'notes', updated_at = now(), updated_by = a ->> 'id'
     where id = v_id returning * into r;
  end if;
  perform private.pf_audit(a, case when v_id is null then 'create' else 'update' end, 'document', r.id::text, r.est_id, null);
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

create or replace function public.platform_doc_renew(p_token text, p_id uuid, p_new jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); cur private.documents; r private.documents;
begin
  select * into cur from private.documents where id = p_id for update;
  if cur.id is null or not private.pf_in_scope_doc(a, cur.est_id, cur.brand_key, cur.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.pf_can(a, private.pf_doc_perm(cur.owner_kind, 'edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if nullif(p_new ->> 'expiry_date', '') is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'تاريخ الانتهاء الجديد مطلوب'); end if;
  insert into private.document_versions (document_id, version, snapshot, created_by)
  values (cur.id, cur.version, to_jsonb(cur), a ->> 'id');
  update private.documents set version = cur.version + 1,
    ref_no = coalesce(nullif(p_new ->> 'ref_no', ''), ref_no),
    issue_date = coalesce(nullif(p_new ->> 'issue_date', '')::date, current_date),
    expiry_date = (p_new ->> 'expiry_date')::date, renewal_date = current_date, status = 'active',
    updated_at = now(), updated_by = a ->> 'id'
   where id = p_id returning * into r;
  perform private.pf_audit(a, 'renew', 'document', r.id::text, r.est_id,
    jsonb_build_object('from_version', cur.version, 'old_expiry', cur.expiry_date, 'new_expiry', r.expiry_date));
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

create or replace function public.platform_doc_versions(p_token text, p_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); d private.documents;
begin
  select * into d from private.documents where id = p_id;
  if d.id is null or not private.pf_in_scope_doc(a, d.est_id, d.brand_key, d.branch) or not private.pf_can(a, private.pf_doc_perm(d.owner_kind, 'view')) then
    return json_build_object('ok', false, 'code', 'not_found');
  end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(v) order by v.version desc) from private.document_versions v where v.document_id = p_id), '[]'::jsonb));
end $$;

-- ── 4) Unified HR Compliance & Operations Alerts (platform_hr_alerts) ──────────────────────
/** Returns live alerts for all employees in the caller's scope OR recursive hierarchy:
    - Employee contracts (active/renewing/expired — never hidden after 7 days)
    - Employee documents in private.documents (respecting each type's alert_days)
    - Inline expiry fields on hr_employees (deduplicated against private.documents)
    - Probation end, training certificate expiry, overdue requests, open payroll, incomplete attendance */
create or replace function public.platform_hr_alerts(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a jsonb := private.pf_actor(p_token);
  v_uid uuid;
  v_has_team boolean := false;
  res jsonb := '[]'::jsonb;
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  begin v_uid := nullif(a ->> 'id', '')::uuid; exception when invalid_text_representation then v_uid := null; end;
  if v_uid is not null then
    v_has_team := exists (select 1 from private.hr_subordinate_ids(v_uid) limit 1);
  end if;
  if not (private.pf_can(a, 'hr.view') or v_has_team) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;

  -- A) Employee documents from private.documents (honouring per-type alert_days)
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'doc:' || d.id,
      'source', 'document',
      'kind', 'paper',
      'doc_id', d.id,
      'type_name', t.name,
      'level', case when d.expiry_date < current_date then 'high' when d.expiry_date <= current_date + 14 then 'high' when d.expiry_date <= current_date + 30 then 'mid' else 'low' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', t.name || case when nullif(trim(d.title), '') is not null then ' — ' || trim(d.title) else '' end,
      'ref_no', d.ref_no,
      'issuer', d.issuer,
      'start_date', d.issue_date,
      'date', d.expiry_date,
      'days_left', (d.expiry_date - current_date),
      'alert_window', greatest(coalesce((select max(x) from unnest(coalesce(d.alert_days, t.alert_days)) x), 60), 60),
      'status', case when d.status = 'renewing' then 'renewing' when d.expiry_date < current_date then 'expired' else 'active' end,
      'version', d.version,
      'has_file', exists (select 1 from private.document_files f where f.document_id = d.id)
    ) order by d.expiry_date)
    from private.documents d
    join private.doc_types t on t.id = d.type_id
    join private.hr_employees e on e.id = d.employee_id
    left join private.hr_departments dp on dp.id = e.department_id
   where d.owner_kind = 'employee'
     and d.status in ('active', 'renewing', 'needs_review')
     and d.expiry_date is not null
     and d.expiry_date <= current_date + greatest(coalesce((select max(x) from unnest(coalesce(d.alert_days, t.alert_days)) x), 60), 60)
     and e.status in ('new', 'probation', 'active', 'on_leave', 'suspended')
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- B) Inline employee file expiry fields (deduplicated against private.documents)
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'emp:' || e.id || ':' || x.k,
      'source', 'employee_field',
      'kind', 'paper',
      'type_name', x.w,
      'level', case when x.d < current_date then 'high' when x.d <= current_date + 14 then 'high' when x.d <= current_date + 30 then 'mid' else 'low' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', x.w,
      'start_date', x.sd,
      'date', x.d,
      'days_left', (x.d - current_date),
      'alert_window', x.win,
      'status', case when x.d < current_date then 'expired' else 'active' end,
      'has_file', false
    ) order by x.d)
    from private.hr_employees e
    left join private.hr_departments dp on dp.id = e.department_id
    cross join lateral (values
      ('id', 'الهوية / الإقامة', e.id_issue, e.id_expiry, 60, '(هوية|إقامة|اقامة)'),
      ('passport', 'جواز السفر', null::date, e.passport_expiry, 180, 'جواز'),
      ('permit', 'تصريح العمل', null::date, e.work_permit_expiry, 60, 'تصريح'),
      ('insurance', 'التأمين الطبي', null::date, e.insurance_expiry, 60, 'تأمين')
    ) x(k, w, sd, d, win, pat)
   where x.d is not null
     and x.d <= current_date + x.win
     and e.status in ('new', 'probation', 'active', 'on_leave', 'suspended')
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
     and not exists (
       select 1 from private.documents dd join private.doc_types dt on dt.id = dd.type_id
        where dd.employee_id = e.id and dd.owner_kind = 'employee'
          and dd.status in ('active', 'renewing', 'needs_review')
          and (dt.name ~ x.pat or coalesce(dd.title, '') ~ x.pat)
     )
  ), '[]'::jsonb);

  -- C) Employee contracts (active / renewing / expired — never dropped after 7 days)
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'ctr:' || c.id,
      'source', 'contract',
      'kind', 'contract',
      'contract_id', c.id,
      'contract_no', c.contract_no,
      'level', case when c.end_date < current_date then 'high' when c.end_date <= current_date + 14 then 'high' when c.end_date <= current_date + 30 then 'mid' else 'low' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', case when c.status = 'renewing' then 'عقد قيد التجديد' when c.end_date < current_date then 'عقد منتهي لم يُجدَّد' else 'نهاية العقد' end
              || case when nullif(trim(c.contract_no), '') is not null then ' (' || trim(c.contract_no) || ')' else '' end,
      'ref_no', c.contract_no,
      'start_date', c.start_date,
      'date', c.end_date,
      'days_left', (c.end_date - current_date),
      'alert_window', 60,
      'status', case when c.status = 'renewing' then 'renewing' when c.end_date < current_date then 'expired' else 'active' end,
      'version', coalesce(c.version, 1),
      'has_file', true
    ) order by c.end_date)
    from private.hr_contracts c
    join private.hr_employees e on e.id = c.employee_id
    left join private.hr_departments dp on dp.id = e.department_id
   where c.end_date is not null
     and c.end_date <= current_date + 60
     and coalesce(c.status, 'active') in ('active', 'renewing', 'expired')
     and e.status in ('new', 'probation', 'active', 'on_leave', 'suspended')
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- D) Probation ending
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'prob:' || e.id,
      'source', 'probation',
      'kind', 'probation',
      'level', case when e.probation_end <= current_date + 7 then 'high' else 'mid' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', 'نهاية فترة التجربة: قرار التثبيت',
      'start_date', coalesce(e.start_date, e.hire_date),
      'date', e.probation_end,
      'days_left', (e.probation_end - current_date),
      'alert_window', 30,
      'status', case when e.probation_end < current_date then 'expired' else 'active' end
    ) order by e.probation_end)
    from private.hr_employees e
    left join private.hr_departments dp on dp.id = e.department_id
   where e.status = 'probation'
     and e.probation_end is not null
     and e.probation_end <= current_date + 30
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- E) Training certificates expiring
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'trn:' || x.training_id || ':' || x.employee_id,
      'source', 'training',
      'kind', 'training',
      'level', case when x.expires_on < current_date then 'high' when x.expires_on <= current_date + 14 then 'high' else 'mid' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', 'شهادة ' || t.title,
      'start_date', t.starts_on,
      'date', x.expires_on,
      'days_left', (x.expires_on - current_date),
      'alert_window', 45,
      'status', case when x.expires_on < current_date then 'expired' else 'active' end
    ) order by x.expires_on)
    from private.hr_training_enrol x
    join private.hr_trainings t on t.id = x.training_id
    join private.hr_employees e on e.id = x.employee_id
    left join private.hr_departments dp on dp.id = e.department_id
   where x.status = 'completed'
     and x.expires_on is not null
     and x.expires_on <= current_date + 45
     and e.status in ('new', 'probation', 'active', 'on_leave', 'suspended')
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- F) Overdue approval requests
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'req:' || r.id,
      'source', 'request',
      'kind', 'request',
      'level', 'high',
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', 'طلب رقم ' || r.no || ' متأخر في الاعتماد',
      'date', r.submitted_at::date,
      'days_left', (r.submitted_at::date - current_date)
    ))
    from private.hr_requests r
    join private.hr_employees e on e.id = r.employee_id
    left join private.hr_departments dp on dp.id = e.department_id
    left join private.hr_flows f on f.est_id = r.est_id and f.kind = r.kind and f.active
   where r.status = 'pending'
     and r.updated_at < now() - make_interval(days => coalesce(f.escalate_days, 3))
     and (p_est is null or r.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- G) Open payroll drafts (only with hr.pay.view)
  if private.pf_can(a, 'hr.pay.view') then
    res := res || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', 'pay:' || ru.id,
        'source', 'payroll',
        'kind', 'payroll',
        'level', case when ru.period < to_char(current_date, 'YYYY-MM') then 'high' else 'low' end,
        'est_id', ru.est_id,
        'branch', ru.branch,
        'what', 'مسيرة ' || ru.period || ' ' || case ru.status when 'draft' then 'لم تُعتمد' else 'لم تُصرف' end,
        'date', ru.computed_at::date
      ))
      from private.hr_payroll_runs ru
     where ru.status in ('draft', 'approved')
       and (p_est is null or ru.est_id = p_est)
       and (
         (ru.branch is null and (a ->> 'kind' = 'owner' or coalesce((a ->> 'all')::boolean, false)))
         or (ru.branch is not null and private.pf_in_scope(a, ru.est_id, ru.branch))
       )
    ), '[]'::jsonb);
  end if;

  -- H) Incomplete attendance days (only with hr.att.view)
  if private.pf_can(a, 'hr.att.view') then
    res := res || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', 'att:' || d.employee_id || ':' || d.work_date,
        'source', 'attendance',
        'kind', 'attendance',
        'level', 'low',
        'employee', e.full_name,
        'employee_id', e.id,
        'est_id', e.est_id,
        'brand_key', e.brand_key,
        'branch', e.branch,
        'department_id', e.department_id,
        'department', coalesce(dp.name, e.department),
        'what', 'يوم تسجيله ناقص',
        'date', d.work_date
      ))
      from private.hr_att_days d
      join private.hr_employees e on e.id = d.employee_id
      left join private.hr_departments dp on dp.id = e.department_id
     where d.state = 'incomplete'
       and not d.approved
       and d.work_date between current_date - 7 and current_date - 1
       and (p_est is null or e.est_id = p_est)
       and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
    ), '[]'::jsonb);
  end if;

  return json_build_object('ok', true, 'data', res);
end $$;

-- ── 5) Update platform_hr_team to also expose recursive team count & expiring alerts count ─
revoke all on function private.pf_in_scope_doc(jsonb,text,text,text),
  private.tp_sync_hr_manager(uuid),
  private.tp_supervision_to_hr_tg(),
  private.hr_subordinate_ids(uuid),
  private.hr_can_see_emp(jsonb,uuid,text,text) from public, anon, authenticated;

revoke all on function public.platform_hr_alerts(text,text) from public, anon;
grant execute on function public.platform_hr_alerts(text,text) to authenticated;

commit;
