-- KAYO — Document Types, Per-Brand/Per-Branch Attachment Customization & Alerts Fix (1.7.490)
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Additive, idempotent migration. Safe to re-run in Supabase SQL Editor.
-- Includes:
--   1. Fix platform_hr_alerts (composite PKs on hr_training_enrol & hr_att_days have no .id column)
--   2. Brand/branch-aware scope (pf_in_scope_doc) on platform_file_begin/finish/access + platform_file_delete
--   3. Additive customization columns on private.doc_types (has_expiry, file_required, levels)
--   4. New table private.doc_requirements for per-Establishment / per-Brand / per-Branch customization
--   5. RPCs: platform_doc_types_all, updated platform_doc_type_upsert, platform_doc_requirements_*
-- ────────────────────────────────────────────────────────────────────────────────────────────

begin;

-- ── 1) Additive customization columns on private.doc_types ──────────────────────────────────
alter table private.doc_types
  add column if not exists has_expiry boolean not null default true,
  add column if not exists file_required boolean not null default false,
  add column if not exists levels text[] not null default '{establishment,brand,branch}';

-- ── 2) Per-Establishment / Per-Brand / Per-Branch document requirements ───────────────────────
create table if not exists private.doc_requirements (
  id            uuid primary key default gen_random_uuid(),
  est_id        text not null default 'est-main',
  target_kind   text not null check (target_kind in ('establishment', 'brand', 'branch')),
  brand_key     text,
  branch        text,
  apply_to      text not null default 'self' check (apply_to in ('self', 'branches')),
  type_id       uuid not null references private.doc_types(id) on delete cascade,
  mode          text not null default 'required' check (mode in ('required', 'excluded')),
  file_required boolean not null default false,
  notes         text,
  updated_at    timestamptz not null default now(),
  updated_by    text,
  check (target_kind <> 'establishment' or (brand_key is null and branch is null and apply_to = 'self')),
  check (target_kind <> 'brand' or (brand_key is not null and branch is null)),
  check (target_kind <> 'branch' or (brand_key is not null and branch is not null and apply_to = 'self'))
);

create unique index if not exists doc_requirements_uq
  on private.doc_requirements (est_id, target_kind, coalesce(brand_key, ''), coalesce(branch, ''), apply_to, type_id);

create index if not exists doc_requirements_scope_ix
  on private.doc_requirements (est_id, target_kind, brand_key, branch);

alter table private.doc_requirements enable row level security;

-- ── 3) Updated doc_types & doc_list RPCs ────────────────────────────────────────────────────
create or replace function public.platform_doc_types_all(p_token text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  if not (private.pf_can(a, 'docs.view') or private.pf_can(a, 'docs.types') or private.pf_can(a, 'hr.view')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(to_jsonb(t) order by t.scope, t.archived, t.name)
      from private.doc_types t
  ), '[]'::jsonb));
end $$;

