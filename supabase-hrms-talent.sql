-- HRMS phase 7 (1.7.426): recruitment, performance, training and skills.
-- Additive only. Tables in private (RLS on, no policies): reached only through the platform_hr_* functions below.
-- Hiring a candidate creates the employee as 'new' (never active by itself); a review is the manager's, the employee sees and acknowledges it.

-- ── tables ─────────────────────────────────────────────────────────────────
create table if not exists private.hr_jobs (
  id uuid primary key default gen_random_uuid(), no bigint generated always as identity,
  est_id text not null, brand_key text, branch text, position_id uuid, department_id uuid,
  title text not null, openings int not null default 1 check (openings between 1 and 500),
  description text, requirements text, salary_from numeric(14,2), salary_to numeric(14,2),
  status text not null default 'open' check (status in ('draft','open','on_hold','closed')),
  created_at timestamptz not null default now(), created_by text, updated_at timestamptz not null default now(), updated_by text);

create table if not exists private.hr_candidates (
  id uuid primary key default gen_random_uuid(),
  est_id text not null, job_id uuid not null references private.hr_jobs(id) on delete restrict,
  full_name text not null, phone text, email text, nationality text, source text,
  stage text not null default 'applied' check (stage in ('applied','screening','interview','offer','hired','rejected','withdrawn')),
  rating int check (rating between 1 and 5), expected_salary numeric(14,2), notes text,
  employee_id uuid, created_at timestamptz not null default now(), created_by text, updated_at timestamptz not null default now());

create table if not exists private.hr_candidate_events (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references private.hr_candidates(id) on delete cascade,
  kind text not null check (kind in ('stage','note','interview')),
  from_stage text, to_stage text, note text, scheduled_at timestamptz,
  at timestamptz not null default now(), by_actor text);

create table if not exists private.hr_review_cycles (
  id uuid primary key default gen_random_uuid(),
  est_id text not null, name text not null, period_from date not null, period_to date not null,
  scale_max int not null default 5 check (scale_max between 3 and 10),
  criteria jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (status in ('draft','open','closed')),
  created_at timestamptz not null default now(), created_by text, check (period_to >= period_from));

create table if not exists private.hr_goals (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references private.hr_review_cycles(id) on delete restrict,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  title text not null, kpi text, target numeric, actual numeric, weight numeric not null default 1 check (weight > 0),
  created_at timestamptz not null default now(), created_by text, updated_at timestamptz not null default now());

create table if not exists private.hr_reviews (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references private.hr_review_cycles(id) on delete restrict,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  self_scores jsonb, self_note text, self_at timestamptz,
  scores jsonb, score numeric, manager_note text, reviewer text, reviewed_at timestamptz,
  ack_at timestamptz, ack_note text,
  status text not null default 'pending' check (status in ('pending','self_done','reviewed','acknowledged')),
  unique (cycle_id, employee_id));

create table if not exists private.hr_trainings (
  id uuid primary key default gen_random_uuid(),
  est_id text not null, title text not null, provider text, kind text not null default 'internal' check (kind in ('internal','external','online','on_job')),
  skill text, starts_on date, ends_on date, hours numeric, cost numeric(14,2), valid_months int,
  status text not null default 'planned' check (status in ('planned','running','done','cancelled')),
  created_at timestamptz not null default now(), created_by text);

create table if not exists private.hr_training_enrol (
  training_id uuid not null references private.hr_trainings(id) on delete restrict,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  status text not null default 'enrolled' check (status in ('enrolled','completed','no_show','cancelled')),
  score numeric, completed_on date, expires_on date, note text, updated_at timestamptz not null default now(), updated_by text,
  primary key (training_id, employee_id));

create table if not exists private.hr_employee_skills (
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  skill text not null, level int not null check (level between 1 and 5), source text, updated_at timestamptz not null default now(), updated_by text,
  primary key (employee_id, skill));

alter table private.hr_jobs enable row level security;
alter table private.hr_candidates enable row level security;
alter table private.hr_candidate_events enable row level security;
alter table private.hr_review_cycles enable row level security;
alter table private.hr_goals enable row level security;
alter table private.hr_reviews enable row level security;
alter table private.hr_trainings enable row level security;
alter table private.hr_training_enrol enable row level security;
alter table private.hr_employee_skills enable row level security;

-- ── helpers ────────────────────────────────────────────────────────────────
create or replace function private.hr_mgr_of(p_emp uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.hr_employees e where e.id = p_emp and e.manager_id is not null and e.manager_id = (private.hr_me()).id); $$;

