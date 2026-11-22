-- HRMS 1.7.435: more portal requests (ticket, leave encashment, raise, letter), daily manager rating rolled into a monthly score, employee photos.
-- Additive: the flows kind check is widened (same list plus four kinds); new tables; functions patched in place where noted.

alter table private.hr_flows drop constraint if exists hr_flows_kind_check;
alter table private.hr_flows add constraint hr_flows_kind_check check (kind = any (array['leave','advance','loan','att_fix','shift_swap','data_change','transfer','exit','permission','other','ticket','encash','raise','letter']));

create table if not exists private.hr_daily_ratings (
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  day date not null, stars int not null check (stars between 1 and 5), note text,
  by_actor text, at timestamptz not null default now(), primary key (employee_id, day));
alter table private.hr_daily_ratings enable row level security;

create table if not exists private.hr_employee_photos (
  employee_id uuid primary key references private.hr_employees(id) on delete restrict,
  data text not null check (data like 'data:image/%' and length(data) < 300000),
  updated_at timestamptz not null default now(), updated_by text);
alter table private.hr_employee_photos enable row level security;

/** a manager (or HR with hr.perf) rates a day: 1 to 5 stars, within the last 7 days, never himself */
create or replace function public.platform_hr_rate_day(p_token text, p_emp uuid, p_day date, p_stars int, p_note text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; me private.hr_employees := private.hr_me();
begin
  select * into e from private.hr_employees where id = p_emp; if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if e.id = me.id then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'لا يقيّم أحد نفسه'); end if;
  if not (private.hr_mgr_of(e.id) or (private.pf_can(a, 'hr.perf') and private.pf_in_scope(a, e.est_id, e.branch))) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_day is null or p_day > current_date or p_day < current_date - 7 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'التقييم لليوم أو آخر 7 أيام'); end if;
  if p_stars is null or p_stars not between 1 and 5 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'من نجمة إلى 5'); end if;
  if p_stars <= 2 and coalesce(trim(p_note),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اكتب السبب للتقييم المنخفض'); end if;
  insert into private.hr_daily_ratings (employee_id, day, stars, note, by_actor) values (e.id, p_day, p_stars, nullif(trim(p_note),''), a ->> 'id')
  on conflict (employee_id, day) do update set stars = excluded.stars, note = excluded.note, by_actor = excluded.by_actor, at = now();
  perform private.pf_audit(a, 'rate_day', 'employee', e.id::text, e.est_id, jsonb_build_object('day', p_day, 'stars', p_stars));
  return json_build_object('ok', true);
end $$;

create or replace function public.platform_hr_ratings(p_token text, p_emp uuid, p_month text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; me private.hr_employees := private.hr_me(); f date := (coalesce(p_month, to_char(current_date,'YYYY-MM')) || '-01')::date;
begin
  select * into e from private.hr_employees where id = p_emp; if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not (e.id = me.id or private.hr_mgr_of(e.id) or ((private.pf_can(a, 'hr.perf') or private.pf_can(a, 'hr.view')) and private.pf_in_scope(a, e.est_id, e.branch))) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(jsonb_build_object('day', r.day, 'stars', r.stars, 'note', r.note) order by r.day desc) from private.hr_daily_ratings r where r.employee_id = e.id and r.day >= f and r.day < f + interval '1 month'), '[]'::jsonb));
end $$;

create or replace function public.platform_hr_photo_set(p_token text, p_emp uuid, p_data text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; me private.hr_employees := private.hr_me();
begin
  select * into e from private.hr_employees where id = p_emp; if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not (e.id = me.id or (private.pf_can(a, 'hr.edit') and private.pf_in_scope(a, e.est_id, e.branch))) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_data is null or p_data !~ '^data:image/(jpeg|png|webp);base64,' or length(p_data) >= 300000 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'صورة غير صالحة أو كبيرة'); end if;
  insert into private.hr_employee_photos (employee_id, data, updated_by) values (e.id, p_data, a ->> 'id')
  on conflict (employee_id) do update set data = excluded.data, updated_at = now(), updated_by = excluded.updated_by;
  perform private.pf_audit(a, 'photo', 'employee', e.id::text, e.est_id, null);
  return json_build_object('ok', true);
