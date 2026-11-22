-- HRMS phase 6 (1.7.425): assets and custody, discipline and rewards, offboarding with clearance and end of service.
-- Additive only. Tables in private (RLS on, no policies: reached only through the platform_hr_* functions below).
-- Rules that decide money (end of service) are data in hr_country_rules with their source and verified flag.
-- A penalty never takes money by itself: a decided case may send a pending one-off item to payroll, which a second person approves.

-- ── tables ─────────────────────────────────────────────────────────────────
create table if not exists private.hr_assets (
  id uuid primary key default gen_random_uuid(),
  est_id text not null, branch text,
  code text, name text not null, category text not null default 'other',
  serial text, value numeric(14,2), bought_on date,
  status text not null default 'available' check (status in ('available','assigned','repair','lost','retired')),
  notes text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), updated_by text);
create unique index if not exists hr_assets_code on private.hr_assets (est_id, code) where code is not null and code <> '';

create table if not exists private.hr_custody (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references private.hr_assets(id) on delete restrict,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  given_on date not null default current_date, given_by text, given_note text,
  returned_on date, returned_by text, return_state text check (return_state in ('good','damaged','lost')), return_note text,
  created_at timestamptz not null default now());
create unique index if not exists hr_custody_open on private.hr_custody (asset_id) where returned_on is null;

create table if not exists private.hr_cases (
  id uuid primary key default gen_random_uuid(),
  no bigint generated always as identity,
  est_id text not null, employee_id uuid not null references private.hr_employees(id) on delete restrict,
  kind text not null check (kind in ('violation','warning','reward','commendation')),
  title text not null, details text, occurred_on date not null default current_date,
  status text not null default 'open' check (status in ('open','investigating','decided','cancelled')),
  employee_reply text, replied_at timestamptz,
  decision text, amount numeric(14,2) check (amount is null or amount >= 0), period text, adjustment_id uuid,
  created_at timestamptz not null default now(), created_by text, decided_at timestamptz, decided_by text);

create table if not exists private.hr_offboarding (
  id uuid primary key default gen_random_uuid(),
  est_id text not null, employee_id uuid not null references private.hr_employees(id) on delete restrict,
  reason text not null check (reason in ('resignation','termination','end_of_contract','retirement','death','art80')),
  notice_date date, last_day date not null, note text,
  status text not null default 'open' check (status in ('open','approved','closed','cancelled')),
  checklist jsonb not null default '[]'::jsonb,
  settlement jsonb, settled_at timestamptz,
  created_at timestamptz not null default now(), created_by text, approved_at timestamptz, approved_by text, closed_at timestamptz, closed_by text);
create unique index if not exists hr_offboarding_open on private.hr_offboarding (employee_id) where status in ('open','approved');

alter table private.hr_assets enable row level security;
alter table private.hr_custody enable row level security;
alter table private.hr_cases enable row level security;
alter table private.hr_offboarding enable row level security;

-- resignation share of the award (data, not code): after 2 years a third, after 5 two thirds, after 10 the whole
update private.hr_country_rules set value = value || '{"resign_tiers":[[2,0.3333],[5,0.6667],[10,1]],"no_award_reasons":["art80"]}'::jsonb
 where country = 'SA' and key = 'end_of_service' and not (value ? 'resign_tiers');

