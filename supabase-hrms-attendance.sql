-- KAYO HRMS phase 3: shifts, schedules, punches, attendance days (computed, reviewed, approved).
-- Times are stored as timestamptz; a day's rules use the establishment's time zone (Asia/Riyadh unless set).
-- A shift that crosses midnight belongs to the day it starts. Nothing reaches pay before a day is approved.

create table if not exists private.hr_settings (
  est_id text primary key,
  tz text not null default 'Asia/Riyadh',
  att jsonb not null default '{"grace_late":10,"grace_early":5,"overtime_after":15,"absent_after":120}'::jsonb,
  updated_at timestamptz not null default now(), updated_by text);

create table if not exists private.hr_shifts (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  name text not null check (length(trim(name)) > 0),
  start_time time not null,
  end_time time not null,
  break_minutes int not null default 0 check (break_minutes between 0 and 240),
  second_start time, second_end time,                       -- a split shift's second part (optional)
  color text,
  active boolean not null default true,
  updated_at timestamptz not null default now(), updated_by text,
  check ((second_start is null) = (second_end is null)));
create unique index if not exists hr_shifts_name_uq on private.hr_shifts (est_id, lower(trim(name))) where active;

create table if not exists private.hr_schedules (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  branch text,
  work_date date not null,
  shift_id uuid references private.hr_shifts(id) on delete restrict,
  off boolean not null default false,                       -- a rest day set on purpose
  start_at timestamptz, end_at timestamptz, break_minutes int not null default 0,
  start2_at timestamptz, end2_at timestamptz,
  note text,
  created_at timestamptz not null default now(), created_by text,
  check (off or (start_at is not null and end_at is not null and end_at > start_at)));
create unique index if not exists hr_schedules_day_uq on private.hr_schedules (employee_id, work_date);
create index if not exists hr_schedules_branch_ix on private.hr_schedules (est_id, branch, work_date);

create table if not exists private.hr_punches (
  id uuid primary key default gen_random_uuid(),
  est_id text not null,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  branch text,
  kind text not null check (kind in ('in','out','break_start','break_end')),
  at timestamptz not null,
  source text not null default 'manual' check (source in ('manual','portal','qr','gps','device','import')),
  lat numeric(9,6), lng numeric(9,6), device text,
  note text,
  voided boolean not null default false, voided_by text, void_reason text,
  created_at timestamptz not null default now(), created_by text);
create index if not exists hr_punches_emp_ix on private.hr_punches (employee_id, at);

create table if not exists private.hr_att_days (
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  work_date date not null,
  est_id text not null, branch text,
  state text not null check (state in ('present','late','early','absent','incomplete','off','leave','holiday','unscheduled')),
  scheduled_min int not null default 0, worked_min int not null default 0, break_min int not null default 0,
  late_min int not null default 0, early_min int not null default 0, overtime_min int not null default 0, short_min int not null default 0,
  first_in timestamptz, last_out timestamptz, flags jsonb not null default '[]'::jsonb,
  approved boolean not null default false, approved_by text, approved_at timestamptz,
  note text, computed_at timestamptz not null default now(),
  primary key (employee_id, work_date));
create index if not exists hr_att_days_ix on private.hr_att_days (est_id, branch, work_date);

create table if not exists private.hr_holidays (
  id uuid primary key default gen_random_uuid(), est_id text not null, day date not null, name text not null,
  unique (est_id, day));

alter table private.hr_settings enable row level security;
alter table private.hr_shifts enable row level security;
alter table private.hr_schedules enable row level security;
alter table private.hr_punches enable row level security;
alter table private.hr_att_days enable row level security;
alter table private.hr_holidays enable row level security;

-- ── functions ───────────────────────────────────────────────────────────────

create or replace function private.hr_tz(p_est text) returns text language sql stable set search_path = '' as $$
  select coalesce((select tz from private.hr_settings where est_id = p_est), 'Asia/Riyadh'); $$;
create or replace function private.hr_att_cfg(p_est text) returns jsonb language sql stable set search_path = '' as $$
  select '{"grace_late":10,"grace_early":5,"overtime_after":15,"absent_after":120}'::jsonb || coalesce((select att from private.hr_settings where est_id = p_est), '{}'::jsonb); $$;

