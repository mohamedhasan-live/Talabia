-- KAYO HRMS phase 4: leave and the request/approval engine.
-- One engine (hr_requests + hr_request_steps) for every request kind; the steps come from hr_flows (set in settings,
-- not in code); the approver of a step is found from the structure (direct manager) or from a permission
-- (branch manager, HR, finance, general manager) within the employee's scope; a delegate may act for an approver.
-- Leave balances are a ledger (opening, accrual, taken, adjustment, carry, cancel): the balance is its sum.

create table if not exists private.hr_leave_types (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  code text not null,
  name text not null check (length(trim(name)) > 0),
  name_en text,
  paid boolean not null default true,
  pay_pct numeric(5,2) not null default 100 check (pay_pct between 0 and 100),
  annual_days numeric(6,2) not null default 0 check (annual_days >= 0),
  uses_balance boolean not null default true,
  carry_max numeric(6,2) not null default 0 check (carry_max >= 0),
  max_per_request numeric(6,2),
  min_notice_days int not null default 0,
  needs_attachment boolean not null default false,
  gender text check (gender is null or gender in ('m','f')),
  source_note text,                                   -- where the rule comes from (law article, company policy)
  active boolean not null default true,
  updated_at timestamptz not null default now(), updated_by text,
  unique (est_id, code));

create table if not exists private.hr_leave_ledger (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  type_id uuid not null references private.hr_leave_types(id) on delete restrict,
  year int not null check (year between 2000 and 2100),
  kind text not null check (kind in ('opening','accrual','taken','adjust','carry','cancel','expire','settle')),
  days numeric(6,2) not null,
  request_id uuid,
  note text,
  at timestamptz not null default now(), by_actor text);
create index if not exists hr_leave_ledger_ix on private.hr_leave_ledger (employee_id, type_id, year);

create table if not exists private.hr_flows (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  kind text not null check (kind in ('leave','advance','loan','att_fix','shift_swap','data_change','transfer','exit','permission','other')),
  name text not null,
  steps jsonb not null default '[]'::jsonb,           -- [{"who":"manager"|"branch_manager"|"hr"|"finance"|"gm","over":amount?}]
  escalate_days int not null default 3,
  active boolean not null default true,
  updated_at timestamptz not null default now(), updated_by text);
create unique index if not exists hr_flows_kind_uq on private.hr_flows (est_id, kind) where active;

create table if not exists private.hr_requests (
  id uuid primary key default gen_random_uuid(),
  no bigint generated always as identity,
  est_id text not null,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  amount numeric(14,2),
  status text not null default 'pending' check (status in ('pending','approved','rejected','returned','cancelled')),
  step int not null default 0,
  steps jsonb not null default '[]'::jsonb,           -- the flow's steps as they were when submitted
  submitted_at timestamptz not null default now(), submitted_by text,
  decided_at timestamptz, updated_at timestamptz not null default now());
create index if not exists hr_requests_emp_ix on private.hr_requests (employee_id, status);
create index if not exists hr_requests_est_ix on private.hr_requests (est_id, status, kind);

create table if not exists private.hr_request_steps (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references private.hr_requests(id) on delete cascade,
  step int not null,
  who text not null,
  decision text not null check (decision in ('submitted','approved','rejected','returned','skipped','cancelled','resubmitted')),
  note text,
  by_actor text,
  for_actor text,                                     -- the approver a delegate acted for
  at timestamptz not null default now());
create index if not exists hr_request_steps_ix on private.hr_request_steps (request_id, at);

create table if not exists private.hr_delegations (
  id uuid primary key default gen_random_uuid(),
  est_id text,
  from_user text not null, to_user text not null,
  from_date date not null, to_date date not null check (to_date >= from_date),
  active boolean not null default true,
  created_at timestamptz not null default now(), created_by text);

alter table private.hr_leave_types enable row level security;
alter table private.hr_leave_ledger enable row level security;
alter table private.hr_flows enable row level security;
alter table private.hr_requests enable row level security;
alter table private.hr_request_steps enable row level security;
alter table private.hr_delegations enable row level security;

-- ── helpers ────────────────────────────────────────────────────────────────

/** the employee record of the signed-in person, if any */
create or replace function private.hr_me() returns private.hr_employees language sql stable security definer set search_path = '' as $$
  select e from private.hr_employees e where e.user_id = (select auth.uid()) and e.status not in ('archived','terminated','resigned') limit 1; $$;

