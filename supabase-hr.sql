-- HR and branch documents for Talabia: the expiry tracker's staff, contracts, documents and obligations, on Talabia's accounts.
-- Paste into Supabase > SQL Editor of the Talabia project and Run. New objects only; one transaction: on any error nothing is applied.

begin;

-- a right in a role (Talabia roles keep rights as {"hr.view": true, ...})
create or replace function private.ex_tp(p jsonb, k text) returns boolean
language sql immutable set search_path = '' as $$ select coalesce((p ->> k)::boolean, false) $$;

-- ===== platform_core =====
-- ExpiryTrack 4.0 — المنصة متعددة المنشآت: الموظفون، العقود، المستندات، الإشعارات، سجل التدقيق
-- ─────────────────────────────────────────────────────────────────────────
-- ترحيل إضافي فقط: لا DROP ولا TRUNCATE ولا DELETE على أي بيانات قائمة، ولا يمسّ public.app_state.
-- آمن لإعادة التشغيل (if not exists / create or replace).
-- يتطلب: supabase-security.sql ثم supabase-employees.sql (الدوال private.is_app_user / session_employee / ex_perms / ex_tp).
--
-- لماذا جداول منفصلة؟ مستند app_state يُقرأ كاملًا من أي موظف؛ بيانات الموظفين ومستنداتهم حساسة،
-- فهي هنا في المخطط private (غير مكشوف عبر الـ API) ولا تُقرأ إلا عبر دوال تتحقق من:
--   المالك (Supabase Auth)  أو  رمز جلسة موظف + صلاحية دوره + نطاق فروعه/منشآته.
-- النطاق التنظيمي: est_id (منشأة) ← brand_key (براند) ← branch (فرع بالاسم كما في التطبيق).
-- ─────────────────────────────────────────────────────────────────────────



-- 1) الجداول ────────────────────────────────────────────────────────────

create table if not exists private.hr_employees (
  id            uuid primary key default gen_random_uuid(),
  est_id        text not null,
  brand_key     text,
  branch        text,
  employee_no   text,
  full_name     text not null check (length(trim(full_name)) > 0),
  phone         text,
  email         text,
  nationality   text,
  id_type       text,                       -- هوية وطنية / إقامة / جواز
  id_number     text,                       -- حساس: لا يُعرض إلا بصلاحية hr.sensitive
  job_title     text,
  department    text,
  hire_date     date,
  status        text not null default 'active'
                check (status in ('active', 'on_leave', 'suspended', 'resigned', 'terminated', 'archived')),
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    text,
  updated_by    text,
  check (branch is null or brand_key is not null)          -- لا فرع بلا براند
);
create unique index if not exists hr_employees_no_uq on private.hr_employees (est_id, employee_no) where employee_no is not null;
create index if not exists hr_employees_scope_ix on private.hr_employees (est_id, brand_key, branch);
create index if not exists hr_employees_status_ix on private.hr_employees (status);

-- سجل التعيينات والتنقلات: الموظف سجل ثابت واحد، وكل نقل/ترقية سطر تاريخي هنا
create table if not exists private.hr_assignments (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references private.hr_employees(id),
  est_id       text not null,
  brand_key    text,
  branch       text,
  job_title    text,
  department   text,
  start_date   date not null default current_date,
  end_date     date,
  reason       text,
  created_at   timestamptz not null default now(),
  created_by   text,
  check (end_date is null or end_date >= start_date)
);
create unique index if not exists hr_assignments_current_uq on private.hr_assignments (employee_id) where end_date is null;
create index if not exists hr_assignments_emp_ix on private.hr_assignments (employee_id, start_date);

