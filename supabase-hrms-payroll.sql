-- KAYO HRMS phase 5: payroll, advances and loans, one-off adjustments, country rules.
-- Money is numeric(14,2), every amount rounded to 2 places where it is made. A run is computed as a draft (recomputed
-- freely), approved (frozen: each line keeps its inputs and its breakdown) and marked paid (installments settle then).
-- One run per establishment, period and branch scope. Legal figures live in hr_country_rules with source and date.

create table if not exists private.hr_country_rules (
  id uuid primary key default gen_random_uuid(),
  country text not null, key text not null, value jsonb not null,
  valid_from date not null default '2000-01-01', source text, verified boolean not null default false,
  updated_at timestamptz not null default now(), updated_by text,
  unique (country, key, valid_from));

create table if not exists private.hr_adjustments (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  kind text not null check (kind in ('earning','deduction')),
  label text not null,
  amount numeric(14,2) not null check (amount > 0),
  reason text not null,
  source text not null default 'manual' check (source in ('manual','reward','penalty','commission','settlement')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  run_id uuid,
  created_at timestamptz not null default now(), created_by text, decided_by text, decided_at timestamptz);
create index if not exists hr_adjustments_ix on private.hr_adjustments (employee_id, period, status);

create table if not exists private.hr_advances (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  request_id uuid unique,
  kind text not null check (kind in ('advance','loan')),
  amount numeric(14,2) not null check (amount > 0),
  installments int not null check (installments between 1 and 60),
  start_period text not null check (start_period ~ '^\d{4}-\d{2}$'),
  status text not null default 'active' check (status in ('active','settled','cancelled')),
  created_at timestamptz not null default now(), created_by text);

create table if not exists private.hr_installments (
  id uuid primary key default gen_random_uuid(),
  advance_id uuid not null references private.hr_advances(id) on delete restrict,
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  amount numeric(14,2) not null check (amount > 0),
  status text not null default 'due' check (status in ('due','in_run','paid','early','cancelled')),
  run_id uuid, paid_at timestamptz,
  unique (advance_id, period));

create table if not exists private.hr_payroll_runs (
  id uuid primary key default gen_random_uuid(),
  no bigint generated always as identity,
  est_id text not null,
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  branch text,
  status text not null default 'draft' check (status in ('draft','approved','paid','cancelled')),
  totals jsonb not null default '{}'::jsonb,
  notes text,
  created_at timestamptz not null default now(), created_by text,
  computed_at timestamptz, approved_at timestamptz, approved_by text, paid_at timestamptz, paid_by text);
create unique index if not exists hr_payroll_runs_one_uq on private.hr_payroll_runs (est_id, period, coalesce(branch,'')) where status <> 'cancelled';

create table if not exists private.hr_payroll_lines (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references private.hr_payroll_runs(id) on delete cascade,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  branch text,
  basic numeric(14,2) not null default 0,
  earnings numeric(14,2) not null default 0,
  deductions numeric(14,2) not null default 0,
  net numeric(14,2) not null default 0,
  items jsonb not null default '[]'::jsonb,           -- [{kind, code, label, amount, basis}]
  inputs jsonb not null default '{}'::jsonb,          -- what it was worked out from (frozen on approval)
  unique (run_id, employee_id));

alter table private.hr_country_rules enable row level security;
alter table private.hr_adjustments enable row level security;
alter table private.hr_advances enable row level security;
alter table private.hr_installments enable row level security;
alter table private.hr_payroll_runs enable row level security;
alter table private.hr_payroll_lines enable row level security;

-- Saudi figures as data to verify (verified = false until checked against the official text)
insert into private.hr_country_rules (country, key, value, source) values
  ('SA','overtime','{"factor":1.5,"hours_per_day":8,"days_per_month":30}','نظام العمل م107: أجر الساعة مضافاً إليه 50% من الأجر الأساسي. يُراجع'),
  ('SA','gosi','{"employee_pct_saudi":9.75,"employer_pct_saudi":11.75,"employer_pct_non_saudi":2,"base":"basic_housing","cap":45000,"enabled":false}','التأمينات الاجتماعية: نسب تقريبية تختلف للمشتركين الجدد. تُراجع وتُفعَّل يدوياً'),
  ('SA','absence','{"base":"basic","days_per_month":30}','سياسة: خصم أجر يوم الغياب المعتمد من الأساسي/30'),
  ('SA','end_of_service','{"first_5_years_months_per_year":0.5,"after_5_years_months_per_year":1,"base":"last_wage"}','نظام العمل م84 و85: نصف شهر عن كل سنة من الخمس الأولى وشهر عن كل سنة بعدها، وأحكام الاستقالة في م85. يُراجع')
on conflict do nothing;

-- ── helpers ────────────────────────────────────────────────────────────────

create or replace function private.hr_rule(p_country text, p_key text, p_on date default current_date) returns jsonb language sql stable set search_path = '' as $$
  select value from private.hr_country_rules where country = p_country and key = p_key and valid_from <= p_on order by valid_from desc limit 1; $$;

/** an approved advance or loan request becomes an advance with its installments from the next month */
create or replace function private.hr_req_apply_money(p_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r private.hr_requests; adv private.hr_advances; n int; each numeric; last numeric; i int; p date;
begin
  select * into r from private.hr_requests where id = p_id;
  if r.kind not in ('advance','loan') or exists (select 1 from private.hr_advances where request_id = p_id) then return; end if;
  n := greatest(1, coalesce((r.payload ->> 'installments')::int, 1));
  p := date_trunc('month', current_date)::date + interval '1 month';
  insert into private.hr_advances (est_id, employee_id, request_id, kind, amount, installments, start_period, created_by)
  values (r.est_id, r.employee_id, p_id, r.kind, r.amount, n, to_char(p, 'YYYY-MM'), 'system') returning * into adv;
  each := floor(r.amount / n * 100) / 100; last := r.amount - each * (n - 1);   -- the last one takes the cents, the sum is exact
  for i in 0 .. n - 1 loop
    insert into private.hr_installments (advance_id, period, amount) values (adv.id, to_char(p + make_interval(months => i), 'YYYY-MM'), case when i = n - 1 then last else each end);
  end loop;
end $$;

-- the engine's apply also covers money requests
do $m$ declare def text := pg_get_functiondef('private.hr_req_apply(uuid)'::regprocedure);
begin
  if position('hr_req_apply_money' in def) = 0 then
    def := replace(def, '  select * into r from private.hr_requests where id = p_id;', '  select * into r from private.hr_requests where id = p_id;
  perform private.hr_req_apply_money(p_id);');
    execute def;
  end if;
end $m$;

/** one employee's line for a period, worked out from his pay data, approved attendance, approved leave, due
    installments and approved adjustments; nothing here is guessed: what is missing is left out and noted */
create or replace function private.hr_pay_line(p_emp uuid, p_period text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e private.hr_employees; pay private.hr_employee_pay; d0 date := (p_period || '-01')::date; d1 date := ((p_period || '-01')::date + interval '1 month' - interval '1 day')::date;
  items jsonb := '[]'::jsonb; ot jsonb := private.hr_rule('SA','overtime',d0); ab jsonb := private.hr_rule('SA','absence',d0); go jsonb := private.hr_rule('SA','gosi',d0);
  day_rate numeric; hour_rate numeric; absent int; ot_min int; unpaid numeric; x record; earn numeric := 0; ded numeric := 0; a numeric; notes jsonb := '[]'::jsonb; saudi boolean; base numeric;
begin
  select * into e from private.hr_employees where id = p_emp; select * into pay from private.hr_employee_pay where employee_id = p_emp;
  if pay.employee_id is null then return null; end if;
  day_rate := round(pay.basic / coalesce((ab ->> 'days_per_month')::numeric, 30), 4);
  hour_rate := pay.basic / coalesce((ot ->> 'days_per_month')::numeric, 30) / coalesce((ot ->> 'hours_per_day')::numeric, 8);
  items := items || jsonb_build_object('kind','earning','code','basic','label','الراتب الأساسي','amount', pay.basic);
  if pay.housing > 0 then items := items || jsonb_build_object('kind','earning','code','housing','label','بدل السكن','amount', pay.housing); end if;
  if pay.transport > 0 then items := items || jsonb_build_object('kind','earning','code','transport','label','بدل النقل','amount', pay.transport); end if;
  for x in select * from jsonb_array_elements(coalesce(pay.other, '[]'::jsonb)) loop
    if coalesce((x.value ->> 'amount')::numeric, 0) > 0 then items := items || jsonb_build_object('kind','earning','code','other','label', coalesce(x.value ->> 'name','بدل'),'amount', round((x.value ->> 'amount')::numeric, 2)); end if;
  end loop;
  -- approved attendance only
  select count(*) filter (where state = 'absent'), coalesce(sum(overtime_min), 0) into absent, ot_min from private.hr_att_days where employee_id = p_emp and work_date between d0 and d1 and approved;
  if exists (select 1 from private.hr_att_days where employee_id = p_emp and work_date between d0 and d1 and not approved) then notes := notes || '"أيام حضور غير معتمدة لم تدخل"'::jsonb; end if;
  if absent > 0 then items := items || jsonb_build_object('kind','deduction','code','absence','label','غياب ' || absent || ' يوم','amount', round(day_rate * absent, 2), 'basis', absent || ' × ' || round(day_rate,2)); end if;
  if ot_min > 0 then items := items || jsonb_build_object('kind','earning','code','overtime','label','عمل إضافي ' || round(ot_min / 60.0, 2) || ' ساعة','amount', round(hour_rate * coalesce((ot ->> 'factor')::numeric, 1.5) * ot_min / 60.0, 2), 'basis', 'أجر الساعة ' || round(hour_rate,2) || ' × ' || coalesce(ot ->> 'factor','1.5')); end if;
  -- approved unpaid (or part paid) leave in the period
  select coalesce(sum(((1 - t.pay_pct / 100) * (select count(*) from generate_series(greatest((q.payload ->> 'from')::date, d0), least((q.payload ->> 'to')::date, d1), interval '1 day')))), 0) into unpaid
    from private.hr_requests q join private.hr_leave_types t on t.id = (q.payload ->> 'type_id')::uuid
   where q.employee_id = p_emp and q.kind = 'leave' and q.status = 'approved' and t.pay_pct < 100
     and (q.payload ->> 'from')::date <= d1 and (q.payload ->> 'to')::date >= d0;
  if unpaid > 0 then items := items || jsonb_build_object('kind','deduction','code','unpaid_leave','label','إجازة بدون أجر ' || unpaid || ' يوم','amount', round((pay.basic + pay.housing + pay.transport) / 30 * unpaid, 2)); end if;
  -- installments due
  for x in select i.id, i.amount, v.kind from private.hr_installments i join private.hr_advances v on v.id = i.advance_id where v.employee_id = p_emp and v.status = 'active' and i.period = p_period and i.status in ('due','in_run') loop
    items := items || jsonb_build_object('kind','deduction','code', x.kind, 'label', case when x.kind = 'loan' then 'قسط قرض' else 'قسط سلفة' end, 'amount', x.amount, 'ref', x.id);
  end loop;
  -- approved one-off adjustments
  for x in select * from private.hr_adjustments where employee_id = p_emp and period = p_period and status = 'approved' loop
    items := items || jsonb_build_object('kind', x.kind, 'code', x.source, 'label', x.label, 'amount', x.amount, 'ref', x.id);
  end loop;
  -- social insurance, only when switched on in the rules
  if coalesce((go ->> 'enabled')::boolean, false) then
    saudi := lower(coalesce(e.nationality,'')) in ('سعودي','سعودية','saudi','sa','ksa');
    base := least(pay.basic + pay.housing, coalesce((go ->> 'cap')::numeric, 45000));
    if saudi then items := items || jsonb_build_object('kind','deduction','code','gosi','label','التأمينات الاجتماعية','amount', round(base * (go ->> 'employee_pct_saudi')::numeric / 100, 2)); end if;
  end if;
  select coalesce(sum((j ->> 'amount')::numeric) filter (where j ->> 'kind' = 'earning'), 0), coalesce(sum((j ->> 'amount')::numeric) filter (where j ->> 'kind' = 'deduction'), 0) into earn, ded from jsonb_array_elements(items) j;
  return jsonb_build_object('basic', pay.basic, 'earnings', round(earn, 2), 'deductions', round(ded, 2), 'net', round(earn - ded, 2), 'items', items,
    'inputs', jsonb_build_object('pay', to_jsonb(pay) - 'iban' - 'bank', 'absent_days', absent, 'overtime_min', ot_min, 'unpaid_days', unpaid, 'rules', jsonb_build_object('overtime', ot, 'absence', ab, 'gosi', go), 'notes', notes));
end $$;

-- ── payroll ─────────────────────────────────────────────────────────────────

/** compute (or recompute) a draft run: one per establishment, period and branch scope; an approved one is never touched */
create or replace function public.platform_hr_payroll_compute(p_token text, p_est text, p_period text, p_branch text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); run private.hr_payroll_runs; e record; ln jsonb; n int := 0; missing int := 0;
begin
  if not private.pf_can(a, 'hr.pay.run') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_period !~ '^\d{4}-\d{2}$' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الفترة بصيغة 2026-11'); end if;
  if p_branch is not null and not private.pf_in_scope(a, p_est, p_branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_branch is null and not (a ->> 'kind' = 'owner' or (a ->> 'all')::boolean) then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'مسيرة المنشأة كلها تحتاج كل الفروع'); end if;
  select * into run from private.hr_payroll_runs where est_id = p_est and period = p_period and coalesce(branch,'') = coalesce(p_branch,'') and status <> 'cancelled' for update;
  if run.id is not null and run.status <> 'draft' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'المسيرة معتمدة، أي تغيير يكون بتسوية في الشهر التالي'); end if;
  if run.id is null then insert into private.hr_payroll_runs (est_id, period, branch, created_by) values (p_est, p_period, p_branch, a ->> 'id') returning * into run; end if;
  -- a branch run and the establishment run never pay the same person twice
  delete from private.hr_payroll_lines where run_id = run.id;
  update private.hr_installments set status = 'due', run_id = null where run_id = run.id and status = 'in_run';
  for e in select x.* from private.hr_employees x where x.est_id = p_est and (p_branch is null or x.branch = p_branch)
             and x.status in ('new','probation','active','on_leave','suspended')
             and coalesce(x.start_date, x.hire_date, '1900-01-01') <= ((p_period || '-01')::date + interval '1 month' - interval '1 day')::date
             and not exists (select 1 from private.hr_payroll_lines l join private.hr_payroll_runs r on r.id = l.run_id where l.employee_id = x.id and r.period = p_period and r.status <> 'cancelled' and r.id <> run.id) loop
    ln := private.hr_pay_line(e.id, p_period);
    if ln is null then missing := missing + 1; continue; end if;
    insert into private.hr_payroll_lines (run_id, employee_id, branch, basic, earnings, deductions, net, items, inputs)
    values (run.id, e.id, e.branch, (ln ->> 'basic')::numeric, (ln ->> 'earnings')::numeric, (ln ->> 'deductions')::numeric, (ln ->> 'net')::numeric, ln -> 'items', ln -> 'inputs');
    update private.hr_installments i set status = 'in_run', run_id = run.id from private.hr_advances v
     where v.id = i.advance_id and v.employee_id = e.id and i.period = p_period and i.status = 'due';
    n := n + 1;
  end loop;
  update private.hr_payroll_runs set computed_at = now(), totals = (select jsonb_build_object('employees', count(*), 'earnings', coalesce(sum(earnings),0), 'deductions', coalesce(sum(deductions),0), 'net', coalesce(sum(net),0), 'no_pay_data', missing) from private.hr_payroll_lines where run_id = run.id)
   where id = run.id returning * into run;
  perform private.pf_audit(a, 'payroll_compute', 'payroll_run', run.id::text, p_est, run.totals);
  return json_build_object('ok', true, 'data', to_jsonb(run));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'توجد مسيرة لنفس الفترة');
end $$;

create or replace function public.platform_hr_payroll_runs(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not (private.pf_can(a, 'hr.pay.view') or private.pf_can(a, 'hr.pay.run')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(r) order by r.period desc, r.no desc) from private.hr_payroll_runs r
    where (p_est is null or r.est_id = p_est) and (r.branch is null and (a ->> 'kind' = 'owner' or (a ->> 'all')::boolean) or r.branch is not null and private.pf_in_scope(a, r.est_id, r.branch))), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_payroll_lines(p_token text, p_run uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_payroll_runs;
begin
  if not private.pf_can(a, 'hr.pay.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into r from private.hr_payroll_runs where id = p_run; if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  return json_build_object('ok', true, 'data', json_build_object('run', to_jsonb(r), 'lines', coalesce((select jsonb_agg(to_jsonb(l) || jsonb_build_object('employee', e.full_name, 'employee_no', e.employee_no, 'iban', p.iban, 'bank', p.bank, 'pay_method', p.pay_method) order by e.full_name)
    from private.hr_payroll_lines l join private.hr_employees e on e.id = l.employee_id left join private.hr_employee_pay p on p.employee_id = l.employee_id
    where l.run_id = p_run and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb)));
end $$;

/** approve (freeze) or mark paid (installments settle, an advance with nothing left is settled); cancel a draft */
create or replace function public.platform_hr_payroll_step(p_token text, p_run uuid, p_action text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_payroll_runs;
begin
  select * into r from private.hr_payroll_runs where id = p_run for update; if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if p_action = 'approve' then
    if not private.pf_can(a, 'hr.pay.approve') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if r.status <> 'draft' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'تعتمد المسودة فقط'); end if;
    if r.created_by = a ->> 'id' and a ->> 'kind' <> 'owner' then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'من أعد المسيرة لا يعتمدها'); end if;
    if not exists (select 1 from private.hr_payroll_lines where run_id = p_run) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'المسيرة فارغة'); end if;
    update private.hr_payroll_runs set status = 'approved', approved_at = now(), approved_by = a ->> 'id' where id = p_run;
    update private.hr_adjustments x set run_id = p_run from private.hr_payroll_lines l where l.run_id = p_run and x.employee_id = l.employee_id and x.period = r.period and x.status = 'approved' and x.run_id is null;
  elsif p_action = 'paid' then
    if not private.pf_can(a, 'hr.pay.approve') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if r.status <> 'approved' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'يُصرف المعتمد فقط'); end if;
    update private.hr_payroll_runs set status = 'paid', paid_at = now(), paid_by = a ->> 'id' where id = p_run;
    update private.hr_installments set status = 'paid', paid_at = now() where run_id = p_run and status = 'in_run';
    update private.hr_advances v set status = 'settled' where v.status = 'active' and not exists (select 1 from private.hr_installments i where i.advance_id = v.id and i.status in ('due','in_run'));
  elsif p_action = 'cancel' then
    if not private.pf_can(a, 'hr.pay.run') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if r.status <> 'draft' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'تُلغى المسودة فقط'); end if;
    update private.hr_installments set status = 'due', run_id = null where run_id = p_run and status = 'in_run';
    update private.hr_payroll_runs set status = 'cancelled' where id = p_run;
  else return json_build_object('ok', false, 'code', 'invalid'); end if;
  perform private.pf_audit(a, 'payroll_' || p_action, 'payroll_run', p_run::text, r.est_id, r.totals);
  return json_build_object('ok', true);
