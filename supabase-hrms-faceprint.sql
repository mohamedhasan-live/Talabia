-- HRMS 1.7.437: face print attendance. Replaces 1.7.436's photo approach (no photo was ever stored).
-- What is kept: only a face descriptor (128 numbers computed on the device), encrypted with pgcrypto using a key held in Supabase Vault,
-- plus the employee's written consent (text and date). No image is stored or sent anywhere. Matching happens on the device:
-- the descriptor is returned only to the employee himself, at his own punch. Deleting it (by him, by HR, or when service ends) removes it.

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'hr_face_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'hr_face_key', 'KAYO HR: encrypts face descriptors');
  end if;
end $$;

create table if not exists private.hr_face_templates (
  employee_id uuid primary key references private.hr_employees(id) on delete restrict,
  enc bytea, model text not null default 'face-api 1.7.15 recognition 128',
  consent_at timestamptz not null, consent_text text not null, created_at timestamptz not null default now(), deleted_at timestamptz, deleted_by text);
alter table private.hr_face_templates enable row level security;

create or replace function private.hr_face_key()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'hr_face_key' limit 1; $$;

/** the employee enrolls his own face print after written consent: 128 numbers, encrypted at rest */
create or replace function public.platform_hr_face_enroll(p_token text, p_desc jsonb, p_consent text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me();
begin
  if a is null or me.id is null then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'حسابك غير مربوط بملف موظف'); end if;
  if coalesce(trim(p_consent),'') = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الموافقة المكتوبة مطلوبة'); end if;
  if jsonb_typeof(p_desc) <> 'array' or jsonb_array_length(p_desc) <> 128 or exists (select 1 from jsonb_array_elements(p_desc) x where jsonb_typeof(x) <> 'number' or abs(x::text::numeric) > 2) then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'بصمة غير صالحة'); end if;
  insert into private.hr_face_templates (employee_id, enc, consent_at, consent_text) values (me.id, extensions.pgp_sym_encrypt(p_desc::text, private.hr_face_key()), now(), trim(p_consent))
  on conflict (employee_id) do update set enc = excluded.enc, consent_at = now(), consent_text = excluded.consent_text, created_at = now(), deleted_at = null, deleted_by = null;
  perform private.pf_audit(a, 'face_enroll', 'employee', me.id::text, me.est_id, jsonb_build_object('consent', true));
  return json_build_object('ok', true);
end $$;

/** the employee's own print, decrypted only for him, so his device can compare */
create or replace function public.platform_hr_face_template(p_token text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); t private.hr_face_templates;
begin
  if me.id is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into t from private.hr_face_templates where employee_id = me.id and enc is not null;
  if t.employee_id is null then return json_build_object('ok', true, 'data', null); end if;
  return json_build_object('ok', true, 'data', json_build_object('desc', extensions.pgp_sym_decrypt(t.enc, private.hr_face_key())::jsonb, 'model', t.model));
end $$;

/** delete a face print: the employee himself, or HR (hr.edit) in scope, e.g. when service ends */
create or replace function public.platform_hr_face_delete(p_token text, p_emp uuid default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); e private.hr_employees;
begin
  select * into e from private.hr_employees where id = coalesce(p_emp, me.id); if e.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not (e.id = me.id or (private.pf_can(a, 'hr.edit') and private.pf_in_scope(a, e.est_id, e.branch))) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  update private.hr_face_templates set enc = null, deleted_at = now(), deleted_by = a ->> 'id' where employee_id = e.id and enc is not null;
  perform private.pf_audit(a, 'face_delete', 'employee', e.id::text, e.est_id, null);
  return json_build_object('ok', true);
end $$;

/** a punch after the device matched the face: source 'face', with the distance the device measured */
create or replace function public.platform_hr_punch_face(p_token text, p_kind text, p_distance numeric)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); me private.hr_employees := private.hr_me(); r json;
begin
  if me.id is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if not exists (select 1 from private.hr_face_templates where employee_id = me.id and enc is not null) then return json_build_object('ok', false, 'code', 'invalid', 'message', 'لا بصمة وجه مسجلة'); end if;
  if p_distance is null or p_distance < 0 or p_distance >= 0.5 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الوجه غير مطابق'); end if;
  r := public.platform_hr_punch(p_token, me.id, p_kind, null, 'face', 'مطابقة الوجه على الجهاز: ' || round(p_distance, 3), null, null);
  return r;
end $$;

alter table private.hr_punches drop constraint if exists hr_punches_source_check;
alter table private.hr_punches add constraint hr_punches_source_check check (source = any (array['manual','portal','qr','gps','device','import','face']));

-- 1.7.436's photo functions are switched off (they stored images); their tables hold no rows
revoke all on function public.platform_hr_face_set(text,text,text), public.platform_hr_punch_photo(text,text,text) from authenticated;

revoke all on function private.hr_face_key() from public, anon, authenticated;
revoke all on function public.platform_hr_face_enroll(text,jsonb,text), public.platform_hr_face_template(text), public.platform_hr_face_delete(text,uuid), public.platform_hr_punch_face(text,text,numeric) from public, anon;
grant execute on function public.platform_hr_face_enroll(text,jsonb,text), public.platform_hr_face_template(text), public.platform_hr_face_delete(text,uuid), public.platform_hr_punch_face(text,text,numeric) to authenticated;

-- patched in place: platform_hr_me 'face' reads hr_face_templates; platform_hr_punch keeps 'face' as the source when given;
-- platform_hr_offboard_step on close deletes the face print.