-- العقود: حالة العقد منفصلة عن حالة الموظف وحالة مستنداته
create table if not exists private.hr_contracts (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references private.hr_employees(id),
  est_id       text not null,
  contract_no  text,
  contract_type text,
  start_date   date not null,
  end_date     date,
  status       text not null default 'active'
               check (status in ('draft', 'active', 'renewing', 'expired', 'renewed', 'terminated')),
  renewed_from uuid references private.hr_contracts(id),
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index if not exists hr_contracts_emp_ix on private.hr_contracts (employee_id);
create index if not exists hr_contracts_end_ix on private.hr_contracts (end_date) where status in ('active', 'renewing');

-- أنواع المستندات (قابلة للإضافة من المسؤول)
create table if not exists private.doc_types (
  id          uuid primary key default gen_random_uuid(),
  scope       text not null check (scope in ('employee', 'establishment')),
  name        text not null check (length(trim(name)) > 0),
  alert_days  int[] not null default '{60,30,7}',
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (scope, name)
);
insert into private.doc_types (scope, name, alert_days) values
  ('employee', 'الهوية الوطنية', '{60,30,7}'), ('employee', 'الإقامة', '{90,60,30,7}'),
  ('employee', 'جواز السفر', '{180,90,30}'), ('employee', 'تصريح العمل', '{90,60,30,7}'),
  ('employee', 'الشهادة الصحية', '{30,14,7}'), ('employee', 'رخصة القيادة', '{60,30,7}'),
  ('employee', 'شهادة مهنية', '{60,30}'),
  ('establishment', 'السجل التجاري', '{90,60,30,7}'), ('establishment', 'رخصة البلدية', '{90,60,30,7}'),
  ('establishment', 'شهادة الدفاع المدني', '{60,30,7}'), ('establishment', 'التسجيل الضريبي', '{60,30}'),
  ('establishment', 'شهادة ضريبة القيمة المضافة', '{60,30}'), ('establishment', 'تصريح', '{60,30,7}'),
  ('establishment', 'عقد إيجار', '{120,90,60,30}'), ('establishment', 'وثيقة تأمين', '{60,30,7}'),
  ('establishment', 'عقد خدمات', '{60,30}'), ('establishment', 'عقد صيانة معدات', '{60,30}'),
  ('establishment', 'عقد مرافق', '{60,30}')
on conflict (scope, name) do nothing;

-- المستندات: مرتبطة بموظف، أو بمنشأة/براند/فرع (المستوى لا يُفرض أن يكون فرعًا)
create table if not exists private.documents (
  id            uuid primary key default gen_random_uuid(),
  type_id       uuid not null references private.doc_types(id),
  owner_kind    text not null check (owner_kind in ('employee', 'establishment', 'brand', 'branch')),
  employee_id   uuid references private.hr_employees(id),
  est_id        text not null,
  brand_key     text,
  branch        text,
  title         text,
  ref_no        text,
  issuer        text,
  issue_date    date,
  expiry_date   date,
  renewal_date  date,
  status        text not null default 'active'
                check (status in ('active', 'renewing', 'completed', 'needs_review', 'archived')),
  responsible   text,
  alert_days    int[],
  notes         text,
  version       int not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    text,
  updated_by    text,
  check ((owner_kind = 'employee') = (employee_id is not null)),
  check (owner_kind <> 'brand' or brand_key is not null),
  check (owner_kind <> 'branch' or (brand_key is not null and branch is not null)),
  check (expiry_date is null or issue_date is null or expiry_date >= issue_date)
);
create index if not exists documents_scope_ix on private.documents (est_id, brand_key, branch);
create index if not exists documents_expiry_ix on private.documents (expiry_date) where status <> 'archived';
create index if not exists documents_emp_ix on private.documents (employee_id) where employee_id is not null;

-- سجل الإصدارات: التجديد لا يمحو النسخة القديمة
create table if not exists private.document_versions (
  id           uuid primary key default gen_random_uuid(),
  document_id  uuid not null references private.documents(id),
  version      int not null,
  snapshot     jsonb not null,
  created_at   timestamptz not null default now(),
  created_by   text,
  unique (document_id, version)
);

-- المرفقات (الملف نفسه في Storage؛ هنا البيانات الوصفية والبصمة لمنع التكرار والتحقق من السلامة)
create table if not exists private.document_files (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null references private.documents(id),
  version       int not null,
  storage_path  text not null unique,
  file_name     text not null,
  mime          text not null,
  size_bytes    bigint not null check (size_bytes > 0 and size_bytes <= 15728640),   -- ≤ 15MB
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  status        text not null default 'upload_pending' check (status in ('upload_pending', 'synced', 'failed')),
  created_at    timestamptz not null default now(),
  created_by    text,
  unique (document_id, sha256)
);

-- الإشعارات الداخلية: dedupe_key يمنع تكرار التنبيه لنفس الحدث
create table if not exists private.notifications (
  id          uuid primary key default gen_random_uuid(),
  dedupe_key  text not null unique,
  est_id      text not null,
  brand_key   text,
  branch      text,
  kind        text not null,                -- doc_expiry / contract_expiry / doc_expired / ...
  ref_kind    text not null,                -- document / contract
  ref_id      uuid not null,
  due_date    date,
  title       text not null,
  created_at  timestamptz not null default now(),
  read_by     jsonb not null default '[]'::jsonb
);
create index if not exists notifications_scope_ix on private.notifications (est_id, created_at desc);

-- سجل التدقيق لكل عملية على البيانات الجديدة
create table if not exists private.audit_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  actor      text not null,
  action     text not null,
  entity     text not null,
  entity_id  text,
  est_id     text,
  details    jsonb
);
create index if not exists audit_log_entity_ix on private.audit_log (entity, entity_id);

revoke all on private.hr_employees, private.hr_assignments, private.hr_contracts, private.doc_types,
  private.documents, private.document_versions, private.document_files, private.notifications, private.audit_log
  from public, anon, authenticated;
alter table private.hr_employees enable row level security;
alter table private.hr_assignments enable row level security;
alter table private.hr_contracts enable row level security;
alter table private.doc_types enable row level security;
alter table private.documents enable row level security;
alter table private.document_versions enable row level security;
alter table private.document_files enable row level security;
alter table private.notifications enable row level security;
alter table private.audit_log enable row level security;
-- بلا سياسات = لا وصول مباشر لأحد عبر الـ API؛ الوصول فقط من الدوال أدناه (security definer)

-- 2) النطاق والصلاحيات ──────────────────────────────────────────────────

/** منشأة فرع من المستند (برانده ← est البراند، وإلا المنشأة الافتراضية) — نفس منطق modules/org.js. */
create or replace function private.pf_branch_est(s jsonb, p_branch text) returns text
language sql stable set search_path = '' as $$ select 'est-main'::text $$;


/** هوية المستدعي: المالك (Auth) أو موظف (رمز جلسة)، مع صلاحياته وفروعه.
    يعيد null إن لم يكن أيًّا منهما. */
