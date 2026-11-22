-- HRMS 1.7.438: resignation request starts offboarding; my clearance and my items on my page; shift swap applied on approval;
-- advance rescheduling; violation policy catalogue; the team's week. Additive; functions patched in place where noted.

create table if not exists private.hr_policies (
  id uuid primary key default gen_random_uuid(), est_id text not null, code text, title text not null,
  first_action text, second_action text, third_action text, amount numeric(14,2), active boolean not null default true,
  updated_at timestamptz not null default now(), updated_by text);
alter table private.hr_policies enable row level security;
alter table private.hr_cases add column if not exists policy_id uuid;

create or replace function public.platform_hr_policies(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(p) order by p.code nulls last, p.title) from private.hr_policies p where (p_est is null or p.est_id = p_est)), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_policy_save(p_token text, p_p jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_policies;
begin
  if not (private.pf_can(a, 'hr.settings') or private.pf_can(a, 'hr.cases.decide')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_p ->> 'title'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'المخالفة مطلوبة'); end if;
  if nullif(p_p ->> 'id','') is null then
    insert into private.hr_policies (est_id, code, title, first_action, second_action, third_action, amount, active, updated_by)
    values (p_p ->> 'est_id', nullif(trim(p_p ->> 'code'),''), trim(p_p ->> 'title'), nullif(trim(p_p ->> 'first_action'),''), nullif(trim(p_p ->> 'second_action'),''), nullif(trim(p_p ->> 'third_action'),''), nullif(p_p ->> 'amount','')::numeric, coalesce((p_p ->> 'active')::boolean, true), a ->> 'id') returning * into r;
  else
    update private.hr_policies set code = nullif(trim(p_p ->> 'code'),''), title = trim(p_p ->> 'title'), first_action = nullif(trim(p_p ->> 'first_action'),''), second_action = nullif(trim(p_p ->> 'second_action'),''),
      third_action = nullif(trim(p_p ->> 'third_action'),''), amount = nullif(p_p ->> 'amount','')::numeric, active = coalesce((p_p ->> 'active')::boolean, active), updated_at = now(), updated_by = a ->> 'id' where id = (p_p ->> 'id')::uuid returning * into r;
    if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  perform private.pf_audit(a, 'policy_save', 'settings', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

/** how many decided violations of this policy the employee had in the last 12 months (to suggest the 1st / 2nd / 3rd action) */
create or replace function public.platform_hr_policy_count(p_token text, p_emp uuid, p_policy uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees;
begin
  select * into e from private.hr_employees where id = p_emp; if e.id is null or not ((private.pf_can(a, 'hr.cases') or private.pf_can(a, 'hr.view')) and private.pf_in_scope(a, e.est_id, e.branch)) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', (select count(*) from private.hr_cases c where c.employee_id = e.id and c.policy_id = p_policy and c.status = 'decided' and c.decided_at > now() - interval '12 months'));
end $$;

/** reschedule what is left of an advance into a new number of monthly installments from a period (the old due lines are cancelled) */
create or replace function public.platform_hr_advance_reschedule(p_token text, p_id uuid, p_count int, p_from text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); v private.hr_advances; e private.hr_employees; left_amt numeric; each numeric; i int; per date;
begin
  if not private.pf_can(a, 'hr.pay.approve') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into v from private.hr_advances where id = p_id for update; if v.id is null or v.status <> 'active' then return json_build_object('ok', false, 'code', 'invalid'); end if;
  select * into e from private.hr_employees where id = v.employee_id; if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_count is null or p_count < 1 or p_count > 60 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'عدد الأقساط من 1 إلى 60'); end if;
  if coalesce(p_from,'') !~ '^\d{4}-\d{2}$' or p_from < to_char(current_date, 'YYYY-MM') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'شهر البداية من الشهر الحالي فصاعداً'); end if;
  if exists (select 1 from private.hr_installments where advance_id = p_id and status = 'in_run') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'قسط في مسيرة مفتوحة'); end if;
  select coalesce(sum(amount),0) into left_amt from private.hr_installments where advance_id = p_id and status = 'due';
  if left_amt <= 0 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'لا متبقي'); end if;
  update private.hr_installments set status = 'cancelled' where advance_id = p_id and status = 'due';
  each := trunc(left_amt / p_count, 2); per := (p_from || '-01')::date;
  for i in 1..p_count loop
    insert into private.hr_installments (advance_id, period, amount, status) values (p_id, to_char(per + make_interval(months => i - 1), 'YYYY-MM'), case when i = p_count then left_amt - each * (p_count - 1) else each end, 'due');
  end loop;
  perform private.pf_audit(a, 'advance_reschedule', 'employee', e.id::text, e.est_id, jsonb_build_object('advance', p_id, 'left', left_amt, 'count', p_count, 'from', p_from));
  return json_build_object('ok', true, 'data', json_build_object('left', left_amt, 'each', each));
