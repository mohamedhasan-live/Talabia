-- KAYO HRMS phase 2: core HR (organisation, the full employee file, pay data, status by procedure, contracts).
-- Additive only: no table, column or row of the existing HR is dropped or changed in meaning. Read and written only
-- through the platform_hr_* functions below (security definer: actor, permission, scope, audit).

create sequence if not exists private.hr_emp_seq start 1001;

-- 1) organisation ───────────────────────────────────────────────────────────
create table if not exists private.hr_departments (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  brand_key text,
  branch text,
  parent_id uuid references private.hr_departments(id) on delete restrict,
  kind text not null default 'department' check (kind in ('administration','department','section')),
  name text not null check (length(trim(name)) > 0),
  name_en text,
  manager_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
create unique index if not exists hr_departments_name_uq on private.hr_departments (est_id, coalesce(parent_id::text,''), lower(trim(name))) where active;
create index if not exists hr_departments_parent_ix on private.hr_departments (parent_id);

create table if not exists private.hr_positions (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  department_id uuid references private.hr_departments(id) on delete set null,
  title text not null check (length(trim(title)) > 0),
  title_en text,
  grade text,
  level text,
  skills jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
create unique index if not exists hr_positions_title_uq on private.hr_positions (est_id, lower(trim(title))) where active;

-- 2) the employee file ──────────────────────────────────────────────────────
alter table private.hr_employees
  add column if not exists full_name_en text,
  add column if not exists gender text check (gender is null or gender in ('m','f')),
  add column if not exists birth_date date,
  add column if not exists marital_status text check (marital_status is null or marital_status in ('single','married','divorced','widowed')),
  add column if not exists address text,
  add column if not exists emergency jsonb not null default '{}'::jsonb,
  add column if not exists id_issue date,
  add column if not exists id_expiry date,
  add column if not exists passport_no text,
  add column if not exists passport_expiry date,
  add column if not exists work_permit_no text,
  add column if not exists work_permit_expiry date,
  add column if not exists insurance_no text,
  add column if not exists insurance_expiry date,
  add column if not exists manager_id uuid references private.hr_employees(id) on delete set null,
  add column if not exists department_id uuid references private.hr_departments(id) on delete set null,
  add column if not exists position_id uuid references private.hr_positions(id) on delete set null,
  add column if not exists start_date date,
  add column if not exists contract_kind text,
  add column if not exists work_type text check (work_type is null or work_type in ('full','part','shift','remote','temporary')),
  add column if not exists probation_end date,
  add column if not exists grade text,
  add column if not exists level text,
  add column if not exists extra_branches text[] not null default '{}',
  add column if not exists archived_at timestamptz;

alter table private.hr_employees drop constraint if exists hr_employees_status_check;
alter table private.hr_employees add constraint hr_employees_status_check
  check (status = any (array['candidate','accepted','new','probation','active','on_leave','suspended','resigned','terminated','archived']));
create unique index if not exists hr_employees_no_uq on private.hr_employees (est_id, employee_no) where employee_no is not null;
create unique index if not exists hr_employees_idnum_uq on private.hr_employees (est_id, id_number) where id_number is not null and status <> 'archived';
create index if not exists hr_employees_branch_ix on private.hr_employees (est_id, branch, status);

alter table private.hr_departments drop constraint if exists hr_departments_manager_fk;
alter table private.hr_departments add constraint hr_departments_manager_fk foreign key (manager_id) references private.hr_employees(id) on delete set null;

-- pay data, apart from the file, its own permission (hr.pay.view / hr.pay.edit)
create table if not exists private.hr_employee_pay (
  employee_id uuid primary key references private.hr_employees(id) on delete restrict,
  currency text not null default 'SAR',
  basic numeric(14,2) not null default 0 check (basic >= 0),
  housing numeric(14,2) not null default 0 check (housing >= 0),
  transport numeric(14,2) not null default 0 check (transport >= 0),
  other jsonb not null default '[]'::jsonb,
  pay_method text check (pay_method is null or pay_method in ('bank','cash','wps')),
  bank text,
  iban text check (iban is null or iban ~ '^[A-Z]{2}[0-9A-Z]{13,32}$'),
  updated_at timestamptz not null default now(),
  updated_by text
);

-- every change of state, with who decided it and why
create table if not exists private.hr_status_log (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  from_status text,
  to_status text not null,
  reason text,
  effective_date date not null default current_date,
  by_actor text,
  at timestamptz not null default now()
);
create index if not exists hr_status_log_emp_ix on private.hr_status_log (employee_id, at desc);

-- 3) contracts ─────────────────────────────────────────────────────────────
alter table private.hr_contracts
  add column if not exists salary numeric(14,2),
  add column if not exists allowances jsonb not null default '[]'::jsonb,
  add column if not exists hours_week numeric(5,2),
  add column if not exists place text,
  add column if not exists job_title text,
  add column if not exists probation_days int check (probation_days is null or probation_days between 0 and 180),
  add column if not exists version int not null default 1,
  add column if not exists template_id uuid,
  add column if not exists ended_at date,
  add column if not exists end_reason text;