create or replace function public.platform_doc_type_upsert(p_token text, p_t jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a jsonb := private.pf_actor(p_token);
  r private.doc_types;
  v_scope text := coalesce(nullif(p_t ->> 'scope', ''), 'establishment');
  v_name text := trim(coalesce(p_t ->> 'name', ''));
  v_has_exp boolean := coalesce((p_t ->> 'has_expiry')::boolean, true);
  v_file_req boolean := coalesce((p_t ->> 'file_required')::boolean, false);
  v_levels text[];
  v_alerts int[];
begin
  if not private.pf_can(a, 'docs.types') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if v_name = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اسم النوع مطلوب'); end if;
  if v_scope not in ('employee', 'establishment') then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'نطاق النوع غير صالح');
  end if;
  select coalesce(array_agg(x::int order by x::int desc), '{60,30,7}')
    into v_alerts
    from jsonb_array_elements_text(case when jsonb_typeof(p_t -> 'alert_days') = 'array' then p_t -> 'alert_days' else '[]'::jsonb end) x
   where x ~ '^\d+$' and x::int > 0 and x::int <= 365;
  if not v_has_exp then v_alerts := '{}'::int[]; end if;

  select coalesce(array_agg(x), '{establishment,brand,branch}')
    into v_levels
    from jsonb_array_elements_text(case when jsonb_typeof(p_t -> 'levels') = 'array' then p_t -> 'levels' else '[]'::jsonb end) x
   where x in ('establishment', 'brand', 'branch');
  if array_length(v_levels, 1) is null then v_levels := '{establishment,brand,branch}'; end if;

  insert into private.doc_types (id, scope, name, alert_days, archived, has_expiry, file_required, levels)
  values (coalesce(nullif(p_t ->> 'id', '')::uuid, gen_random_uuid()), v_scope, v_name, v_alerts,
          coalesce((p_t ->> 'archived')::boolean, false), v_has_exp, v_file_req, v_levels)
  on conflict (id) do update set
    name = excluded.name,
    alert_days = excluded.alert_days,
    archived = excluded.archived,
    has_expiry = excluded.has_expiry,
    file_required = excluded.file_required,
    levels = excluded.levels
  returning * into r;
  perform private.pf_audit(a, 'upsert', 'doc_type', r.id::text, null, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when unique_violation then
  return json_build_object('ok', false, 'code', 'duplicate', 'message', 'يوجد نوع بنفس الاسم');
end $$;

create or replace function public.platform_doc_list(p_token text default null, p_est text default null,
  p_owner_kind text default null, p_employee uuid default null, p_include_archived boolean default false)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(to_jsonb(d) || jsonb_build_object(
             'type_name', t.name,
             'type_alert_days', t.alert_days,
             'type_has_expiry', t.has_expiry,
             'type_file_required', t.file_required,
             'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'version', f.version, 'file_name', f.file_name,
                        'mime', f.mime, 'size_bytes', f.size_bytes, 'sha256', f.sha256, 'status', f.status))
                        from private.document_files f where f.document_id = d.id), '[]'::jsonb))
           order by d.expiry_date nulls last)
      from private.documents d join private.doc_types t on t.id = d.type_id
     where (p_est is null or d.est_id = p_est)
       and (p_owner_kind is null or d.owner_kind = p_owner_kind or (p_owner_kind = 'org' and d.owner_kind <> 'employee'))
       and (p_employee is null or d.employee_id = p_employee)
       and (p_include_archived or d.status <> 'archived')
       and private.pf_can(a, private.pf_doc_perm(d.owner_kind, 'view'))
       and private.pf_in_scope_doc(a, d.est_id, d.brand_key, d.branch)), '[]'::jsonb));
end $$;

-- ── 4) Document Requirements RPCs (Per-Establishment / Per-Brand / Per-Branch) ─────────────
create or replace function public.platform_doc_requirements_list(p_token text default null, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  if not (private.pf_can(a, 'docs.view') or private.pf_can(a, 'docs.types')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(to_jsonb(r) || jsonb_build_object('type_name', t.name, 'type_has_expiry', t.has_expiry)
           order by r.target_kind, r.brand_key nulls first, r.branch nulls first, t.name)
      from private.doc_requirements r
      join private.doc_types t on t.id = r.type_id
     where (p_est is null or r.est_id = p_est)
       and not t.archived
  ), '[]'::jsonb));
end $$;