-- ── assets and custody ─────────────────────────────────────────────────────
create or replace function public.platform_hr_assets(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object(
      'holder', (select jsonb_build_object('custody_id', c.id, 'employee_id', e.id, 'employee', e.full_name, 'given_on', c.given_on) from private.hr_custody c join private.hr_employees e on e.id = c.employee_id where c.asset_id = x.id and c.returned_on is null),
      'history', (select coalesce(jsonb_agg(jsonb_build_object('employee', e.full_name, 'given_on', c.given_on, 'returned_on', c.returned_on, 'state', c.return_state, 'note', coalesce(c.return_note, c.given_note)) order by c.given_on desc), '[]'::jsonb) from private.hr_custody c join private.hr_employees e on e.id = c.employee_id where c.asset_id = x.id))
      order by x.name)
    from private.hr_assets x
    where (p_est is null or x.est_id = p_est)
      and ((private.pf_can(a, 'hr.assets') or private.pf_can(a, 'hr.view')) and (x.branch is null or private.pf_in_scope(a, x.est_id, x.branch))
           or exists (select 1 from private.hr_custody c where c.asset_id = x.id and c.returned_on is null and c.employee_id = me.id))), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_asset_save(p_token text, p_a jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_assets; old private.hr_assets;
begin
  if not private.pf_can(a, 'hr.assets') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_a ->> 'name'),'') = '' or coalesce(p_a ->> 'est_id','') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الاسم مطلوب'); end if;
  if nullif(p_a ->> 'branch','') is not null and not private.pf_in_scope(a, p_a ->> 'est_id', p_a ->> 'branch') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if nullif(p_a ->> 'id','') is null then
    insert into private.hr_assets (est_id, branch, code, name, category, serial, value, bought_on, notes, updated_by)
    values (p_a ->> 'est_id', nullif(p_a ->> 'branch',''), nullif(trim(p_a ->> 'code'),''), trim(p_a ->> 'name'), coalesce(nullif(p_a ->> 'category',''),'other'), nullif(trim(p_a ->> 'serial'),''), nullif(p_a ->> 'value','')::numeric, nullif(p_a ->> 'bought_on','')::date, nullif(trim(p_a ->> 'notes'),''), a ->> 'id') returning * into r;
  else
    select * into old from private.hr_assets where id = (p_a ->> 'id')::uuid for update;
    if old.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    if old.branch is not null and not private.pf_in_scope(a, old.est_id, old.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if coalesce(p_a ->> 'status', old.status) not in ('available','assigned','repair','lost','retired') then return json_build_object('ok', false, 'code', 'invalid'); end if;
    if old.status = 'assigned' and coalesce(p_a ->> 'status', old.status) <> 'assigned' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'العهدة مع موظف، تُستلم منه أولاً'); end if;
    if old.status <> 'assigned' and p_a ->> 'status' = 'assigned' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'التسليم يكون من زر تسليم'); end if;
    update private.hr_assets set branch = nullif(p_a ->> 'branch',''), code = nullif(trim(p_a ->> 'code'),''), name = trim(p_a ->> 'name'), category = coalesce(nullif(p_a ->> 'category',''),'other'),
      serial = nullif(trim(p_a ->> 'serial'),''), value = nullif(p_a ->> 'value','')::numeric, bought_on = nullif(p_a ->> 'bought_on','')::date, notes = nullif(trim(p_a ->> 'notes'),''),
      status = coalesce(nullif(p_a ->> 'status',''), old.status), updated_at = now(), updated_by = a ->> 'id' where id = old.id returning * into r;
  end if;
  perform private.pf_audit(a, 'asset_save', 'asset', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'الرمز مستخدم لعهدة أخرى');
end $$;