-- ── recruitment ────────────────────────────────────────────────────────────
create or replace function public.platform_hr_jobs(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not (private.pf_can(a, 'hr.recruit') or private.pf_can(a, 'hr.view')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(j) || jsonb_build_object(
      'stages', (select coalesce(jsonb_object_agg(s.stage, s.n), '{}'::jsonb) from (select c.stage, count(*) n from private.hr_candidates c where c.job_id = j.id group by c.stage) s)) order by (j.status = 'open') desc, j.created_at desc)
    from private.hr_jobs j where (p_est is null or j.est_id = p_est)
      and (j.branch is null and (a ->> 'kind' = 'owner' or (a ->> 'all')::boolean or private.pf_can(a, 'hr.recruit')) or j.branch is not null and private.pf_in_scope(a, j.est_id, j.branch))), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_job_save(p_token text, p_j jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_jobs; old private.hr_jobs;
begin
  if not private.pf_can(a, 'hr.recruit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_j ->> 'title'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'المسمى مطلوب'); end if;
  if nullif(p_j ->> 'branch','') is not null and not private.pf_in_scope(a, p_j ->> 'est_id', p_j ->> 'branch') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if nullif(p_j ->> 'id','') is null then
    insert into private.hr_jobs (est_id, brand_key, branch, position_id, department_id, title, openings, description, requirements, salary_from, salary_to, status, created_by, updated_by)
    values (p_j ->> 'est_id', nullif(p_j ->> 'brand_key',''), nullif(p_j ->> 'branch',''), nullif(p_j ->> 'position_id','')::uuid, nullif(p_j ->> 'department_id','')::uuid, trim(p_j ->> 'title'), coalesce(nullif(p_j ->> 'openings','')::int, 1),
            nullif(trim(p_j ->> 'description'),''), nullif(trim(p_j ->> 'requirements'),''), nullif(p_j ->> 'salary_from','')::numeric, nullif(p_j ->> 'salary_to','')::numeric, coalesce(nullif(p_j ->> 'status',''),'open'), a ->> 'id', a ->> 'id') returning * into r;
  else
    select * into old from private.hr_jobs where id = (p_j ->> 'id')::uuid for update; if old.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    if old.branch is not null and not private.pf_in_scope(a, old.est_id, old.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    update private.hr_jobs set brand_key = nullif(p_j ->> 'brand_key',''), branch = nullif(p_j ->> 'branch',''), position_id = nullif(p_j ->> 'position_id','')::uuid, department_id = nullif(p_j ->> 'department_id','')::uuid,
      title = trim(p_j ->> 'title'), openings = coalesce(nullif(p_j ->> 'openings','')::int, openings), description = nullif(trim(p_j ->> 'description'),''), requirements = nullif(trim(p_j ->> 'requirements'),''),
      salary_from = nullif(p_j ->> 'salary_from','')::numeric, salary_to = nullif(p_j ->> 'salary_to','')::numeric, status = coalesce(nullif(p_j ->> 'status',''), status), updated_at = now(), updated_by = a ->> 'id' where id = old.id returning * into r;
  end if;
  perform private.pf_audit(a, 'job_save', 'job', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات غير صحيحة');
end $$;

create or replace function public.platform_hr_candidates(p_token text, p_job uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); j private.hr_jobs;
begin
  if not (private.pf_can(a, 'hr.recruit') or private.pf_can(a, 'hr.view')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into j from private.hr_jobs where id = p_job; if j.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if j.branch is not null and not private.pf_in_scope(a, j.est_id, j.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('events', (select coalesce(jsonb_agg(to_jsonb(v) order by v.at desc), '[]'::jsonb) from private.hr_candidate_events v where v.candidate_id = c.id)) order by c.created_at desc)
    from private.hr_candidates c where c.job_id = p_job), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_candidate_save(p_token text, p_c jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); j private.hr_jobs; r private.hr_candidates;
begin
  if not private.pf_can(a, 'hr.recruit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_c ->> 'full_name'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الاسم مطلوب'); end if;
  if nullif(p_c ->> 'id','') is null then
    select * into j from private.hr_jobs where id = (p_c ->> 'job_id')::uuid; if j.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    if j.branch is not null and not private.pf_in_scope(a, j.est_id, j.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if j.status <> 'open' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الوظيفة غير مفتوحة'); end if;
    insert into private.hr_candidates (est_id, job_id, full_name, phone, email, nationality, source, rating, expected_salary, notes, created_by)
    values (j.est_id, j.id, trim(p_c ->> 'full_name'), nullif(trim(p_c ->> 'phone'),''), nullif(trim(p_c ->> 'email'),''), nullif(trim(p_c ->> 'nationality'),''), nullif(trim(p_c ->> 'source'),''),
            nullif(p_c ->> 'rating','')::int, nullif(p_c ->> 'expected_salary','')::numeric, nullif(trim(p_c ->> 'notes'),''), a ->> 'id') returning * into r;
    insert into private.hr_candidate_events (candidate_id, kind, to_stage, note, by_actor) values (r.id, 'stage', 'applied', 'أُضيف', a ->> 'id');
  else
    select * into r from private.hr_candidates where id = (p_c ->> 'id')::uuid for update; if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    select * into j from private.hr_jobs where id = r.job_id; if j.branch is not null and not private.pf_in_scope(a, j.est_id, j.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    update private.hr_candidates set full_name = trim(p_c ->> 'full_name'), phone = nullif(trim(p_c ->> 'phone'),''), email = nullif(trim(p_c ->> 'email'),''), nationality = nullif(trim(p_c ->> 'nationality'),''), source = nullif(trim(p_c ->> 'source'),''),
      rating = nullif(p_c ->> 'rating','')::int, expected_salary = nullif(p_c ->> 'expected_salary','')::numeric, notes = nullif(trim(p_c ->> 'notes'),''), updated_at = now() where id = r.id returning * into r;
  end if;
  perform private.pf_audit(a, 'candidate_save', 'candidate', r.id::text, r.est_id, to_jsonb(r) - 'phone' - 'email');
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات غير صحيحة');
end $$;

/** move a candidate along the pipeline; hiring is its own step */
create or replace function public.platform_hr_candidate_move(p_token text, p_id uuid, p_stage text, p_note text default null, p_at timestamptz default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); c private.hr_candidates; j private.hr_jobs;
begin
  if not private.pf_can(a, 'hr.recruit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into c from private.hr_candidates where id = p_id for update; if c.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into j from private.hr_jobs where id = c.job_id; if j.branch is not null and not private.pf_in_scope(a, j.est_id, j.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if not ((c.stage, p_stage) in (('applied','screening'),('screening','interview'),('interview','interview'),('interview','offer'),('applied','interview'),('screening','applied'),('interview','screening'),('offer','interview'),('rejected','applied'),('withdrawn','applied'))
          or (p_stage in ('rejected','withdrawn') and c.stage in ('applied','screening','interview','offer'))) then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'هذه الخطوة غير متاحة من المرحلة الحالية'); end if;
  if p_stage in ('rejected','withdrawn') and coalesce(trim(p_note),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'السبب مطلوب'); end if;
  if p_stage = 'interview' and p_at is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'موعد المقابلة مطلوب'); end if;
  update private.hr_candidates set stage = p_stage, updated_at = now() where id = p_id;
  insert into private.hr_candidate_events (candidate_id, kind, from_stage, to_stage, note, scheduled_at, by_actor) values (p_id, case when p_stage = 'interview' then 'interview' else 'stage' end, c.stage, p_stage, nullif(trim(p_note),''), p_at, a ->> 'id');
  perform private.pf_audit(a, 'candidate_move', 'candidate', p_id::text, c.est_id, jsonb_build_object('from', c.stage, 'to', p_stage));
  return json_build_object('ok', true);
end $$;

create or replace function public.platform_hr_candidate_note(p_token text, p_id uuid, p_note text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); c private.hr_candidates; j private.hr_jobs;
begin
  if not private.pf_can(a, 'hr.recruit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into c from private.hr_candidates where id = p_id; if c.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into j from private.hr_jobs where id = c.job_id; if j.branch is not null and not private.pf_in_scope(a, j.est_id, j.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_note),'') = '' then return json_build_object('ok', false, 'code', 'invalid'); end if;
  insert into private.hr_candidate_events (candidate_id, kind, note, by_actor) values (p_id, 'note', trim(p_note), a ->> 'id');
  return json_build_object('ok', true);
end $$;

/** the accepted offer becomes an employee file in state 'new' (activation stays a separate, logged step) */
create or replace function public.platform_hr_candidate_hire(p_token text, p_id uuid, p_start date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); c private.hr_candidates; j private.hr_jobs; e private.hr_employees; pos private.hr_positions;
begin
  if not (private.pf_can(a, 'hr.recruit') and private.pf_can(a, 'hr.edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into c from private.hr_candidates where id = p_id for update; if c.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into j from private.hr_jobs where id = c.job_id for update;
  if j.branch is null or not private.pf_in_scope(a, j.est_id, j.branch) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'حدد فرع الوظيفة قبل التعيين'); end if;
  if c.stage <> 'offer' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'التعيين بعد العرض الوظيفي'); end if;
  if p_start is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'تاريخ المباشرة مطلوب'); end if;
  select * into pos from private.hr_positions where id = j.position_id;
  insert into private.hr_employees (est_id, brand_key, branch, full_name, phone, email, nationality, job_title, position_id, department_id, start_date, hire_date, status, created_by, updated_by, notes)
  values (j.est_id, j.brand_key, j.branch, c.full_name, c.phone, c.email, c.nationality, coalesce(pos.title, j.title), j.position_id, coalesce(j.department_id, pos.department_id), p_start, p_start, 'new', a ->> 'id', a ->> 'id', 'من التوظيف: وظيفة رقم ' || j.no) returning * into e;
  insert into private.hr_status_log (employee_id, from_status, to_status, reason, effective_date, by_actor) values (e.id, 'accepted', 'new', 'تعيين من التوظيف', p_start, a ->> 'id');
  update private.hr_candidates set stage = 'hired', employee_id = e.id, updated_at = now() where id = p_id;
  insert into private.hr_candidate_events (candidate_id, kind, from_stage, to_stage, note, by_actor) values (p_id, 'stage', 'offer', 'hired', 'مباشرة ' || p_start, a ->> 'id');
  if (select count(*) from private.hr_candidates where job_id = j.id and stage = 'hired') >= j.openings then update private.hr_jobs set status = 'closed', updated_at = now(), updated_by = a ->> 'id' where id = j.id; end if;
  perform private.pf_audit(a, 'candidate_hire', 'employee', e.id::text, e.est_id, jsonb_build_object('candidate', p_id, 'job', j.id));
  return json_build_object('ok', true, 'data', jsonb_build_object('employee_id', e.id));
exception when unique_violation then return json_build_object('ok', false, 'code', 'duplicate', 'message', 'بيانات مكررة مع موظف آخر');
end $$;

-- ── performance ────────────────────────────────────────────────────────────
create or replace function public.platform_hr_cycles(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
      'counts', (select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) from (select r.status, count(*) n from private.hr_reviews r join private.hr_employees e on e.id = r.employee_id where r.cycle_id = c.id and private.pf_in_scope(a, e.est_id, e.branch) group by r.status) s),
      'avg', (select round(avg(r.score), 2) from private.hr_reviews r join private.hr_employees e on e.id = r.employee_id where r.cycle_id = c.id and r.score is not null and private.pf_in_scope(a, e.est_id, e.branch))) order by c.period_from desc)
    from private.hr_review_cycles c where (p_est is null or c.est_id = p_est) and (c.status <> 'draft' or private.pf_can(a, 'hr.perf'))
      and (private.pf_can(a, 'hr.perf') or private.pf_can(a, 'hr.view') or exists (select 1 from private.hr_reviews r where r.cycle_id = c.id and r.employee_id = me.id))), '[]'::jsonb));