/** days a leave takes: from..to, holidays and the employee's scheduled rest days not counted */
create or replace function private.hr_leave_days(p_emp uuid, p_from date, p_to date, p_half boolean default false) returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare e private.hr_employees; n numeric := 0; d date;
begin
  select * into e from private.hr_employees where id = p_emp;
  for d in select g::date from generate_series(p_from, p_to, interval '1 day') g loop
    if exists (select 1 from private.hr_holidays h where h.est_id = e.est_id and h.day = d) then continue; end if;
    if exists (select 1 from private.hr_schedules s where s.employee_id = p_emp and s.work_date = d and s.off) then continue; end if;
    n := n + 1;
  end loop;
  if p_half and n = 1 then n := 0.5; end if;
  return n;
end $$;

create or replace function private.hr_balance(p_emp uuid, p_type uuid, p_year int) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(days), 0) from private.hr_leave_ledger where employee_id = p_emp and type_id = p_type and year = p_year; $$;

/** may this actor decide this step of this request? (owner always; manager by the structure; others by permission and scope; a delegate for any of them) */
create or replace function private.hr_can_decide(a jsonb, r private.hr_requests) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare e private.hr_employees; who text; mgr_user text; ok boolean := false; d record;
begin
  if a is null or r.status <> 'pending' then return false; end if;
  if a ->> 'kind' = 'owner' then return true; end if;
  select * into e from private.hr_employees where id = r.employee_id;
  if e.user_id is not null and e.user_id::text = a ->> 'id' then return false; end if;    -- nobody approves his own request
  who := r.steps -> r.step ->> 'who';
  select m.user_id::text into mgr_user from private.hr_employees m where m.id = e.manager_id;
  ok := case who
    when 'manager' then mgr_user = a ->> 'id'
    when 'branch_manager' then private.pf_can(a, 'hr.approve.branch') and private.pf_in_scope(a, e.est_id, e.branch)
    when 'hr' then private.pf_can(a, 'hr.approve.hr') and private.pf_in_scope(a, e.est_id, e.branch)
    when 'finance' then private.pf_can(a, 'hr.approve.finance') and private.pf_in_scope(a, e.est_id, e.branch)
    when 'gm' then private.pf_can(a, 'hr.approve.gm')
    else false end;
  if coalesce(ok, false) then return true; end if;
  -- a delegate acting for the manager in the delegation's dates
  for d in select * from private.hr_delegations g where g.active and g.to_user = a ->> 'id' and current_date between g.from_date and g.to_date loop
    if who = 'manager' and d.from_user = mgr_user then return true; end if;
  end loop;
  return false;
end $$;