/** give an asset to an employee, or take it back with its state; a lost item marks the asset lost (no money moves here) */
create or replace function public.platform_hr_custody(p_token text, p_asset uuid, p_action text, p_employee uuid default null, p_note text default null, p_state text default 'good', p_date date default current_date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); x private.hr_assets; e private.hr_employees; c private.hr_custody;
begin
  if not private.pf_can(a, 'hr.assets') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into x from private.hr_assets where id = p_asset for update; if x.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if x.branch is not null and not private.pf_in_scope(a, x.est_id, x.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_action = 'give' then
    if x.status <> 'available' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'العهدة غير متاحة'); end if;
    select * into e from private.hr_employees where id = p_employee;
    if e.id is null or e.est_id <> x.est_id or not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if e.status not in ('new','probation','active','on_leave','suspended') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الموظف ليس على رأس العمل'); end if;
    insert into private.hr_custody (asset_id, employee_id, given_on, given_by, given_note) values (x.id, e.id, coalesce(p_date, current_date), a ->> 'id', nullif(trim(p_note),'')) returning * into c;
    update private.hr_assets set status = 'assigned', updated_at = now(), updated_by = a ->> 'id' where id = x.id;
  elsif p_action = 'return' then
    select * into c from private.hr_custody where asset_id = x.id and returned_on is null for update;
    if c.id is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'العهدة ليست مع أحد'); end if;
    if p_state not in ('good','damaged','lost') then return json_build_object('ok', false, 'code', 'invalid'); end if;
    if p_state <> 'good' and coalesce(trim(p_note),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اكتب ما حدث'); end if;
    update private.hr_custody set returned_on = coalesce(p_date, current_date), returned_by = a ->> 'id', return_state = p_state, return_note = nullif(trim(p_note),'') where id = c.id returning * into c;
    update private.hr_assets set status = case p_state when 'good' then 'available' when 'damaged' then 'repair' else 'lost' end, updated_at = now(), updated_by = a ->> 'id' where id = x.id;
  else return json_build_object('ok', false, 'code', 'invalid'); end if;
  perform private.pf_audit(a, 'custody_' || p_action, 'employee', c.employee_id::text, x.est_id, jsonb_build_object('asset', x.id, 'name', x.name, 'state', p_state, 'note', p_note));
  return json_build_object('ok', true, 'data', to_jsonb(c));
end $$;

-- ── discipline and rewards ─────────────────────────────────────────────────
create or replace function public.platform_hr_cases(p_token text, p_est text default null, p_employee uuid default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('employee', e.full_name, 'branch', e.branch, 'mine', e.id = me.id,
      'adjustment_status', (select x.status from private.hr_adjustments x where x.id = c.adjustment_id)) order by c.created_at desc)
    from private.hr_cases c join private.hr_employees e on e.id = c.employee_id
    where (p_est is null or c.est_id = p_est) and (p_employee is null or c.employee_id = p_employee)
      and ((private.pf_can(a, 'hr.cases') or private.pf_can(a, 'hr.view')) and private.pf_in_scope(a, e.est_id, e.branch) or (e.id = me.id and c.status <> 'cancelled'))), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_case_save(p_token text, p_c jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; r private.hr_cases; old private.hr_cases;
begin
  if not private.pf_can(a, 'hr.cases') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if nullif(p_c ->> 'id','') is null then
    select * into e from private.hr_employees where id = (p_c ->> 'employee_id')::uuid;
    if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if coalesce(trim(p_c ->> 'title'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'العنوان مطلوب'); end if;
    insert into private.hr_cases (est_id, employee_id, kind, title, details, occurred_on, created_by)
    values (e.est_id, e.id, p_c ->> 'kind', trim(p_c ->> 'title'), nullif(trim(p_c ->> 'details'),''), coalesce(nullif(p_c ->> 'occurred_on','')::date, current_date), a ->> 'id') returning * into r;
  else
    select * into old from private.hr_cases where id = (p_c ->> 'id')::uuid for update;
    if old.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    select * into e from private.hr_employees where id = old.employee_id; if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if old.status in ('decided','cancelled') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الحالة مغلقة'); end if;
    update private.hr_cases set title = coalesce(nullif(trim(p_c ->> 'title'),''), title), details = coalesce(nullif(trim(p_c ->> 'details'),''), details),
      status = case when p_c ->> 'status' in ('open','investigating','cancelled') then p_c ->> 'status' else status end where id = old.id returning * into r;
  end if;
  perform private.pf_audit(a, 'case_save', 'employee', r.employee_id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات غير صحيحة');
end $$;

/** the employee answers a case about himself (right to reply before a decision) */
create or replace function public.platform_hr_case_reply(p_token text, p_id uuid, p_reply text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); c private.hr_cases;
begin
  select * into c from private.hr_cases where id = p_id for update;
  if c.id is null or me.id is null or c.employee_id <> me.id then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if c.status not in ('open','investigating') or coalesce(trim(p_reply),'') = '' then return json_build_object('ok', false, 'code', 'invalid'); end if;
  update private.hr_cases set employee_reply = trim(p_reply), replied_at = now() where id = p_id;
  perform private.pf_audit(a, 'case_reply', 'employee', c.employee_id::text, c.est_id, jsonb_build_object('case', p_id));
  return json_build_object('ok', true);
end $$;

/** decide a case: not by the person who opened it (unless owner); an amount only goes to payroll as a pending item */
create or replace function public.platform_hr_case_decide(p_token text, p_id uuid, p_decision text, p_amount numeric default null, p_period text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); c private.hr_cases; e private.hr_employees; adj uuid;
begin
  if not private.pf_can(a, 'hr.cases.decide') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into c from private.hr_cases where id = p_id for update; if c.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into e from private.hr_employees where id = c.employee_id; if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if c.status not in ('open','investigating') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الحالة مغلقة'); end if;
  if c.created_by = a ->> 'id' and a ->> 'kind' <> 'owner' then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'من فتح الحالة لا يقررها'); end if;
  if coalesce(trim(p_decision),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'القرار مطلوب'); end if;
  if coalesce(p_amount,0) > 0 then
    if c.kind = 'violation' and c.employee_reply is null and c.status <> 'investigating' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الجزاء المالي بعد سماع الموظف أو التحقيق'); end if;
    if coalesce(p_period,'') !~ '^\d{4}-\d{2}$' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'حدد شهر المسيرة'); end if;
    if c.kind in ('violation','reward') then
      insert into private.hr_adjustments (est_id, employee_id, period, kind, label, amount, reason, source, created_by)
      values (c.est_id, c.employee_id, p_period, case when c.kind = 'violation' then 'deduction' else 'earning' end, case when c.kind = 'violation' then 'جزاء: ' else 'مكافأة: ' end || c.title, round(p_amount, 2),
              'حالة رقم ' || c.no || ': ' || trim(p_decision), case when c.kind = 'violation' then 'penalty' else 'reward' end, a ->> 'id') returning id into adj;
    else return json_build_object('ok', false, 'code', 'invalid', 'message', 'الإنذار والشكر بلا مبلغ'); end if;
  end if;
  update private.hr_cases set status = 'decided', decision = trim(p_decision), amount = nullif(p_amount,0), period = case when adj is null then null else p_period end, adjustment_id = adj, decided_at = now(), decided_by = a ->> 'id' where id = p_id;
  perform private.pf_audit(a, 'case_decide', 'employee', c.employee_id::text, c.est_id, jsonb_build_object('case', p_id, 'decision', p_decision, 'amount', p_amount, 'adjustment', adj));
  return json_build_object('ok', true, 'data', json_build_object('adjustment_id', adj));
end $$;

-- ── offboarding ────────────────────────────────────────────────────────────
/** end of service estimate from the dated rule: service years, last wage, resignation share, unused annual leave, open advances */
create or replace function private.hr_eos(p_emp uuid, p_reason text, p_last date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e private.hr_employees; pay private.hr_employee_pay; r jsonb; start date; days int; yrs numeric; wage numeric := 0; award numeric := 0; share numeric := 1;
  t jsonb; leave_days numeric := 0; leave_pay numeric := 0; owed numeric := 0; notes text[] := '{}'; first5 numeric; after5 numeric; ver boolean;
begin
  select * into e from private.hr_employees where id = p_emp; select * into pay from private.hr_employee_pay where employee_id = p_emp;
  r := private.hr_rule('SA', 'end_of_service', p_last);
  select verified into ver from private.hr_country_rules where country = 'SA' and key = 'end_of_service' and valid_from <= p_last order by valid_from desc limit 1;
  start := coalesce(e.start_date, e.hire_date);
  if start is null then return jsonb_build_object('error', 'لا تاريخ مباشرة في ملف الموظف'); end if;
  if pay.employee_id is null then return jsonb_build_object('error', 'لا بيانات راتب للموظف'); end if;
  days := greatest(p_last - start + 1, 0); yrs := round(days / 365.0, 4);
  wage := coalesce(pay.basic,0) + coalesce(pay.housing,0) + coalesce(pay.transport,0) + coalesce((select sum((x ->> 'amount')::numeric) from jsonb_array_elements(coalesce(pay.other,'[]'::jsonb)) x where (x ->> 'amount') ~ '^\d+(\.\d+)?$'), 0);
  first5 := coalesce((r ->> 'first_5_years_months_per_year')::numeric, 0.5); after5 := coalesce((r ->> 'after_5_years_months_per_year')::numeric, 1);
  award := wage * (least(yrs, 5) * first5 + greatest(yrs - 5, 0) * after5);
  if r -> 'no_award_reasons' ? p_reason then share := 0; notes := array_append(notes, 'لا مكافأة لهذا السبب حسب القاعدة');
  elsif p_reason = 'resignation' then
    share := 0;
    for t in select * from jsonb_array_elements(coalesce(r -> 'resign_tiers', '[]'::jsonb)) loop
      if yrs >= (t ->> 0)::numeric then share := (t ->> 1)::numeric; end if;
    end loop;
    notes := array_append(notes, 'استقالة بعد ' || round(yrs, 2) || ' سنة: نسبة ' || round(share * 100) || '%');
  end if;
  award := round(award * share, 2);
  select coalesce(sum(l.days), 0) into leave_days from private.hr_leave_ledger l join private.hr_leave_types ty on ty.id = l.type_id
   where l.employee_id = p_emp and ty.code = 'annual' and l.year = extract(year from p_last)::int;
  leave_days := greatest(leave_days, 0); leave_pay := round(wage / 30 * leave_days, 2);
  select coalesce(sum(i.amount), 0) into owed from private.hr_installments i join private.hr_advances v on v.id = i.advance_id where v.employee_id = p_emp and i.status in ('due','in_run');
  if coalesce(ver, false) is not true then notes := array_append(notes, 'القاعدة غير موثقة مع النص الرسمي: المبلغ تقدير يراجع'); end if;
  return jsonb_build_object('start', start, 'last_day', p_last, 'service_days', days, 'years', round(yrs, 2), 'wage', wage, 'share', share,
    'award', award, 'leave_days', leave_days, 'leave_pay', leave_pay, 'advances_owed', owed, 'net', round(award + leave_pay - owed, 2),
    'rule', jsonb_build_object('first5', first5, 'after5', after5), 'notes', to_jsonb(notes));
end $$;

create or replace function public.platform_hr_offboard_start(p_token text, p_employee uuid, p_reason text, p_last date, p_notice date default null, p_note text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; r private.hr_offboarding; ck jsonb;
begin
  if not private.pf_can(a, 'hr.offboard') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = p_employee;
  if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if e.status not in ('probation','active','on_leave','suspended') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الموظف ليس على رأس العمل'); end if;
  if p_last is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'آخر يوم عمل مطلوب'); end if;
  ck := jsonb_build_array(
    jsonb_build_object('key','custody','label','استلام كل العهد','auto',true,'done',false),
    jsonb_build_object('key','attendance','label','اعتماد الحضور حتى آخر يوم','done',false),
    jsonb_build_object('key','advances','label','تسوية السلف والقروض','auto',true,'done',false),
    jsonb_build_object('key','handover','label','تسليم العمل والمستندات','done',false),
    jsonb_build_object('key','account','label','إيقاف حساب الدخول للمنصة','done',false),
    jsonb_build_object('key','interview','label','مقابلة الخروج (اختيارية)','optional',true,'done',false));
  insert into private.hr_offboarding (est_id, employee_id, reason, notice_date, last_day, note, checklist, created_by)
  values (e.est_id, e.id, p_reason, p_notice, p_last, nullif(trim(p_note),''), ck, a ->> 'id') returning * into r;
  perform private.pf_audit(a, 'offboard_start', 'employee', e.id::text, e.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'يوجد إنهاء خدمة مفتوح لهذا الموظف');
        when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات غير صحيحة');
end $$;

create or replace function public.platform_hr_offboarding(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not (private.pf_can(a, 'hr.offboard') or private.pf_can(a, 'hr.view')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('employee', e.full_name, 'employee_no', e.employee_no, 'branch', e.branch, 'emp_status', e.status,
      'open_custody', (select count(*) from private.hr_custody c where c.employee_id = e.id and c.returned_on is null),
      'open_advances', (select coalesce(sum(i.amount),0) from private.hr_installments i join private.hr_advances v on v.id = i.advance_id where v.employee_id = e.id and i.status in ('due','in_run')),
      'pay_hidden', not private.pf_can(a, 'hr.pay.view')) order by o.created_at desc)
    from private.hr_offboarding o join private.hr_employees e on e.id = o.employee_id
    where (p_est is null or o.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb));
end $$;

/** tick a checklist line; custody and advances tick only when nothing is left open */
create or replace function public.platform_hr_offboard_check(p_token text, p_id uuid, p_key text, p_done boolean, p_note text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); o private.hr_offboarding; e private.hr_employees; i int;
begin
  if not private.pf_can(a, 'hr.offboard') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into o from private.hr_offboarding where id = p_id for update; if o.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into e from private.hr_employees where id = o.employee_id; if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if o.status <> 'open' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بعد الاعتماد لا تتغير القائمة'); end if;
  if p_done and p_key = 'custody' and exists (select 1 from private.hr_custody where employee_id = o.employee_id and returned_on is null) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'ما زالت عهدة مع الموظف'); end if;
  if p_done and p_key = 'advances' and exists (select 1 from private.hr_installments i join private.hr_advances v on v.id = i.advance_id where v.employee_id = o.employee_id and i.status in ('due','in_run')) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'أقساط متبقية: تُسدد أو تُخصم من المخالصة وتُسجل سداداً مبكراً'); end if;
  select (x.ord - 1) into i from jsonb_array_elements(o.checklist) with ordinality x(v, ord) where x.v ->> 'key' = p_key;
  if i is null then return json_build_object('ok', false, 'code', 'invalid'); end if;
  update private.hr_offboarding set checklist = jsonb_set(checklist, array[i::text], (checklist -> i) || jsonb_build_object('done', p_done, 'by', a ->> 'id', 'at', now(), 'note', nullif(trim(p_note),''))) where id = p_id;
  perform private.pf_audit(a, 'offboard_check', 'employee', o.employee_id::text, o.est_id, jsonb_build_object('key', p_key, 'done', p_done));
  return json_build_object('ok', true);