end $$;

/** a cycle: draft → open (a review row for each working employee of the establishment) → closed */
create or replace function public.platform_hr_cycle_save(p_token text, p_c jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_review_cycles; old private.hr_review_cycles; n int := 0;
begin
  if not private.pf_can(a, 'hr.perf') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if nullif(p_c ->> 'id','') is null then
    if coalesce(trim(p_c ->> 'name'),'') = '' or nullif(p_c ->> 'period_from','') is null or nullif(p_c ->> 'period_to','') is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الاسم والفترة مطلوبة'); end if;
    insert into private.hr_review_cycles (est_id, name, period_from, period_to, scale_max, criteria, created_by)
    values (p_c ->> 'est_id', trim(p_c ->> 'name'), (p_c ->> 'period_from')::date, (p_c ->> 'period_to')::date, coalesce(nullif(p_c ->> 'scale_max','')::int, 5), coalesce(p_c -> 'criteria', '[]'::jsonb), a ->> 'id') returning * into r;
  else
    select * into old from private.hr_review_cycles where id = (p_c ->> 'id')::uuid for update; if old.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    if p_c ->> 'status' = 'open' and old.status = 'draft' then
      if not (a ->> 'kind' = 'owner' or (a ->> 'all')::boolean) then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'فتح الدورة للمنشأة كلها يحتاج كل الفروع'); end if;
      if jsonb_array_length(old.criteria) = 0 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'أضف معايير التقييم أولاً'); end if;
      insert into private.hr_reviews (cycle_id, employee_id) select old.id, e.id from private.hr_employees e where e.est_id = old.est_id and e.status in ('new','probation','active','on_leave','suspended') on conflict do nothing;
      get diagnostics n = row_count;
      update private.hr_review_cycles set status = 'open' where id = old.id returning * into r;
    elsif p_c ->> 'status' = 'closed' and old.status = 'open' then
      update private.hr_review_cycles set status = 'closed' where id = old.id returning * into r;
    elsif old.status = 'draft' then
      update private.hr_review_cycles set name = coalesce(nullif(trim(p_c ->> 'name'),''), name), period_from = coalesce(nullif(p_c ->> 'period_from','')::date, period_from), period_to = coalesce(nullif(p_c ->> 'period_to','')::date, period_to),
        scale_max = coalesce(nullif(p_c ->> 'scale_max','')::int, scale_max), criteria = coalesce(p_c -> 'criteria', criteria) where id = old.id returning * into r;
    else return json_build_object('ok', false, 'code', 'invalid', 'message', 'الدورة المفتوحة أو المغلقة لا تتغير معاييرها'); end if;
  end if;
  perform private.pf_audit(a, 'cycle_save', 'review_cycle', r.id::text, r.est_id, to_jsonb(r) || jsonb_build_object('reviews_created', n));
  return json_build_object('ok', true, 'data', to_jsonb(r) || jsonb_build_object('reviews_created', n));
