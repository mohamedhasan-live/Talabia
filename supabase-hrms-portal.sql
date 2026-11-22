-- HRMS phase 8 (1.7.427): employee portal, manager view, alerts, reports, HR audit log viewer.
-- Read-only functions (no new tables). Every figure is worked out from the records; nothing is stored or invented.

/** the signed-in person's own HR view: his file basics, balances, requests, payslips of approved / paid runs, custody, cases, reviews, trainings, last 14 days */
create or replace function public.platform_hr_me(p_token text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); y int := extract(year from current_date)::int;
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if me.id is null then return json_build_object('ok', true, 'data', json_build_object('linked', false)); end if;
  return json_build_object('ok', true, 'data', json_build_object('linked', true,
    'employee', jsonb_build_object('id', me.id, 'full_name', me.full_name, 'employee_no', me.employee_no, 'branch', me.branch, 'job_title', me.job_title, 'status', me.status, 'start_date', coalesce(me.start_date, me.hire_date),
       'id_expiry', me.id_expiry, 'manager', (select m.full_name from private.hr_employees m where m.id = me.manager_id)),
    'balances', coalesce((select jsonb_agg(jsonb_build_object('type', t.name, 'balance', private.hr_balance(me.id, t.id, y)) order by t.name) from private.hr_leave_types t where t.est_id = me.est_id and t.active and t.uses_balance), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'no', r.no, 'kind', r.kind, 'status', r.status, 'payload', r.payload, 'submitted_at', r.submitted_at) order by r.submitted_at desc) from (select * from private.hr_requests where employee_id = me.id order by submitted_at desc limit 20) r), '[]'::jsonb),
    'payslips', coalesce((select jsonb_agg(jsonb_build_object('run', jsonb_build_object('period', ru.period, 'status', ru.status), 'line', to_jsonb(l) - 'inputs' || jsonb_build_object('employee', me.full_name, 'employee_no', me.employee_no)) order by ru.period desc)
        from private.hr_payroll_lines l join private.hr_payroll_runs ru on ru.id = l.run_id where l.employee_id = me.id and ru.status in ('approved','paid')), '[]'::jsonb),
    'custody', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'code', x.code, 'given_on', c.given_on)) from private.hr_custody c join private.hr_assets x on x.id = c.asset_id where c.employee_id = me.id and c.returned_on is null), '[]'::jsonb),
    'cases', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'no', c.no, 'kind', c.kind, 'title', c.title, 'status', c.status, 'decision', c.decision, 'reply', c.employee_reply) order by c.created_at desc) from private.hr_cases c where c.employee_id = me.id and c.status <> 'cancelled'), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'cycle', y2.name, 'cycle_id', y2.id, 'status', r.status, 'score', r.score, 'open', y2.status = 'open')) from private.hr_reviews r join private.hr_review_cycles y2 on y2.id = r.cycle_id where r.employee_id = me.id and y2.status <> 'draft'), '[]'::jsonb),
    'trainings', coalesce((select jsonb_agg(jsonb_build_object('title', t.title, 'status', x.status, 'expires_on', x.expires_on, 'starts_on', t.starts_on)) from private.hr_training_enrol x join private.hr_trainings t on t.id = x.training_id where x.employee_id = me.id), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('date', d.work_date, 'state', d.state, 'late', d.late_min, 'worked', d.worked_min, 'in', d.first_in, 'out', d.last_out) order by d.work_date desc) from private.hr_att_days d where d.employee_id = me.id and d.work_date >= current_date - 14), '[]'::jsonb)));
end $$;

/** a manager's direct reports: who is in today, what waits for his decision, reviews to do, papers that end soon */
create or replace function public.platform_hr_team(p_token text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if me.id is null then return json_build_object('ok', true, 'data', json_build_object('linked', false, 'team', '[]'::json)); end if;
  return json_build_object('ok', true, 'data', json_build_object('linked', true,
    'team', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name, 'job_title', e.job_title, 'branch', e.branch, 'status', e.status,
        'today', (select jsonb_build_object('state', d.state, 'in', d.first_in, 'late', d.late_min) from private.hr_att_days d where d.employee_id = e.id and d.work_date = current_date),
        'shift', (select jsonb_build_object('start', s.start_at, 'end', s.end_at, 'off', s.off) from private.hr_schedules s where s.employee_id = e.id and s.work_date = current_date),
        'on_leave', exists (select 1 from private.hr_requests r where r.employee_id = e.id and r.kind = 'leave' and r.status = 'approved' and current_date between (r.payload ->> 'from')::date and (r.payload ->> 'to')::date),
        'id_expiry', e.id_expiry, 'probation_end', e.probation_end) order by e.full_name)
      from private.hr_employees e where e.manager_id = me.id and e.status in ('new','probation','active','on_leave','suspended')), '[]'::jsonb),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'no', r.no, 'kind', r.kind, 'employee', e.full_name, 'submitted_at', r.submitted_at, 'payload', r.payload) order by r.submitted_at)
      from private.hr_requests r join private.hr_employees e on e.id = r.employee_id where r.status = 'pending' and private.hr_can_decide(a, r)), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'cycle_id', y.id, 'cycle', y.name, 'employee', e.full_name, 'status', r.status))
      from private.hr_reviews r join private.hr_review_cycles y on y.id = r.cycle_id join private.hr_employees e on e.id = r.employee_id where y.status = 'open' and e.manager_id = me.id and r.status in ('pending','self_done')), '[]'::jsonb)));