create table if not exists private.hr_contract_templates (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  name text not null check (length(trim(name)) > 0),
  body text not null default '',
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table private.hr_departments enable row level security;
alter table private.hr_positions enable row level security;
alter table private.hr_employee_pay enable row level security;
alter table private.hr_status_log enable row level security;
alter table private.hr_contract_templates enable row level security;

-- 4) functions ─────────────────────────────────────────────────────────────

/** the allowed moves between states (a state changes only by a recorded step) */
create or replace function private.hr_status_ok(p_from text, p_to text) returns boolean
language sql immutable set search_path = '' as $$
  select (p_from, p_to) in (
    ('candidate','accepted'),('candidate','archived'),('accepted','new'),('accepted','archived'),
    ('new','probation'),('new','active'),('probation','active'),('probation','terminated'),('probation','resigned'),
    ('active','on_leave'),('on_leave','active'),('active','suspended'),('suspended','active'),
    ('active','resigned'),('active','terminated'),('on_leave','resigned'),('on_leave','terminated'),('suspended','terminated'),
    ('resigned','archived'),('terminated','archived'),('archived','active'));
$$;

/** the organisation of the caller's establishments: departments (tree) and positions */
create or replace function public.platform_hr_org(p_token text default null, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not (private.pf_can(a, 'hr.view') or private.pf_can(a, 'hr.org')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', json_build_object(
    'departments', coalesce((select jsonb_agg(to_jsonb(d) order by d.kind, d.name) from private.hr_departments d
       where d.active and (p_est is null or d.est_id = p_est) and (d.branch is null or private.pf_in_scope(a, d.est_id, d.branch))), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(to_jsonb(p) order by p.title) from private.hr_positions p
       where p.active and (p_est is null or p.est_id = p_est)), '[]'::jsonb)));
end $$;

create or replace function public.platform_hr_dept_save(p_token text, p_d jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); v_id uuid := nullif(p_d ->> 'id','')::uuid; r private.hr_departments; v_parent uuid := nullif(p_d ->> 'parent_id','')::uuid;
begin
  if not private.pf_can(a, 'hr.org') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_d ->> 'name'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اسم الإدارة مطلوب'); end if;
  if coalesce(p_d ->> 'est_id','') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'المنشأة مطلوبة'); end if;
  if v_parent is not null and v_id is not null then
    -- a department is never put under itself or under its own child
    if exists (with recursive up as (select id, parent_id from private.hr_departments where id = v_parent
               union all select d.id, d.parent_id from private.hr_departments d join up on d.id = up.parent_id) select 1 from up where id = v_id) then
      return json_build_object('ok', false, 'code', 'invalid', 'message', 'لا تكون الإدارة تحت نفسها');
    end if;
  end if;
  if v_id is null then
    insert into private.hr_departments (est_id, brand_key, branch, parent_id, kind, name, name_en, manager_id, updated_by)
    values (p_d ->> 'est_id', nullif(p_d ->> 'brand_key',''), nullif(p_d ->> 'branch',''), v_parent, coalesce(nullif(p_d ->> 'kind',''),'department'),
            trim(p_d ->> 'name'), nullif(p_d ->> 'name_en',''), nullif(p_d ->> 'manager_id','')::uuid, a ->> 'id') returning * into r;
  else
    update private.hr_departments set brand_key = nullif(p_d ->> 'brand_key',''), branch = nullif(p_d ->> 'branch',''), parent_id = v_parent,
      kind = coalesce(nullif(p_d ->> 'kind',''), kind), name = trim(p_d ->> 'name'), name_en = nullif(p_d ->> 'name_en',''),
      manager_id = nullif(p_d ->> 'manager_id','')::uuid, active = coalesce((p_d ->> 'active')::boolean, active), updated_at = now(), updated_by = a ->> 'id'
     where id = v_id returning * into r;
    if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  perform private.pf_audit(a, case when v_id is null then 'create' else 'update' end, 'department', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'يوجد قسم بنفس الاسم في نفس المستوى');
