-- HRMS 1.7.436: monthly score = half attendance + half the manager's daily rating; the manager's count of people not rated today;
-- face photos for punching with the employee's explicit consent: one reference photo, a photo taken at each portal punch,
-- reviewed by a person (no automatic face matching). Withdrawing consent removes the reference photo.

create table if not exists private.hr_face_refs (
  employee_id uuid primary key references private.hr_employees(id) on delete restrict,
  data text check (data is null or (data like 'data:image/%' and length(data) < 300000)),
  consent_at timestamptz, consent_text text, withdrawn_at timestamptz, updated_at timestamptz not null default now());
alter table private.hr_face_refs enable row level security;

create table if not exists private.hr_punch_photos (
  punch_id uuid primary key references private.hr_punches(id) on delete restrict,
  employee_id uuid not null references private.hr_employees(id) on delete restrict,
  data text not null check (data like 'data:image/%' and length(data) < 300000),
  review text check (review in ('ok','rejected')), reviewed_by text, reviewed_at timestamptz, created_at timestamptz not null default now());
alter table private.hr_punch_photos enable row level security;

/** the employee records (or replaces) his reference face photo; consent is required and its wording is kept */
create or replace function public.platform_hr_face_set(p_token text, p_data text, p_consent text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null or me.id is null then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'حسابك غير مربوط بملف موظف'); end if;
  if coalesce(trim(p_consent),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الموافقة مطلوبة'); end if;
  if p_data is null or p_data !~ '^data:image/(jpeg|png|webp);base64,' or length(p_data) >= 300000 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'صورة غير صالحة'); end if;
  insert into private.hr_face_refs (employee_id, data, consent_at, consent_text, withdrawn_at) values (me.id, p_data, now(), trim(p_consent), null)
  on conflict (employee_id) do update set data = excluded.data, consent_at = now(), consent_text = excluded.consent_text, withdrawn_at = null, updated_at = now();
  perform private.pf_audit(a, 'face_set', 'employee', me.id::text, me.est_id, jsonb_build_object('consent', true));
  return json_build_object('ok', true);
end $$;

/** withdrawing consent removes the reference photo (punch photos already taken stay with their punches as attendance evidence) */
create or replace function public.platform_hr_face_withdraw(p_token text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if me.id is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  update private.hr_face_refs set data = null, withdrawn_at = now(), updated_at = now() where employee_id = me.id;
  perform private.pf_audit(a, 'face_withdraw', 'employee', me.id::text, me.est_id, null);
  return json_build_object('ok', true);
end $$;

/** a portal punch with the photo taken at that moment */
create or replace function public.platform_hr_punch_photo(p_token text, p_kind text, p_data text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); r json; pid uuid;
begin
  if me.id is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_data is null or p_data !~ '^data:image/(jpeg|png|webp);base64,' or length(p_data) >= 300000 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الصورة مطلوبة'); end if;
  r := public.platform_hr_punch(p_token, me.id, p_kind, null, 'portal', null, null, null);
  if (r ->> 'ok')::boolean is not true then return r; end if;
  select id into pid from private.hr_punches where employee_id = me.id and kind = p_kind and not voided order by created_at desc limit 1;
  insert into private.hr_punch_photos (punch_id, employee_id, data) values (pid, me.id, p_data);
  return json_build_object('ok', true, 'data', json_build_object('punch', pid));
end $$;

/** photos to review: punch photo beside the reference, for the direct manager or attendance reviewers in scope */
create or replace function public.platform_hr_punch_photos(p_token text, p_from date default null, p_to date default null, p_pending boolean default true)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(jsonb_build_object('punch_id', x.punch_id, 'employee_id', e.id, 'employee', e.full_name, 'branch', e.branch, 'kind', p.kind, 'at', p.at, 'voided', p.voided,
      'photo', x.data, 'ref', f.data, 'review', x.review) order by p.at desc)
    from private.hr_punch_photos x join private.hr_punches p on p.id = x.punch_id join private.hr_employees e on e.id = x.employee_id left join private.hr_face_refs f on f.employee_id = e.id
    where (not p_pending or x.review is null) and p.at >= coalesce(p_from, current_date - 14) and p.at < coalesce(p_to, current_date) + 1
      and (private.hr_mgr_of(e.id) or ((private.pf_can(a, 'hr.att.approve') or private.pf_can(a, 'hr.att.edit')) and private.pf_in_scope(a, e.est_id, e.branch)))), '[]'::jsonb));
end $$;

/** a reviewer accepts the photo, or rejects it: the punch is voided with the reason */
create or replace function public.platform_hr_punch_review(p_token text, p_punch uuid, p_ok boolean, p_reason text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); x private.hr_punch_photos; e private.hr_employees; r json;
begin
  select * into x from private.hr_punch_photos where punch_id = p_punch for update; if x.punch_id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into e from private.hr_employees where id = x.employee_id;
  if not (private.hr_mgr_of(e.id) or ((private.pf_can(a, 'hr.att.approve') or private.pf_can(a, 'hr.att.edit')) and private.pf_in_scope(a, e.est_id, e.branch))) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if e.id = (private.hr_me()).id then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'لا يراجع أحد تسجيله'); end if;
  if not p_ok then
    if coalesce(trim(p_reason),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'سبب الرفض مطلوب'); end if;
    update private.hr_punches set voided = true, voided_by = a ->> 'id', void_reason = 'صورة التسجيل: ' || trim(p_reason) where id = p_punch;
    perform private.hr_att_compute(e.id, (select (p.at at time zone private.hr_tz(e.est_id))::date from private.hr_punches p where p.id = p_punch));
  end if;
  update private.hr_punch_photos set review = case when p_ok then 'ok' else 'rejected' end, reviewed_by = a ->> 'id', reviewed_at = now() where punch_id = p_punch;
  perform private.pf_audit(a, 'punch_review', 'employee', e.id::text, e.est_id, jsonb_build_object('punch', p_punch, 'ok', p_ok, 'reason', p_reason));
  return json_build_object('ok', true);
end $$;

revoke all on function public.platform_hr_face_set(text,text,text), public.platform_hr_face_withdraw(text), public.platform_hr_punch_photo(text,text,text), public.platform_hr_punch_photos(text,date,date,boolean), public.platform_hr_punch_review(text,uuid,boolean,text) from public, anon;
grant execute on function public.platform_hr_face_set(text,text,text), public.platform_hr_face_withdraw(text), public.platform_hr_punch_photo(text,text,text), public.platform_hr_punch_photos(text,date,date,boolean), public.platform_hr_punch_review(text,uuid,boolean,text) to authenticated;

-- patched in place: hr_month_stats adds total (half score, half rating, or whichever exists) and basis;
-- platform_hr_me adds face (registered, consent date) and unrated_today (direct reports at work today without a rating).