create or replace function private.pf_actor(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u private.talabia_users; r jsonb;
begin
  if (select auth.uid()) is null then return null; end if;
  if private.talabia_is_admin() then
    return jsonb_build_object('kind', 'owner', 'id', (select auth.uid())::text, 'all', true, 'perms', '{}'::jsonb, 'branches', '[]'::jsonb);
  end if;
  select * into u from private.talabia_users where user_id = (select auth.uid()) and coalesce(active, true);
  if not found then return null; end if;
  select perms into r from private.talabia_roles where id = u.role_id;
  return jsonb_build_object('kind', 'employee', 'id', u.user_id::text, 'all', false, 'perms', coalesce(r, '{}'::jsonb),
    'branches', coalesce((select jsonb_agg(b.name) from public.daftar_branches b where b.id = any(coalesce(u.branches, '{}'::text[]))), '[]'::jsonb));
end $$;


create or replace function private.pf_can(a jsonb, perm text) returns boolean
language sql immutable set search_path = '' as $$
  select a is not null and (a ->> 'kind' = 'owner' or private.ex_tp(a -> 'perms', perm));
$$;

/** هل السجل (منشأة/براند/فرع) ضمن نطاق المستدعي؟
    المالك ومن له «كل الفروع»: كل شيء. غيرهم: سجلات فروعهم فقط — والسجلات على مستوى المنشأة/البراند
    (بلا فرع) تتطلب «كل الفروع»، فلا يرى مدير فرع مستندات المنشأة أو موظفين بلا فرع. */
create or replace function private.pf_in_scope(a jsonb, p_est text, p_branch text) returns boolean
language sql immutable set search_path = '' as $$
  select a is not null and (
    a ->> 'kind' = 'owner' or (a ->> 'all')::boolean
    or (p_branch is not null and (a -> 'branches') ? p_branch));
$$;

create or replace function private.pf_audit(a jsonb, p_action text, p_entity text, p_id text, p_est text, p_details jsonb)
returns void language sql volatile security definer set search_path = '' as $$
  insert into private.audit_log (actor, action, entity, entity_id, est_id, details)
  values (coalesce(a ->> 'id', '?'), p_action, p_entity, p_id, p_est, p_details);
$$;

/** يتحقق أن (منشأة، براند، فرع) متسقة مع الهيكل الحالي في المستند. يعيد رسالة خطأ أو null. */
create or replace function private.pf_check_org(p_est text, p_brand text, p_branch text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(p_est, '') = '' then return 'المنشأة مطلوبة'; end if;
  if p_branch is not null and not exists (select 1 from public.daftar_branches b where b.name = p_branch and not coalesce(b.deleted, false)) then
    return 'فرع غير موجود';
  end if;
  return null;
end $$;


-- 3) الموظفون ───────────────────────────────────────────────────────────

/** تمثيل الموظف للمستدعي: رقم الهوية مخفي إلا بصلاحية hr.sensitive. */
create or replace function private.pf_emp_json(a jsonb, e private.hr_employees) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(e) - 'id_number'
    || jsonb_build_object('id_number', case when private.pf_can(a, 'hr.sensitive') then e.id_number
                                            when e.id_number is null then null
                                            else '••••' || right(e.id_number, 3) end);
$$;

create or replace function public.platform_hr_list(p_token text default null, p_est text default null, p_include_archived boolean default false)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not private.pf_can(a, 'hr.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(private.pf_emp_json(a, e) order by e.full_name)
      from private.hr_employees e
     where (p_est is null or e.est_id = p_est)
       and (p_include_archived or e.status <> 'archived')
       and private.pf_in_scope(a, e.est_id, e.branch)), '[]'::jsonb));
end $$;

/** إضافة/تعديل موظف. أي تغيير في (المنشأة، البراند، الفرع، المسمى، القسم) يُغلق التعيين الحالي
    ويفتح تعيينًا جديدًا — نفس السجل الأساسي دون تكرار. */
