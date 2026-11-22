-- HRMS 1.7.430: contracts in the HR section (draft, activate, renew as a new version, end with a reason) and contract templates.
-- Additive: new functions only; the old platform_contract_upsert stays for the old screens. A contract's text is filled from a
-- template in the page; templates are the establishment's own text (the starter one is marked for legal review).

create or replace function public.platform_hr_contracts(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); pv boolean := private.pf_can(a, 'hr.pay.view');
begin
  if not private.pf_can(a, 'hr.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg((to_jsonb(c) - case when pv then '' else 'salary' end - case when pv then '' else 'allowances' end) || jsonb_build_object(
      'employee', e.full_name, 'employee_no', e.employee_no, 'branch', e.branch, 'nationality', e.nationality, 'emp_status', e.status,
      'days_left', case when c.end_date is not null then c.end_date - current_date end,
      'state', case when c.status = 'active' and c.end_date is not null and c.end_date < current_date then 'expired' else c.status end, 'pay_hidden', not pv)
      order by (c.status in ('active','renewing','draft')) desc, c.end_date nulls last)
    from private.hr_contracts c join private.hr_employees e on e.id = c.employee_id
    where (p_est is null or c.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb));
end $$;

/** create or edit a draft; the number is given when left empty (C-2026-0001) */
create or replace function public.platform_hr_contract_save(p_token text, p_c jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; r private.hr_contracts; old private.hr_contracts; no text;
begin
  if not private.pf_can(a, 'hr.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if nullif(p_c ->> 'id','') is not null then
    select * into old from private.hr_contracts where id = (p_c ->> 'id')::uuid for update;
    if old.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    if old.status <> 'draft' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'يُعدَّل العقد وهو مسودة فقط، والساري يُجدَّد بنسخة جديدة'); end if;
  end if;
  select * into e from private.hr_employees where id = coalesce(old.employee_id, (p_c ->> 'employee_id')::uuid);
  if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if nullif(p_c ->> 'start_date','') is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'تاريخ البداية مطلوب'); end if;
  if (nullif(p_c ->> 'salary','') is not null or p_c ? 'allowances') and not private.pf_can(a, 'hr.pay.edit') then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'الراتب في العقد يحتاج صلاحية تعديل الرواتب'); end if;
  no := nullif(trim(p_c ->> 'contract_no'),'');
  if no is null and old.id is null then
    no := 'C-' || to_char(current_date, 'YYYY') || '-' || lpad((select count(*) + 1 from private.hr_contracts where est_id = e.est_id and created_at >= date_trunc('year', now()))::text, 4, '0');
  end if;
  if old.id is null then
    insert into private.hr_contracts (employee_id, est_id, contract_no, contract_type, start_date, end_date, status, notes, salary, allowances, hours_week, place, job_title, probation_days, version, template_id)
    values (e.id, e.est_id, no, coalesce(nullif(p_c ->> 'contract_type',''),'fixed'), (p_c ->> 'start_date')::date, nullif(p_c ->> 'end_date','')::date, 'draft', nullif(trim(p_c ->> 'notes'),''),
            nullif(p_c ->> 'salary','')::numeric, coalesce(p_c -> 'allowances', '[]'::jsonb), nullif(p_c ->> 'hours_week','')::numeric, nullif(trim(p_c ->> 'place'),''), coalesce(nullif(trim(p_c ->> 'job_title'),''), e.job_title),
            nullif(p_c ->> 'probation_days','')::int, 1, nullif(p_c ->> 'template_id','')::uuid) returning * into r;
  else
    update private.hr_contracts set contract_no = coalesce(no, contract_no), contract_type = coalesce(nullif(p_c ->> 'contract_type',''), contract_type), start_date = (p_c ->> 'start_date')::date, end_date = nullif(p_c ->> 'end_date','')::date,
      notes = nullif(trim(p_c ->> 'notes'),''), salary = case when private.pf_can(a, 'hr.pay.edit') then nullif(p_c ->> 'salary','')::numeric else salary end,
      allowances = case when private.pf_can(a, 'hr.pay.edit') and p_c ? 'allowances' then p_c -> 'allowances' else allowances end, hours_week = nullif(p_c ->> 'hours_week','')::numeric, place = nullif(trim(p_c ->> 'place'),''),
      job_title = coalesce(nullif(trim(p_c ->> 'job_title'),''), job_title), probation_days = nullif(p_c ->> 'probation_days','')::int, template_id = nullif(p_c ->> 'template_id','')::uuid, updated_at = now() where id = old.id returning * into r;
  end if;
  perform private.pf_audit(a, 'contract_save', 'contract', r.id::text, e.est_id, to_jsonb(r) - 'salary' - 'allowances');
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'تحقق من التواريخ ومدة التجربة (حتى 180 يوماً)');
end $$;