/** move a request past steps nobody can hold (no direct manager), finish it when no step is left */
create or replace function private.hr_req_advance(p_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r private.hr_requests; e private.hr_employees; who text; mgr uuid;
begin
  loop
    select * into r from private.hr_requests where id = p_id for update;
    if r.status <> 'pending' then return; end if;
    if r.step >= jsonb_array_length(r.steps) then
      update private.hr_requests set status = 'approved', decided_at = now(), updated_at = now() where id = p_id;
      perform private.hr_req_apply(p_id);
      return;
    end if;
    who := r.steps -> r.step ->> 'who';
    -- a step with an amount limit is skipped when the request is under it
    if (r.steps -> r.step ->> 'over') is not null and coalesce(r.amount, 0) <= (r.steps -> r.step ->> 'over')::numeric then
      insert into private.hr_request_steps (request_id, step, who, decision, note) values (p_id, r.step, who, 'skipped', 'تحت حد المبلغ');
      update private.hr_requests set step = step + 1, updated_at = now() where id = p_id; continue;
    end if;
    if who = 'manager' then
      select * into e from private.hr_employees where id = r.employee_id; mgr := e.manager_id;
      if mgr is null or not exists (select 1 from private.hr_employees m where m.id = mgr and m.user_id is not null) then
        insert into private.hr_request_steps (request_id, step, who, decision, note) values (p_id, r.step, who, 'skipped', 'لا مدير مباشر بحساب');
        update private.hr_requests set step = step + 1, updated_at = now() where id = p_id; continue;
      end if;
    end if;
    return;
  end loop;
end $$;

/** what an approved request does */
create or replace function private.hr_req_apply(p_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r private.hr_requests; t private.hr_leave_types; d date;
begin
  select * into r from private.hr_requests where id = p_id;
  if r.kind = 'leave' then
    select * into t from private.hr_leave_types where id = (r.payload ->> 'type_id')::uuid;
    if t.uses_balance then
      insert into private.hr_leave_ledger (employee_id, type_id, year, kind, days, request_id, note, by_actor)
      values (r.employee_id, t.id, extract(year from (r.payload ->> 'from')::date)::int, 'taken', -((r.payload ->> 'days')::numeric), p_id, 'طلب #' || r.no, 'system');
    end if;
    for d in select g::date from generate_series((r.payload ->> 'from')::date, (r.payload ->> 'to')::date, interval '1 day') g loop
      perform private.hr_att_compute(r.employee_id, d);
    end loop;
  end if;
end $$;

-- attendance: a day inside an approved leave is a leave day (when nobody punched)
do $m$ declare def text := pg_get_functiondef('private.hr_att_compute(uuid,date)'::regprocedure);
begin
  if position('hr_requests' in def) = 0 then
    def := replace(def, $q$    when exists (select 1 from private.hr_holidays h where h.est_id = e.est_id and h.day = p_day) and first_in is null then 'holiday'$q$,
      $q$    when first_in is null and exists (select 1 from private.hr_requests q where q.employee_id = p_emp and q.kind = 'leave' and q.status = 'approved' and p_day between (q.payload ->> 'from')::date and (q.payload ->> 'to')::date) then 'leave'
    when exists (select 1 from private.hr_holidays h where h.est_id = e.est_id and h.day = p_day) and first_in is null then 'holiday'$q$);
    execute def;
  end if;
end $m$;

-- ── leave types and balances ────────────────────────────────────────────────

create or replace function public.platform_hr_leave_types(p_token text default null, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(t) order by t.name) from private.hr_leave_types t
    where t.active and (p_est is null or t.est_id = p_est) and (private.pf_can(a, 'hr.view') or t.est_id = me.est_id)), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_leave_type_save(p_token text, p_t jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); v_id uuid := nullif(p_t ->> 'id','')::uuid; r private.hr_leave_types;
begin
  if not private.pf_can(a, 'hr.settings') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_t ->> 'name'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الاسم مطلوب'); end if;
  if v_id is null then
    insert into private.hr_leave_types (est_id, code, name, name_en, paid, pay_pct, annual_days, uses_balance, carry_max, max_per_request, min_notice_days, needs_attachment, gender, source_note, updated_by)
    values (p_t ->> 'est_id', coalesce(nullif(p_t ->> 'code',''), 'T' || substr(md5(random()::text),1,6)), trim(p_t ->> 'name'), nullif(p_t ->> 'name_en',''),
      coalesce((p_t ->> 'paid')::boolean, true), coalesce(nullif(p_t ->> 'pay_pct','')::numeric, 100), coalesce(nullif(p_t ->> 'annual_days','')::numeric, 0),
      coalesce((p_t ->> 'uses_balance')::boolean, true), coalesce(nullif(p_t ->> 'carry_max','')::numeric, 0), nullif(p_t ->> 'max_per_request','')::numeric,
      coalesce(nullif(p_t ->> 'min_notice_days','')::int, 0), coalesce((p_t ->> 'needs_attachment')::boolean, false), nullif(p_t ->> 'gender',''), nullif(p_t ->> 'source_note',''), a ->> 'id') returning * into r;
  else
    update private.hr_leave_types set name = trim(p_t ->> 'name'), name_en = nullif(p_t ->> 'name_en',''), paid = coalesce((p_t ->> 'paid')::boolean, paid),
      pay_pct = coalesce(nullif(p_t ->> 'pay_pct','')::numeric, pay_pct), annual_days = coalesce(nullif(p_t ->> 'annual_days','')::numeric, annual_days),
      uses_balance = coalesce((p_t ->> 'uses_balance')::boolean, uses_balance), carry_max = coalesce(nullif(p_t ->> 'carry_max','')::numeric, carry_max),
      max_per_request = nullif(p_t ->> 'max_per_request','')::numeric, min_notice_days = coalesce(nullif(p_t ->> 'min_notice_days','')::int, min_notice_days),
      needs_attachment = coalesce((p_t ->> 'needs_attachment')::boolean, needs_attachment), gender = nullif(p_t ->> 'gender',''), source_note = nullif(p_t ->> 'source_note',''),
      active = coalesce((p_t ->> 'active')::boolean, active), updated_at = now(), updated_by = a ->> 'id' where id = v_id returning * into r;
    if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  perform private.pf_audit(a, 'leave_type', 'leave_type', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'الرمز مستخدم');
end $$;

/** default leave types and approval flows for a Saudi establishment, as data to review (nothing is created twice) */
create or replace function public.platform_hr_seed_sa(p_token text, p_est text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); n int := 0; x jsonb;
begin
  if not private.pf_can(a, 'hr.settings') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  for x in select * from jsonb_array_elements('[
    {"code":"annual","name":"سنوية","name_en":"Annual","paid":true,"annual_days":21,"carry_max":0,"min_notice_days":7,"source_note":"نظام العمل السعودي: 21 يوماً، و30 يوماً بعد خمس سنوات في المنشأة. راجع النص الرسمي"},
    {"code":"sick","name":"مرضية","name_en":"Sick","paid":true,"annual_days":30,"needs_attachment":true,"source_note":"نظام العمل: 30 يوماً بأجر كامل ثم 60 بثلاثة أرباع ثم 30 بلا أجر في السنة. التدرج يراجع مع النص الرسمي"},
    {"code":"emergency","name":"اضطرارية","name_en":"Emergency","paid":true,"annual_days":5,"source_note":"سياسة المنشأة"},
    {"code":"unpaid","name":"بدون راتب","name_en":"Unpaid","paid":false,"pay_pct":0,"uses_balance":false,"source_note":"باتفاق الطرفين"},
    {"code":"marriage","name":"زواج","name_en":"Marriage","paid":true,"annual_days":5,"source_note":"نظام العمل: 5 أيام"},
    {"code":"bereavement","name":"وفاة قريب","name_en":"Bereavement","paid":true,"annual_days":5,"source_note":"نظام العمل: 5 أيام لوفاة الزوج أو أحد الأصول أو الفروع"},
    {"code":"birth","name":"مولود","name_en":"Paternity","paid":true,"annual_days":3,"gender":"m","source_note":"نظام العمل: 3 أيام"},
    {"code":"maternity","name":"وضع","name_en":"Maternity","paid":true,"annual_days":84,"gender":"f","source_note":"نظام العمل: 12 أسبوعاً. راجع النص الرسمي"},
    {"code":"hajj","name":"حج","name_en":"Hajj","paid":true,"annual_days":15,"source_note":"نظام العمل: مرة واحدة بعد سنتين خدمة. راجع النص الرسمي"},
    {"code":"exam","name":"امتحانات","name_en":"Exams","paid":true,"annual_days":0,"uses_balance":false,"source_note":"نظام العمل: بأجر لأيام الامتحان بشروط. راجع النص الرسمي"}]'::jsonb) loop
    if not exists (select 1 from private.hr_leave_types t where t.est_id = p_est and t.code = x ->> 'code') then
      insert into private.hr_leave_types (est_id, code, name, name_en, paid, pay_pct, annual_days, uses_balance, carry_max, min_notice_days, needs_attachment, gender, source_note, updated_by)
      values (p_est, x ->> 'code', x ->> 'name', x ->> 'name_en', (x ->> 'paid')::boolean, coalesce((x ->> 'pay_pct')::numeric, 100), coalesce((x ->> 'annual_days')::numeric, 0),
        coalesce((x ->> 'uses_balance')::boolean, true), coalesce((x ->> 'carry_max')::numeric, 0), coalesce((x ->> 'min_notice_days')::int, 0),
        coalesce((x ->> 'needs_attachment')::boolean, false), x ->> 'gender', x ->> 'source_note', a ->> 'id');
      n := n + 1;
    end if;
  end loop;
  insert into private.hr_flows (est_id, kind, name, steps, updated_by)
  select p_est, k, nm, st::jsonb, a ->> 'id' from (values
    ('leave','الإجازات','[{"who":"manager"},{"who":"hr"}]'),
    ('advance','السلف','[{"who":"manager"},{"who":"hr"},{"who":"finance"},{"who":"gm","over":5000}]'),
    ('loan','القروض','[{"who":"hr"},{"who":"finance"},{"who":"gm"}]'),
    ('att_fix','تعديل الحضور','[{"who":"manager"}]'),
    ('shift_swap','تبديل الورديات','[{"who":"manager"}]'),
    ('permission','الاستئذان','[{"who":"manager"}]'),
    ('data_change','تعديل البيانات','[{"who":"hr"}]'),
    ('transfer','النقل','[{"who":"hr"},{"who":"gm"}]'),
    ('exit','إنهاء الخدمة','[{"who":"manager"},{"who":"hr"},{"who":"gm"}]')) v(k, nm, st)
  where not exists (select 1 from private.hr_flows f where f.est_id = p_est and f.kind = v.k and f.active);
  perform private.pf_audit(a, 'seed_sa', 'settings', p_est, p_est, jsonb_build_object('leave_types', n));
  return json_build_object('ok', true, 'data', json_build_object('leave_types', n));
end $$;

create or replace function public.platform_hr_balances(p_token text, p_year int default null, p_employee uuid default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); y int := coalesce(p_year, extract(year from current_date)::int);
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(jsonb_build_object('employee_id', g.eid, 'type_id', g.tid, 'year', y, 'opening', g.opening, 'adjust', g.adj, 'taken', g.taken, 'balance', g.bal))
    from (select e.id eid, t.id tid,
            coalesce(sum(l.days) filter (where l.kind in ('opening','accrual','carry')), 0) opening,
            coalesce(sum(l.days) filter (where l.kind in ('adjust','expire','settle')), 0) adj,
            -coalesce(sum(l.days) filter (where l.kind in ('taken','cancel')), 0) taken,
            coalesce(sum(l.days), 0) bal
          from private.hr_employees e join private.hr_leave_types t on t.est_id = e.est_id and t.active and t.uses_balance
          left join private.hr_leave_ledger l on l.employee_id = e.id and l.type_id = t.id and l.year = y
          where e.status not in ('archived','candidate','accepted') and (p_employee is null or e.id = p_employee)
            and ((private.pf_can(a, 'hr.view') and private.pf_in_scope(a, e.est_id, e.branch)) or e.id = me.id)
          group by e.id, t.id) g), '[]'::jsonb));
