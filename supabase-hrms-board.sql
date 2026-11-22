-- HRMS 1.7.434: employees board (today's presence, monthly score), month summary on my page, attendance fixes applied on approval.
-- Monthly score: 100 minus points from the month's computed days; the weights are data in hr_settings.att -> 'score'
-- (defaults: 0.05 per late minute, 0.05 per short minute, 5 per absent day, 1 per incomplete day). A guide, not a sanction.

create or replace function private.hr_month_stats(p_emp uuid, p_month text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e private.hr_employees; f date := (p_month || '-01')::date; t date; w jsonb; s jsonb;
begin
  select * into e from private.hr_employees where id = p_emp;
  t := least((f + interval '1 month' - interval '1 day')::date, current_date - 1);
  select coalesce((x.att -> 'score'), '{}'::jsonb) into w from private.hr_settings x where x.est_id = e.est_id;
  w := jsonb_build_object('late', 0.05, 'short', 0.05, 'absent', 5, 'incomplete', 1) || coalesce(w, '{}'::jsonb);
  select jsonb_build_object('days', count(*) filter (where d.state in ('present','late','early')), 'absent', count(*) filter (where d.state = 'absent'), 'incomplete', count(*) filter (where d.state = 'incomplete'),
      'worked_h', round(coalesce(sum(d.worked_min),0) / 60.0, 1), 'overtime_h', round(coalesce(sum(d.overtime_min),0) / 60.0, 1), 'short_h', round(coalesce(sum(d.short_min + d.early_min),0) / 60.0, 1),
      'late_min', coalesce(sum(d.late_min),0),
      'score', greatest(0, round(100 - coalesce(sum(d.late_min),0) * (w ->> 'late')::numeric - coalesce(sum(d.short_min + d.early_min),0) * (w ->> 'short')::numeric
               - count(*) filter (where d.state = 'absent') * (w ->> 'absent')::numeric - count(*) filter (where d.state = 'incomplete') * (w ->> 'incomplete')::numeric, 2)),
      'scored', count(*) filter (where d.state in ('present','late','early','absent','incomplete')) > 0)
    into s from private.hr_att_days d where d.employee_id = p_emp and d.work_date between f and t;
  return s;
end $$;

/** employees as cards: today's state (computed day, or a punch today, or on approved leave) and the month's score */
create or replace function public.platform_hr_board(p_token text, p_est text default null, p_month text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); m text := coalesce(p_month, to_char(current_date, 'YYYY-MM'));
begin
  if not private.pf_can(a, 'hr.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if m !~ '^\d{4}-\d{2}$' then return json_build_object('ok', false, 'code', 'invalid'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name, 'full_name_en', e.full_name_en, 'job_title', e.job_title, 'branch', e.branch, 'status', e.status,
      'today', case
        when exists (select 1 from private.hr_requests r where r.employee_id = e.id and r.kind = 'leave' and r.status = 'approved' and current_date between (r.payload ->> 'from')::date and (r.payload ->> 'to')::date) then 'leave'
        when exists (select 1 from private.hr_schedules s where s.employee_id = e.id and s.work_date = current_date and s.off) then 'off'
        when exists (select 1 from private.hr_punches p where p.employee_id = e.id and not p.voided and p.kind = 'in' and (p.at at time zone private.hr_tz(e.est_id))::date = current_date) then 'in'
        when exists (select 1 from private.hr_schedules s where s.employee_id = e.id and s.work_date = current_date and not s.off and s.start_at < now()) then 'absent'
        else 'none' end,
      'month', private.hr_month_stats(e.id, m)) order by e.branch nulls first, e.full_name)
    from private.hr_employees e where e.status in ('new','probation','active','on_leave','suspended') and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb));
end $$;

/** an approved attendance fix adds the punch it asked for (manual, with the request number), then the day is worked out again */
create or replace function private.hr_req_apply_attfix(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r private.hr_requests; e private.hr_employees; tz text; v_at timestamptz;
begin
  select * into r from private.hr_requests where id = p_id; if r.kind <> 'att_fix' then return; end if;
  select * into e from private.hr_employees where id = r.employee_id; tz := private.hr_tz(e.est_id);
  if nullif(r.payload ->> 'day','') is null or nullif(r.payload ->> 'time','') is null or coalesce(r.payload ->> 'kind','') not in ('in','out') then return; end if;
  v_at := ((r.payload ->> 'day') || ' ' || (r.payload ->> 'time'))::timestamp at time zone tz;
  if not exists (select 1 from private.hr_punches x where x.employee_id = e.id and x.kind = r.payload ->> 'kind' and not x.voided and abs(extract(epoch from x.at - v_at)) < 60) then
    insert into private.hr_punches (est_id, employee_id, branch, kind, at, source, note, created_by) values (e.est_id, e.id, e.branch, r.payload ->> 'kind', v_at, 'manual', 'تصحيح معتمد: طلب #' || r.no, 'system');
  end if;
  perform private.hr_att_compute(e.id, (r.payload ->> 'day')::date);
end $$;

revoke all on function private.hr_month_stats(uuid,text), private.hr_req_apply_attfix(uuid) from public, anon, authenticated;
revoke all on function public.platform_hr_board(text,text,text) from public, anon;
grant execute on function public.platform_hr_board(text,text,text) to authenticated;
-- hr_req_apply calls hr_req_apply_attfix (patched in place: one line added after the money step)
-- platform_hr_me gains 'month' (private.hr_month_stats for this month) and 'in_today'