end $$;

create or replace function public.platform_hr_position_save(p_token text, p_p jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); v_id uuid := nullif(p_p ->> 'id','')::uuid; r private.hr_positions;
begin
  if not private.pf_can(a, 'hr.org') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_p ->> 'title'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'المسمى مطلوب'); end if;
  if v_id is null then
    insert into private.hr_positions (est_id, department_id, title, title_en, grade, level, skills, updated_by)
    values (p_p ->> 'est_id', nullif(p_p ->> 'department_id','')::uuid, trim(p_p ->> 'title'), nullif(p_p ->> 'title_en',''), nullif(p_p ->> 'grade',''),
            nullif(p_p ->> 'level',''), coalesce(p_p -> 'skills','[]'::jsonb), a ->> 'id') returning * into r;
  else
    update private.hr_positions set department_id = nullif(p_p ->> 'department_id','')::uuid, title = trim(p_p ->> 'title'), title_en = nullif(p_p ->> 'title_en',''),
      grade = nullif(p_p ->> 'grade',''), level = nullif(p_p ->> 'level',''), skills = coalesce(p_p -> 'skills', skills),
      active = coalesce((p_p ->> 'active')::boolean, active), updated_at = now(), updated_by = a ->> 'id' where id = v_id returning * into r;
    if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  perform private.pf_audit(a, case when v_id is null then 'create' else 'update' end, 'position', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'المسمى موجود بالفعل');
end $$;

/** the whole file of one employee, as far as the caller may see it */
create or replace function public.platform_hr_file(p_token text, p_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; pay jsonb;
begin
  if not private.pf_can(a, 'hr.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = p_id;
  if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if private.pf_can(a, 'hr.pay.view') then select to_jsonb(p) into pay from private.hr_employee_pay p where p.employee_id = p_id; end if;
  return json_build_object('ok', true, 'data', json_build_object(
    'employee', private.pf_emp_json(a, e)
       || case when private.pf_can(a, 'hr.sensitive') then '{}'::jsonb
               else jsonb_build_object('passport_no', case when e.passport_no is null then null else '••••' || right(e.passport_no, 3) end,
                                       'work_permit_no', case when e.work_permit_no is null then null else '••••' || right(e.work_permit_no, 3) end) end,
    'pay', case when private.pf_can(a, 'hr.pay.view') then coalesce(pay, '{}'::jsonb) else null end,
    'contracts', coalesce((select jsonb_agg(to_jsonb(c) - case when private.pf_can(a, 'hr.pay.view') then '' else 'salary' end order by c.start_date desc) from private.hr_contracts c where c.employee_id = p_id), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(to_jsonb(s) order by s.start_date desc) from private.hr_assignments s where s.employee_id = p_id), '[]'::jsonb),
    'status_log', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc) from private.hr_status_log l where l.employee_id = p_id), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'type_id', d.type_id, 'number', d.ref_no, 'title', d.title, 'expiry', d.expiry_date, 'status', d.status) order by d.expiry_date) from private.documents d where d.employee_id = p_id), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'full_name', x.full_name, 'job_title', x.job_title)) from private.hr_employees x where x.manager_id = p_id and x.status <> 'archived'), '[]'::jsonb)));
end $$;