end $$;

-- ── adjustments, advances, rules ───────────────────────────────────────────

create or replace function public.platform_hr_adjust_add(p_token text, p_a jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; r private.hr_adjustments;
begin
  if not private.pf_can(a, 'hr.pay.run') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = (p_a ->> 'employee_id')::uuid; if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_a ->> 'reason'),'') = '' or coalesce(trim(p_a ->> 'label'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'البند والسبب مطلوبان'); end if;
  insert into private.hr_adjustments (est_id, employee_id, period, kind, label, amount, reason, source, created_by)
  values (e.est_id, e.id, p_a ->> 'period', p_a ->> 'kind', trim(p_a ->> 'label'), round((p_a ->> 'amount')::numeric, 2), trim(p_a ->> 'reason'), coalesce(nullif(p_a ->> 'source',''),'manual'), a ->> 'id') returning * into r;
  perform private.pf_audit(a, 'adjust_add', 'employee', e.id::text, e.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات غير صحيحة');
end $$;

/** a one-off item waits for a second person's approval; a financial penalty never applies by itself */
create or replace function public.platform_hr_adjust_decide(p_token text, p_id uuid, p_approve boolean)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_adjustments;
begin
  if not private.pf_can(a, 'hr.pay.approve') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into r from private.hr_adjustments where id = p_id for update; if r.id is null or r.status <> 'pending' then return json_build_object('ok', false, 'code', 'invalid'); end if;
  if r.created_by = a ->> 'id' and a ->> 'kind' <> 'owner' then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'من أدخل البند لا يعتمده'); end if;
  update private.hr_adjustments set status = case when p_approve then 'approved' else 'rejected' end, decided_by = a ->> 'id', decided_at = now() where id = p_id;
  perform private.pf_audit(a, case when p_approve then 'adjust_approve' else 'adjust_reject' end, 'employee', r.employee_id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true);
end $$;

create or replace function public.platform_hr_pay_board(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', json_build_object(
    'adjustments', case when private.pf_can(a, 'hr.pay.view') then coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object('employee', e.full_name) order by x.created_at desc) from private.hr_adjustments x join private.hr_employees e on e.id = x.employee_id
       where (p_est is null or x.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch) and x.created_at > now() - interval '180 days'), '[]'::jsonb) else '[]'::jsonb end,
    'advances', coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object('employee', e.full_name,
         'paid', coalesce((select sum(i.amount) from private.hr_installments i where i.advance_id = v.id and i.status in ('paid','early')), 0),
         'left', coalesce((select sum(i.amount) from private.hr_installments i where i.advance_id = v.id and i.status in ('due','in_run')), 0),
         'next', (select min(i.period) from private.hr_installments i where i.advance_id = v.id and i.status = 'due')) order by v.created_at desc)
       from private.hr_advances v join private.hr_employees e on e.id = v.employee_id
       where (p_est is null or v.est_id = p_est) and ((private.pf_can(a, 'hr.pay.view') and private.pf_in_scope(a, e.est_id, e.branch)) or e.id = me.id)), '[]'::jsonb),
    'rules', case when private.pf_can(a, 'hr.pay.view') then coalesce((select jsonb_agg(to_jsonb(r) order by r.key) from private.hr_country_rules r), '[]'::jsonb) else '[]'::jsonb end));