create or replace function public.platform_doc_requirement_save(p_token text, p_r jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a jsonb := private.pf_actor(p_token);
  v_est text := coalesce(nullif(p_r ->> 'est_id', ''), 'est-main');
  v_tk text := p_r ->> 'target_kind';
  v_bk text := nullif(p_r ->> 'brand_key', '');
  v_br text := nullif(p_r ->> 'branch', '');
  v_ap text := coalesce(nullif(p_r ->> 'apply_to', ''), 'self');
  v_tid uuid := nullif(p_r ->> 'type_id', '')::uuid;
  v_mode text := coalesce(nullif(p_r ->> 'mode', ''), 'required');
  v_freq boolean := coalesce((p_r ->> 'file_required')::boolean, false);
  r private.doc_requirements;
begin
  if not private.pf_can(a, 'docs.types') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if v_tk not in ('establishment', 'brand', 'branch') or v_tid is null then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'بيانات التخصيص غير مكتملة');
  end if;
  if v_tk = 'establishment' then v_bk := null; v_br := null; v_ap := 'self';
  elsif v_tk = 'brand' then v_br := null; if v_bk is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اختر البراند'); end if;
  elsif v_tk = 'branch' then v_ap := 'self'; if v_bk is null or v_br is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اختر البراند والفرع'); end if;
  end if;
  if v_mode not in ('required', 'excluded') then v_mode := 'required'; end if;
  if v_ap not in ('self', 'branches') then v_ap := 'self'; end if;

  select * into r from private.doc_requirements
   where est_id = v_est and target_kind = v_tk
     and coalesce(brand_key, '') = coalesce(v_bk, '')
     and coalesce(branch, '') = coalesce(v_br, '')
     and apply_to = v_ap and type_id = v_tid;

  if r.id is null then
    insert into private.doc_requirements (est_id, target_kind, brand_key, branch, apply_to, type_id, mode, file_required, notes, updated_by)
    values (v_est, v_tk, v_bk, v_br, v_ap, v_tid, v_mode, v_freq, p_r ->> 'notes', a ->> 'id')
    returning * into r;
  else
    update private.doc_requirements
       set mode = v_mode, file_required = v_freq, notes = p_r ->> 'notes', updated_at = now(), updated_by = a ->> 'id'
     where id = r.id
    returning * into r;
  end if;

  perform private.pf_audit(a, 'upsert', 'doc_requirement', r.id::text, v_est, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

create or replace function public.platform_doc_requirement_delete(p_token text, p_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.doc_requirements;
begin
  if not private.pf_can(a, 'docs.types') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  delete from private.doc_requirements where id = p_id returning * into r;
  if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  perform private.pf_audit(a, 'delete', 'doc_requirement', r.id::text, r.est_id, to_jsonb(r));
  return json_build_object('ok', true);
end $$;

-- ── 5) Brand/Branch-aware File Upload, Download & Delete ────────────────────────────────────
create or replace function public.platform_file_begin(p_token text, p_document uuid, p_name text, p_mime text, p_size bigint, p_sha256 text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); d private.documents; f private.document_files;
begin
  select * into d from private.documents where id = p_document;
  if d.id is null or not private.pf_in_scope_doc(a, d.est_id, d.brand_key, d.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.pf_can(a, private.pf_doc_perm(d.owner_kind, 'edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(p_mime, '') not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic') then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'نوع الملف غير مسموح (PDF أو صورة)');
  end if;
  if coalesce(p_size, 0) <= 0 or p_size > 15728640 then return json_build_object('ok', false, 'code', 'invalid', 'message', 'حجم الملف أكبر من 15MB'); end if;
  if lower(coalesce(p_sha256, '')) !~ '^[0-9a-f]{64}$' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'بصمة الملف غير صالحة'); end if;
  select * into f from private.document_files where document_id = d.id and sha256 = lower(p_sha256);
  if f.id is not null and f.status = 'synced' then
    return json_build_object('ok', true, 'duplicate', true, 'data', to_jsonb(f));
  end if;
  if f.id is null then
    insert into private.document_files (document_id, version, storage_path, file_name, mime, size_bytes, sha256, status, created_by)
    values (d.id, d.version, d.est_id || '/' || d.id || '/' || gen_random_uuid() || '.' ||
              case p_mime when 'application/pdf' then 'pdf' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'image/heic' then 'heic' else 'jpg' end,
            left(coalesce(nullif(trim(p_name), ''), 'file'), 120), p_mime, p_size, lower(p_sha256), 'upload_pending', a ->> 'id')
    returning * into f;
  else
    update private.document_files set status = 'upload_pending' where id = f.id returning * into f;
  end if;
  perform private.pf_audit(a, 'file_begin', 'document_file', f.id::text, d.est_id, jsonb_build_object('document', d.id, 'size', p_size));
  return json_build_object('ok', true, 'duplicate', false, 'data', to_jsonb(f));
end $$;

create or replace function public.platform_file_finish(p_token text, p_file uuid, p_ok boolean)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); f private.document_files; d private.documents; v_exists boolean;
begin
  select * into f from private.document_files where id = p_file;
  select * into d from private.documents where id = f.document_id;
  if f.id is null or not private.pf_in_scope_doc(a, d.est_id, d.brand_key, d.branch) or not private.pf_can(a, private.pf_doc_perm(d.owner_kind, 'edit')) then
    return json_build_object('ok', false, 'code', 'not_found');
  end if;
  select exists (select 1 from storage.objects o where o.bucket_id = 'et-docs' and o.name = f.storage_path) into v_exists;
  update private.document_files set status = case when p_ok and v_exists then 'synced' else 'failed' end
   where id = f.id returning * into f;
  return json_build_object('ok', true, 'data', to_jsonb(f));