/** one employee's day, worked out from the schedule and the punches (an approved day is never recomputed) */
create or replace function private.hr_att_compute(p_emp uuid, p_day date) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare e private.hr_employees; s private.hr_schedules; tz text; cfg jsonb; d0 timestamptz; d1 timestamptz;
  p record; t_in timestamptz; worked int := 0; brk int := 0; b_open timestamptz; first_in timestamptz; last_out timestamptz;
  sched int := 0; late int := 0; early int := 0; ot int := 0; short int := 0; st text; flags jsonb := '[]'::jsonb; n_in int := 0; n_out int := 0; pe timestamptz; ns timestamptz;
begin
  if exists (select 1 from private.hr_att_days where employee_id = p_emp and work_date = p_day and approved) then return; end if;
  select * into e from private.hr_employees where id = p_emp; if e.id is null then return; end if;
  tz := private.hr_tz(e.est_id); cfg := private.hr_att_cfg(e.est_id);
  select * into s from private.hr_schedules where employee_id = p_emp and work_date = p_day;
  -- the window the punches are read from: the shift with slack, else the calendar day
  if s.id is not null and not s.off then d0 := s.start_at - interval '4 hours'; d1 := coalesce(s.end2_at, s.end_at) + interval '6 hours';
  else d0 := (p_day::timestamp at time zone tz); d1 := ((p_day + 1)::timestamp at time zone tz); end if;
  -- a neighbour day's shift keeps its own punches: the window stops halfway to it
  select coalesce(o.end2_at, o.end_at) into pe from private.hr_schedules o where o.employee_id = p_emp and o.work_date = p_day - 1 and not o.off;
  select o.start_at into ns from private.hr_schedules o where o.employee_id = p_emp and o.work_date = p_day + 1 and not o.off;
  if pe is not null then d0 := greatest(d0, pe + (coalesce(s.start_at, d0) - pe) / 2); end if;
  if ns is not null then d1 := least(d1, coalesce(s.end2_at, s.end_at, d1) + (ns - coalesce(s.end2_at, s.end_at, d1)) / 2); end if;
  for p in select kind, at from private.hr_punches where employee_id = p_emp and not voided and at >= d0 and at < d1 order by at loop
    if p.kind = 'in' then n_in := n_in + 1; if t_in is not null then flags := flags || '"double_in"'::jsonb; end if; t_in := p.at; first_in := coalesce(first_in, p.at);
    elsif p.kind = 'out' then n_out := n_out + 1; if t_in is null then flags := flags || '"out_without_in"'::jsonb; else worked := worked + floor(extract(epoch from p.at - t_in) / 60)::int; t_in := null; end if; last_out := p.at;
    elsif p.kind = 'break_start' then b_open := p.at;
    elsif p.kind = 'break_end' and b_open is not null then brk := brk + floor(extract(epoch from p.at - b_open) / 60)::int; b_open := null; end if;
  end loop;
  if t_in is not null then flags := flags || '"missing_out"'::jsonb; end if;
  worked := greatest(0, worked - brk);
  -- a break the schedule holds but nobody punched is taken off the worked time (flagged)
  if brk = 0 and s.id is not null and not s.off and s.break_minutes > 0 and worked > s.break_minutes then worked := worked - s.break_minutes; brk := s.break_minutes; flags := flags || '"break_assumed"'::jsonb; end if;
  if s.id is not null and not s.off then
    sched := floor(extract(epoch from s.end_at - s.start_at) / 60)::int + coalesce(floor(extract(epoch from s.end2_at - s.start2_at) / 60)::int, 0) - s.break_minutes;
    if first_in is not null then late := greatest(0, floor(extract(epoch from first_in - s.start_at) / 60)::int); if late <= (cfg ->> 'grace_late')::int then late := 0; end if; end if;
    if last_out is not null and t_in is null then early := greatest(0, floor(extract(epoch from coalesce(s.end2_at, s.end_at) - last_out) / 60)::int); if early <= (cfg ->> 'grace_early')::int then early := 0; end if; end if;
    if worked > sched + (cfg ->> 'overtime_after')::int then ot := worked - sched; end if;
    if worked < sched and first_in is not null and t_in is null then short := sched - worked; end if;
  end if;
  st := case
    when exists (select 1 from private.hr_holidays h where h.est_id = e.est_id and h.day = p_day) and first_in is null then 'holiday'
    when s.id is not null and s.off and first_in is null then 'off'
    when s.id is null and first_in is null then 'unscheduled'
    when first_in is null then case when now() > s.start_at + make_interval(mins => (cfg ->> 'absent_after')::int) then 'absent' else 'unscheduled' end
    when t_in is not null or flags ? 'out_without_in' then 'incomplete'
    when late > 0 then 'late' when early > 0 then 'early' else 'present' end;
  insert into private.hr_att_days (employee_id, work_date, est_id, branch, state, scheduled_min, worked_min, break_min, late_min, early_min, overtime_min, short_min, first_in, last_out, flags, computed_at)
  values (p_emp, p_day, e.est_id, coalesce(s.branch, e.branch), st, sched, worked, brk, late, early, ot, short, first_in, last_out, flags, now())
  on conflict (employee_id, work_date) do update set state = excluded.state, branch = excluded.branch, scheduled_min = excluded.scheduled_min, worked_min = excluded.worked_min,
    break_min = excluded.break_min, late_min = excluded.late_min, early_min = excluded.early_min, overtime_min = excluded.overtime_min, short_min = excluded.short_min,
    first_in = excluded.first_in, last_out = excluded.last_out, flags = excluded.flags, computed_at = now()
  where not private.hr_att_days.approved;