end $$;

/** settle an advance early: the remaining installments are closed as paid outside payroll (recorded with a note) */
create or replace function public.platform_hr_advance_settle(p_token text, p_id uuid, p_note text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); v private.hr_advances; e private.hr_employees; n numeric;
begin
  if not private.pf_can(a, 'hr.pay.approve') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into v from private.hr_advances where id = p_id for update; if v.id is null or v.status <> 'active' then return json_build_object('ok', false, 'code', 'invalid'); end if;
  select * into e from private.hr_employees where id = v.employee_id; if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_note),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيان السداد مطلوب'); end if;
  if exists (select 1 from private.hr_installments where advance_id = p_id and status = 'in_run') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'قسط في مسيرة مفتوحة، أعد احتسابها أو ألغها أولاً'); end if;
  select coalesce(sum(amount),0) into n from private.hr_installments where advance_id = p_id and status = 'due';
  update private.hr_installments set status = 'early', paid_at = now() where advance_id = p_id and status = 'due';
  update private.hr_advances set status = 'settled' where id = p_id;
  perform private.pf_audit(a, 'advance_settle', 'employee', v.employee_id::text, v.est_id, jsonb_build_object('advance', p_id, 'amount', n, 'note', p_note));
  return json_build_object('ok', true, 'data', json_build_object('settled', n));