end $$;

/** opening balances and adjustments (HR), each a ledger line with its reason */
create or replace function public.platform_hr_leave_adjust(p_token text, p_employee uuid, p_type uuid, p_year int, p_kind text, p_days numeric, p_note text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees;
begin
  if not private.pf_can(a, 'hr.leave.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = p_employee; if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_kind not in ('opening','accrual','adjust','carry','expire') then return json_build_object('ok', false, 'code', 'invalid'); end if;
  if coalesce(trim(p_note),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'السبب مطلوب'); end if;
  insert into private.hr_leave_ledger (employee_id, type_id, year, kind, days, note, by_actor) values (p_employee, p_type, p_year, p_kind, round(p_days, 2), trim(p_note), a ->> 'id');
  perform private.pf_audit(a, 'leave_adjust', 'employee', p_employee::text, e.est_id, jsonb_build_object('type', p_type, 'year', p_year, 'kind', p_kind, 'days', p_days, 'note', p_note));
  return json_build_object('ok', true);
end $$;

/** yearly entitlement for every active employee of an establishment (once per type and year) */
create or replace function public.platform_hr_leave_grant_year(p_token text, p_est text, p_year int)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); n int := 0;
begin
  if not private.pf_can(a, 'hr.leave.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  insert into private.hr_leave_ledger (employee_id, type_id, year, kind, days, note, by_actor)
  select e.id, t.id, p_year, 'accrual', t.annual_days, 'استحقاق سنة ' || p_year, a ->> 'id'
    from private.hr_employees e join private.hr_leave_types t on t.est_id = e.est_id and t.active and t.uses_balance and t.annual_days > 0 and (t.gender is null or t.gender = e.gender)
   where e.est_id = p_est and e.status in ('new','probation','active','on_leave','suspended') and private.pf_in_scope(a, e.est_id, e.branch)
     and not exists (select 1 from private.hr_leave_ledger l where l.employee_id = e.id and l.type_id = t.id and l.year = p_year and l.kind = 'accrual');
  get diagnostics n = row_count;
  perform private.pf_audit(a, 'leave_grant', 'settings', p_est, p_est, jsonb_build_object('year', p_year, 'lines', n));
  return json_build_object('ok', true, 'data', json_build_object('lines', n));
end $$;

-- ── requests ────────────────────────────────────────────────────────────────

/** submit a request: by the employee himself, or by HR for him; checked by kind; the flow's steps are copied in */
create or replace function public.platform_hr_request_submit(p_token text, p_kind text, p_employee uuid default null, p_payload jsonb default '{}'::jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); e private.hr_employees; f private.hr_flows; t private.hr_leave_types;
  v_from date; v_to date; v_days numeric; pl jsonb := coalesce(p_payload, '{}'::jsonb); r private.hr_requests; amt numeric;
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = coalesce(p_employee, me.id);
  if e.id is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'لا ملف موظف مرتبط بحسابك'); end if;
  if not (e.id = me.id or (private.pf_can(a, 'hr.req.onbehalf') and private.pf_in_scope(a, e.est_id, e.branch))) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into f from private.hr_flows where est_id = e.est_id and kind = p_kind and active;
  if f.id is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'لا مسار موافقات لهذا النوع، أنشئه من الإعدادات'); end if;
  if p_kind = 'leave' then
    select * into t from private.hr_leave_types where id = nullif(pl ->> 'type_id','')::uuid and active and est_id = e.est_id;
    if t.id is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'نوع الإجازة مطلوب'); end if;
    v_from := nullif(pl ->> 'from','')::date; v_to := coalesce(nullif(pl ->> 'to','')::date, v_from);
    if v_from is null or v_to < v_from then return json_build_object('ok', false, 'code', 'invalid', 'message', 'التواريخ غير صحيحة'); end if;
    if t.gender is not null and e.gender is distinct from t.gender then return json_build_object('ok', false, 'code', 'invalid', 'message', 'هذا النوع لا ينطبق على الموظف'); end if;
    if t.min_notice_days > 0 and v_from < current_date + t.min_notice_days and not private.pf_can(a, 'hr.req.onbehalf') then
      return json_build_object('ok', false, 'code', 'invalid', 'message', 'يقدم قبلها بـ ' || t.min_notice_days || ' يوم على الأقل'); end if;
    if t.needs_attachment and coalesce(pl ->> 'attachment','') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'يحتاج مرفقاً (مثل تقرير طبي)'); end if;
    v_days := private.hr_leave_days(e.id, v_from, v_to, coalesce((pl ->> 'half')::boolean, false));
    if v_days <= 0 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'لا أيام عمل في هذه الفترة'); end if;
    if t.max_per_request is not null and v_days > t.max_per_request then return json_build_object('ok', false, 'code', 'invalid', 'message', 'أكثر من الحد للطلب الواحد'); end if;
    if exists (select 1 from private.hr_requests q where q.employee_id = e.id and q.kind = 'leave' and q.status in ('pending','approved')
               and daterange((q.payload ->> 'from')::date, (q.payload ->> 'to')::date, '[]') && daterange(v_from, v_to, '[]')) then
      return json_build_object('ok', false, 'code', 'invalid', 'message', 'تتداخل مع إجازة أخرى'); end if;
    if t.uses_balance and private.hr_balance(e.id, t.id, extract(year from v_from)::int)
         - coalesce((select sum((q.payload ->> 'days')::numeric) from private.hr_requests q where q.employee_id = e.id and q.kind = 'leave' and q.status = 'pending' and q.payload ->> 'type_id' = t.id::text), 0) < v_days then
      return json_build_object('ok', false, 'code', 'invalid', 'message', 'الرصيد لا يكفي'); end if;
    pl := pl || jsonb_build_object('from', v_from, 'to', v_to, 'days', v_days, 'type_name', t.name);
  elsif p_kind in ('advance','loan') then
    amt := round(nullif(pl ->> 'amount','')::numeric, 2);
    if amt is null or amt <= 0 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'المبلغ مطلوب'); end if;
    if coalesce(nullif(pl ->> 'installments','')::int, 0) < 1 or (pl ->> 'installments')::int > 60 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'عدد الأقساط من 1 إلى 60'); end if;
  elsif p_kind = 'att_fix' then
    if nullif(pl ->> 'day','') is null or nullif(pl ->> 'kind','') is null or nullif(pl ->> 'time','') is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اليوم والنوع والوقت مطلوبة'); end if;
  end if;
  if coalesce(trim(pl ->> 'reason'),'') = '' and p_kind <> 'leave' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'السبب مطلوب'); end if;
  insert into private.hr_requests (est_id, employee_id, kind, payload, amount, steps, submitted_by)
  values (e.est_id, e.id, p_kind, pl, amt, f.steps, a ->> 'id') returning * into r;
  insert into private.hr_request_steps (request_id, step, who, decision, note, by_actor) values (r.id, -1, 'employee', 'submitted', nullif(pl ->> 'reason',''), a ->> 'id');
  perform private.hr_req_advance(r.id);
  insert into private.notifications (dedupe_key, est_id, branch, kind, ref_kind, ref_id, title)
  values ('req:' || r.id, e.est_id, e.branch, 'request', 'hr_request', r.id, 'طلب ' || f.name || ' من ' || e.full_name) on conflict do nothing;
  perform private.pf_audit(a, 'request_submit', 'hr_request', r.id::text, e.est_id, jsonb_build_object('kind', p_kind));
  select * into r from private.hr_requests where id = r.id;
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