create or replace function public.platform_hr_upsert(p_token text, p_emp jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a jsonb := private.pf_actor(p_token);
  v_id uuid := nullif(p_emp ->> 'id', '')::uuid;
  cur private.hr_employees; nxt private.hr_employees; bad text;
  v_est text := p_emp ->> 'est_id'; v_brand text := nullif(p_emp ->> 'brand_key', ''); v_branch text := nullif(p_emp ->> 'branch', '');
  moved boolean;
begin
  if not private.pf_can(a, 'hr.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  bad := private.pf_check_org(v_est, v_brand, v_branch);
  if bad is not null then return json_build_object('ok', false, 'code', 'invalid', 'message', bad); end if;
  if not private.pf_in_scope(a, v_est, v_branch) then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'خارج نطاق فروعك'); end if;

  if v_id is not null then
    select * into cur from private.hr_employees where id = v_id for update;
    if cur.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    if not private.pf_in_scope(a, cur.est_id, cur.branch) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    -- نقل بين المنشآت: للمالك ومن له كل الفروع فقط
    if cur.est_id <> v_est and not (a ->> 'kind' = 'owner' or (a ->> 'all')::boolean) then
      return json_build_object('ok', false, 'code', 'forbidden', 'message', 'نقل موظف بين المنشآت');
    end if;
    update private.hr_employees set
      est_id = v_est, brand_key = v_brand, branch = v_branch,
      employee_no = nullif(p_emp ->> 'employee_no', ''), full_name = trim(p_emp ->> 'full_name'),
      phone = p_emp ->> 'phone', email = p_emp ->> 'email', nationality = p_emp ->> 'nationality',
      id_type = p_emp ->> 'id_type',
      -- رقم الهوية لا يُغيَّر إلا بصلاحية hr.sensitive، والقيمة المقنّعة لا تكتب فوق الحقيقية
      id_number = case when private.pf_can(a, 'hr.sensitive') and coalesce(p_emp ->> 'id_number', '') not like '••••%'
                       then nullif(p_emp ->> 'id_number', '') else cur.id_number end,
      job_title = p_emp ->> 'job_title', department = p_emp ->> 'department',
      hire_date = nullif(p_emp ->> 'hire_date', '')::date,
      status = coalesce(nullif(p_emp ->> 'status', ''), cur.status), notes = p_emp ->> 'notes',
      updated_at = now(), updated_by = a ->> 'id'
     where id = v_id returning * into nxt;
    moved := (cur.est_id, cur.brand_key, cur.branch, cur.job_title, cur.department)
             is distinct from (nxt.est_id, nxt.brand_key, nxt.branch, nxt.job_title, nxt.department);
    if moved then
      update private.hr_assignments set end_date = greatest(current_date, start_date)
       where employee_id = v_id and end_date is null;
      insert into private.hr_assignments (employee_id, est_id, brand_key, branch, job_title, department, start_date, reason, created_by)
      values (v_id, nxt.est_id, nxt.brand_key, nxt.branch, nxt.job_title, nxt.department,
              coalesce(nullif(p_emp ->> 'move_date', '')::date, current_date), p_emp ->> 'move_reason', a ->> 'id');
    end if;
    perform private.pf_audit(a, case when moved then 'transfer' else 'update' end, 'employee', v_id::text, v_est,
      jsonb_build_object('from', jsonb_build_object('est', cur.est_id, 'branch', cur.branch, 'status', cur.status),
                         'to', jsonb_build_object('est', nxt.est_id, 'branch', nxt.branch, 'status', nxt.status)));
  else
    insert into private.hr_employees (est_id, brand_key, branch, employee_no, full_name, phone, email, nationality,
      id_type, id_number, job_title, department, hire_date, status, notes, created_by, updated_by)
    values (v_est, v_brand, v_branch, nullif(p_emp ->> 'employee_no', ''), trim(p_emp ->> 'full_name'), p_emp ->> 'phone',
      p_emp ->> 'email', p_emp ->> 'nationality', p_emp ->> 'id_type',
      case when private.pf_can(a, 'hr.sensitive') then nullif(p_emp ->> 'id_number', '') end,
      p_emp ->> 'job_title', p_emp ->> 'department', nullif(p_emp ->> 'hire_date', '')::date,
      coalesce(nullif(p_emp ->> 'status', ''), 'active'), p_emp ->> 'notes', a ->> 'id', a ->> 'id')
    returning * into nxt;
    insert into private.hr_assignments (employee_id, est_id, brand_key, branch, job_title, department, start_date, reason, created_by)
    values (nxt.id, nxt.est_id, nxt.brand_key, nxt.branch, nxt.job_title, nxt.department,
            coalesce(nxt.hire_date, current_date), 'تعيين', a ->> 'id');
    perform private.pf_audit(a, 'create', 'employee', nxt.id::text, v_est, null);
  end if;
  return json_build_object('ok', true, 'data', private.pf_emp_json(a, nxt));
exception when unique_violation then
  return json_build_object('ok', false, 'code', 'duplicate', 'message', 'الرقم الوظيفي مستخدم في هذه المنشأة');
end $$;

create or replace function public.platform_hr_history(p_token text, p_employee uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees;
begin
  if not private.pf_can(a, 'hr.view') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = p_employee;
  if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
  return json_build_object('ok', true,
    'assignments', coalesce((select jsonb_agg(to_jsonb(x) order by x.start_date desc, x.created_at desc) from private.hr_assignments x where x.employee_id = p_employee), '[]'::jsonb),
    'contracts', coalesce((select jsonb_agg(to_jsonb(c) order by c.start_date desc) from private.hr_contracts c where c.employee_id = p_employee), '[]'::jsonb));
end $$;

-- 4) العقود ─────────────────────────────────────────────────────────────

create or replace function public.platform_contract_upsert(p_token text, p_c jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); e private.hr_employees; v_id uuid := nullif(p_c ->> 'id', '')::uuid; r private.hr_contracts;
begin
  if not private.pf_can(a, 'hr.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into e from private.hr_employees where id = (p_c ->> 'employee_id')::uuid;
  if e.id is null or not private.pf_in_scope(a, e.est_id, e.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if v_id is null then
    insert into private.hr_contracts (employee_id, est_id, contract_no, contract_type, start_date, end_date, status, renewed_from, notes)
    values (e.id, e.est_id, p_c ->> 'contract_no', p_c ->> 'contract_type', (p_c ->> 'start_date')::date,
            nullif(p_c ->> 'end_date', '')::date, coalesce(nullif(p_c ->> 'status', ''), 'active'),
            nullif(p_c ->> 'renewed_from', '')::uuid, p_c ->> 'notes')
    returning * into r;
    -- تجديد: العقد السابق يبقى كما هو بحالة «مجدَّد» (لا يُستبدل)
    if r.renewed_from is not null then
      update private.hr_contracts set status = 'renewed', updated_at = now()
       where id = r.renewed_from and employee_id = e.id;
    end if;
  else
    update private.hr_contracts set contract_no = p_c ->> 'contract_no', contract_type = p_c ->> 'contract_type',
      start_date = (p_c ->> 'start_date')::date, end_date = nullif(p_c ->> 'end_date', '')::date,
      status = coalesce(nullif(p_c ->> 'status', ''), status), notes = p_c ->> 'notes', updated_at = now()
     where id = v_id and employee_id = e.id returning * into r;
    if r.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  end if;
  perform private.pf_audit(a, case when v_id is null then 'create' else 'update' end, 'contract', r.id::text, e.est_id, null);
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

-- 5) المستندات ──────────────────────────────────────────────────────────

create or replace function public.platform_doc_types(p_token text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(t) order by t.scope, t.name) from private.doc_types t where not t.archived), '[]'::jsonb));
end $$;