/** activate a draft (one running contract per employee; a renewal replaces the one it renews), renew (a new draft version), end with a reason */
create or replace function public.platform_hr_contract_step(p_token text, p_id uuid, p_action text, p_reason text default null, p_date date default current_date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); c private.hr_contracts; e private.hr_employees; r private.hr_contracts;
begin
  if not private.pf_can(a, 'hr.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into c from private.hr_contracts where id = p_id for update; if c.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into e from private.hr_employees where id = c.employee_id; if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_action = 'activate' then
    if c.status <> 'draft' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'يُفعَّل المسودة فقط'); end if;
    if exists (select 1 from private.hr_contracts x where x.employee_id = c.employee_id and x.id <> c.id and x.status = 'active' and x.id is distinct from c.renewed_from) then
      return json_build_object('ok', false, 'code', 'invalid', 'message', 'للموظف عقد ساري: جدّده أو أنهه أولاً'); end if;
    update private.hr_contracts set status = 'active', updated_at = now() where id = c.id returning * into r;
    if c.renewed_from is not null then update private.hr_contracts set status = 'renewed', updated_at = now() where id = c.renewed_from and status in ('active','renewing'); end if;
  elsif p_action = 'renew' then
    if c.status not in ('active','expired') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'يُجدَّد العقد الساري أو المنتهي'); end if;
    if exists (select 1 from private.hr_contracts x where x.renewed_from = c.id and x.status = 'draft') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'توجد مسودة تجديد لهذا العقد'); end if;
    insert into private.hr_contracts (employee_id, est_id, contract_no, contract_type, start_date, end_date, status, renewed_from, notes, salary, allowances, hours_week, place, job_title, probation_days, version, template_id)
    values (c.employee_id, c.est_id, c.contract_no, c.contract_type, coalesce(c.end_date + 1, current_date), case when c.end_date is not null then (c.end_date + 1 + (c.end_date - c.start_date)) end, 'draft', c.id, null,
            c.salary, c.allowances, c.hours_week, c.place, c.job_title, null, coalesce(c.version, 1) + 1, c.template_id) returning * into r;
    update private.hr_contracts set status = 'renewing', updated_at = now() where id = c.id and status = 'active';
  elsif p_action = 'end' then
    if c.status not in ('active','renewing','draft') then return json_build_object('ok', false, 'code', 'invalid'); end if;
    if coalesce(trim(p_reason),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'السبب مطلوب'); end if;
    update private.hr_contracts set status = 'terminated', ended_at = coalesce(p_date, current_date), end_reason = trim(p_reason), updated_at = now() where id = c.id returning * into r;
  else return json_build_object('ok', false, 'code', 'invalid'); end if;
  perform private.pf_audit(a, 'contract_' || p_action, 'contract', c.id::text, c.est_id, jsonb_build_object('employee', e.full_name, 'reason', p_reason, 'new', case when p_action = 'renew' then r.id end));
  return json_build_object('ok', true, 'data', to_jsonb(r) - 'salary' - 'allowances');
end $$;

create or replace function public.platform_hr_templates(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not private.pf_can(a, 'hr.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(t) order by t.name) from private.hr_contract_templates t where (p_est is null or t.est_id = p_est)), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_template_save(p_token text, p_t jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_contract_templates;
begin
  if not (private.pf_can(a, 'hr.settings') or private.pf_can(a, 'hr.edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_t ->> 'name'),'') = '' or coalesce(trim(p_t ->> 'body'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الاسم والنص مطلوبان'); end if;
  if nullif(p_t ->> 'id','') is null then
    insert into private.hr_contract_templates (est_id, name, body, active, updated_by) values (p_t ->> 'est_id', trim(p_t ->> 'name'), p_t ->> 'body', coalesce((p_t ->> 'active')::boolean, true), a ->> 'id') returning * into r;
  else
    update private.hr_contract_templates set name = trim(p_t ->> 'name'), body = p_t ->> 'body', active = coalesce((p_t ->> 'active')::boolean, active), updated_at = now(), updated_by = a ->> 'id' where id = (p_t ->> 'id')::uuid returning * into r;
    if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  perform private.pf_audit(a, 'template_save', 'contract', r.id::text, r.est_id, jsonb_build_object('name', r.name));
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

revoke all on function public.platform_hr_contracts(text,text), public.platform_hr_contract_save(text,jsonb), public.platform_hr_contract_step(text,uuid,text,text,date), public.platform_hr_templates(text,text), public.platform_hr_template_save(text,jsonb) from public, anon;
grant execute on function public.platform_hr_contracts(text,text), public.platform_hr_contract_save(text,jsonb), public.platform_hr_contract_step(text,uuid,text,text,date), public.platform_hr_templates(text,text), public.platform_hr_template_save(text,jsonb) to authenticated;