end $$;

create or replace function public.platform_hr_rule_save(p_token text, p_country text, p_key text, p_value jsonb, p_source text, p_verified boolean default false, p_from date default current_date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not private.pf_can(a, 'hr.settings') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_source),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'المصدر مطلوب'); end if;
  insert into private.hr_country_rules (country, key, value, valid_from, source, verified, updated_by) values (p_country, p_key, p_value, coalesce(p_from, current_date), trim(p_source), coalesce(p_verified,false), a ->> 'id')
  on conflict (country, key, valid_from) do update set value = excluded.value, source = excluded.source, verified = excluded.verified, updated_at = now(), updated_by = excluded.updated_by;
  perform private.pf_audit(a, 'rule', 'country_rule', p_country || ':' || p_key, null, jsonb_build_object('value', p_value, 'from', p_from, 'source', p_source));
  return json_build_object('ok', true);
end $$;

revoke all on function private.hr_pay_line(uuid,text), private.hr_req_apply_money(uuid), private.hr_rule(text,text,date), private.hr_req_apply(uuid) from public, anon, authenticated;
revoke all on function public.platform_hr_payroll_compute(text,text,text,text), public.platform_hr_payroll_runs(text,text), public.platform_hr_payroll_lines(text,uuid), public.platform_hr_payroll_step(text,uuid,text),
  public.platform_hr_adjust_add(text,jsonb), public.platform_hr_adjust_decide(text,uuid,boolean), public.platform_hr_pay_board(text,text), public.platform_hr_advance_settle(text,uuid,text), public.platform_hr_rule_save(text,text,text,jsonb,text,boolean,date) from public, anon;
grant execute on function public.platform_hr_payroll_compute(text,text,text,text), public.platform_hr_payroll_runs(text,text), public.platform_hr_payroll_lines(text,uuid), public.platform_hr_payroll_step(text,uuid,text),
  public.platform_hr_adjust_add(text,jsonb), public.platform_hr_adjust_decide(text,uuid,boolean), public.platform_hr_pay_board(text,text), public.platform_hr_advance_settle(text,uuid,text), public.platform_hr_rule_save(text,text,text,jsonb,text,boolean,date) to authenticated;