end $$;

create or replace function public.platform_hr_offboard_settle(p_token text, p_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); o private.hr_offboarding; e private.hr_employees; s jsonb;
begin
  if not (private.pf_can(a, 'hr.offboard') and private.pf_can(a, 'hr.pay.view')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into o from private.hr_offboarding where id = p_id for update; if o.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into e from private.hr_employees where id = o.employee_id; if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if o.status <> 'open' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بعد الاعتماد لا تتغير المخالصة'); end if;
  s := private.hr_eos(o.employee_id, o.reason, o.last_day);
  if s ? 'error' then return json_build_object('ok', false, 'code', 'invalid', 'message', s ->> 'error'); end if;
  update private.hr_offboarding set settlement = s, settled_at = now() where id = p_id;
  perform private.pf_audit(a, 'offboard_settle', 'employee', o.employee_id::text, o.est_id, s);
  return json_build_object('ok', true, 'data', s);
end $$;

/** approve (a second person, every required line done, settlement worked out) then close: the employee's state changes with a log line */
create or replace function public.platform_hr_offboard_step(p_token text, p_id uuid, p_action text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); o private.hr_offboarding; e private.hr_employees; to_st text;
begin
  select * into o from private.hr_offboarding where id = p_id for update; if o.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into e from private.hr_employees where id = o.employee_id for update; if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_action = 'approve' then
    if not private.pf_can(a, 'hr.offboard.approve') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if o.status <> 'open' then return json_build_object('ok', false, 'code', 'invalid'); end if;
    if o.created_by = a ->> 'id' and a ->> 'kind' <> 'owner' then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'من بدأ الإجراء لا يعتمده'); end if;
    if exists (select 1 from jsonb_array_elements(o.checklist) x where not coalesce((x ->> 'optional')::boolean, false) and not coalesce((x ->> 'done')::boolean, false)) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بنود المخالصة لم تكتمل'); end if;
    if o.settlement is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'احسب المستحقات أولاً'); end if;
    update private.hr_offboarding set status = 'approved', approved_at = now(), approved_by = a ->> 'id' where id = p_id;
  elsif p_action = 'close' then
    if not private.pf_can(a, 'hr.offboard.approve') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if o.status <> 'approved' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'يُغلق بعد الاعتماد'); end if;
    if o.last_day > current_date then return json_build_object('ok', false, 'code', 'invalid', 'message', 'يُغلق بعد آخر يوم عمل'); end if;
    to_st := case when o.reason = 'resignation' then 'resigned' else 'terminated' end;
    if not private.hr_status_ok(e.status, to_st) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'حالة الموظف الحالية لا تسمح'); end if;
    update private.hr_employees set status = to_st, updated_at = now(), updated_by = a ->> 'id' where id = e.id;
    insert into private.hr_status_log (employee_id, from_status, to_status, reason, effective_date, by_actor) values (e.id, e.status, to_st, 'إنهاء خدمة: ' || o.reason || coalesce(' - ' || o.note, ''), o.last_day, a ->> 'id');
    update private.hr_offboarding set status = 'closed', closed_at = now(), closed_by = a ->> 'id' where id = p_id;
  elsif p_action = 'cancel' then
    if not private.pf_can(a, 'hr.offboard') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if o.status not in ('open','approved') then return json_build_object('ok', false, 'code', 'invalid'); end if;
    update private.hr_offboarding set status = 'cancelled' where id = p_id;
  else return json_build_object('ok', false, 'code', 'invalid'); end if;
  perform private.pf_audit(a, 'offboard_' || p_action, 'employee', o.employee_id::text, o.est_id, jsonb_build_object('offboarding', p_id));
  return json_build_object('ok', true);