/** decide the current step: approve, reject (reason) or return for changes (reason) */
create or replace function public.platform_hr_request_decide(p_token text, p_id uuid, p_decision text, p_note text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_requests; mgr_user text; e private.hr_employees;
begin
  select * into r from private.hr_requests where id = p_id for update;
  if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.hr_can_decide(a, r) then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'ليست خطوتك في هذا الطلب'); end if;
  if p_decision not in ('approved','rejected','returned') then return json_build_object('ok', false, 'code', 'invalid'); end if;
  if p_decision <> 'approved' and coalesce(trim(p_note),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'السبب مطلوب'); end if;
  select * into e from private.hr_employees where id = r.employee_id; select m.user_id::text into mgr_user from private.hr_employees m where m.id = e.manager_id;
  insert into private.hr_request_steps (request_id, step, who, decision, note, by_actor, for_actor)
  values (p_id, r.step, r.steps -> r.step ->> 'who', p_decision, nullif(trim(p_note),''), a ->> 'id',
          case when r.steps -> r.step ->> 'who' = 'manager' and mgr_user is distinct from a ->> 'id' and a ->> 'kind' <> 'owner' then mgr_user end);
  if p_decision = 'approved' then
    update private.hr_requests set step = step + 1, updated_at = now() where id = p_id;
    perform private.hr_req_advance(p_id);
  else
    update private.hr_requests set status = p_decision, decided_at = now(), updated_at = now() where id = p_id;
  end if;
  perform private.pf_audit(a, 'request_' || p_decision, 'hr_request', p_id::text, r.est_id, jsonb_build_object('step', r.step, 'note', p_note));
  select * into r from private.hr_requests where id = p_id;
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