end $$;

/** alerts worked out now from the records (nothing stored): papers and contracts ending, probation ending, overdue requests, open payroll drafts, certificates ending, incomplete days */
create or replace function public.platform_hr_alerts(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); res jsonb := '[]'::jsonb;
begin
  if not private.pf_can(a, 'hr.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'paper', 'level', case when x.d < current_date then 'high' when x.d <= current_date + 14 then 'mid' else 'low' end, 'employee', e.full_name, 'employee_id', e.id, 'branch', e.branch, 'what', x.w, 'date', x.d) order by x.d)
    from private.hr_employees e cross join lateral (values ('الهوية / الإقامة', e.id_expiry), ('الجواز', e.passport_expiry), ('تصريح العمل', e.work_permit_expiry), ('التأمين الطبي', e.insurance_expiry)) x(w, d)
    where x.d is not null and x.d <= current_date + 45 and e.status in ('new','probation','active','on_leave','suspended') and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb);
  res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'contract', 'level', case when c.end_date <= current_date + 14 then 'high' else 'mid' end, 'employee', e.full_name, 'employee_id', e.id, 'branch', e.branch, 'what', 'نهاية العقد', 'date', c.end_date) order by c.end_date)
    from private.hr_contracts c join private.hr_employees e on e.id = c.employee_id where c.end_date between current_date - 7 and current_date + 60 and coalesce(c.status,'active') = 'active' and e.status in ('new','probation','active','on_leave','suspended') and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb);
  res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'probation', 'level', 'mid', 'employee', e.full_name, 'employee_id', e.id, 'branch', e.branch, 'what', 'نهاية فترة التجربة: قرار التثبيت', 'date', e.probation_end) order by e.probation_end)
    from private.hr_employees e where e.status = 'probation' and e.probation_end is not null and e.probation_end <= current_date + 21 and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb);
  res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'request', 'level', 'high', 'employee', e.full_name, 'employee_id', e.id, 'branch', e.branch, 'what', 'طلب رقم ' || r.no || ' متأخر في الاعتماد', 'date', r.submitted_at::date))
    from private.hr_requests r join private.hr_employees e on e.id = r.employee_id left join private.hr_flows f on f.est_id = r.est_id and f.kind = r.kind and f.active
    where r.status = 'pending' and r.updated_at < now() - make_interval(days => coalesce(f.escalate_days, 3)) and (p_est is null or r.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb);
  if private.pf_can(a, 'hr.pay.view') then
    res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'payroll', 'level', case when ru.period < to_char(current_date, 'YYYY-MM') then 'high' else 'low' end, 'what', 'مسيرة ' || ru.period || ' ' || case ru.status when 'draft' then 'لم تُعتمد' else 'لم تُصرف' end, 'branch', ru.branch, 'date', ru.computed_at::date))
      from private.hr_payroll_runs ru where ru.status in ('draft','approved') and (p_est is null or ru.est_id = p_est) and (ru.branch is null and (a ->> 'kind' = 'owner' or (a ->> 'all')::boolean) or ru.branch is not null and private.pf_in_scope(a, ru.est_id, ru.branch))), '[]'::jsonb);
  end if;
  res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'training', 'level', case when x.expires_on < current_date then 'high' else 'mid' end, 'employee', e.full_name, 'employee_id', e.id, 'branch', e.branch, 'what', 'شهادة ' || t.title, 'date', x.expires_on))
    from private.hr_training_enrol x join private.hr_trainings t on t.id = x.training_id join private.hr_employees e on e.id = x.employee_id
    where x.status = 'completed' and x.expires_on is not null and x.expires_on <= current_date + 30 and e.status in ('new','probation','active','on_leave','suspended') and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb);
  if private.pf_can(a, 'hr.att.view') then
    res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'attendance', 'level', 'low', 'employee', e.full_name, 'employee_id', e.id, 'branch', e.branch, 'what', 'يوم تسجيله ناقص', 'date', d.work_date))
      from private.hr_att_days d join private.hr_employees e on e.id = d.employee_id where d.state = 'incomplete' and not d.approved and d.work_date between current_date - 7 and current_date - 1 and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb);
  end if;
  return json_build_object('ok', true, 'data', res);