exception when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات غير صحيحة');
end $$;

create or replace function public.platform_hr_reviews(p_token text, p_cycle uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); c private.hr_review_cycles;
begin
  select * into c from private.hr_review_cycles where id = p_cycle; if c.id is null or a is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  return json_build_object('ok', true, 'data', json_build_object('cycle', to_jsonb(c), 'reviews', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('employee', e.full_name, 'branch', e.branch, 'job_title', e.job_title, 'mine', e.id = me.id, 'i_manage', e.manager_id = me.id,
      'goals', (select coalesce(jsonb_agg(to_jsonb(g) order by g.created_at), '[]'::jsonb) from private.hr_goals g where g.cycle_id = c.id and g.employee_id = e.id)) order by e.full_name)
    from private.hr_reviews r join private.hr_employees e on e.id = r.employee_id
    where r.cycle_id = p_cycle and ((private.pf_can(a, 'hr.perf') or private.pf_can(a, 'hr.view')) and private.pf_in_scope(a, e.est_id, e.branch) or e.id = me.id or e.manager_id = me.id)), '[]'::jsonb)));
end $$;

create or replace function public.platform_hr_goal_save(p_token text, p_g jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; c private.hr_review_cycles; r private.hr_goals; old private.hr_goals;
begin
  if nullif(p_g ->> 'id','') is not null then select * into old from private.hr_goals where id = (p_g ->> 'id')::uuid for update; if old.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if; end if;
  select * into e from private.hr_employees where id = coalesce(old.employee_id, (p_g ->> 'employee_id')::uuid);
  select * into c from private.hr_review_cycles where id = coalesce(old.cycle_id, (p_g ->> 'cycle_id')::uuid);
  if e.id is null or c.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not ((private.pf_can(a, 'hr.perf') and private.pf_in_scope(a, e.est_id, e.branch)) or private.hr_mgr_of(e.id)) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if c.status = 'closed' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الدورة مغلقة'); end if;
  if old.id is null then
    if coalesce(trim(p_g ->> 'title'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الهدف مطلوب'); end if;
    insert into private.hr_goals (cycle_id, employee_id, title, kpi, target, actual, weight, created_by)
    values (c.id, e.id, trim(p_g ->> 'title'), nullif(trim(p_g ->> 'kpi'),''), nullif(p_g ->> 'target','')::numeric, nullif(p_g ->> 'actual','')::numeric, coalesce(nullif(p_g ->> 'weight','')::numeric, 1), a ->> 'id') returning * into r;
  else
    update private.hr_goals set title = coalesce(nullif(trim(p_g ->> 'title'),''), title), kpi = nullif(trim(p_g ->> 'kpi'),''), target = nullif(p_g ->> 'target','')::numeric, actual = nullif(p_g ->> 'actual','')::numeric,
      weight = coalesce(nullif(p_g ->> 'weight','')::numeric, weight), updated_at = now() where id = old.id returning * into r;
  end if;
  perform private.pf_audit(a, 'goal_save', 'employee', e.id::text, e.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات غير صحيحة');
end $$;

/** scores are {criterion: value}; every criterion of the cycle, each within 1..scale */
create or replace function private.hr_scores_ok(p_c private.hr_review_cycles, p_s jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_s) = 'object' and not exists (select 1 from jsonb_array_elements_text(p_c.criteria) k where not (p_s ? k) or (p_s ->> k) !~ '^\d+(\.\d+)?$' or (p_s ->> k)::numeric < 1 or (p_s ->> k)::numeric > p_c.scale_max); $$;

create or replace function public.platform_hr_review_self(p_token text, p_id uuid, p_scores jsonb, p_note text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); r private.hr_reviews; c private.hr_review_cycles;
begin
  select * into r from private.hr_reviews where id = p_id for update; if r.id is null or me.id is null or r.employee_id <> me.id then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into c from private.hr_review_cycles where id = r.cycle_id; if c.status <> 'open' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الدورة غير مفتوحة'); end if;
  if r.status not in ('pending','self_done') then return json_build_object('ok', false, 'code', 'invalid', 'message', 'قُيّمت بالفعل'); end if;
  if not private.hr_scores_ok(c, p_scores) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'قيّم كل المعايير من 1 إلى ' || c.scale_max); end if;
  update private.hr_reviews set self_scores = p_scores, self_note = nullif(trim(p_note),''), self_at = now(), status = 'self_done' where id = p_id;
  perform private.pf_audit(a, 'review_self', 'employee', r.employee_id::text, c.est_id, jsonb_build_object('review', p_id));
  return json_build_object('ok', true);
end $$;

create or replace function public.platform_hr_review_save(p_token text, p_id uuid, p_scores jsonb, p_note text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); r private.hr_reviews; c private.hr_review_cycles; e private.hr_employees; sc numeric;
begin
  select * into r from private.hr_reviews where id = p_id for update; if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into e from private.hr_employees where id = r.employee_id; select * into c from private.hr_review_cycles where id = r.cycle_id;
  if e.id = me.id then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'لا يقيّم أحد نفسه هنا'); end if;
  if not ((private.pf_can(a, 'hr.perf') and private.pf_in_scope(a, e.est_id, e.branch)) or private.hr_mgr_of(e.id)) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if c.status <> 'open' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الدورة غير مفتوحة'); end if;
  if r.status = 'acknowledged' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اطّلع عليه الموظف'); end if;
  if not private.hr_scores_ok(c, p_scores) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'قيّم كل المعايير من 1 إلى ' || c.scale_max); end if;
  select round(avg(v::numeric), 2) into sc from jsonb_each_text(p_scores) x(k, v);
  update private.hr_reviews set scores = p_scores, score = sc, manager_note = nullif(trim(p_note),''), reviewer = a ->> 'id', reviewed_at = now(), status = 'reviewed' where id = p_id;
  perform private.pf_audit(a, 'review_save', 'employee', e.id::text, e.est_id, jsonb_build_object('review', p_id, 'score', sc));
  return json_build_object('ok', true, 'data', json_build_object('score', sc));
end $$;

create or replace function public.platform_hr_review_ack(p_token text, p_id uuid, p_note text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); r private.hr_reviews;
begin
  select * into r from private.hr_reviews where id = p_id for update; if r.id is null or me.id is null or r.employee_id <> me.id then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if r.status <> 'reviewed' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'لم يُقيَّم بعد'); end if;
  update private.hr_reviews set ack_at = now(), ack_note = nullif(trim(p_note),''), status = 'acknowledged' where id = p_id;
  perform private.pf_audit(a, 'review_ack', 'employee', r.employee_id::text, null, jsonb_build_object('review', p_id));
  return json_build_object('ok', true);