/** cancel: the employee while pending; HR also after approval (a leave's days go back to the balance) */
create or replace function public.platform_hr_request_cancel(p_token text, p_id uuid, p_note text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); r private.hr_requests; e private.hr_employees; d date;
begin
  select * into r from private.hr_requests where id = p_id for update; if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into e from private.hr_employees where id = r.employee_id;
  if r.status in ('rejected','cancelled') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الطلب منتهٍ'); end if;
  if not ((r.employee_id = me.id and r.status in ('pending','returned')) or (private.pf_can(a, 'hr.req.onbehalf') and private.pf_in_scope(a, e.est_id, e.branch))) then
    return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if r.status = 'approved' and r.kind = 'leave' then
    insert into private.hr_leave_ledger (employee_id, type_id, year, kind, days, request_id, note, by_actor)
    select employee_id, type_id, year, 'cancel', -days, request_id, 'إلغاء طلب #' || r.no, a ->> 'id' from private.hr_leave_ledger where request_id = p_id and kind = 'taken';
  end if;
  update private.hr_requests set status = 'cancelled', decided_at = now(), updated_at = now() where id = p_id;
  insert into private.hr_request_steps (request_id, step, who, decision, note, by_actor) values (p_id, r.step, 'employee', 'cancelled', nullif(trim(p_note),''), a ->> 'id');
  if r.kind = 'leave' then
    for d in select g::date from generate_series((r.payload ->> 'from')::date, (r.payload ->> 'to')::date, interval '1 day') g loop perform private.hr_att_compute(r.employee_id, d); end loop;
  end if;
  perform private.pf_audit(a, 'request_cancel', 'hr_request', p_id::text, r.est_id, jsonb_build_object('was', r.status));
  return json_build_object('ok', true);
