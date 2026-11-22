-- HRMS 1.7.439: colleagues' review in an open cycle (anonymous to the person rated, shown only as an average of two or more),
-- and a yearly training budget against the cost of the year's programmes.

create table if not exists private.hr_peer_reviews (
  cycle_id uuid not null references private.hr_review_cycles(id) on delete restrict,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  reviewer_id uuid not null references private.hr_employees(id) on delete restrict,
  scores jsonb not null, note text, at timestamptz not null default now(),
  primary key (cycle_id, employee_id, reviewer_id), check (employee_id <> reviewer_id));
alter table private.hr_peer_reviews enable row level security;

create table if not exists private.hr_training_budgets (
  est_id text not null, year int not null check (year between 2000 and 2100), amount numeric(14,2) not null check (amount >= 0),
  updated_at timestamptz not null default now(), updated_by text, primary key (est_id, year));
alter table private.hr_training_budgets enable row level security;

/** colleagues I may rate in open cycles: same branch, at work, not me, not my manager */
create or replace function public.platform_hr_peer_list(p_token text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if me.id is null then return json_build_object('ok', true, 'data', '[]'::json); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(jsonb_build_object('cycle_id', y.id, 'cycle', y.name, 'criteria', y.criteria, 'scale_max', y.scale_max, 'employee_id', c.id, 'employee', c.full_name,
      'done', exists (select 1 from private.hr_peer_reviews p where p.cycle_id = y.id and p.employee_id = c.id and p.reviewer_id = me.id)) order by y.name, c.full_name)
    from private.hr_review_cycles y join private.hr_reviews r on r.cycle_id = y.id join private.hr_employees c on c.id = r.employee_id
    where y.status = 'open' and y.est_id = me.est_id and c.id <> me.id and c.id is distinct from me.manager_id and c.branch is not distinct from me.branch and c.status in ('new','probation','active','on_leave')), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_peer_save(p_token text, p_cycle uuid, p_emp uuid, p_scores jsonb, p_note text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); y private.hr_review_cycles; c private.hr_employees;
begin
  if me.id is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into y from private.hr_review_cycles where id = p_cycle; select * into c from private.hr_employees where id = p_emp;
  if y.id is null or c.id is null or y.status <> 'open' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الدورة غير مفتوحة'); end if;
  if c.id = me.id or c.id = me.manager_id or c.branch is distinct from me.branch or c.est_id <> me.est_id then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'تقيّم زملاء فرعك فقط'); end if;
  if not exists (select 1 from private.hr_reviews r where r.cycle_id = y.id and r.employee_id = c.id) then return json_build_object('ok', false, 'code', 'invalid'); end if;
  if not private.hr_scores_ok(y, p_scores) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'قيّم كل المعايير من 1 إلى ' || y.scale_max); end if;
  insert into private.hr_peer_reviews (cycle_id, employee_id, reviewer_id, scores, note) values (y.id, c.id, me.id, p_scores, nullif(trim(p_note),''))
  on conflict (cycle_id, employee_id, reviewer_id) do update set scores = excluded.scores, note = excluded.note, at = now();
  return json_build_object('ok', true);
end $$;

create or replace function public.platform_hr_training_budget(p_token text, p_est text, p_year int, p_amount numeric default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); b numeric; spent numeric;
begin
  if not (private.pf_can(a, 'hr.training') or private.pf_can(a, 'hr.view')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_amount is not null then
    if not private.pf_can(a, 'hr.training') or p_amount < 0 then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    insert into private.hr_training_budgets (est_id, year, amount, updated_by) values (p_est, p_year, round(p_amount, 2), a ->> 'id')
    on conflict (est_id, year) do update set amount = excluded.amount, updated_at = now(), updated_by = excluded.updated_by;
    perform private.pf_audit(a, 'training_budget', 'training', p_est || ':' || p_year, p_est, jsonb_build_object('amount', p_amount));
  end if;
  select amount into b from private.hr_training_budgets where est_id = p_est and year = p_year;
  select coalesce(sum(cost), 0) into spent from private.hr_trainings where est_id = p_est and status <> 'cancelled' and extract(year from coalesce(starts_on, created_at::date)) = p_year;
  return json_build_object('ok', true, 'data', json_build_object('year', p_year, 'budget', b, 'spent', spent));
end $$;

revoke all on function public.platform_hr_peer_list(text), public.platform_hr_peer_save(text,uuid,uuid,jsonb,text), public.platform_hr_training_budget(text,text,int,numeric) from public, anon;
grant execute on function public.platform_hr_peer_list(text), public.platform_hr_peer_save(text,uuid,uuid,jsonb,text), public.platform_hr_training_budget(text,text,int,numeric) to authenticated;

-- patched in place: platform_hr_reviews adds peer_avg and peer_count per review (average only when 2 or more colleagues rated; no names).