/** the file's details beyond the base record (personal, official, job); state is not set here */
create or replace function public.platform_hr_profile_save(p_token text, p_id uuid, p_d jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; r private.hr_employees; v_no text;
begin
  if not private.pf_can(a, 'hr.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = p_id for update;
  if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if nullif(p_d ->> 'manager_id','')::uuid = p_id then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الموظف لا يكون مدير نفسه'); end if;
  if nullif(p_d ->> 'birth_date','')::date > current_date then return json_build_object('ok', false, 'code', 'invalid', 'message', 'تاريخ الميلاد في المستقبل'); end if;
  v_no := coalesce(e.employee_no, 'E' || nextval('private.hr_emp_seq')::text);
  update private.hr_employees set
    employee_no = v_no,
    full_name_en = nullif(p_d ->> 'full_name_en',''), gender = nullif(p_d ->> 'gender',''), birth_date = nullif(p_d ->> 'birth_date','')::date,
    marital_status = nullif(p_d ->> 'marital_status',''), address = nullif(p_d ->> 'address',''), emergency = coalesce(p_d -> 'emergency', emergency),
    id_issue = nullif(p_d ->> 'id_issue','')::date, id_expiry = nullif(p_d ->> 'id_expiry','')::date,
    passport_no = case when private.pf_can(a, 'hr.sensitive') and coalesce(p_d ->> 'passport_no','') not like '••••%' then nullif(p_d ->> 'passport_no','') else passport_no end,
    passport_expiry = nullif(p_d ->> 'passport_expiry','')::date,
    work_permit_no = case when private.pf_can(a, 'hr.sensitive') and coalesce(p_d ->> 'work_permit_no','') not like '••••%' then nullif(p_d ->> 'work_permit_no','') else work_permit_no end,
    work_permit_expiry = nullif(p_d ->> 'work_permit_expiry','')::date,
    insurance_no = nullif(p_d ->> 'insurance_no',''), insurance_expiry = nullif(p_d ->> 'insurance_expiry','')::date,
    manager_id = nullif(p_d ->> 'manager_id','')::uuid, department_id = nullif(p_d ->> 'department_id','')::uuid, position_id = nullif(p_d ->> 'position_id','')::uuid,
    start_date = nullif(p_d ->> 'start_date','')::date, contract_kind = nullif(p_d ->> 'contract_kind',''), work_type = nullif(p_d ->> 'work_type',''),
    probation_end = nullif(p_d ->> 'probation_end','')::date, grade = nullif(p_d ->> 'grade',''), level = nullif(p_d ->> 'level',''),
    extra_branches = coalesce((select array_agg(x) from jsonb_array_elements_text(p_d -> 'extra_branches') x), extra_branches),
    updated_at = now(), updated_by = a ->> 'id'
   where id = p_id returning * into r;
  perform private.pf_audit(a, 'profile', 'employee', p_id::text, r.est_id, null);
  return json_build_object('ok', true, 'data', private.pf_emp_json(a, r));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'رقم موظف أو هوية مكرر');
end $$;

/** pay data: its own permission; every change audited with the old and new values */
create or replace function public.platform_hr_pay_save(p_token text, p_id uuid, p_p jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; old jsonb; r private.hr_employee_pay; v_iban text := nullif(upper(replace(p_p ->> 'iban',' ','')),'');
begin
  if not private.pf_can(a, 'hr.pay.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = p_id;
  if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if v_iban is not null and v_iban !~ '^[A-Z]{2}[0-9A-Z]{13,32}$' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'رقم الآيبان غير صحيح'); end if;
  select to_jsonb(x) into old from private.hr_employee_pay x where x.employee_id = p_id;
  insert into private.hr_employee_pay (employee_id, currency, basic, housing, transport, other, pay_method, bank, iban, updated_by)
  values (p_id, coalesce(nullif(p_p ->> 'currency',''),'SAR'), round(coalesce(nullif(p_p ->> 'basic','')::numeric,0),2), round(coalesce(nullif(p_p ->> 'housing','')::numeric,0),2),
          round(coalesce(nullif(p_p ->> 'transport','')::numeric,0),2), coalesce(p_p -> 'other','[]'::jsonb), nullif(p_p ->> 'pay_method',''), nullif(p_p ->> 'bank',''), v_iban, a ->> 'id')
  on conflict (employee_id) do update set currency = excluded.currency, basic = excluded.basic, housing = excluded.housing, transport = excluded.transport,
    other = excluded.other, pay_method = excluded.pay_method, bank = excluded.bank, iban = excluded.iban, updated_at = now(), updated_by = excluded.updated_by
  returning * into r;
  perform private.pf_audit(a, 'pay', 'employee', p_id::text, e.est_id, jsonb_build_object('from', old, 'to', to_jsonb(r)));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'قيمة غير صحيحة');
end $$;

/** a change of state: only an allowed step, with its reason and date; recorded and audited */
create or replace function public.platform_hr_status(p_token text, p_id uuid, p_to text, p_reason text default null, p_date date default current_date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees;
begin
  if not private.pf_can(a, 'hr.status') and not private.pf_can(a, 'hr.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = p_id for update;
  if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if not private.hr_status_ok(e.status, p_to) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الانتقال من هذه الحالة إلى تلك غير مسموح'); end if;
  if p_to in ('resigned','terminated','suspended') and coalesce(trim(p_reason),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'السبب مطلوب'); end if;
  update private.hr_employees set status = p_to, archived_at = case when p_to = 'archived' then now() else null end, updated_at = now(), updated_by = a ->> 'id' where id = p_id;
  insert into private.hr_status_log (employee_id, from_status, to_status, reason, effective_date, by_actor) values (p_id, e.status, p_to, nullif(trim(p_reason),''), coalesce(p_date, current_date), a ->> 'id');
  perform private.pf_audit(a, 'status', 'employee', p_id::text, e.est_id, jsonb_build_object('from', e.status, 'to', p_to, 'reason', p_reason));
  return json_build_object('ok', true);
end $$;

/** the HR dashboard's figures, from the records the caller may see */
create or replace function public.platform_hr_dashboard(p_token text default null, p_est text default null, p_today date default current_date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); out jsonb;
begin
  if not private.pf_can(a, 'hr.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  with e as (select * from private.hr_employees x where (p_est is null or x.est_id = p_est) and private.pf_in_scope(a, x.est_id, x.branch)),
       live as (select * from e where status not in ('archived','candidate','accepted','resigned','terminated'))
  select jsonb_build_object(
    'total', (select count(*) from e where status <> 'archived'),
    'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from e group by status) s), '{}'::jsonb),
    'new_30', (select count(*) from live where coalesce(start_date, hire_date) >= p_today - 30),
    'probation_ending', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'date', probation_end) order by probation_end) from live where probation_end between p_today and p_today + 30), '[]'::jsonb),
    'by_branch', coalesce((select jsonb_object_agg(coalesce(branch,'—'), n) from (select branch, count(*) n from live group by branch) s), '{}'::jsonb),
    'by_department', coalesce((select jsonb_object_agg(coalesce(d.name, l2.department, '—'), n) from (select department_id, department, count(*) n from live group by 1,2) l2 left join private.hr_departments d on d.id = l2.department_id), '{}'::jsonb),
    'by_position', coalesce((select jsonb_object_agg(coalesce(p.title, l3.job_title, '—'), n) from (select position_id, job_title, count(*) n from live group by 1,2) l3 left join private.hr_positions p on p.id = l3.position_id), '{}'::jsonb),
    'contracts_ending', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'employee', x.full_name, 'date', c.end_date) order by c.end_date) from private.hr_contracts c join live x on x.id = c.employee_id where c.status = 'active' and c.end_date between p_today and p_today + 60), '[]'::jsonb),
    'ids_ending', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'kind', k, 'date', dt) order by dt) from (
        select id, full_name, 'id' k, id_expiry dt from live where id_expiry between p_today - 365 and p_today + 60
        union all select id, full_name, 'passport', passport_expiry from live where passport_expiry between p_today - 365 and p_today + 60
        union all select id, full_name, 'work_permit', work_permit_expiry from live where work_permit_expiry between p_today - 365 and p_today + 60
        union all select id, full_name, 'insurance', insurance_expiry from live where insurance_expiry between p_today - 365 and p_today + 60) z), '[]'::jsonb),
    'payroll', case when private.pf_can(a, 'hr.pay.view') then (select jsonb_build_object('basic', coalesce(sum(p.basic),0), 'allowances', coalesce(sum(p.housing + p.transport),0), 'count', count(*)) from private.hr_employee_pay p join live on live.id = p.employee_id) else null end
  ) into out;
  return json_build_object('ok', true, 'data', out);
end $$;

revoke all on function public.platform_hr_org(text,text), public.platform_hr_dept_save(text,jsonb), public.platform_hr_position_save(text,jsonb),
  public.platform_hr_file(text,uuid), public.platform_hr_profile_save(text,uuid,jsonb), public.platform_hr_pay_save(text,uuid,jsonb),
  public.platform_hr_status(text,uuid,text,text,date), public.platform_hr_dashboard(text,text,date) from public, anon;
grant execute on function public.platform_hr_org(text,text), public.platform_hr_dept_save(text,jsonb), public.platform_hr_position_save(text,jsonb),
  public.platform_hr_file(text,uuid), public.platform_hr_profile_save(text,uuid,jsonb), public.platform_hr_pay_save(text,uuid,jsonb),
  public.platform_hr_status(text,uuid,text,text,date), public.platform_hr_dashboard(text,text,date) to authenticated;