end $$;

-- ── training and skills ────────────────────────────────────────────────────
create or replace function public.platform_hr_trainings(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('enrolled', (select coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object('employee', e.full_name, 'branch', e.branch) order by e.full_name), '[]'::jsonb)
        from private.hr_training_enrol x join private.hr_employees e on e.id = x.employee_id where x.training_id = t.id and ((private.pf_can(a, 'hr.training') or private.pf_can(a, 'hr.view')) and private.pf_in_scope(a, e.est_id, e.branch) or e.id = me.id))) order by coalesce(t.starts_on, t.created_at::date) desc)
    from private.hr_trainings t where (p_est is null or t.est_id = p_est)
      and (private.pf_can(a, 'hr.training') or private.pf_can(a, 'hr.view') or exists (select 1 from private.hr_training_enrol x where x.training_id = t.id and x.employee_id = me.id))), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_training_save(p_token text, p_t jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.hr_trainings;
begin
  if not private.pf_can(a, 'hr.training') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_t ->> 'title'),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'العنوان مطلوب'); end if;
  if nullif(p_t ->> 'id','') is null then
    insert into private.hr_trainings (est_id, title, provider, kind, skill, starts_on, ends_on, hours, cost, valid_months, status, created_by)
    values (p_t ->> 'est_id', trim(p_t ->> 'title'), nullif(trim(p_t ->> 'provider'),''), coalesce(nullif(p_t ->> 'kind',''),'internal'), nullif(trim(p_t ->> 'skill'),''), nullif(p_t ->> 'starts_on','')::date, nullif(p_t ->> 'ends_on','')::date,
            nullif(p_t ->> 'hours','')::numeric, nullif(p_t ->> 'cost','')::numeric, nullif(p_t ->> 'valid_months','')::int, coalesce(nullif(p_t ->> 'status',''),'planned'), a ->> 'id') returning * into r;
  else
    update private.hr_trainings set title = trim(p_t ->> 'title'), provider = nullif(trim(p_t ->> 'provider'),''), kind = coalesce(nullif(p_t ->> 'kind',''), kind), skill = nullif(trim(p_t ->> 'skill'),''),
      starts_on = nullif(p_t ->> 'starts_on','')::date, ends_on = nullif(p_t ->> 'ends_on','')::date, hours = nullif(p_t ->> 'hours','')::numeric, cost = nullif(p_t ->> 'cost','')::numeric,
      valid_months = nullif(p_t ->> 'valid_months','')::int, status = coalesce(nullif(p_t ->> 'status',''), status) where id = (p_t ->> 'id')::uuid returning * into r;
    if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  perform private.pf_audit(a, 'training_save', 'training', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when check_violation then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات غير صحيحة');
end $$;

/** enrol, complete (sets expiry from valid_months; a first level 2 in the training's skill), no-show or cancel, for several employees */
create or replace function public.platform_hr_enrol(p_token text, p_training uuid, p_employees uuid[], p_action text, p_score numeric default null, p_date date default current_date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); t private.hr_trainings; e private.hr_employees; n int := 0; refused jsonb := '[]'::jsonb;
begin
  if not private.pf_can(a, 'hr.training') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into t from private.hr_trainings where id = p_training; if t.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if p_action not in ('enrol','complete','no_show','cancel') then return json_build_object('ok', false, 'code', 'invalid'); end if;
  for e in select * from private.hr_employees where id = any(p_employees) loop
    if e.est_id <> t.est_id or not private.pf_in_scope(a, e.est_id, e.branch) then refused := refused || jsonb_build_object('employee', e.full_name, 'why', 'خارج النطاق'); continue; end if;
    if p_action = 'enrol' then
      if e.status not in ('new','probation','active','on_leave','suspended') then refused := refused || jsonb_build_object('employee', e.full_name, 'why', 'ليس على رأس العمل'); continue; end if;
      insert into private.hr_training_enrol (training_id, employee_id, updated_by) values (t.id, e.id, a ->> 'id') on conflict (training_id, employee_id) do update set status = 'enrolled', updated_at = now(), updated_by = excluded.updated_by;
    else
      update private.hr_training_enrol set status = case p_action when 'complete' then 'completed' when 'no_show' then 'no_show' else 'cancelled' end,
        score = case when p_action = 'complete' then p_score else score end, completed_on = case when p_action = 'complete' then coalesce(p_date, current_date) else null end,
        expires_on = case when p_action = 'complete' and t.valid_months is not null then (coalesce(p_date, current_date) + make_interval(months => t.valid_months))::date else null end,
        updated_at = now(), updated_by = a ->> 'id' where training_id = t.id and employee_id = e.id;
      if not found then refused := refused || jsonb_build_object('employee', e.full_name, 'why', 'غير مسجل'); continue; end if;
      if p_action = 'complete' and t.skill is not null then
        insert into private.hr_employee_skills (employee_id, skill, level, source, updated_by) values (e.id, t.skill, 2, 'تدريب: ' || t.title, a ->> 'id') on conflict (employee_id, skill) do nothing;
      end if;
    end if;
    n := n + 1;
  end loop;
  perform private.pf_audit(a, 'enrol_' || p_action, 'training', t.id::text, t.est_id, jsonb_build_object('count', n));
  return json_build_object('ok', true, 'data', json_build_object('done', n, 'refused', refused));
end $$;

create or replace function public.platform_hr_skills(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not (private.pf_can(a, 'hr.training') or private.pf_can(a, 'hr.view')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', json_build_object(
    'skills', coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('employee', e.full_name, 'branch', e.branch, 'position_id', e.position_id)) from private.hr_employee_skills s join private.hr_employees e on e.id = s.employee_id
       where (p_est is null or e.est_id = p_est) and e.status in ('new','probation','active','on_leave','suspended') and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb),
    'required', coalesce((select jsonb_agg(jsonb_build_object('position_id', p.id, 'title', p.title, 'skills', p.skills)) from private.hr_positions p where (p_est is null or p.est_id = p_est) and jsonb_typeof(p.skills) = 'array' and jsonb_array_length(p.skills) > 0), '[]'::jsonb),
    'expiring', coalesce((select jsonb_agg(jsonb_build_object('employee', e.full_name, 'training', t.title, 'expires_on', x.expires_on) order by x.expires_on) from private.hr_training_enrol x join private.hr_trainings t on t.id = x.training_id join private.hr_employees e on e.id = x.employee_id
       where x.status = 'completed' and x.expires_on is not null and x.expires_on <= current_date + 60 and (p_est is null or e.est_id = p_est) and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb)));