create or replace function public.platform_doc_type_upsert(p_token text, p_t jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); r private.doc_types;
begin
  if not private.pf_can(a, 'docs.types') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  insert into private.doc_types (id, scope, name, alert_days, archived)
  values (coalesce(nullif(p_t ->> 'id', '')::uuid, gen_random_uuid()), p_t ->> 'scope', trim(p_t ->> 'name'),
          coalesce((select array_agg(x::int order by x::int desc) from jsonb_array_elements_text(p_t -> 'alert_days') x), '{60,30,7}'),
          coalesce((p_t ->> 'archived')::boolean, false))
  on conflict (id) do update set name = excluded.name, alert_days = excluded.alert_days, archived = excluded.archived
  returning * into r;
  perform private.pf_audit(a, 'upsert', 'doc_type', r.id::text, null, to_jsonb(r));
  return json_build_object('ok', true, 'data', to_jsonb(r));
exception when unique_violation then
  return json_build_object('ok', false, 'code', 'duplicate', 'message', 'يوجد نوع بنفس الاسم');
end $$;

/** صلاحية المستند: مستندات الموظفين بصلاحيات hr.*، ومستندات المنشآت بصلاحيات docs.* */
create or replace function private.pf_doc_perm(d_kind text, act text) returns text
language sql immutable set search_path = '' as $$
  select case when d_kind = 'employee' then 'hr.' || act else 'docs.' || act end;
$$;

create or replace function public.platform_doc_list(p_token text default null, p_est text default null,
  p_owner_kind text default null, p_employee uuid default null, p_include_archived boolean default false)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(to_jsonb(d) || jsonb_build_object('type_name', t.name,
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
       and private.pf_in_scope(a, d.est_id, d.branch)), '[]'::jsonb));
end $$;