end $$;

/** approved exit starts offboarding (resignation, last day from the request); approved shift swap exchanges the two schedules of that day */
create or replace function private.hr_req_apply_more2(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r private.hr_requests; e private.hr_employees; o private.hr_employees; s1 private.hr_schedules; s2 private.hr_schedules; d date;
begin
  select * into r from private.hr_requests where id = p_id; select * into e from private.hr_employees where id = r.employee_id;
  if r.kind = 'exit' then
    if not exists (select 1 from private.hr_offboarding where employee_id = e.id and status in ('open','approved')) and e.status in ('probation','active','on_leave','suspended') then
      insert into private.hr_offboarding (est_id, employee_id, reason, notice_date, last_day, note, checklist, created_by)
      values (e.est_id, e.id, coalesce(nullif(r.payload ->> 'reason_kind',''),'resignation'), (r.submitted_at)::date, coalesce(nullif(r.payload ->> 'last_day','')::date, current_date + 30), 'من طلب رقم ' || r.no,
        jsonb_build_array(jsonb_build_object('key','custody','label','استلام كل العهد','auto',true,'done',false), jsonb_build_object('key','attendance','label','اعتماد الحضور حتى آخر يوم','done',false),
          jsonb_build_object('key','advances','label','تسوية السلف والقروض','auto',true,'done',false), jsonb_build_object('key','handover','label','تسليم العمل والمستندات','done',false),
          jsonb_build_object('key','account','label','إيقاف حساب الدخول للمنصة','done',false), jsonb_build_object('key','interview','label','مقابلة الخروج (اختيارية)','optional',true,'done',false)), 'system');
    end if;
  elsif r.kind = 'shift_swap' then
    d := nullif(r.payload ->> 'day','')::date; select * into o from private.hr_employees where id = nullif(r.payload ->> 'with_employee','')::uuid;
    if d is null or o.id is null then return; end if;
    select * into s1 from private.hr_schedules where employee_id = e.id and work_date = d; select * into s2 from private.hr_schedules where employee_id = o.id and work_date = d;
    if s1.id is null or s2.id is null then return; end if;
    update private.hr_schedules set shift_id = s2.shift_id, off = s2.off, start_at = s2.start_at, end_at = s2.end_at, break_minutes = s2.break_minutes, start2_at = s2.start2_at, end2_at = s2.end2_at, note = 'تبديل: طلب #' || r.no where id = s1.id;
    update private.hr_schedules set shift_id = s1.shift_id, off = s1.off, start_at = s1.start_at, end_at = s1.end_at, break_minutes = s1.break_minutes, start2_at = s1.start2_at, end2_at = s1.end2_at, note = 'تبديل: طلب #' || r.no where id = s2.id;
    perform private.hr_att_compute(e.id, d); perform private.hr_att_compute(o.id, d);
  end if;
end $$;

revoke all on function private.hr_req_apply_more2(uuid) from public, anon, authenticated;
revoke all on function public.platform_hr_policies(text,text), public.platform_hr_policy_save(text,jsonb), public.platform_hr_policy_count(text,uuid,uuid), public.platform_hr_advance_reschedule(text,uuid,int,text) from public, anon;
grant execute on function public.platform_hr_policies(text,text), public.platform_hr_policy_save(text,jsonb), public.platform_hr_policy_count(text,uuid,uuid), public.platform_hr_advance_reschedule(text,uuid,int,text) to authenticated;

-- patched in place: hr_req_apply calls hr_req_apply_more2; platform_hr_request_submit checks exit (last day) and shift_swap (day, the other
-- employee in the same branch, both scheduled that day); platform_hr_case_save keeps policy_id; platform_hr_me adds my_items (my one-off items
-- of the last 6 months) and my_exit (my open offboarding with its checklist); platform_hr_team adds week (7 days of schedules per report).