end $$;

revoke all on function private.hr_eos(uuid,text,date) from public, anon, authenticated;
revoke all on function public.platform_hr_assets(text,text), public.platform_hr_asset_save(text,jsonb), public.platform_hr_custody(text,uuid,text,uuid,text,text,date),
  public.platform_hr_cases(text,text,uuid), public.platform_hr_case_save(text,jsonb), public.platform_hr_case_reply(text,uuid,text), public.platform_hr_case_decide(text,uuid,text,numeric,text),
  public.platform_hr_offboard_start(text,uuid,text,date,date,text), public.platform_hr_offboarding(text,text), public.platform_hr_offboard_check(text,uuid,text,boolean,text),
  public.platform_hr_offboard_settle(text,uuid), public.platform_hr_offboard_step(text,uuid,text) from public, anon;
grant execute on function public.platform_hr_assets(text,text), public.platform_hr_asset_save(text,jsonb), public.platform_hr_custody(text,uuid,text,uuid,text,text,date),
  public.platform_hr_cases(text,text,uuid), public.platform_hr_case_save(text,jsonb), public.platform_hr_case_reply(text,uuid,text), public.platform_hr_case_decide(text,uuid,text,numeric,text),
  public.platform_hr_offboard_start(text,uuid,text,date,date,text), public.platform_hr_offboarding(text,text), public.platform_hr_offboard_check(text,uuid,text,boolean,text),
  public.platform_hr_offboard_settle(text,uuid), public.platform_hr_offboard_step(text,uuid,text) to authenticated;