end $$;

create or replace function public.platform_hr_shifts(p_token text default null, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not (private.pf_can(a, 'hr.view') or private.pf_can(a, 'hr.att.view')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', json_build_object(
    'shifts', coalesce((select jsonb_agg(to_jsonb(x) order by x.start_time) from private.hr_shifts x where x.active and (p_est is null or x.est_id = p_est)), '[]'::jsonb),
    'settings', coalesce((select jsonb_agg(to_jsonb(x)) from private.hr_settings x where p_est is null or x.est_id = p_est), '[]'::jsonb),
    'holidays', coalesce((select jsonb_agg(to_jsonb(x) order by x.day) from private.hr_holidays x where (p_est is null or x.est_id = p_est) and x.day >= current_date - 30), '[]'::jsonb)));
end $$;

create or replace function public.platform_hr_shift_save(p_token text, p_s jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); v_id uuid := nullif(p_s ->> 'id','')::uuid; r private.hr_shifts;
begin
  if not private.pf_can(a, 'hr.att.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_s ->> 'name'),'') = '' or nullif(p_s ->> 'start_time','') is null or nullif(p_s ->> 'end_time','') is null then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'الاسم ووقت البداية والنهاية مطلوبة'); end if;
  if v_id is null then
    insert into private.hr_shifts (est_id, name, start_time, end_time, break_minutes, second_start, second_end, color, updated_by)
    values (p_s ->> 'est_id', trim(p_s ->> 'name'), (p_s ->> 'start_time')::time, (p_s ->> 'end_time')::time, coalesce(nullif(p_s ->> 'break_minutes','')::int, 0),
            nullif(p_s ->> 'second_start','')::time, nullif(p_s ->> 'second_end','')::time, nullif(p_s ->> 'color',''), a ->> 'id') returning * into r;
  else
    update private.hr_shifts set name = trim(p_s ->> 'name'), start_time = (p_s ->> 'start_time')::time, end_time = (p_s ->> 'end_time')::time,
      break_minutes = coalesce(nullif(p_s ->> 'break_minutes','')::int, 0), second_start = nullif(p_s ->> 'second_start','')::time, second_end = nullif(p_s ->> 'second_end','')::time,
      color = nullif(p_s ->> 'color',''), active = coalesce((p_s ->> 'active')::boolean, active), updated_at = now(), updated_by = a ->> 'id' where id = v_id returning * into r;
    if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  perform private.pf_audit(a, case when v_id is null then 'create' else 'update' end, 'shift', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'يوجد وردية بنفس الاسم');
  when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات الوردية غير صحيحة');
end $$;

/** set schedule rows: [{employee_id, work_date, shift_id | off}]; a row over an approved day or out of scope is refused;
    returns what was set and what was refused (nothing half done for a row) */
create or replace function public.platform_hr_schedule_set(p_token text, p_rows jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); x jsonb; e private.hr_employees; sh private.hr_shifts; tz text; d date; s0 timestamptz; s1 timestamptz; t0 timestamptz; t1 timestamptz;
  done int := 0; bad jsonb := '[]'::jsonb;
begin
  if not private.pf_can(a, 'hr.att.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then return json_build_object('ok', false, 'code', 'invalid'); end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    select * into e from private.hr_employees where id = (x ->> 'employee_id')::uuid; d := (x ->> 'work_date')::date;
    if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then bad := bad || jsonb_build_object('row', x, 'why', 'خارج النطاق'); continue; end if;
    if exists (select 1 from private.hr_att_days where employee_id = e.id and work_date = d and approved) then bad := bad || jsonb_build_object('row', x, 'why', 'يوم معتمد'); continue; end if;
    if coalesce((x ->> 'clear')::boolean, false) then delete from private.hr_schedules where employee_id = e.id and work_date = d; done := done + 1; continue; end if;
    tz := private.hr_tz(e.est_id);
    if coalesce((x ->> 'off')::boolean, false) then
      insert into private.hr_schedules (est_id, employee_id, branch, work_date, off, created_by) values (e.est_id, e.id, coalesce(nullif(x ->> 'branch',''), e.branch), d, true, a ->> 'id')
      on conflict (employee_id, work_date) do update set shift_id = null, off = true, start_at = null, end_at = null, start2_at = null, end2_at = null, break_minutes = 0, branch = excluded.branch;
      done := done + 1; continue;
    end if;
    select * into sh from private.hr_shifts where id = (x ->> 'shift_id')::uuid and active;
    if sh.id is null then bad := bad || jsonb_build_object('row', x, 'why', 'الوردية غير موجودة'); continue; end if;
    s0 := (d + sh.start_time)::timestamp at time zone tz; s1 := (d + sh.end_time)::timestamp at time zone tz; if s1 <= s0 then s1 := s1 + interval '1 day'; end if;
    t0 := case when sh.second_start is null then null else (d + sh.second_start)::timestamp at time zone tz end; t1 := case when sh.second_end is null then null else (d + sh.second_end)::timestamp at time zone tz end;
    if t0 is not null and t0 < s1 then t0 := t0 + interval '1 day'; end if; if t1 is not null and t1 <= t0 then t1 := t1 + interval '1 day'; end if;
    -- no two shifts of one person overlap (a night shift reaching into the next day's)
    if exists (select 1 from private.hr_schedules o where o.employee_id = e.id and o.work_date between d - 1 and d + 1 and o.work_date <> d and not o.off
               and tstzrange(o.start_at, coalesce(o.end2_at, o.end_at)) && tstzrange(s0, coalesce(t1, s1))) then
      bad := bad || jsonb_build_object('row', x, 'why', 'تتعارض مع وردية يوم مجاور'); continue; end if;
    insert into private.hr_schedules (est_id, employee_id, branch, work_date, shift_id, off, start_at, end_at, break_minutes, start2_at, end2_at, note, created_by)
    values (e.est_id, e.id, coalesce(nullif(x ->> 'branch',''), e.branch), d, sh.id, false, s0, s1, sh.break_minutes, t0, t1, nullif(x ->> 'note',''), a ->> 'id')
    on conflict (employee_id, work_date) do update set shift_id = excluded.shift_id, off = false, start_at = excluded.start_at, end_at = excluded.end_at, break_minutes = excluded.break_minutes,
      start2_at = excluded.start2_at, end2_at = excluded.end2_at, branch = excluded.branch, note = excluded.note;
    done := done + 1;
  end loop;
  perform private.pf_audit(a, 'schedule', 'schedule', null, null, jsonb_build_object('set', done, 'refused', jsonb_array_length(bad)));
  return json_build_object('ok', true, 'data', json_build_object('set', done, 'refused', bad));
end $$;

/** the schedule and the attendance of a period, for the caller's branches; open days are worked out again first */
create or replace function public.platform_hr_attendance(p_token text, p_from date, p_to date, p_branch text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r record;
begin
  if not (private.pf_can(a, 'hr.att.view') or private.pf_can(a, 'hr.view')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_to < p_from or p_to - p_from > 62 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الفترة حتى 62 يوماً'); end if;
  for r in select e.id, g.d::date d from private.hr_employees e cross join generate_series(p_from, least(p_to, current_date), interval '1 day') g(d)
           where e.status in ('new','probation','active','on_leave','suspended') and private.pf_in_scope(a, e.est_id, e.branch) and (p_branch is null or e.branch = p_branch) loop
    perform private.hr_att_compute(r.id, r.d);
  end loop;
  return json_build_object('ok', true, 'data', json_build_object(
    'schedules', coalesce((select jsonb_agg(to_jsonb(s)) from private.hr_schedules s join private.hr_employees e on e.id = s.employee_id
       where s.work_date between p_from and p_to and private.pf_in_scope(a, e.est_id, e.branch) and (p_branch is null or s.branch = p_branch or e.branch = p_branch)), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(to_jsonb(d)) from private.hr_att_days d join private.hr_employees e on e.id = d.employee_id
       where d.work_date between p_from and p_to and private.pf_in_scope(a, e.est_id, e.branch) and (p_branch is null or d.branch = p_branch)), '[]'::jsonb),
    'punches', coalesce((select jsonb_agg(to_jsonb(p) order by p.at) from private.hr_punches p join private.hr_employees e on e.id = p.employee_id
       where p.at >= (p_from - 1)::timestamp at time zone 'UTC' and p.at < (p_to + 2)::timestamp at time zone 'UTC' and private.pf_in_scope(a, e.est_id, e.branch) and (p_branch is null or p.branch = p_branch or e.branch = p_branch)), '[]'::jsonb)));
end $$;

/** a punch: by a manager for an employee in scope (manual, with a note), or by the employee himself (portal) */
create or replace function public.platform_hr_punch(p_token text, p_employee uuid, p_kind text, p_at timestamptz default null, p_source text default 'manual', p_note text default null, p_lat numeric default null, p_lng numeric default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; self boolean; v_at timestamptz := coalesce(p_at, now()); tz text; r private.hr_punches;
begin
  select * into e from private.hr_employees where id = p_employee; if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  self := e.user_id is not null and e.user_id = (select auth.uid());
  if not self and not (private.pf_can(a, 'hr.att.edit') and private.pf_in_scope(a, e.est_id, e.branch)) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if self and p_at is not null and abs(extract(epoch from p_at - now())) > 120 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'التسجيل الذاتي بوقته الحالي فقط'); end if;
  if not self and coalesce(trim(p_note),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'سبب التسجيل اليدوي مطلوب'); end if;
  if v_at > now() + interval '5 minutes' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'وقت في المستقبل'); end if;
  if exists (select 1 from private.hr_punches x where x.employee_id = e.id and x.kind = p_kind and not x.voided and abs(extract(epoch from x.at - v_at)) < 60) then
    return json_build_object('ok', false, 'code', 'duplicate', 'message', 'تسجيل مكرر'); end if;
  tz := private.hr_tz(e.est_id);
  if exists (select 1 from private.hr_att_days d where d.employee_id = e.id and d.approved and d.work_date = (v_at at time zone tz)::date) then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'اليوم معتمد، يعدَّل بتسوية'); end if;
  insert into private.hr_punches (est_id, employee_id, branch, kind, at, source, lat, lng, note, created_by)
  values (e.est_id, e.id, e.branch, p_kind, v_at, case when self then coalesce(nullif(p_source,'manual'),'portal') else 'manual' end, p_lat, p_lng, nullif(trim(p_note),''), a ->> 'id') returning * into r;
  perform private.hr_att_compute(e.id, (v_at at time zone tz)::date);
  perform private.hr_att_compute(e.id, (v_at at time zone tz)::date - 1);
  perform private.pf_audit(a, 'punch', 'employee', e.id::text, e.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

create or replace function public.platform_hr_punch_void(p_token text, p_id uuid, p_reason text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_punches; e private.hr_employees;
begin
  if not private.pf_can(a, 'hr.att.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_reason),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'السبب مطلوب'); end if;
  select * into r from private.hr_punches where id = p_id for update; if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into e from private.hr_employees where id = r.employee_id; if not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if exists (select 1 from private.hr_att_days d where d.employee_id = r.employee_id and d.approved and d.work_date = (r.at at time zone private.hr_tz(e.est_id))::date) then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'اليوم معتمد'); end if;
  update private.hr_punches set voided = true, voided_by = a ->> 'id', void_reason = trim(p_reason) where id = p_id;
  perform private.hr_att_compute(r.employee_id, (r.at at time zone private.hr_tz(e.est_id))::date);
  perform private.pf_audit(a, 'punch_void', 'employee', r.employee_id::text, e.est_id, jsonb_build_object('punch', p_id, 'reason', p_reason));
  return json_build_object('ok', true);
end $$;

/** approve (or reopen) days: an approved day is frozen and is what pay reads */
create or replace function public.platform_hr_att_approve(p_token text, p_rows jsonb, p_approve boolean default true)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); x jsonb; e private.hr_employees; n int := 0;
begin
  if not private.pf_can(a, 'hr.att.approve') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    select * into e from private.hr_employees where id = (x ->> 'employee_id')::uuid;
    if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then continue; end if;
    if p_approve then perform private.hr_att_compute(e.id, (x ->> 'work_date')::date); end if;
    if p_approve then
      update private.hr_att_days set approved = true, approved_by = a ->> 'id', approved_at = now(), note = coalesce(nullif(x ->> 'note',''), note)
       where employee_id = e.id and work_date = (x ->> 'work_date')::date and not approved and state <> 'incomplete';
    else
      update private.hr_att_days set approved = false, approved_by = null, approved_at = null, note = coalesce(nullif(x ->> 'note',''), note)
       where employee_id = e.id and work_date = (x ->> 'work_date')::date and approved;
    end if;
    if found then n := n + 1; end if;
  end loop;
  perform private.pf_audit(a, case when p_approve then 'att_approve' else 'att_reopen' end, 'attendance', null, null, jsonb_build_object('days', n));
  return json_build_object('ok', true, 'data', json_build_object('changed', n));
end $$;

create or replace function public.platform_hr_holiday_save(p_token text, p_h jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not private.pf_can(a, 'hr.att.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce((p_h ->> 'remove')::boolean, false) then delete from private.hr_holidays where est_id = p_h ->> 'est_id' and day = (p_h ->> 'day')::date;
  else insert into private.hr_holidays (est_id, day, name) values (p_h ->> 'est_id', (p_h ->> 'day')::date, trim(p_h ->> 'name')) on conflict (est_id, day) do update set name = excluded.name; end if;
  perform private.pf_audit(a, 'holiday', 'holiday', p_h ->> 'day', p_h ->> 'est_id', p_h);
  return json_build_object('ok', true);
end $$;

create or replace function public.platform_hr_att_settings(p_token text, p_est text, p_att jsonb, p_tz text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not private.pf_can(a, 'hr.settings') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  insert into private.hr_settings (est_id, tz, att, updated_by) values (p_est, coalesce(nullif(p_tz,''),'Asia/Riyadh'), coalesce(p_att,'{}'::jsonb), a ->> 'id')
  on conflict (est_id) do update set tz = coalesce(nullif(p_tz,''), private.hr_settings.tz), att = private.hr_settings.att || coalesce(p_att,'{}'::jsonb), updated_at = now(), updated_by = a ->> 'id';
  perform private.pf_audit(a, 'settings', 'attendance', p_est, p_est, p_att);
  return json_build_object('ok', true);
end $$;

revoke all on function private.hr_att_compute(uuid,date) from public, anon, authenticated;
revoke all on function public.platform_hr_shifts(text,text), public.platform_hr_shift_save(text,jsonb), public.platform_hr_schedule_set(text,jsonb),
  public.platform_hr_attendance(text,date,date,text), public.platform_hr_punch(text,uuid,text,timestamptz,text,text,numeric,numeric), public.platform_hr_punch_void(text,uuid,text),
  public.platform_hr_att_approve(text,jsonb,boolean), public.platform_hr_holiday_save(text,jsonb), public.platform_hr_att_settings(text,text,jsonb,text) from public, anon;
grant execute on function public.platform_hr_shifts(text,text), public.platform_hr_shift_save(text,jsonb), public.platform_hr_schedule_set(text,jsonb),
  public.platform_hr_attendance(text,date,date,text), public.platform_hr_punch(text,uuid,text,timestamptz,text,text,numeric,numeric), public.platform_hr_punch_void(text,uuid,text),
  public.platform_hr_att_approve(text,jsonb,boolean), public.platform_hr_holiday_save(text,jsonb), public.platform_hr_att_settings(text,text,jsonb,text) to authenticated;