end $$;

create or replace function public.platform_file_access(p_token text, p_file uuid, p_action text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); f private.document_files; d private.documents;
begin
  select * into f from private.document_files where id = p_file;
  select * into d from private.documents where id = f.document_id;
  if f.id is null or not private.pf_in_scope_doc(a, d.est_id, d.brand_key, d.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.pf_can(a, private.pf_doc_perm(d.owner_kind, case when p_action = 'upload' then 'edit' else 'view' end)) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_action = 'upload' and f.status = 'synced' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الملف مرفوع بالفعل'); end if;
  perform private.pf_audit(a, 'file_' || p_action, 'document_file', f.id::text, d.est_id, null);
  return json_build_object('ok', true, 'path', f.storage_path, 'mime', f.mime, 'file_name', f.file_name, 'sha256', f.sha256, 'size', f.size_bytes);
end $$;

create or replace function public.platform_file_delete(p_token text, p_file uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); f private.document_files; d private.documents;
begin
  select * into f from private.document_files where id = p_file;
  if f.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  select * into d from private.documents where id = f.document_id;
  if d.id is null or not private.pf_in_scope_doc(a, d.est_id, d.brand_key, d.branch) then
    return json_build_object('ok', false, 'code', 'not_found');
  end if;
  if not private.pf_can(a, private.pf_doc_perm(d.owner_kind, 'edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  delete from private.document_files where id = f.id;
  perform private.pf_audit(a, 'file_delete', 'document_file', f.id::text, d.est_id, jsonb_build_object('document', d.id, 'file_name', f.file_name));
  return json_build_object('ok', true);
end $$;

-- ── 6) Fix platform_hr_alerts (composite PKs on hr_training_enrol & hr_att_days) ────────────
create or replace function public.platform_hr_alerts(p_token text, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a jsonb := private.pf_actor(p_token);
  v_uid uuid;
  v_has_team boolean := false;
  res jsonb := '[]'::jsonb;
begin
  if a is null then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  begin v_uid := nullif(a ->> 'id', '')::uuid; exception when invalid_text_representation then v_uid := null; end;
  if v_uid is not null then
    v_has_team := exists (select 1 from private.hr_subordinate_ids(v_uid) limit 1);
  end if;
  if not (private.pf_can(a, 'hr.view') or v_has_team) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;

  -- A) Employee documents from private.documents
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'doc:' || d.id,
      'source', 'document',
      'kind', 'paper',
      'doc_id', d.id,
      'type_name', t.name,
      'level', case when d.expiry_date < current_date then 'high' when d.expiry_date <= current_date + 14 then 'high' when d.expiry_date <= current_date + 30 then 'mid' else 'low' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', t.name || case when nullif(trim(d.title), '') is not null then ' — ' || trim(d.title) else '' end,
      'ref_no', d.ref_no,
      'issuer', d.issuer,
      'start_date', d.issue_date,
      'date', d.expiry_date,
      'days_left', (d.expiry_date - current_date),
      'alert_window', greatest(coalesce((select max(x) from unnest(coalesce(d.alert_days, t.alert_days)) x), 60), 60),
      'status', case when d.status = 'renewing' then 'renewing' when d.expiry_date < current_date then 'expired' else 'active' end,
      'version', d.version,
      'has_file', exists (select 1 from private.document_files f where f.document_id = d.id and f.status = 'synced')
    ) order by d.expiry_date)
    from private.documents d
    join private.doc_types t on t.id = d.type_id
    join private.hr_employees e on e.id = d.employee_id
    left join private.hr_departments dp on dp.id = e.department_id
   where d.owner_kind = 'employee'
     and d.status in ('active', 'renewing', 'needs_review')
     and d.expiry_date is not null
     and d.expiry_date <= current_date + greatest(coalesce((select max(x) from unnest(coalesce(d.alert_days, t.alert_days)) x), 60), 60)
     and e.status in ('new', 'probation', 'active', 'on_leave', 'suspended')
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- B) Inline employee file expiry fields (deduplicated against private.documents)
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'emp:' || e.id || ':' || x.k,
      'source', 'employee_field',
      'kind', 'paper',
      'type_name', x.w,
      'level', case when x.d < current_date then 'high' when x.d <= current_date + 14 then 'high' when x.d <= current_date + 30 then 'mid' else 'low' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', x.w,
      'start_date', x.sd,
      'date', x.d,
      'days_left', (x.d - current_date),
      'alert_window', x.win,
      'status', case when x.d < current_date then 'expired' else 'active' end,
      'has_file', false
    ) order by x.d)
    from private.hr_employees e
    left join private.hr_departments dp on dp.id = e.department_id
    cross join lateral (values
      ('id', 'الهوية / الإقامة', e.id_issue, e.id_expiry, 60, '(هوية|إقامة|اقامة)'),
      ('passport', 'جواز السفر', null::date, e.passport_expiry, 180, 'جواز'),
      ('permit', 'تصريح العمل', null::date, e.work_permit_expiry, 60, 'تصريح'),
      ('insurance', 'التأمين الطبي', null::date, e.insurance_expiry, 60, 'تأمين')
    ) x(k, w, sd, d, win, pat)
   where x.d is not null
     and x.d <= current_date + x.win
     and e.status in ('new', 'probation', 'active', 'on_leave', 'suspended')
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
     and not exists (
       select 1 from private.documents dd join private.doc_types dt on dt.id = dd.type_id
        where dd.employee_id = e.id and dd.owner_kind = 'employee'
          and dd.status in ('active', 'renewing', 'needs_review')
          and (dt.name ~ x.pat or coalesce(dd.title, '') ~ x.pat)
     )
  ), '[]'::jsonb);

  -- C) Employee contracts
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'ctr:' || c.id,
      'source', 'contract',
      'kind', 'contract',
      'contract_id', c.id,
      'contract_no', c.contract_no,
      'level', case when c.end_date < current_date then 'high' when c.end_date <= current_date + 14 then 'high' when c.end_date <= current_date + 30 then 'mid' else 'low' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', case when c.status = 'renewing' then 'عقد قيد التجديد' when c.end_date < current_date then 'عقد منتهي لم يُجدَّد' else 'نهاية العقد' end
              || case when nullif(trim(c.contract_no), '') is not null then ' (' || trim(c.contract_no) || ')' else '' end,
      'ref_no', c.contract_no,
      'start_date', c.start_date,
      'date', c.end_date,
      'days_left', (c.end_date - current_date),
      'alert_window', 60,
      'status', case when c.status = 'renewing' then 'renewing' when c.end_date < current_date then 'expired' else 'active' end,
      'version', coalesce(c.version, 1),
      'has_file', true
    ) order by c.end_date)
    from private.hr_contracts c
    join private.hr_employees e on e.id = c.employee_id
    left join private.hr_departments dp on dp.id = e.department_id
   where c.end_date is not null
     and c.end_date <= current_date + 60
     and coalesce(c.status, 'active') in ('active', 'renewing', 'expired')
     and e.status in ('new', 'probation', 'active', 'on_leave', 'suspended')
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- D) Probation ending
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'prob:' || e.id,
      'source', 'probation',
      'kind', 'probation',
      'level', case when e.probation_end <= current_date + 7 then 'high' else 'mid' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', 'نهاية فترة التجربة: قرار التثبيت',
      'start_date', coalesce(e.start_date, e.hire_date),
      'date', e.probation_end,
      'days_left', (e.probation_end - current_date),
      'alert_window', 30,
      'status', case when e.probation_end < current_date then 'expired' else 'active' end
    ) order by e.probation_end)
    from private.hr_employees e
    left join private.hr_departments dp on dp.id = e.department_id
   where e.status = 'probation'
     and e.probation_end is not null
     and e.probation_end <= current_date + 30
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- E) Training certificates expiring (composite PK: training_id + employee_id)
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'trn:' || x.training_id || ':' || x.employee_id,
      'source', 'training',
      'kind', 'training',
      'level', case when x.expires_on < current_date then 'high' when x.expires_on <= current_date + 14 then 'high' else 'mid' end,
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', 'شهادة ' || t.title,
      'start_date', t.starts_on,
      'date', x.expires_on,
      'days_left', (x.expires_on - current_date),
      'alert_window', 45,
      'status', case when x.expires_on < current_date then 'expired' else 'active' end
    ) order by x.expires_on)
    from private.hr_training_enrol x
    join private.hr_trainings t on t.id = x.training_id
    join private.hr_employees e on e.id = x.employee_id
    left join private.hr_departments dp on dp.id = e.department_id
   where x.status = 'completed'
     and x.expires_on is not null
     and x.expires_on <= current_date + 45
     and e.status in ('new', 'probation', 'active', 'on_leave', 'suspended')
     and (p_est is null or e.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- F) Overdue approval requests
  res := res || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', 'req:' || r.id,
      'source', 'request',
      'kind', 'request',
      'level', 'high',
      'employee', e.full_name,
      'employee_id', e.id,
      'est_id', e.est_id,
      'brand_key', e.brand_key,
      'branch', e.branch,
      'department_id', e.department_id,
      'department', coalesce(dp.name, e.department),
      'what', 'طلب رقم ' || r.no || ' متأخر في الاعتماد',
      'date', r.submitted_at::date,
      'days_left', (r.submitted_at::date - current_date)
    ))
    from private.hr_requests r
    join private.hr_employees e on e.id = r.employee_id
    left join private.hr_departments dp on dp.id = e.department_id
    left join private.hr_flows f on f.est_id = r.est_id and f.kind = r.kind and f.active
   where r.status = 'pending'
     and r.updated_at < now() - make_interval(days => coalesce(f.escalate_days, 3))
     and (p_est is null or r.est_id = p_est)
     and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
  ), '[]'::jsonb);

  -- G) Open payroll drafts (only with hr.pay.view)
  if private.pf_can(a, 'hr.pay.view') then
    res := res || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', 'pay:' || ru.id,
        'source', 'payroll',
        'kind', 'payroll',
        'level', case when ru.period < to_char(current_date, 'YYYY-MM') then 'high' else 'low' end,
        'est_id', ru.est_id,
        'branch', ru.branch,
        'what', 'مسيرة ' || ru.period || ' ' || case ru.status when 'draft' then 'لم تُعتمد' else 'لم تُصرف' end,
        'date', ru.computed_at::date
      ))
      from private.hr_payroll_runs ru
     where ru.status in ('draft', 'approved')
       and (p_est is null or ru.est_id = p_est)
       and (
         (ru.branch is null and (a ->> 'kind' = 'owner' or coalesce((a ->> 'all')::boolean, false)))
         or (ru.branch is not null and private.pf_in_scope(a, ru.est_id, ru.branch))
       )
    ), '[]'::jsonb);
  end if;

  -- H) Incomplete attendance days (composite PK: employee_id + work_date)
  if private.pf_can(a, 'hr.att.view') then
    res := res || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', 'att:' || d.employee_id || ':' || d.work_date,
        'source', 'attendance',
        'kind', 'attendance',
        'level', 'low',
        'employee', e.full_name,
        'employee_id', e.id,
        'est_id', e.est_id,
        'brand_key', e.brand_key,
        'branch', e.branch,
        'department_id', e.department_id,
        'department', coalesce(dp.name, e.department),
        'what', 'يوم تسجيله ناقص',
        'date', d.work_date
      ))
      from private.hr_att_days d
      join private.hr_employees e on e.id = d.employee_id
      left join private.hr_departments dp on dp.id = e.department_id
     where d.state = 'incomplete'
       and not d.approved
       and d.work_date between current_date - 7 and current_date - 1
       and (p_est is null or e.est_id = p_est)
       and private.hr_can_see_emp(a, e.id, e.est_id, e.branch)
    ), '[]'::jsonb);
  end if;

  return json_build_object('ok', true, 'data', res);
end $$;

-- ── 7) Permissions on new & updated RPCs ────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'platform_doc_types_all(text)',
    'platform_doc_type_upsert(text, jsonb)',
    'platform_doc_list(text, text, text, uuid, boolean)',
    'platform_doc_requirements_list(text, text)',
    'platform_doc_requirement_save(text, jsonb)',
    'platform_doc_requirement_delete(text, uuid)',
    'platform_file_begin(text, uuid, text, text, bigint, text)',
    'platform_file_finish(text, uuid, boolean)',
    'platform_file_access(text, uuid, text)',
    'platform_file_delete(text, uuid)',
    'platform_hr_alerts(text, text)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

commit;