end $$;

/** approved requests of the new kinds: encashment leaves the balance and goes to payroll as a pending item; a raise sets the new basic; a ticket with an amount goes to payroll pending */
create or replace function private.hr_req_apply_more(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r private.hr_requests; e private.hr_employees; pay private.hr_employee_pay; t private.hr_leave_types; d numeric; amt numeric; per text := to_char(current_date, 'YYYY-MM');
begin
  select * into r from private.hr_requests where id = p_id; select * into e from private.hr_employees where id = r.employee_id; select * into pay from private.hr_employee_pay where employee_id = e.id;
  if r.kind = 'encash' then
    select * into t from private.hr_leave_types where est_id = e.est_id and code = 'annual' and active limit 1; d := (r.payload ->> 'days')::numeric;
    if t.id is null or d is null or d <= 0 then return; end if;
    insert into private.hr_leave_ledger (employee_id, type_id, year, kind, days, request_id, note, by_actor) values (e.id, t.id, extract(year from current_date)::int, 'settle', -d, p_id, 'صرف رصيد: طلب #' || r.no, 'system');
    amt := round((coalesce(pay.basic,0) + coalesce(pay.housing,0) + coalesce(pay.transport,0)) / 30 * d, 2);
    if amt > 0 then insert into private.hr_adjustments (est_id, employee_id, period, kind, label, amount, reason, source, created_by) values (e.est_id, e.id, per, 'earning', 'صرف رصيد إجازة ' || d || ' يوم', amt, 'طلب #' || r.no, 'settlement', 'system'); end if;
  elsif r.kind = 'raise' then
    amt := round(nullif(r.payload ->> 'new_basic','')::numeric, 2); if amt is null or amt <= 0 then return; end if;
    insert into private.hr_employee_pay (employee_id, basic, updated_by) values (e.id, amt, 'system')
    on conflict (employee_id) do update set basic = excluded.basic, updated_at = now(), updated_by = 'system';
    perform private.pf_audit(jsonb_build_object('id','system'), 'pay', 'employee', e.id::text, e.est_id, jsonb_build_object('from', jsonb_build_object('basic', pay.basic), 'to', jsonb_build_object('basic', amt), 'request', r.no));
  elsif r.kind = 'ticket' then
    amt := round(nullif(r.payload ->> 'amount','')::numeric, 2);
    if amt > 0 then insert into private.hr_adjustments (est_id, employee_id, period, kind, label, amount, reason, source, created_by) values (e.est_id, e.id, per, 'earning', 'بدل تذكرة طيران', amt, 'طلب #' || r.no, 'manual', 'system'); end if;
  end if;
end $$;

revoke all on function private.hr_req_apply_more(uuid) from public, anon, authenticated;
revoke all on function public.platform_hr_rate_day(text,uuid,date,int,text), public.platform_hr_ratings(text,uuid,text), public.platform_hr_photo_set(text,uuid,text) from public, anon;
grant execute on function public.platform_hr_rate_day(text,uuid,date,int,text), public.platform_hr_ratings(text,uuid,text), public.platform_hr_photo_set(text,uuid,text) to authenticated;

-- patched in place (see the migration hrms_portal2): hr_req_apply calls hr_req_apply_more; platform_hr_request_submit checks the new kinds
-- (encash: days within the annual balance; raise: a new basic; ticket: travel date; letter: addressee); platform_hr_seed_sa adds their flows;
-- hr_month_stats adds rating (average stars x 20) and rated_days; platform_hr_board / platform_hr_me / platform_hr_team add the photo.