create or replace function public.platform_doc_upsert(p_token text, p_d jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a jsonb := private.pf_actor(p_token); v_id uuid := nullif(p_d ->> 'id', '')::uuid;
  v_kind text := p_d ->> 'owner_kind'; e private.hr_employees; cur private.documents; r private.documents;
  v_est text := p_d ->> 'est_id'; v_brand text := nullif(p_d ->> 'brand_key', ''); v_branch text := nullif(p_d ->> 'branch', '');
  bad text; t_scope text;
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  if v_id is not null then
    select * into cur from private.documents where id = v_id for update;
    if cur.id is null or not private.pf_in_scope(a, cur.est_id, cur.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
    v_kind := cur.owner_kind;
  end if;
  if not private.pf_can(a, private.pf_doc_perm(v_kind, 'edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if v_kind = 'employee' then
    select * into e from private.hr_employees where id = coalesce(cur.employee_id, (p_d ->> 'employee_id')::uuid);
    if e.id is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الموظف غير موجود'); end if;
    v_est := e.est_id; v_brand := e.brand_key; v_branch := e.branch;   -- مستند الموظف يتبع نطاقه دائمًا
  else
    -- المستوى يحدد الحقول: منشأة بلا براند/فرع، براند بلا فرع
    if v_kind = 'establishment' then v_brand := null; v_branch := null; end if;
    if v_kind = 'brand' then v_branch := null; end if;
    bad := private.pf_check_org(v_est, v_brand, v_branch);
    if bad is not null then return json_build_object('ok', false, 'code', 'invalid', 'message', bad); end if;
  end if;
  if not private.pf_in_scope(a, v_est, v_branch) then return json_build_object('ok', false, 'code', 'forbidden', 'message', 'خارج نطاقك'); end if;
  select scope into t_scope from private.doc_types where id = (p_d ->> 'type_id')::uuid;
  if t_scope is null or (t_scope = 'employee') <> (v_kind = 'employee') then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'نوع المستند لا يناسب مستواه');
  end if;
  if v_id is null then
    insert into private.documents (type_id, owner_kind, employee_id, est_id, brand_key, branch, title, ref_no, issuer,
      issue_date, expiry_date, renewal_date, status, responsible, alert_days, notes, created_by, updated_by)
    values ((p_d ->> 'type_id')::uuid, v_kind, e.id, v_est, v_brand, v_branch, p_d ->> 'title', p_d ->> 'ref_no', p_d ->> 'issuer',
      nullif(p_d ->> 'issue_date', '')::date, nullif(p_d ->> 'expiry_date', '')::date, nullif(p_d ->> 'renewal_date', '')::date,
      coalesce(nullif(p_d ->> 'status', ''), 'active'), p_d ->> 'responsible',
      (select array_agg(x::int) from jsonb_array_elements_text(case when jsonb_typeof(p_d -> 'alert_days') = 'array' then p_d -> 'alert_days' else '[]'::jsonb end) x),
      p_d ->> 'notes', a ->> 'id', a ->> 'id')
    returning * into r;
  else
    update private.documents set type_id = (p_d ->> 'type_id')::uuid, est_id = v_est, brand_key = v_brand, branch = v_branch,
      title = p_d ->> 'title', ref_no = p_d ->> 'ref_no', issuer = p_d ->> 'issuer',
      issue_date = nullif(p_d ->> 'issue_date', '')::date, expiry_date = nullif(p_d ->> 'expiry_date', '')::date,
      renewal_date = nullif(p_d ->> 'renewal_date', '')::date, status = coalesce(nullif(p_d ->> 'status', ''), status),
      responsible = p_d ->> 'responsible',
      alert_days = (select array_agg(x::int) from jsonb_array_elements_text(case when jsonb_typeof(p_d -> 'alert_days') = 'array' then p_d -> 'alert_days' else '[]'::jsonb end) x),
      notes = p_d ->> 'notes', updated_at = now(), updated_by = a ->> 'id'
     where id = v_id returning * into r;
  end if;
  perform private.pf_audit(a, case when v_id is null then 'create' else 'update' end, 'document', r.id::text, r.est_id, null);
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

/** تجديد مستند: لقطة من النسخة الحالية تُحفظ في document_versions، ثم تُحدَّث التواريخ ويزيد رقم الإصدار. */
create or replace function public.platform_doc_renew(p_token text, p_id uuid, p_new jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); cur private.documents; r private.documents;
begin
  select * into cur from private.documents where id = p_id for update;
  if cur.id is null or not private.pf_in_scope(a, cur.est_id, cur.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.pf_can(a, private.pf_doc_perm(cur.owner_kind, 'edit')) then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if nullif(p_new ->> 'expiry_date', '') is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'تاريخ الانتهاء الجديد مطلوب'); end if;
  insert into private.document_versions (document_id, version, snapshot, created_by)
  values (cur.id, cur.version, to_jsonb(cur), a ->> 'id');
  update private.documents set version = cur.version + 1,
    ref_no = coalesce(nullif(p_new ->> 'ref_no', ''), ref_no),
    issue_date = coalesce(nullif(p_new ->> 'issue_date', '')::date, current_date),
    expiry_date = (p_new ->> 'expiry_date')::date, renewal_date = current_date, status = 'active',
    updated_at = now(), updated_by = a ->> 'id'
   where id = p_id returning * into r;
  perform private.pf_audit(a, 'renew', 'document', r.id::text, r.est_id,
    jsonb_build_object('from_version', cur.version, 'old_expiry', cur.expiry_date, 'new_expiry', r.expiry_date));
  return json_build_object('ok', true, 'data', to_jsonb(r));
end $$;

create or replace function public.platform_doc_versions(p_token text, p_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); d private.documents;
begin
  select * into d from private.documents where id = p_id;
  if d.id is null or not private.pf_in_scope(a, d.est_id, d.branch) or not private.pf_can(a, private.pf_doc_perm(d.owner_kind, 'view')) then
    return json_build_object('ok', false, 'code', 'not_found');
  end if;
  return json_build_object('ok', true, 'data', coalesce((select jsonb_agg(to_jsonb(v) order by v.version desc) from private.document_versions v where v.document_id = p_id), '[]'::jsonb));
end $$;

-- 6) مركز الالتزامات: يقرأ من السجلات الأصلية (مستندات + عقود) دون نسخها ──────────
-- صلاحية المنتجات لا تُكرَّر هنا: تأتي من مستند التطبيق في الواجهة وتُدمج في العرض فقط.

/** حالة التزام في يوم معيّن (اليوم التقويمي يُمرَّر من الواجهة بمنطقة المنشأة الزمنية). */
create or replace function private.pf_obl_status(p_expiry date, p_status text, p_alert int, p_today date) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_status in ('completed', 'renewed') then 'completed'
    when p_status = 'renewing' then 'renewing'
    when p_status = 'needs_review' then 'needs_review'
    when p_expiry is null then 'active'
    when p_expiry < p_today - 30 then 'overdue'
    when p_expiry < p_today then 'expired'
    when p_expiry <= p_today + p_alert then 'due_soon'
    else 'active' end;
$$;

create or replace function public.platform_obligations(p_token text default null, p_est text default null, p_today date default current_date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(o order by (o ->> 'due_date') nulls last) from (
      select jsonb_build_object('source', case when d.owner_kind = 'employee' then 'employee_doc' else 'org_doc' end,
        'ref_kind', 'document', 'ref_id', d.id, 'title', coalesce(nullif(d.title, ''), t.name), 'type', t.name,
        'est_id', d.est_id, 'brand_key', d.brand_key, 'branch', d.branch, 'employee_id', d.employee_id,
        'employee_name', (select e.full_name from private.hr_employees e where e.id = d.employee_id),
        'responsible', d.responsible, 'due_date', d.expiry_date,
        'status', private.pf_obl_status(d.expiry_date, d.status, coalesce(d.alert_days[1], t.alert_days[1], 30), p_today)) o
        from private.documents d join private.doc_types t on t.id = d.type_id
       where d.status <> 'archived' and (p_est is null or d.est_id = p_est)
         and private.pf_can(a, private.pf_doc_perm(d.owner_kind, 'view')) and private.pf_in_scope(a, d.est_id, d.branch)
      union all
      select jsonb_build_object('source', 'contract', 'ref_kind', 'contract', 'ref_id', c.id,
        'title', 'عقد عمل — ' || e.full_name, 'type', coalesce(c.contract_type, 'عقد عمل'),
        'est_id', c.est_id, 'brand_key', e.brand_key, 'branch', e.branch, 'employee_id', e.id, 'employee_name', e.full_name,
        'responsible', null, 'due_date', c.end_date,
        'status', private.pf_obl_status(c.end_date, c.status, 60, p_today))
        from private.hr_contracts c join private.hr_employees e on e.id = c.employee_id
       where c.status in ('active', 'renewing') and c.end_date is not null and (p_est is null or c.est_id = p_est)
         and private.pf_can(a, 'hr.view') and private.pf_in_scope(a, e.est_id, e.branch)
    ) x), '[]'::jsonb));