end $$;

/** reports over a period, inside the caller's scope: headcount, movement, attendance, leave, payroll cost, overtime */
create or replace function public.platform_hr_report(p_token text, p_kind text, p_from date, p_to date, p_branch text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); d jsonb;
begin
  if not private.pf_can(a, 'hr.reports') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الفترة غير صحيحة (حتى 400 يوم)'); end if;
  if p_kind = 'headcount' then
    select coalesce(jsonb_agg(jsonb_build_object('branch', x.branch, 'department', x.dept, 'status', x.status, 'count', x.n) order by x.branch, x.dept, x.status), '[]'::jsonb) into d
    from (select e.branch, coalesce(dp.name, e.department, '-') dept, e.status, count(*) n from private.hr_employees e left join private.hr_departments dp on dp.id = e.department_id
          where e.status not in ('candidate','accepted','archived') and (p_branch is null or e.branch = p_branch) and private.pf_in_scope(a, e.est_id, e.branch) group by 1, 2, 3) x;
  elsif p_kind = 'movement' then
    select coalesce(jsonb_agg(jsonb_build_object('branch', x.branch, 'joined', x.j, 'left', x.l, 'headcount_end', x.h, 'turnover_pct', case when x.h + x.l > 0 then round(x.l * 100.0 / ((x.h + x.h + x.l - x.j) / 2.0), 1) end) order by x.branch), '[]'::jsonb) into d
    from (select e.branch,
            count(*) filter (where coalesce(e.start_date, e.hire_date) between p_from and p_to) j,
            count(*) filter (where exists (select 1 from private.hr_status_log s where s.employee_id = e.id and s.to_status in ('resigned','terminated') and s.effective_date between p_from and p_to)) l,
            count(*) filter (where coalesce(e.start_date, e.hire_date, '1900-01-01') <= p_to and e.status in ('new','probation','active','on_leave','suspended')) h
          from private.hr_employees e where (p_branch is null or e.branch = p_branch) and private.pf_in_scope(a, e.est_id, e.branch) and e.status not in ('candidate','accepted') group by 1) x;
  elsif p_kind = 'attendance' then
    if not private.pf_can(a, 'hr.att.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    select coalesce(jsonb_agg(jsonb_build_object('employee', x.full_name, 'branch', x.branch, 'days', x.days, 'present', x.pres, 'absent', x.abs, 'late_times', x.lt, 'late_min', x.lm, 'early_min', x.em, 'overtime_min', x.om, 'incomplete', x.inc) order by x.abs desc, x.lm desc), '[]'::jsonb) into d
    from (select e.full_name, e.branch, count(*) days, count(*) filter (where d2.state in ('present','late','early')) pres, count(*) filter (where d2.state = 'absent') abs, count(*) filter (where d2.late_min > 0) lt,
            coalesce(sum(d2.late_min),0) lm, coalesce(sum(d2.early_min),0) em, coalesce(sum(d2.overtime_min),0) om, count(*) filter (where d2.state = 'incomplete') inc
          from private.hr_att_days d2 join private.hr_employees e on e.id = d2.employee_id where d2.work_date between p_from and p_to and (p_branch is null or e.branch = p_branch) and private.pf_in_scope(a, e.est_id, e.branch) group by 1, 2) x;
  elsif p_kind = 'leave' then
    select coalesce(jsonb_agg(jsonb_build_object('employee', x.full_name, 'branch', x.branch, 'type', x.t, 'requests', x.n, 'days', x.days) order by x.full_name, x.t), '[]'::jsonb) into d
    from (select e.full_name, e.branch, coalesce(r.payload ->> 'type_name', '-') t, count(*) n, coalesce(sum((r.payload ->> 'days')::numeric), 0) days
          from private.hr_requests r join private.hr_employees e on e.id = r.employee_id
          where r.kind = 'leave' and r.status = 'approved' and (r.payload ->> 'from')::date <= p_to and (r.payload ->> 'to')::date >= p_from and (p_branch is null or e.branch = p_branch) and private.pf_in_scope(a, e.est_id, e.branch) group by 1, 2, 3) x;
  elsif p_kind = 'payroll' then
    if not private.pf_can(a, 'hr.pay.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    select coalesce(jsonb_agg(jsonb_build_object('period', x.period, 'branch', x.branch, 'employees', x.n, 'earnings', x.ea, 'deductions', x.de, 'net', x.ne, 'status', x.st) order by x.period, x.branch), '[]'::jsonb) into d
    from (select ru.period, l.branch, count(*) n, sum(l.earnings) ea, sum(l.deductions) de, sum(l.net) ne, string_agg(distinct ru.status, ',') st
          from private.hr_payroll_lines l join private.hr_payroll_runs ru on ru.id = l.run_id join private.hr_employees e on e.id = l.employee_id
          where ru.status in ('approved','paid') and ru.period between to_char(p_from, 'YYYY-MM') and to_char(p_to, 'YYYY-MM') and (p_branch is null or l.branch = p_branch) and private.pf_in_scope(a, e.est_id, e.branch) group by 1, 2) x;
  elsif p_kind = 'overtime' then
    if not private.pf_can(a, 'hr.att.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    select coalesce(jsonb_agg(jsonb_build_object('employee', x.full_name, 'branch', x.branch, 'days', x.n, 'overtime_hours', round(x.m / 60.0, 2), 'approved_hours', round(x.ma / 60.0, 2)) order by x.m desc), '[]'::jsonb) into d
    from (select e.full_name, e.branch, count(*) n, sum(d2.overtime_min) m, sum(d2.overtime_min) filter (where d2.approved) ma from private.hr_att_days d2 join private.hr_employees e on e.id = d2.employee_id
          where d2.overtime_min > 0 and d2.work_date between p_from and p_to and (p_branch is null or e.branch = p_branch) and private.pf_in_scope(a, e.est_id, e.branch) group by 1, 2) x;
  else return json_build_object('ok', false, 'code', 'invalid'); end if;
  return json_build_object('ok', true, 'data', d);
end $$;

/** the HR part of the audit log (who did what, when), newest first, with the actor's display name */
create or replace function public.platform_hr_audit(p_token text, p_from date default null, p_to date default null, p_entity text default null, p_id text default null, p_limit int default 200)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not (a ->> 'kind' = 'owner' or private.pf_can(a, 'hr.audit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'actor', coalesce(u.display_name, case when u.is_owner then 'المالك' end, left(l.actor, 8)), 'action', l.action, 'entity', l.entity, 'entity_id', l.entity_id,
        'employee', (select e.full_name from private.hr_employees e where l.entity = 'employee' and e.id::text = l.entity_id), 'details', l.details - 'iban' - 'id_number') order by l.at desc)
    from (select * from private.audit_log x where (p_from is null or x.at >= p_from) and (p_to is null or x.at < p_to + 1) and (p_entity is null or x.entity = p_entity) and (p_id is null or x.entity_id = p_id)
            and x.entity in ('asset','attendance','candidate','contract','country_rule','delegation','department','doc_type','document','document_file','employee','holiday','hr_flow','hr_request','job','leave_type','payroll_run','position','review_cycle','schedule','settings','shift','training')
          order by x.at desc limit least(greatest(coalesce(p_limit, 200), 1), 1000)) l
    left join private.talabia_users u on u.user_id::text = l.actor), '[]'::jsonb));