end $$;

create or replace function public.platform_hr_skill_set(p_token text, p_emp uuid, p_skill text, p_level int, p_source text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees;
begin
  select * into e from private.hr_employees where id = p_emp; if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not ((private.pf_can(a, 'hr.training') and private.pf_in_scope(a, e.est_id, e.branch)) or private.hr_mgr_of(e.id)) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(trim(p_skill),'') = '' or p_level is null or p_level not between 1 and 5 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'المهارة ومستواها من 1 إلى 5'); end if;
  insert into private.hr_employee_skills (employee_id, skill, level, source, updated_by) values (e.id, trim(p_skill), p_level, nullif(trim(p_source),''), a ->> 'id')
  on conflict (employee_id, skill) do update set level = excluded.level, source = coalesce(excluded.source, private.hr_employee_skills.source), updated_at = now(), updated_by = excluded.updated_by;
  perform private.pf_audit(a, 'skill_set', 'employee', e.id::text, e.est_id, jsonb_build_object('skill', p_skill, 'level', p_level));
  return json_build_object('ok', true);
end $$;

revoke all on function private.hr_mgr_of(uuid), private.hr_scores_ok(private.hr_review_cycles, jsonb) from public, anon, authenticated;
revoke all on function public.platform_hr_jobs(text,text), public.platform_hr_job_save(text,jsonb), public.platform_hr_candidates(text,uuid), public.platform_hr_candidate_save(text,jsonb),
  public.platform_hr_candidate_move(text,uuid,text,text,timestamptz), public.platform_hr_candidate_note(text,uuid,text), public.platform_hr_candidate_hire(text,uuid,date),
  public.platform_hr_cycles(text,text), public.platform_hr_cycle_save(text,jsonb), public.platform_hr_reviews(text,uuid), public.platform_hr_goal_save(text,jsonb),
  public.platform_hr_review_self(text,uuid,jsonb,text), public.platform_hr_review_save(text,uuid,jsonb,text), public.platform_hr_review_ack(text,uuid,text),
  public.platform_hr_trainings(text,text), public.platform_hr_training_save(text,jsonb), public.platform_hr_enrol(text,uuid,uuid[],text,numeric,date), public.platform_hr_skills(text,text), public.platform_hr_skill_set(text,uuid,text,int,text) from public, anon;
grant execute on function public.platform_hr_jobs(text,text), public.platform_hr_job_save(text,jsonb), public.platform_hr_candidates(text,uuid), public.platform_hr_candidate_save(text,jsonb),
  public.platform_hr_candidate_move(text,uuid,text,text,timestamptz), public.platform_hr_candidate_note(text,uuid,text), public.platform_hr_candidate_hire(text,uuid,date),
  public.platform_hr_cycles(text,text), public.platform_hr_cycle_save(text,jsonb), public.platform_hr_reviews(text,uuid), public.platform_hr_goal_save(text,jsonb),
  public.platform_hr_review_self(text,uuid,jsonb,text), public.platform_hr_review_save(text,uuid,jsonb,text), public.platform_hr_review_ack(text,uuid,text),
  public.platform_hr_trainings(text,text), public.platform_hr_training_save(text,jsonb), public.platform_hr_enrol(text,uuid,uuid[],text,numeric,date), public.platform_hr_skills(text,text), public.platform_hr_skill_set(text,uuid,text,int,text) to authenticated;