end $$;

/** resubmit a returned request with changes (the employee) */
create or replace function public.platform_hr_request_resubmit(p_token text, p_id uuid, p_payload jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare me private.hr_employees := private.hr_me(); r private.hr_requests; res json; a jsonb := private.pf_actor(p_token);
begin
  select * into r from private.hr_requests where id = p_id for update; if r.id is null or r.status <> 'returned' then return json_build_object('ok', false, 'code', 'invalid'); end if;
  if r.employee_id is distinct from me.id and not private.pf_can(a, 'hr.req.onbehalf') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  update private.hr_requests set status = 'cancelled', updated_at = now() where id = p_id;
  insert into private.hr_request_steps (request_id, step, who, decision, note, by_actor) values (p_id, r.step, 'employee', 'resubmitted', 'أعيد تقديمه بطلب جديد', a ->> 'id');
  res := public.platform_hr_request_submit(p_token, r.kind, r.employee_id, r.payload || coalesce(p_payload, '{}'::jsonb));
  return res;
end $$;

/** the requests the caller may see: mine, waiting for me, or all in scope; with their steps and overdue flag */
create or replace function public.platform_hr_requests(p_token text, p_view text default 'todo', p_kind text default null, p_status text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(x.j order by x.at desc) from (
      select r.submitted_at at, to_jsonb(r) || jsonb_build_object('employee', e.full_name, 'branch', e.branch, 'can_decide', private.hr_can_decide(a, r),
        'overdue', r.status = 'pending' and r.updated_at < now() - make_interval(days => coalesce((select f.escalate_days from private.hr_flows f where f.est_id = r.est_id and f.kind = r.kind and f.active), 3)),
        'trail', coalesce((select jsonb_agg(to_jsonb(s) order by s.at) from private.hr_request_steps s where s.request_id = r.id), '[]'::jsonb)) j
      from private.hr_requests r join private.hr_employees e on e.id = r.employee_id
     where (p_kind is null or r.kind = p_kind) and (p_status is null or r.status = p_status)
       and case p_view
             when 'mine' then r.employee_id = me.id
             when 'todo' then private.hr_can_decide(a, r)
             else (private.pf_can(a, 'hr.view') and private.pf_in_scope(a, e.est_id, e.branch)) or r.employee_id = me.id end
     order by r.submitted_at desc limit 500) x), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_flows(p_token text default null, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not (private.pf_can(a, 'hr.view') or private.pf_can(a, 'hr.settings')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(f) order by f.kind) from private.hr_flows f where f.active and (p_est is null or f.est_id = p_est)), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_flow_save(p_token text, p_f jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); s jsonb; r private.hr_flows;
begin
  if not private.pf_can(a, 'hr.settings') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if jsonb_typeof(p_f -> 'steps') <> 'array' or jsonb_array_length(p_f -> 'steps') = 0 or jsonb_array_length(p_f -> 'steps') > 8 then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'من خطوة إلى 8 خطوات'); end if;
  for s in select * from jsonb_array_elements(p_f -> 'steps') loop
    if (s ->> 'who') not in ('manager','branch_manager','hr','finance','gm') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'خطوة غير معروفة'); end if;
  end loop;
  update private.hr_flows set active = false, updated_at = now(), updated_by = a ->> 'id' where est_id = p_f ->> 'est_id' and kind = p_f ->> 'kind' and active;
  insert into private.hr_flows (est_id, kind, name, steps, escalate_days, updated_by)
  values (p_f ->> 'est_id', p_f ->> 'kind', coalesce(nullif(trim(p_f ->> 'name'),''), p_f ->> 'kind'), p_f -> 'steps', coalesce(nullif(p_f ->> 'escalate_days','')::int, 3), a ->> 'id') returning * into r;
  perform private.pf_audit(a, 'flow', 'hr_flow', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

create or replace function public.platform_hr_delegate(p_token text, p_to_user text, p_from date, p_to date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null or a ->> 'id' = p_to_user then return json_build_object('ok', false, 'code', 'invalid'); end if;
  if p_to < p_from then return json_build_object('ok', false, 'code', 'invalid', 'message', 'التواريخ غير صحيحة'); end if;
  insert into private.hr_delegations (from_user, to_user, from_date, to_date, created_by) values (a ->> 'id', p_to_user, p_from, p_to, a ->> 'id');
  perform private.pf_audit(a, 'delegate', 'delegation', p_to_user, null, jsonb_build_object('from', p_from, 'to', p_to));
  return json_build_object('ok', true);
end $$;

revoke all on function private.hr_req_advance(uuid), private.hr_req_apply(uuid), private.hr_can_decide(jsonb, private.hr_requests), private.hr_me(), private.hr_leave_days(uuid,date,date,boolean), private.hr_balance(uuid,uuid,int) from public, anon, authenticated;
revoke all on function public.platform_hr_leave_types(text,text), public.platform_hr_leave_type_save(text,jsonb), public.platform_hr_seed_sa(text,text), public.platform_hr_balances(text,int,uuid),
  public.platform_hr_leave_adjust(text,uuid,uuid,int,text,numeric,text), public.platform_hr_leave_grant_year(text,text,int), public.platform_hr_request_submit(text,text,uuid,jsonb),
  public.platform_hr_request_decide(text,uuid,text,text), public.platform_hr_request_cancel(text,uuid,text), public.platform_hr_request_resubmit(text,uuid,jsonb),
  public.platform_hr_requests(text,text,text,text), public.platform_hr_flows(text,text), public.platform_hr_flow_save(text,jsonb), public.platform_hr_delegate(text,text,date,date) from public, anon;
grant execute on function public.platform_hr_leave_types(text,text), public.platform_hr_leave_type_save(text,jsonb), public.platform_hr_seed_sa(text,text), public.platform_hr_balances(text,int,uuid),
  public.platform_hr_leave_adjust(text,uuid,uuid,int,text,numeric,text), public.platform_hr_leave_grant_year(text,text,int), public.platform_hr_request_submit(text,text,uuid,jsonb),
  public.platform_hr_request_decide(text,uuid,text,text), public.platform_hr_request_cancel(text,uuid,text), public.platform_hr_request_resubmit(text,uuid,jsonb),
  public.platform_hr_requests(text,text,text,text), public.platform_hr_flows(text,text), public.platform_hr_flow_save(text,jsonb), public.platform_hr_delegate(text,text,date,date) to authenticated;