end $$;

revoke all on function public.platform_hr_me(text), public.platform_hr_team(text), public.platform_hr_alerts(text,text), public.platform_hr_report(text,text,date,date,text), public.platform_hr_audit(text,date,date,text,text,int) from public, anon;
grant execute on function public.platform_hr_me(text), public.platform_hr_team(text), public.platform_hr_alerts(text,text), public.platform_hr_report(text,text,date,date,text), public.platform_hr_audit(text,date,date,text,text,int) to authenticated;

-- ── 1.7.428: suggestions (rule-based, explained, never acted on by themselves) ─────────────
/** each suggestion says what was seen, why it matters and what a person might do; nothing changes until someone acts */
create or replace function public.platform_hr_insights(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); res jsonb := '[]'::jsonb; n int;
begin
  if not private.pf_can(a, 'hr.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if private.pf_can(a, 'hr.pay.view') then
    select count(*) into n from private.hr_employees e where e.status in ('new','probation','active','on_leave','suspended') and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)
      and not exists (select 1 from private.hr_employee_pay p where p.employee_id = e.id and coalesce(p.basic,0) > 0);
    if n > 0 then res := res || jsonb_build_object('kind', 'setup', 'seen', n || ' موظف بلا راتب أساسي مسجل', 'why', 'لن يدخلوا مسيرة الرواتب ولن تُحسب لهم مستحقات نهاية الخدمة', 'do', 'أكملها من شاشة إكمال الملفات', 'tab', 'hrfill'); end if;
  end if;
  select count(*) into n from private.hr_employees e where e.status in ('new','probation','active','on_leave','suspended') and e.manager_id is null and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch);
  if n > 0 then res := res || jsonb_build_object('kind', 'setup', 'seen', n || ' موظف بلا مدير مباشر', 'why', 'خطوة المدير المباشر في الطلبات تُتخطى لهم، ولا يظهرون في فريقي لأحد', 'do', 'حدده من شاشة إكمال الملفات', 'tab', 'hrfill'); end if;
  select count(*) into n from private.hr_employees e where e.status in ('new','probation','active','on_leave','suspended') and e.user_id is null and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch);
  if n > 0 then res := res || jsonb_build_object('kind', 'setup', 'seen', n || ' موظف بلا حساب دخول مربوط', 'why', 'لا يستطيعون تقديم طلباتهم أو رؤية قسائمهم بأنفسهم', 'do', 'اربط حساب كل موظف بملفه إن كان له حساب', 'tab', 'hremps'); end if;
  if private.pf_can(a, 'hr.att.view') then
    res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'attendance', 'employee', x.full_name, 'employee_id', x.id, 'branch', x.branch,
        'seen', 'تأخر ' || x.lt || ' مرات (' || x.lm || ' دقيقة) في آخر 30 يوماً', 'why', 'نمط متكرر وليس حالة واحدة', 'do', 'تحقق من ملاءمة الوردية أو تحدث مع الموظف قبل أي إجراء', 'tab', 'hratt') order by x.lt desc)
      from (select e.id, e.full_name, e.branch, count(*) filter (where d.late_min > 0) lt, coalesce(sum(d.late_min),0) lm from private.hr_att_days d join private.hr_employees e on e.id = d.employee_id
            where d.work_date between current_date - 30 and current_date - 1 and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch) group by 1, 2, 3) x where x.lt >= 4), '[]'::jsonb);
    res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'attendance', 'employee', x.full_name, 'employee_id', x.id, 'branch', x.branch,
        'seen', 'غياب ' || x.ab || ' أيام في آخر 30 يوماً', 'why', 'الغياب المعتمد يُخصم من الراتب', 'do', 'راجع إن كان له عذر أو إجازة لم تُسجل قبل اعتماد الأيام', 'tab', 'hratt') order by x.ab desc)
      from (select e.id, e.full_name, e.branch, count(*) filter (where d.state = 'absent') ab from private.hr_att_days d join private.hr_employees e on e.id = d.employee_id
            where d.work_date between current_date - 30 and current_date - 1 and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch) group by 1, 2, 3) x where x.ab >= 2), '[]'::jsonb);
    res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'attendance', 'employee', x.full_name, 'employee_id', x.id, 'branch', x.branch,
        'seen', round(x.om / 60.0, 1) || ' ساعة إضافية في آخر 30 يوماً', 'why', 'تكلفة إضافية وإرهاق قد يؤثر على الجودة', 'do', 'راجع توزيع الورديات في الفرع', 'tab', 'hrsched') order by x.om desc)
      from (select e.id, e.full_name, e.branch, coalesce(sum(d.overtime_min),0) om from private.hr_att_days d join private.hr_employees e on e.id = d.employee_id
            where d.work_date between current_date - 30 and current_date - 1 and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch) group by 1, 2, 3) x where x.om >= 40 * 60), '[]'::jsonb);
  end if;
  res := res || coalesce((select jsonb_agg(jsonb_build_object('kind', 'leave', 'employee', e.full_name, 'employee_id', e.id, 'branch', e.branch,
      'seen', 'رصيد سنوي ' || b.bal || ' يوماً', 'why', 'رصيد كبير يُستحق عند نهاية الخدمة ويعني أن الموظف لم يأخذ راحة', 'do', 'خطط معه موعداً لإجازة', 'tab', 'hrleave'))
    from private.hr_employees e cross join lateral (select coalesce(sum(l.days),0) bal from private.hr_leave_ledger l join private.hr_leave_types t on t.id = l.type_id where l.employee_id = e.id and t.code = 'annual' and l.year = extract(year from current_date)::int) b
    where b.bal >= 30 and e.status in ('probation','active') and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb);
  return json_build_object('ok', true, 'data', res);
end $$;
revoke all on function public.platform_hr_insights(text,text) from public, anon;
grant execute on function public.platform_hr_insights(text,text) to authenticated;
