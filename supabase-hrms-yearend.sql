-- HRMS 1.7.432: close a leave year. For each balance type: what is left carries to the next year up to the type's carry cap,
-- the rest expires. Preview first; applying writes ledger lines (expire in the closed year, carry in the next), once per year and type.

create or replace function public.platform_hr_leave_close_year(p_token text, p_est text, p_year int, p_apply boolean default false)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); rows jsonb := '[]'::jsonb; x record; n int := 0;
begin
  if not private.pf_can(a, 'hr.leave.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_year is null or p_year < 2000 or p_year >= extract(year from current_date)::int + 1 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'سنة غير صحيحة'); end if;
  if p_apply and not (a ->> 'kind' = 'owner' or (a ->> 'all')::boolean) then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'إقفال السنة للمنشأة كلها يحتاج كل الفروع'); end if;
  for x in
    select e.id emp, e.full_name, e.branch, t.id type_id, t.name type_name, coalesce(t.carry_max, 0) cap, private.hr_balance(e.id, t.id, p_year) bal,
           exists (select 1 from private.hr_leave_ledger l where l.employee_id = e.id and l.type_id = t.id and l.year = p_year + 1 and l.kind = 'carry' and l.note like 'إقفال ' || p_year || '%') done
      from private.hr_employees e join private.hr_leave_types t on t.est_id = e.est_id and t.uses_balance and t.active
     where e.est_id = p_est and e.status in ('new','probation','active','on_leave','suspended') and private.pf_in_scope(a, e.est_id, e.branch)
  loop
    if x.bal = 0 and not x.done then continue; end if;
    rows := rows || jsonb_build_object('employee', x.full_name, 'branch', x.branch, 'type', x.type_name, 'balance', x.bal, 'carry', case when x.bal > 0 then least(x.bal, x.cap) else 0 end,
      'expire', case when x.bal > 0 then x.bal - least(x.bal, x.cap) else 0 end, 'negative', x.bal < 0, 'done', x.done);
    if p_apply and not x.done and x.bal > 0 then
      if x.bal - least(x.bal, x.cap) > 0 then
        insert into private.hr_leave_ledger (employee_id, type_id, year, kind, days, note, by_actor) values (x.emp, x.type_id, p_year, 'expire', -(x.bal - least(x.bal, x.cap)), 'إقفال ' || p_year || ': فوق حد الترحيل', a ->> 'id');
      end if;
      insert into private.hr_leave_ledger (employee_id, type_id, year, kind, days, note, by_actor) values (x.emp, x.type_id, p_year + 1, 'carry', least(x.bal, x.cap), 'إقفال ' || p_year || ': مرحّل', a ->> 'id');
      n := n + 1;
    end if;
  end loop;
  if p_apply then perform private.pf_audit(a, 'leave_close_year', 'leave_type', p_est, p_est, jsonb_build_object('year', p_year, 'lines', n)); end if;
  return json_build_object('ok', true, 'data', json_build_object('rows', rows, 'applied', n));
end $$;
revoke all on function public.platform_hr_leave_close_year(text,text,int,boolean) from public, anon;
grant execute on function public.platform_hr_leave_close_year(text,text,int,boolean) to authenticated;