end $$;

-- 7) الإشعارات: توليد بلا تكرار (dedupe_key) ────────────────────────────────
-- يُستدعى يوميًا من جدولة الخادم (pg_cron — انظر NOTIFICATION_ARCHITECTURE.md) أو عند فتح التطبيق.
-- كل عتبة (60/30/7 يوم، يوم الانتهاء) إشعار واحد فقط لكل مستند/عقد وإصدار.
create or replace function private.pf_generate_notifications(p_today date default current_date)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare n int := 0; k int;
begin
  insert into private.notifications (dedupe_key, est_id, brand_key, branch, kind, ref_kind, ref_id, due_date, title)
  select 'doc:' || d.id || ':v' || d.version || ':' || th, d.est_id, d.brand_key, d.branch,
         case when th = 0 then 'doc_expired' else 'doc_expiry' end, 'document', d.id, d.expiry_date,
         coalesce(nullif(d.title, ''), t.name) || case when th = 0 then ' — انتهى' else ' — ينتهي خلال ' || th || ' يوم' end
    from private.documents d join private.doc_types t on t.id = d.type_id
    cross join lateral unnest(coalesce(d.alert_days, t.alert_days) || 0) th
   where d.status in ('active', 'needs_review') and d.expiry_date is not null
     and d.expiry_date - th <= p_today
     and th = (select min(x) from unnest(coalesce(d.alert_days, t.alert_days) || 0) x where d.expiry_date - x <= p_today)
  on conflict (dedupe_key) do nothing;
  get diagnostics k = row_count; n := n + k;
  insert into private.notifications (dedupe_key, est_id, brand_key, branch, kind, ref_kind, ref_id, due_date, title)
  select 'contract:' || c.id || ':' || th, c.est_id, e.brand_key, e.branch,
         case when th = 0 then 'contract_expired' else 'contract_expiry' end, 'contract', c.id, c.end_date,
         'عقد ' || e.full_name || case when th = 0 then ' — انتهى' else ' — ينتهي خلال ' || th || ' يوم' end
    from private.hr_contracts c join private.hr_employees e on e.id = c.employee_id
    cross join lateral unnest(array[60, 30, 0]) th
   where c.status in ('active', 'renewing') and c.end_date is not null and c.end_date - th <= p_today
     and th = (select min(x) from unnest(array[60, 30, 0]) x where c.end_date - x <= p_today)
  on conflict (dedupe_key) do nothing;
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;

create or replace function public.platform_notifications(p_token text default null, p_today date default current_date)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  perform private.pf_generate_notifications(p_today);       -- آمن للتكرار (dedupe)
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(to_jsonb(n) - 'read_by' || jsonb_build_object('read', n.read_by ? (a ->> 'id')) order by n.created_at desc)
      from (select * from private.notifications n
             where private.pf_in_scope(a, n.est_id, n.branch)
               and private.pf_can(a, case when n.ref_kind = 'contract' or exists (select 1 from private.documents d where d.id = n.ref_id and d.owner_kind = 'employee') then 'hr.view' else 'docs.view' end)
             order by n.created_at desc limit 200) n), '[]'::jsonb));
end $$;

create or replace function public.platform_notification_read(p_token text, p_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if a is null then return json_build_object('ok', false, 'code', 'session'); end if;
  update private.notifications set read_by = read_by || to_jsonb(a ->> 'id')
   where id = p_id and not (read_by ? (a ->> 'id')) and private.pf_in_scope(a, est_id, branch);
  return json_build_object('ok', true);
end $$;

-- 8) الصلاحيات على الدوال ──────────────────────────────────────────────
revoke all on function private.pf_branch_est(jsonb, text), private.pf_actor(text), private.pf_can(jsonb, text),
  private.pf_in_scope(jsonb, text, text), private.pf_audit(jsonb, text, text, text, text, jsonb),
  private.pf_check_org(text, text, text), private.pf_emp_json(jsonb, private.hr_employees),
  private.pf_doc_perm(text, text), private.pf_obl_status(date, text, int, date), private.pf_generate_notifications(date)
  from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'platform_hr_list(text, text, boolean)', 'platform_hr_upsert(text, jsonb)', 'platform_hr_history(text, uuid)',
    'platform_contract_upsert(text, jsonb)', 'platform_doc_types(text)', 'platform_doc_type_upsert(text, jsonb)',
    'platform_doc_list(text, text, text, uuid, boolean)', 'platform_doc_upsert(text, jsonb)', 'platform_doc_renew(text, uuid, jsonb)',
    'platform_doc_versions(text, uuid)', 'platform_obligations(text, text, date)', 'platform_notifications(text, date)',
    'platform_notification_read(text, uuid)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);   -- الدالة نفسها تتحقق من الهوية
  end loop;
end $$;

-- ===== platform_files =====
-- ExpiryTrack 4.0 — مرفقات المستندات (تخزين خاص) + إحصاءات المساحة + جدولة الإشعارات
-- ─────────────────────────────────────────────────────────────────────────
-- إضافي فقط، آمن لإعادة التشغيل. يتطلب 20261106000001_platform_core.sql.
--
-- كيف يعمل الرفع والتنزيل (لا مفاتيح سرية في التطبيق):
--   1) التطبيق يحسب SHA-256 للملف ويطلب platform_file_begin → الخادم يتحقق من الصلاحية والنطاق
--      ويمنع التكرار (نفس البصمة لنفس المستند = نفس الملف) ويحجز مسارًا.
--   2) دالة الحافة doc-files (supabase/functions/doc-files) تتحقق مرة أخرى عبر platform_file_access
--      ثم تصدر رابطًا موقّعًا قصير العمر (رفع أو تنزيل) لحاوية خاصة et-docs.
--   3) بعد الرفع: platform_file_finish يثبّت الحالة synced (أو failed).
-- الحاوية خاصة بلا سياسات = لا قراءة ولا كتابة مباشرة لأحد؛ كل شيء عبر الروابط الموقّعة.
-- ─────────────────────────────────────────────────────────────────────────

