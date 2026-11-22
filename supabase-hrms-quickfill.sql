-- HRMS 1.7.429: complete many files at once (direct manager, start date, basic / housing / transport).
-- Changes only the fields sent for each row; bank, IBAN, method and other allowances stay as they are. Each row is audited.

create or replace function public.platform_hr_gaps(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); pv boolean := private.pf_can(a, 'hr.pay.view');
begin
  if not private.pf_can(a, 'hr.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name, 'branch', e.branch, 'job_title', e.job_title, 'status', e.status,
      'manager_id', e.manager_id, 'start_date', coalesce(e.start_date, e.hire_date), 'linked', e.user_id is not null,
      'basic', case when pv then p.basic end, 'housing', case when pv then p.housing end, 'transport', case when pv then p.transport end, 'pay_hidden', not pv) order by e.branch nulls first, e.full_name)
    from private.hr_employees e left join private.hr_employee_pay p on p.employee_id = e.id
    where e.status in ('new','probation','active','on_leave','suspended') and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb));
end $$;

/** rows: [{id, manager_id?, start_date?, basic?, housing?, transport?}]; a key left out is not touched, "" clears manager_id only */
create or replace function public.platform_hr_quick_fill(p_token text, p_rows jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); x jsonb; e private.hr_employees; m private.hr_employees; cur uuid; depth int; n int := 0; refused jsonb := '[]'::jsonb; old jsonb; why text;
begin
  if not private.pf_can(a, 'hr.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then return json_build_object('ok', false, 'code', 'invalid'); end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    why := null;
    select * into e from private.hr_employees where id = (x ->> 'id')::uuid for update;
    if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then refused := refused || jsonb_build_object('id', x ->> 'id', 'why', 'خارج النطاق'); continue; end if;
    old := jsonb_build_object('manager_id', e.manager_id, 'start_date', e.start_date);
    if x ? 'manager_id' and nullif(x ->> 'manager_id','') is not null then
      select * into m from private.hr_employees where id = (x ->> 'manager_id')::uuid;
      if m.id is null or m.est_id <> e.est_id then why := 'المدير غير موجود في المنشأة';
      elsif m.id = e.id then why := 'لا يكون مديراً لنفسه';
      else cur := m.manager_id; depth := 0;
        while cur is not null and depth < 50 loop if cur = e.id then why := 'يصنع حلقة: المدير يتبع هذا الموظف'; exit; end if; select manager_id into cur from private.hr_employees where id = cur; depth := depth + 1; end loop;
      end if;
    end if;
    if why is null and x ? 'start_date' and nullif(x ->> 'start_date','') is not null and (x ->> 'start_date')::date > current_date + 365 then why := 'تاريخ المباشرة بعيد جداً'; end if;
    if why is null and (x ? 'basic' or x ? 'housing' or x ? 'transport') then
      if not private.pf_can(a, 'hr.pay.edit') then why := 'لا صلاحية لتعديل الرواتب';
      elsif exists (select 1 from jsonb_each_text(x) k where k.key in ('basic','housing','transport') and nullif(k.value,'') is not null and (k.value !~ '^\d+(\.\d+)?$' or k.value::numeric > 1000000)) then why := 'مبلغ غير صحيح'; end if;
    end if;
    if why is not null then refused := refused || jsonb_build_object('id', e.id, 'employee', e.full_name, 'why', why); continue; end if;
    update private.hr_employees set manager_id = case when x ? 'manager_id' then nullif(x ->> 'manager_id','')::uuid else manager_id end,
      start_date = case when x ? 'start_date' and nullif(x ->> 'start_date','') is not null then (x ->> 'start_date')::date else start_date end, updated_at = now(), updated_by = a ->> 'id' where id = e.id;
    if x ? 'basic' or x ? 'housing' or x ? 'transport' then
      old := old || jsonb_build_object('pay', (select jsonb_build_object('basic', p.basic, 'housing', p.housing, 'transport', p.transport) from private.hr_employee_pay p where p.employee_id = e.id));
      insert into private.hr_employee_pay (employee_id, basic, housing, transport, updated_by)
      values (e.id, round(coalesce(nullif(x ->> 'basic','')::numeric, 0), 2), round(coalesce(nullif(x ->> 'housing','')::numeric, 0), 2), round(coalesce(nullif(x ->> 'transport','')::numeric, 0), 2), a ->> 'id')
      on conflict (employee_id) do update set
        basic = case when x ? 'basic' then excluded.basic else private.hr_employee_pay.basic end,
        housing = case when x ? 'housing' then excluded.housing else private.hr_employee_pay.housing end,
        transport = case when x ? 'transport' then excluded.transport else private.hr_employee_pay.transport end, updated_at = now(), updated_by = excluded.updated_by;
    end if;
    perform private.pf_audit(a, 'quick_fill', 'employee', e.id::text, e.est_id, jsonb_build_object('from', old, 'to', x - 'id'));
    n := n + 1;
  end loop;
  return json_build_object('ok', true, 'data', json_build_object('saved', n, 'refused', refused));
end $$;

revoke all on function public.platform_hr_gaps(text,text), public.platform_hr_quick_fill(text,jsonb) from public, anon;
grant execute on function public.platform_hr_gaps(text,text), public.platform_hr_quick_fill(text,jsonb) to authenticated;