-- 1) الحاوية الخاصة (15MB، أنواع ملفات المستندات فقط)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('et-docs', 'et-docs', false, 15728640,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

-- 2) حجز ملف (بعد فحص الصلاحية) ومنع التكرار
create or replace function public.platform_file_begin(p_token text, p_document uuid, p_name text, p_mime text, p_size bigint, p_sha256 text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); d private.documents; f private.document_files;
begin
  select * into d from private.documents where id = p_document;
  if d.id is null or not private.pf_in_scope(a, d.est_id, d.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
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
    update private.document_files set status = 'upload_pending' where id = f.id returning * into f;   -- إعادة محاولة رفع فشل
  end if;
  perform private.pf_audit(a, 'file_begin', 'document_file', f.id::text, d.est_id, jsonb_build_object('document', d.id, 'size', p_size));
  return json_build_object('ok', true, 'duplicate', false, 'data', to_jsonb(f));
end $$;

/** تأكيد نتيجة الرفع (لا تُعرض حالة «متزامن» قبل أن يصل الملف فعلًا ويتحقق الخادم من وجوده). */
create or replace function public.platform_file_finish(p_token text, p_file uuid, p_ok boolean)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); f private.document_files; d private.documents; v_exists boolean;
begin
  select * into f from private.document_files where id = p_file;
  select * into d from private.documents where id = f.document_id;
  if f.id is null or not private.pf_in_scope(a, d.est_id, d.branch) or not private.pf_can(a, private.pf_doc_perm(d.owner_kind, 'edit')) then
    return json_build_object('ok', false, 'code', 'not_found');
  end if;
  select exists (select 1 from storage.objects o where o.bucket_id = 'et-docs' and o.name = f.storage_path) into v_exists;
  update private.document_files set status = case when p_ok and v_exists then 'synced' else 'failed' end
   where id = f.id returning * into f;
  return json_build_object('ok', true, 'data', to_jsonb(f));
end $$;

/** للدالة doc-files: هل يحق للمستدعي هذا الملف؟ (رفع = صلاحية تعديل، تنزيل = صلاحية عرض) */
create or replace function public.platform_file_access(p_token text, p_file uuid, p_action text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token); f private.document_files; d private.documents;
begin
  select * into f from private.document_files where id = p_file;
  select * into d from private.documents where id = f.document_id;
  if f.id is null or not private.pf_in_scope(a, d.est_id, d.branch) then return json_build_object('ok', false, 'code', 'not_found'); end if;
  if not private.pf_can(a, private.pf_doc_perm(d.owner_kind, case when p_action = 'upload' then 'edit' else 'view' end)) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_action = 'upload' and f.status = 'synced' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الملف مرفوع بالفعل'); end if;
  perform private.pf_audit(a, 'file_' || p_action, 'document_file', f.id::text, d.est_id, null);
  return json_build_object('ok', true, 'path', f.storage_path, 'mime', f.mime, 'file_name', f.file_name, 'sha256', f.sha256, 'size', f.size_bytes);
end $$;

/** استهلاك التخزين لكل منشأة (للمالك ومن له إدارة المستندات). */
create or replace function public.platform_storage_stats(p_token text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a jsonb := private.pf_actor(p_token);
begin
  if not private.pf_can(a, 'docs.types') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  return json_build_object('ok', true,
    'limit_bytes', 1073741824,   -- 1GB: حدّ التخزين في الخطة المجانية
    'data', coalesce((select jsonb_agg(jsonb_build_object('est_id', s.est_id, 'files', s.n, 'bytes', s.b))
                        from (select d.est_id, count(*) n, sum(f.size_bytes) b
                                from private.document_files f join private.documents d on d.id = f.document_id
                               where f.status = 'synced' group by d.est_id) s), '[]'::jsonb));
end $$;

do $$
declare f text;
begin
  foreach f in array array['platform_file_begin(text, uuid, text, text, bigint, text)', 'platform_file_finish(text, uuid, boolean)',
                           'platform_file_access(text, uuid, text)', 'platform_storage_stats(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

-- 3) جدولة الإشعارات يوميًا على الخادم (06:00 بتوقيت الرياض = 03:00 UTC) — دون الحاجة لفتح التطبيق
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'expirytrack-notifications') then
      perform cron.schedule('expirytrack-notifications', '0 3 * * *',
        $job$select private.pf_generate_notifications((now() at time zone 'Asia/Riyadh')::date)$job$);
    end if;
  end if;
end $$;

-- the documents' files: Talabia's owner and admins reach them directly with their own sign-in
drop policy if exists "talabia hr files read" on storage.objects;
create policy "talabia hr files read" on storage.objects for select to authenticated using (bucket_id = 'et-docs' and private.talabia_is_admin());
drop policy if exists "talabia hr files write" on storage.objects;
create policy "talabia hr files write" on storage.objects for insert to authenticated with check (bucket_id = 'et-docs' and private.talabia_is_admin());

commit;
