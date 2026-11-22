-- Task module for Talabia: the task manager's schema, beside Talabia's tables. It creates new objects only.
-- Paste into Supabase > SQL Editor of the Talabia project and Run. One transaction: on any error nothing is applied.

create extension if not exists pg_cron;

begin;

-- ===== 20260101000000_init_schema.sql =====
-- =============================================================================
-- Taskflow — 0001: المخطط الأساسي (Schema)
--
-- قواعد عامة:
--  * كل المعرّفات uuid، وكل الأوقات timestamptz (تُخزَّن UTC).
--  * لا تُحذف الجداول ولا تُعاد تهيئتها في التحديثات؛ التغييرات تُضاف كـ migrations
--    جديدة فقط.
--  * الحقول JSON (settings، recurrence، assignee_scope، ...) من نوع jsonb.
--  * أسماء الأعمدة snake_case، وتقابلها الواجهة camelCase عبر محوّل واحد.
-- =============================================================================

create extension if not exists "pgcrypto";

-- ------------------------------- الهوية والمنصة ------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  phone text,
  avatar_attachment_id uuid,
  locale text not null default 'ar',
  status text not null default 'active' check (status in ('active', 'suspended', 'invited')),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_owners (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  note text
);
create unique index if not exists platform_owners_active_user_idx
  on public.platform_owners (user_id) where revoked_at is null;

create table if not exists public.platform_bootstrap (
  id boolean primary key default true check (id),
  token_hash text,
  claimed_by uuid,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

-- --------------------------------- الشركات ----------------------------------

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  status text not null default 'active' check (status in ('active', 'disabled', 'archived')),
  time_zone text not null default 'Asia/Riyadh',
  locale text not null default 'ar',
  currency text,
  logo_attachment_id uuid,
  settings jsonb not null default '{}'::jsonb,
  limits jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.brands (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null,
  code text not null,
  description text,
  logo_attachment_id uuid,
  status text not null default 'active' check (status in ('active', 'disabled', 'archived')),
  settings jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (company_id, code)
);
create index if not exists brands_company_idx on public.brands (company_id);

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  brand_id uuid references public.brands(id),
  name text not null,
  code text not null,
  address text,
  time_zone text,
  status text not null default 'active' check (status in ('active', 'disabled', 'archived')),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (company_id, code)
);
create index if not exists branches_company_idx on public.branches (company_id);

create table if not exists public.brand_branch_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  brand_id uuid not null references public.brands(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  unique (brand_id, branch_id)
);

-- ------------------------ العضويات والأدوار والصلاحيات ----------------------

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  user_id uuid not null references public.profiles(id) on delete cascade,
  employee_no text,
  job_title text,
  status text not null default 'active' check (status in ('active', 'invited', 'suspended', 'ended')),
  is_company_owner boolean not null default false,
  primary_branch_id uuid references public.branches(id),
  working_days integer[] not null default '{0,1,2,3,4,6}',
  joined_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists memberships_company_idx on public.memberships (company_id);
create index if not exists memberships_user_idx on public.memberships (user_id);
create unique index if not exists memberships_company_user_idx on public.memberships (company_id, user_id);

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id),
  key text not null,
  name text not null,
  description text,
  priority integer not null default 100,
  is_system boolean not null default false,
  is_platform_role boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists roles_company_key_idx on public.roles (company_id, key) where deleted_at is null;

create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_key text not null,
  unique (role_id, permission_key)
);

create table if not exists public.role_scopes (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  scope_type text not null check (scope_type in ('company', 'brand', 'branch', 'supervised', 'self', 'all_platform')),
  target_id uuid
);

create table if not exists public.membership_roles (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references public.memberships(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete cascade,
  assigned_by uuid,
  assigned_at timestamptz not null default now(),
  expires_at timestamptz,
  unique (membership_id, role_id)
);
create index if not exists membership_roles_membership_idx on public.membership_roles (membership_id);

create table if not exists public.membership_access_grants (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  membership_id uuid not null references public.memberships(id) on delete cascade,
  scope_type text not null check (scope_type in ('company', 'brand', 'branch', 'supervised', 'self')),
  target_id uuid,
  note text,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists membership_grants_membership_idx on public.membership_access_grants (membership_id);

create table if not exists public.supervision_relations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  supervisor_membership_id uuid not null references public.memberships(id) on delete cascade,
  subordinate_membership_id uuid not null references public.memberships(id) on delete cascade,
  can_view_tasks boolean not null default true,
  can_assign_tasks boolean not null default true,
  can_approve_tasks boolean not null default true,
  can_view_reports boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  note text
);
create index if not exists supervision_supervisor_idx on public.supervision_relations (supervisor_membership_id);
create index if not exists supervision_subordinate_idx on public.supervision_relations (subordinate_membership_id);

-- --------------------------------- الفئات ------------------------------------

create table if not exists public.task_categories (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  key text not null,
  name text not null,
  description text,
  kind text not null default 'work' check (kind in ('work', 'personal', 'other')),
  color text,
  icon text,
  is_system boolean not null default false,
  sort_order integer not null default 0,
  status text not null default 'active' check (status in ('active', 'disabled', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, key)
);

-- ------------------------ القوالب والمواعيد والإسناد -------------------------

create table if not exists public.task_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  brand_id uuid references public.brands(id),
  branch_id uuid references public.branches(id),
  category_id uuid not null references public.task_categories(id),
  title text not null,
  description text,
  instructions text,
  task_type text not null check (task_type in ('personal', 'operational', 'administrative')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  recurrence jsonb not null,
  start_date date not null,
  start_time time not null default '09:00',
  duration_minutes integer not null default 60,
  time_zone text not null default 'Asia/Riyadh',
  assignment_mode text not null default 'single' check (assignment_mode in ('single', 'multi', 'group', 'scope')),
  completion_rule text not null default 'each' check (completion_rule in ('each', 'any', 'each_with_approval', 'any_with_approval')),
  assignee_scope jsonb not null default '{}'::jsonb,
  requires_proof boolean not null default false,
  requires_approval boolean not null default false,
  approver_membership_id uuid references public.memberships(id),
  is_personal boolean not null default false,
  visibility text not null default 'assignees' check (visibility in ('private', 'assignees', 'company')),
  status text not null default 'active' check (status in ('active', 'disabled', 'archived')),
  generated_through date,
  created_by_membership_id uuid not null references public.memberships(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists task_templates_company_idx on public.task_templates (company_id);

create table if not exists public.task_template_assignees (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.task_templates(id) on delete cascade,
  membership_id uuid references public.memberships(id),
  scope_type text check (scope_type in ('company', 'brand', 'branch', 'supervised', 'self', 'all_platform')),
  scope_target_id uuid,
  assigned_at timestamptz not null default now()
);
create index if not exists template_assignees_template_idx on public.task_template_assignees (template_id);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  brand_id uuid references public.brands(id),
  branch_id uuid references public.branches(id),
  category_id uuid not null references public.task_categories(id),
  template_id uuid references public.task_templates(id),
  occurrence_key text not null,
  title text not null,
  description text,
  instructions text,
  task_type text not null check (task_type in ('personal', 'operational', 'administrative')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'pending' check (status in ('scheduled', 'pending', 'in_progress', 'completed', 'cancelled')),
  approval_state text not null default 'not_required' check (approval_state in ('not_required', 'pending', 'approved', 'returned')),
  assignment_mode text not null default 'single' check (assignment_mode in ('single', 'multi', 'group', 'scope')),
  completion_rule text not null default 'each' check (completion_rule in ('each', 'any', 'each_with_approval', 'any_with_approval')),
  requires_proof boolean not null default false,
  requires_approval boolean not null default false,
  approver_membership_id uuid references public.memberships(id),
  created_by_membership_id uuid not null references public.memberships(id),
  is_personal boolean not null default false,
  visibility text not null default 'assignees' check (visibility in ('private', 'assignees', 'company')),
  assignee_scope jsonb not null default '{}'::jsonb,
  start_at timestamptz not null,
  due_at timestamptz,
  completed_at timestamptz,
  approved_at timestamptz,
  approved_by_membership_id uuid references public.memberships(id),
  returned_at timestamptz,
  returned_by_membership_id uuid references public.memberships(id),
  returned_reason text,
  cancelled_at timestamptz,
  cancelled_by_membership_id uuid references public.memberships(id),
  local_date date not null,
  time_zone text not null default 'Asia/Riyadh',
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists tasks_company_idx on public.tasks (company_id);
create index if not exists tasks_due_idx on public.tasks (company_id, due_at);
create index if not exists tasks_status_idx on public.tasks (company_id, status);
create index if not exists tasks_created_by_idx on public.tasks (created_by_membership_id);
-- منع تكرار المواعيد المولّدة من نفس القالب
create unique index if not exists tasks_occurrence_key_idx on public.tasks (occurrence_key) where deleted_at is null;

create table if not exists public.task_assignees (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  membership_id uuid not null references public.memberships(id),
  state text not null default 'pending' check (state in ('pending', 'completed')),
  assigned_at timestamptz not null default now(),
  assigned_by_membership_id uuid references public.memberships(id),
  unassigned_at timestamptz,
  unassigned_reason text,
  completed_at timestamptz,
  completed_by_membership_id uuid references public.memberships(id),
  proof_note text
);
create index if not exists task_assignees_task_idx on public.task_assignees (task_id);
create index if not exists task_assignees_membership_idx on public.task_assignees (membership_id);

create table if not exists public.task_steps (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  title text not null,
  sort_order integer not null default 0,
  is_done boolean not null default false,
  done_by_membership_id uuid references public.memberships(id),
  done_at timestamptz
);
create index if not exists task_steps_task_idx on public.task_steps (task_id);

create table if not exists public.task_status_history (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  from_status text,
  to_status text not null,
  from_approval text,
  to_approval text not null,
  actor_membership_id uuid,
  actor_user_id uuid,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists task_history_task_idx on public.task_status_history (task_id, created_at);

-- ------------------------------ المرفقات ------------------------------------

create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  task_id uuid references public.tasks(id),
  task_assignee_id uuid references public.task_assignees(id),
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null default 0,
  kind text not null default 'document' check (kind in ('image', 'document', 'note', 'logo', 'avatar')),
  upload_state text not null default 'pending' check (upload_state in ('pending', 'uploaded', 'failed', 'deleted')),
  uploaded_by_user_id uuid not null references public.profiles(id),
  checksum text,
  client_ref text,
  retention_until timestamptz,
  deleted_at timestamptz,
  deletion_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists attachments_company_idx on public.attachments (company_id);
create index if not exists attachments_task_idx on public.attachments (task_id);
create unique index if not exists attachments_client_ref_idx
  on public.attachments (company_id, client_ref) where client_ref is not null and deleted_at is null;

create table if not exists public.attachment_deletions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  mode text not null check (mode in ('manual', 'retention_policy')),
  requested_by_user_id uuid not null references public.profiles(id),
  scope jsonb not null default '{}'::jsonb,
  files_count integer not null default 0,
  bytes_freed bigint not null default 0,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'failed')),
  errors jsonb not null default '[]'::jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists attachment_deletions_company_idx on public.attachment_deletions (company_id);

-- ------------------------------ الإشعارات ------------------------------------

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  recipient_user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  task_id uuid references public.tasks(id),
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_recipient_idx on public.notifications (recipient_user_id, read_at);

-- ------------------------- الإعدادات والوحدات وسجل التدقيق -------------------

create table if not exists public.settings (
  id uuid primary key default gen_random_uuid(),
  scope_type text not null check (scope_type in ('platform', 'company', 'brand', 'branch', 'user')),
  scope_id text not null,
  key text not null,
  value jsonb not null default 'null'::jsonb,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  unique (scope_type, scope_id, key)
);

create table if not exists public.company_modules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  module_key text not null,
  enabled boolean not null default false,
  settings jsonb not null default '{}'::jsonb,
  enabled_at timestamptz,
  enabled_by uuid,
  unique (company_id, module_key)
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid,
  actor_user_id uuid,
  actor_membership_id uuid,
  action text not null,
  entity_type text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  request_id text,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_company_idx on public.audit_logs (company_id, created_at desc);
create index if not exists audit_logs_action_idx on public.audit_logs (action);


-- ===== 20260101000100_rls.sql =====
-- =============================================================================
-- Taskflow — 0002: دوال مساعدة وسياسات RLS
--
-- هذه الطبقة هي المرجع النهائي للعزل. لا تعتمد أبدًا على تحقق الواجهة.
-- كل الدوال SECURITY DEFINER لقراءة العضويات والأدوار دون الدخول في حلقة مع
-- سياسات الجداول نفسها، وتقصر القراءة على المستخدم الحالي فقط.
-- =============================================================================

create schema if not exists app;

-- ------------------------------- الدوال المساعدة ----------------------------

create or replace function app.current_user_id() returns uuid
  language sql stable as $$ select auth.uid() $$;

create or replace function app.is_platform_owner() returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1 from public.platform_owners po
    where po.user_id = auth.uid() and po.revoked_at is null
  );
$$;

create or replace function app.membership_id(p_company uuid) returns uuid
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select m.id from public.memberships m
  where m.user_id = auth.uid() and m.company_id = p_company and m.status = 'active'
  limit 1;
$$;

create or replace function app.is_member(p_company uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.membership_id(p_company) is not null;
$$;

-- صلاحية داخل شركة عبر الأدوار، أو صلاحية منصة لمالك المنصة.
create or replace function app.has_permission(p_company uuid, p_permission text) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select
    (p_permission like 'platform.%' and app.is_platform_owner())
    or exists (
      select 1
      from public.memberships m
      join public.membership_roles mr
        on mr.membership_id = m.id
       and (mr.expires_at is null or mr.expires_at > now())
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id = r.id
      where m.user_id = auth.uid()
        and m.company_id = p_company
        and m.status = 'active'
        and rp.permission_key = p_permission
    );
$$;

-- هل يشرف المستخدم الحالي على عضوية معيّنة (علاقة فعّالة)؟
create or replace function app.supervises(p_subordinate uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1
    from public.supervision_relations sr
    join public.memberships sup on sup.id = sr.supervisor_membership_id
    where sup.user_id = auth.uid()
      and sr.subordinate_membership_id = p_subordinate
      and sr.ends_at is null
  );
$$;

-- نطاقات الوصول الفعّالة لعضوية (branch/brand/supervised/self/company).
create or replace function app.scope_covers_membership(p_actor uuid, p_target uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  with actor as (
    select m.company_id, m.primary_branch_id
    from public.memberships m where m.id = p_actor
  ),
  target as (
    select m.company_id, m.primary_branch_id
    from public.memberships m where m.id = p_target
  )
  select exists (
    select 1
    from public.membership_roles mr
    join public.roles r on r.id = mr.role_id and r.deleted_at is null
    join public.role_scopes rs on rs.role_id = r.id
    where mr.membership_id = p_actor
      and (mr.expires_at is null or mr.expires_at > now())
      and (
        rs.scope_type = 'company'
        or (rs.scope_type = 'self' and p_actor = p_target)
        or (rs.scope_type = 'branch' and rs.target_id = (select primary_branch_id from target))
        or (rs.scope_type = 'supervised' and app.supervises(p_target))
      )
  )
  or p_actor = p_target;
$$;

-- --------------------------- قراءة المهام المرتبطة --------------------------

create or replace function app.is_task_assignee(p_task uuid, p_membership uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1 from public.task_assignees ta
    where ta.task_id = p_task and ta.membership_id = p_membership and ta.unassigned_at is null
  );
$$;

/**
 * قاعدة قراءة المهمة:
 *  - منشئها أو المسند إليها أو المعتمد لها؛
 *  - أو مهمة عامة/جماعية داخل نطاق المشرف؛
 *  - أو صلاحية task.view مع نطاق يغطي المسندين؛
 *  - المهام الشخصية لا يراها إلا صاحبها (والمنشئ).
 */
create or replace function app.can_view_task(p_task uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  with t as (
    select * from public.tasks where id = p_task and deleted_at is null
  ),
  me as (
    select app.membership_id((select company_id from t)) as mid
  )
  select exists (
    select 1 from t, me
    where
      me.mid is not null
      and (
        t.created_by_membership_id = me.mid
        or t.approver_membership_id = me.mid
        or app.is_task_assignee(t.id, me.mid)
        or (
          not t.is_personal
          and app.has_permission(t.company_id, 'task.view')
          and (
            app.has_permission(t.company_id, 'task.review')
            or exists (
              select 1 from public.task_assignees ta
              where ta.task_id = t.id and ta.unassigned_at is null
                and app.scope_covers_membership(me.mid, ta.membership_id)
            )
          )
        )
        -- الاطلاع الإداري الصريح على المهام الشخصية لآخرين (صلاحية منفصلة ومسجّلة)
        or (
          t.is_personal
          and app.has_permission(t.company_id, 'personal_task.view_others')
        )
        or (app.is_platform_owner() and app.has_permission(t.company_id, 'platform.audit.view'))
      )
  );
$$;

grant usage on schema app to authenticated;
grant execute on all functions in schema app to authenticated;

-- =============================================================================
-- تمكين RLS على كل الجداول
-- =============================================================================
alter table public.profiles enable row level security;
alter table public.platform_owners enable row level security;
alter table public.platform_bootstrap enable row level security;
alter table public.companies enable row level security;
alter table public.brands enable row level security;
alter table public.branches enable row level security;
alter table public.brand_branch_links enable row level security;
alter table public.memberships enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.role_scopes enable row level security;
alter table public.membership_roles enable row level security;
alter table public.membership_access_grants enable row level security;
alter table public.supervision_relations enable row level security;
alter table public.task_categories enable row level security;
alter table public.task_templates enable row level security;
alter table public.task_template_assignees enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_steps enable row level security;
alter table public.task_status_history enable row level security;
alter table public.attachments enable row level security;
alter table public.attachment_deletions enable row level security;
alter table public.notifications enable row level security;
alter table public.settings enable row level security;
alter table public.company_modules enable row level security;
alter table public.audit_logs enable row level security;

-- =============================================================================
-- السياسات
-- =============================================================================

-- ------------------------------- profiles -----------------------------------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or (app.has_permission((select m.company_id from public.memberships m where m.user_id = profiles.id limit 1), 'user.view')
      and exists (
        select 1 from public.memberships a
        join public.memberships b on a.company_id = b.company_id
        where a.user_id = auth.uid() and b.user_id = profiles.id and a.status = 'active'
      ))
  or app.is_platform_owner()
);

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (
  id = auth.uid() or app.has_permission(
    (select m.company_id from public.memberships m where m.user_id = profiles.id limit 1), 'membership.manage')
) with check (
  id = auth.uid() or app.is_platform_owner()
);

drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated with check (id = auth.uid());

-- ---------------------------- platform_owners -------------------------------
-- لا كتابة مباشرة أبدًا: الملكية تُمنح فقط عبر دوال محمية (bootstrap/record).
drop policy if exists platform_owners_select on public.platform_owners;
create policy platform_owners_select on public.platform_owners for select to authenticated using (
  app.is_platform_owner() and revoked_at is null
);

-- ----------------------------- platform_bootstrap ---------------------------
-- لا قراءة ولا كتابة مباشرة من العميل؛ تُدار عبر دوال SECURITY DEFINER فقط.
drop policy if exists platform_bootstrap_deny on public.platform_bootstrap;
create policy platform_bootstrap_deny on public.platform_bootstrap for select to authenticated using (false);

-- -------------------------------- companies ---------------------------------
drop policy if exists companies_select on public.companies;
create policy companies_select on public.companies for select to authenticated using (
  deleted_at is null and (app.is_member(id) or app.is_platform_owner())
);

drop policy if exists companies_insert on public.companies;
create policy companies_insert on public.companies for insert to authenticated with check (
  app.has_permission(id, 'company.manage') or app.is_platform_owner()
);

drop policy if exists companies_update on public.companies;
create policy companies_update on public.companies for update to authenticated using (
  app.has_permission(id, 'company.manage') or app.is_platform_owner()
) with check (
  app.has_permission(id, 'company.manage') or app.is_platform_owner()
);

-- --------------------------------- brands -----------------------------------
drop policy if exists brands_select on public.brands;
create policy brands_select on public.brands for select to authenticated using (
  deleted_at is null and (app.is_member(company_id) or app.is_platform_owner())
);
drop policy if exists brands_write on public.brands;
create policy brands_write on public.brands for all to authenticated using (
  app.has_permission(company_id, 'brand.manage')
) with check (
  app.has_permission(company_id, 'brand.manage')
);

-- -------------------------------- branches ----------------------------------
drop policy if exists branches_select on public.branches;
create policy branches_select on public.branches for select to authenticated using (
  deleted_at is null and (app.is_member(company_id) or app.is_platform_owner())
);
drop policy if exists branches_write on public.branches;
create policy branches_write on public.branches for all to authenticated using (
  app.has_permission(company_id, 'branch.manage')
) with check (
  app.has_permission(company_id, 'branch.manage')
);

-- ---------------------------- brand_branch_links ----------------------------
drop policy if exists bbl_select on public.brand_branch_links;
create policy bbl_select on public.brand_branch_links for select to authenticated using (app.is_member(company_id));
drop policy if exists bbl_write on public.brand_branch_links;
create policy bbl_write on public.brand_branch_links for all to authenticated using (
  app.has_permission(company_id, 'brand.manage') or app.has_permission(company_id, 'branch.manage')
) with check (
  app.has_permission(company_id, 'brand.manage') or app.has_permission(company_id, 'branch.manage')
);

-- ----------------------------- task_categories ------------------------------
drop policy if exists categories_select on public.task_categories;
create policy categories_select on public.task_categories for select to authenticated using (app.is_member(company_id));
drop policy if exists categories_write on public.task_categories;
create policy categories_write on public.task_categories for all to authenticated using (
  app.has_permission(company_id, 'task.category.manage')
) with check (
  app.has_permission(company_id, 'task.category.manage')
);

-- ------------------------------- memberships --------------------------------
drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships for select to authenticated using (
  user_id = auth.uid() or app.has_permission(company_id, 'user.view')
);
drop policy if exists memberships_write on public.memberships;
create policy memberships_write on public.memberships for all to authenticated using (
  app.has_permission(company_id, 'membership.manage')
) with check (
  app.has_permission(company_id, 'membership.manage')
);

-- ---------------------------------- roles -----------------------------------
drop policy if exists roles_select on public.roles;
create policy roles_select on public.roles for select to authenticated using (
  deleted_at is null
  and (company_id is null and app.is_platform_owner() or app.is_member(company_id))
);
drop policy if exists roles_write on public.roles;
create policy roles_write on public.roles for all to authenticated using (
  (company_id is null and app.is_platform_owner()) or app.has_permission(company_id, 'role.manage')
) with check (
  (company_id is null and app.is_platform_owner()) or app.has_permission(company_id, 'role.manage')
);

-- ------------------------------ role_permissions ----------------------------
drop policy if exists role_permissions_select on public.role_permissions;
create policy role_permissions_select on public.role_permissions for select to authenticated using (
  exists (select 1 from public.roles r where r.id = role_id
          and ((r.company_id is null and app.is_platform_owner()) or app.is_member(r.company_id)))
);
drop policy if exists role_permissions_write on public.role_permissions;
create policy role_permissions_write on public.role_permissions for all to authenticated using (
  exists (select 1 from public.roles r where r.id = role_id
          and ((r.company_id is null and app.is_platform_owner()) or app.has_permission(r.company_id, 'role.manage')))
) with check (
  exists (select 1 from public.roles r where r.id = role_id
          and ((r.company_id is null and app.is_platform_owner()) or app.has_permission(r.company_id, 'role.manage')))
);

-- -------------------------------- role_scopes -------------------------------
drop policy if exists role_scopes_select on public.role_scopes;
create policy role_scopes_select on public.role_scopes for select to authenticated using (
  exists (select 1 from public.roles r where r.id = role_id
          and ((r.company_id is null and app.is_platform_owner()) or app.is_member(r.company_id)))
);
drop policy if exists role_scopes_write on public.role_scopes;
create policy role_scopes_write on public.role_scopes for all to authenticated using (
  exists (select 1 from public.roles r where r.id = role_id
          and ((r.company_id is null and app.is_platform_owner()) or app.has_permission(r.company_id, 'role.manage')))
) with check (
  exists (select 1 from public.roles r where r.id = role_id
          and ((r.company_id is null and app.is_platform_owner()) or app.has_permission(r.company_id, 'role.manage')))
);

-- ----------------------------- membership_roles -----------------------------
drop policy if exists membership_roles_select on public.membership_roles;
create policy membership_roles_select on public.membership_roles for select to authenticated using (
  membership_id = app.membership_id((select m.company_id from public.memberships m where m.id = membership_id))
  or exists (select 1 from public.memberships m where m.id = membership_id and app.has_permission(m.company_id, 'user.view'))
);
drop policy if exists membership_roles_write on public.membership_roles;
create policy membership_roles_write on public.membership_roles for all to authenticated using (
  exists (select 1 from public.memberships m where m.id = membership_id and app.has_permission(m.company_id, 'membership.manage'))
) with check (
  exists (select 1 from public.memberships m where m.id = membership_id and app.has_permission(m.company_id, 'membership.manage'))
);

-- ------------------------- membership_access_grants -------------------------
drop policy if exists grants_select on public.membership_access_grants;
create policy grants_select on public.membership_access_grants for select to authenticated using (
  app.has_permission(company_id, 'supervision.manage')
);
drop policy if exists grants_write on public.membership_access_grants;
create policy grants_write on public.membership_access_grants for all to authenticated using (
  app.has_permission(company_id, 'supervision.manage')
) with check (
  app.has_permission(company_id, 'supervision.manage')
);

-- --------------------------- supervision_relations --------------------------
drop policy if exists supervision_select on public.supervision_relations;
create policy supervision_select on public.supervision_relations for select to authenticated using (
  app.has_permission(company_id, 'user.view') or app.has_permission(company_id, 'supervision.manage')
);
drop policy if exists supervision_write on public.supervision_relations;
create policy supervision_write on public.supervision_relations for all to authenticated using (
  app.has_permission(company_id, 'supervision.manage')
) with check (
  app.has_permission(company_id, 'supervision.manage')
);

-- ------------------------------ task_templates ------------------------------
drop policy if exists templates_select on public.task_templates;
create policy templates_select on public.task_templates for select to authenticated using (
  deleted_at is null and app.is_member(company_id)
);
drop policy if exists templates_write on public.task_templates;
create policy templates_write on public.task_templates for all to authenticated using (
  app.has_permission(company_id, 'task.template.manage')
) with check (
  app.has_permission(company_id, 'task.template.manage')
);

drop policy if exists template_assignees_select on public.task_template_assignees;
create policy template_assignees_select on public.task_template_assignees for select to authenticated using (
  exists (select 1 from public.task_templates t where t.id = template_id and app.is_member(t.company_id))
);
drop policy if exists template_assignees_write on public.task_template_assignees;
create policy template_assignees_write on public.task_template_assignees for all to authenticated using (
  exists (select 1 from public.task_templates t where t.id = template_id and app.has_permission(t.company_id, 'task.template.manage'))
) with check (
  exists (select 1 from public.task_templates t where t.id = template_id and app.has_permission(t.company_id, 'task.template.manage'))
);

-- ---------------------------------- tasks -----------------------------------
drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated using (app.can_view_task(id));
-- الكتابة على المهام لا تحدث مباشرة من العميل: كل التغييرات عبر دوال RPC
-- (create_task/update_task/complete_task/...) لضمان ذرّية والقواعد الكاملة.
drop policy if exists tasks_no_direct_write on public.tasks;
create policy tasks_no_direct_write on public.tasks for insert to authenticated with check (false);

-- ------------------------------ task_assignees ------------------------------
drop policy if exists task_assignees_select on public.task_assignees;
create policy task_assignees_select on public.task_assignees for select to authenticated using (app.can_view_task(task_id));
drop policy if exists task_assignees_no_write on public.task_assignees;
create policy task_assignees_no_write on public.task_assignees for insert to authenticated with check (false);

-- -------------------------------- task_steps --------------------------------
drop policy if exists task_steps_select on public.task_steps;
create policy task_steps_select on public.task_steps for select to authenticated using (app.can_view_task(task_id));
drop policy if exists task_steps_no_write on public.task_steps;
create policy task_steps_no_write on public.task_steps for insert to authenticated with check (false);

-- ---------------------------- task_status_history ---------------------------
drop policy if exists task_history_select on public.task_status_history;
create policy task_history_select on public.task_status_history for select to authenticated using (app.can_view_task(task_id));
drop policy if exists task_history_no_write on public.task_status_history;
create policy task_history_no_write on public.task_status_history for insert to authenticated with check (false);

-- ------------------------------- attachments --------------------------------
drop policy if exists attachments_select on public.attachments;
create policy attachments_select on public.attachments for select to authenticated using (
  deleted_at is null
  and (
    app.is_member(company_id)
    and (task_id is null or app.can_view_task(task_id))
  )
);
-- الرفع يُنشئ سجلًا بحالة pending/uploaded ثم يُثبَّت عبر الدالة/التخزين.
drop policy if exists attachments_insert on public.attachments;
create policy attachments_insert on public.attachments for insert to authenticated with check (
  app.is_member(company_id) and uploaded_by_user_id = auth.uid()
);
drop policy if exists attachments_update on public.attachments;
create policy attachments_update on public.attachments for update to authenticated using (
  app.has_permission(company_id, 'attachment.delete') or uploaded_by_user_id = auth.uid()
);
drop policy if exists attachments_no_delete on public.attachments;
create policy attachments_no_delete on public.attachments for delete to authenticated using (false);

-- ---------------------------- attachment_deletions --------------------------
drop policy if exists deletions_select on public.attachment_deletions;
create policy deletions_select on public.attachment_deletions for select to authenticated using (
  app.has_permission(company_id, 'attachment.retention.manage')
);
drop policy if exists deletions_no_write on public.attachment_deletions;
create policy deletions_no_write on public.attachment_deletions for insert to authenticated with check (false);

-- ------------------------------- notifications ------------------------------
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated using (
  recipient_user_id = auth.uid()
);
-- الكتابة عبر دوال RPC فقط حتى لا يُرسل إشعار لمستخدم غير مخوّل.
drop policy if exists notifications_no_write on public.notifications;
create policy notifications_no_write on public.notifications for insert to authenticated with check (false);

-- ---------------------------------- settings --------------------------------
drop policy if exists settings_select on public.settings;
create policy settings_select on public.settings for select to authenticated using (
  scope_type = 'platform' and app.is_platform_owner()
  or scope_type = 'company' and app.is_member(scope_id::uuid)
  or scope_type = 'brand' and app.is_member((select b.company_id from public.brands b where b.id = scope_id::uuid))
  or scope_type = 'branch' and app.is_member((select b.company_id from public.branches b where b.id = scope_id::uuid))
  or scope_type = 'user' and scope_id = auth.uid()::text
);
drop policy if exists settings_write on public.settings;
create policy settings_write on public.settings for all to authenticated using (
  scope_type = 'platform' and app.is_platform_owner()
  or scope_type = 'company' and app.has_permission(scope_id::uuid, 'company.settings.manage')
  or scope_type = 'user' and scope_id = auth.uid()::text
) with check (
  scope_type = 'platform' and app.is_platform_owner()
  or scope_type = 'company' and app.has_permission(scope_id::uuid, 'company.settings.manage')
  or scope_type = 'user' and scope_id = auth.uid()::text
);

-- ------------------------------- company_modules ----------------------------
drop policy if exists modules_select on public.company_modules;
create policy modules_select on public.company_modules for select to authenticated using (app.is_member(company_id));
drop policy if exists modules_write on public.company_modules;
create policy modules_write on public.company_modules for all to authenticated using (
  app.has_permission(company_id, 'platform.module.manage')
) with check (
  app.has_permission(company_id, 'platform.module.manage')
);

-- --------------------------------- audit_logs -------------------------------
drop policy if exists audit_select on public.audit_logs;
create policy audit_select on public.audit_logs for select to authenticated using (
  (company_id is not null and app.has_permission(company_id, 'audit.view')) or app.is_platform_owner()
);
-- سجل التدقيق للإضافة فقط، ويُكتب من دوال SECURITY DEFINER أو المحفّزات.
drop policy if exists audit_no_write on public.audit_logs;
create policy audit_no_write on public.audit_logs for insert to authenticated with check (false);

-- --------------------------- منح التنفيذ للواجهة ----------------------------
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update, delete on all tables in schema public to authenticated;


-- ===== 20260101000200_commands.sql =====
-- =============================================================================
-- Taskflow — 0003: دوال الأوامر (RPC) والمصادقة وقواعد العمل
--
-- كل التغييرات الحساسة تمرّ من هنا (SECURITY DEFINER) مع تحقق كامل على الخادم:
--  * لا تُقبل company_id من العميل كدليل صلاحية.
--  * منع اعتماد المستخدم لإنجازه الخاص (لا self-approval).
--  * إضافة سجل تاريخ لكل تغيّر حالة، وسجل تدقيق للعمليات الإدارية.
-- =============================================================================

-- ------------------------------- التدقيق ------------------------------------

create or replace function public.record_audit(
  p_company_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_before jsonb,
  p_after jsonb
) returns void
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_membership uuid := app.membership_id(p_company_id);
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if p_company_id is not null and not (app.is_member(p_company_id) or app.is_platform_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, before, after, severity)
  values (
    p_company_id, auth.uid(), v_membership, p_action, p_entity_type, p_entity_id, p_before, p_after,
    case when p_action like 'company.%' or p_action like 'role.%' or p_action like '%.deleted' then 'warning' else 'info' end
  );
end;
$$;

-- --------------------------- سياق الوصول للواجهة ----------------------------

create or replace function public.my_access_context(p_company_id uuid default null)
  returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_is_owner boolean := app.is_platform_owner();
  v_membership uuid;
  v_permissions text[] := '{}';
  v_branch_ids uuid[] := '{}';
  v_brand_ids uuid[] := '{}';
  v_membership_ids uuid[] := '{}';
  v_supervised uuid[] := '{}';
  v_company_wide boolean := false;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  v_membership := app.membership_id(p_company_id);

  if v_is_owner then
    v_permissions := array(select distinct 'platform.' || x from unnest(array[
      'company.manage','user.manage','role.manage','settings.manage','module.manage','audit.view','owner.manage'
    ]) as x);
  end if;

  if v_membership is not null then
    v_permissions := v_permissions || array(
      select distinct rp.permission_key
      from public.membership_roles mr
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id = r.id
      where mr.membership_id = v_membership and (mr.expires_at is null or mr.expires_at > now())
    );

    select
      coalesce(bool_or(rs.scope_type = 'company'), false),
      array(select distinct rs.target_id from public.role_scopes rs where rs.role_id in (
        select mr.role_id from public.membership_roles mr where mr.membership_id = v_membership))
    into v_company_wide, v_branch_ids
    from public.role_scopes rs
    join public.membership_roles mr on mr.role_id = rs.role_id
    where mr.membership_id = v_membership;

    v_supervised := array(
      select sr.subordinate_membership_id
      from public.supervision_relations sr
      where sr.supervisor_membership_id = v_membership and sr.ends_at is null
    );
    v_membership_ids := array(select unnest(v_supervised)) || v_membership;
  end if;

  return jsonb_build_object(
    'company_id', p_company_id,
    'membership_id', v_membership,
    'is_platform_owner', v_is_owner,
    'permissions', to_jsonb(v_permissions),
    'company_wide', v_company_wide,
    'branch_ids', to_jsonb(v_branch_ids),
    'brand_ids', to_jsonb(v_brand_ids),
    'membership_ids', to_jsonb(v_membership_ids),
    'supervised_membership_ids', to_jsonb(v_supervised)
  );
end;
$$;

-- ------------------------- التهيئة الآمنة (Bootstrap) ------------------------

create or replace function public.bootstrap_status()
  returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_has_token boolean;
  v_initialized boolean;
begin
  select (b.token_hash is not null), (b.claimed_at is not null)
  into v_has_token, v_initialized
  from public.platform_bootstrap b where b.id;

  if v_initialized then
    return jsonb_build_object('initialized', true, 'can_bootstrap', false, 'reason', 'تمت تهيئة مالك المنصة مسبقًا');
  end if;
  if not coalesce(v_has_token, false) then
    return jsonb_build_object('initialized', false, 'can_bootstrap', false,
      'reason', 'لم يُضبط رمز التهيئة بعد. يضبطه المشغّل عبر bootstrap_set_token ثم يعاد التحميل.');
  end if;
  return jsonb_build_object('initialized', false, 'can_bootstrap', true, 'reason', '');
end;
$$;

-- يضبط المشغّل رمز التهيئة مرة واحدة فقط (عبر SQL Editor). لا يُتاح من الواجهة.
create or replace function public.bootstrap_set_token(p_token text)
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_claimed timestamptz;
begin
  if coalesce(length(p_token), 0) < 12 then
    raise exception 'رمز التهيئة قصير جدًا' using errcode = '22023';
  end if;
  select claimed_at into v_claimed from public.platform_bootstrap where id;
  if v_claimed is not null then
    raise exception 'التهيئة تمت مسبقًا' using errcode = '42501';
  end if;
  insert into public.platform_bootstrap (id, token_hash, created_at)
  values (true, encode(digest(p_token, 'sha256'), 'hex'), now())
  on conflict (id) do update set token_hash = excluded.token_hash;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.bootstrap_platform_owner(p_bootstrap_token text, p_full_name text)
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_hash text;
  v_token_hash text;
  v_claimed timestamptz;
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  select token_hash, claimed_at into v_token_hash, v_claimed
  from public.platform_bootstrap where id for update;

  if v_claimed is not null then
    raise exception 'التهيئة تمت مسبقًا' using errcode = '42501';
  end if;
  if v_token_hash is null then
    raise exception 'لم يُضبط رمز التهيئة' using errcode = '42501';
  end if;

  v_hash := encode(digest(p_bootstrap_token, 'sha256'), 'hex');
  if v_hash <> v_token_hash then
    raise exception 'رمز التهيئة غير صحيح' using errcode = '42501';
  end if;

  insert into public.profiles (id, email, full_name, status)
  select u.id, coalesce(u.email, ''), coalesce(nullif(p_full_name, ''), split_part(coalesce(u.email, ''), '@', 1)), 'active'
  from auth.users u where u.id = v_user
  on conflict (id) do update set full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name);

  insert into public.platform_owners (user_id, granted_by, note)
  values (v_user, v_user, 'تهيئة أولية')
  on conflict do nothing;

  update public.platform_bootstrap
  set claimed_by = v_user, claimed_at = now(), token_hash = null
  where id;

  insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, severity, after)
  values (v_user, 'platform.owner.bootstrapped', 'platform_owner', v_user::text, 'critical',
          jsonb_build_object('userId', v_user));

  return jsonb_build_object('ok', true, 'user_id', v_user);
end;
$$;

-- --------------------------- إنشاء شركة مع التهيئة ---------------------------

create or replace function public.create_company(
  p_name text,
  p_slug text,
  p_time_zone text,
  p_locale text,
  p_currency text,
  p_settings jsonb,
  p_limits jsonb,
  p_seed_defaults boolean,
  p_request_id text
) returns public.companies
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_company public.companies;
  v_membership uuid;
  v_role_record record;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if not app.is_platform_owner() then
    raise exception 'إنشاء الشركات متاح لمالك المنصة فقط' using errcode = '42501';
  end if;
  if p_slug !~ '^[a-z0-9-]{2,40}$' then
    raise exception 'معرّف الشركة غير صالح' using errcode = '22023';
  end if;

  insert into public.companies (name, slug, status, time_zone, locale, currency, settings, limits, created_by)
  values (p_name, p_slug, 'active', coalesce(p_time_zone, 'Asia/Riyadh'), coalesce(p_locale, 'ar'), p_currency,
          coalesce(p_settings, '{}'::jsonb), coalesce(p_limits, '{}'::jsonb), v_user)
  returning * into v_company;

  -- عضوية مالك الشركة للمستخدم الحالي
  insert into public.memberships (company_id, user_id, job_title, status, is_company_owner, joined_at)
  values (v_company.id, v_user, 'مالك الشركة', 'active', true, now())
  returning id into v_membership;

  if p_seed_defaults then
    -- أدوار نظامية مطابقة لقوالب الأدوار في التطبيق (7 أدوار، قابلة للتعديل)
    for v_role_record in
      select * from (values
        ('company_admin', 'مدير شركة', 20),
        ('brands_manager', 'مدير فروع', 30),
        ('branch_manager', 'مدير فرع', 40),
        ('hr_supervisor', 'HR', 45),
        ('supervisor', 'مشرف', 50),
        ('worker', 'عامل', 80),
        ('cashier', 'كاشير', 80)
      ) as t(role_key, role_name, prio)
    loop
      insert into public.roles (company_id, key, name, priority, is_system)
      values (v_company.id, v_role_record.role_key, v_role_record.role_name, v_role_record.prio, true);
    end loop;

    -- فئات افتراضية
    insert into public.task_categories (company_id, key, name, kind, is_system, sort_order)
    values (v_company.id, 'work', 'عمل', 'work', true, 10),
           (v_company.id, 'personal', 'شخصية', 'personal', true, 20),
           (v_company.id, 'other', 'مهام أخرى', 'other', true, 30);

    -- وحدات أساسية مفعّلة
    insert into public.company_modules (company_id, module_key, enabled, enabled_at, enabled_by)
    values (v_company.id, 'core_tasks', true, now(), v_user),
           (v_company.id, 'reports', true, now(), v_user),
           (v_company.id, 'attachments', true, now(), v_user);

    -- صلاحيات كل دور (مطابقة لـ DEFAULT_ROLE_BLUEPRINTS في domain/permissions.ts)
    insert into public.role_permissions (role_id, permission_key)
    select r.id, bp.permission_key
    from public.roles r
    join (values
      ('company_admin', 'company.manage'), ('company_admin', 'company.view'),
      ('company_admin', 'company.settings.manage'), ('company_admin', 'brand.manage'),
      ('company_admin', 'branch.manage'), ('company_admin', 'user.view'),
      ('company_admin', 'user.manage'), ('company_admin', 'membership.manage'),
      ('company_admin', 'role.view'), ('company_admin', 'role.manage'),
      ('company_admin', 'supervision.manage'), ('company_admin', 'task.view'),
      ('company_admin', 'task.create'), ('company_admin', 'task.update'),
      ('company_admin', 'task.cancel'), ('company_admin', 'task.assign'),
      ('company_admin', 'task.share'), ('company_admin', 'task.complete'),
      ('company_admin', 'task.review'), ('company_admin', 'task.approve'),
      ('company_admin', 'task.return'), ('company_admin', 'task.reopen'),
      ('company_admin', 'task.template.manage'), ('company_admin', 'task.category.manage'),
      ('company_admin', 'attachment.upload'), ('company_admin', 'attachment.delete'),
      ('company_admin', 'attachment.retention.manage'),
      ('company_admin', 'report.view'), ('company_admin', 'report.export'),
      ('company_admin', 'audit.view'),

      ('brands_manager', 'task.view'), ('brands_manager', 'task.create'),
      ('brands_manager', 'task.update'), ('brands_manager', 'task.assign'),
      ('brands_manager', 'task.complete'), ('brands_manager', 'task.review'),
      ('brands_manager', 'task.approve'), ('brands_manager', 'task.return'),
      ('brands_manager', 'task.cancel'), ('brands_manager', 'attachment.upload'),
      ('brands_manager', 'attachment.delete'), ('brands_manager', 'user.view'),
      ('brands_manager', 'role.view'), ('brands_manager', 'company.view'),
      ('brands_manager', 'report.view'), ('brands_manager', 'report.export'),
      ('brands_manager', 'supervision.manage'),

      ('branch_manager', 'task.view'), ('branch_manager', 'task.create'),
      ('branch_manager', 'task.update'), ('branch_manager', 'task.assign'),
      ('branch_manager', 'task.share'), ('branch_manager', 'task.complete'),
      ('branch_manager', 'task.review'), ('branch_manager', 'task.approve'),
      ('branch_manager', 'task.return'), ('branch_manager', 'task.cancel'),
      ('branch_manager', 'task.template.manage'), ('branch_manager', 'task.category.manage'),
      ('branch_manager', 'attachment.upload'), ('branch_manager', 'attachment.delete'),
      ('branch_manager', 'user.view'), ('branch_manager', 'report.view'),

      ('hr_supervisor', 'task.view'), ('hr_supervisor', 'task.review'),
      ('hr_supervisor', 'user.view'), ('hr_supervisor', 'report.view'),
      ('hr_supervisor', 'report.export'), ('hr_supervisor', 'supervision.manage'),

      ('supervisor', 'task.view'), ('supervisor', 'task.create'),
      ('supervisor', 'task.update'), ('supervisor', 'task.assign'),
      ('supervisor', 'task.share'), ('supervisor', 'task.complete'),
      ('supervisor', 'task.review'), ('supervisor', 'attachment.upload'),
      ('supervisor', 'user.view'), ('supervisor', 'report.view'),

      ('worker', 'task.view'), ('worker', 'task.complete'), ('worker', 'task.review'),
      ('worker', 'attachment.upload'), ('worker', 'attachment.delete'),
      ('cashier', 'task.view'), ('cashier', 'task.complete'), ('cashier', 'task.review'),
      ('cashier', 'attachment.upload'), ('cashier', 'attachment.delete')
    ) as bp(role_key, permission_key) on bp.role_key = r.key
    where r.company_id = v_company.id;

    -- نطاقات الأدوار
    insert into public.role_scopes (role_id, scope_type)
    select r.id, s.scope_type
    from public.roles r
    join (values
      ('company_admin', 'company'),
      ('brands_manager', 'company'),
      ('branch_manager', 'branch'),
      ('hr_supervisor', 'supervised'),
      ('supervisor', 'branch'),
      ('worker', 'self'),
      ('cashier', 'self')
    ) as s(role_key, scope_type) on s.role_key = r.key
    where r.company_id = v_company.id;

    -- ربط العضوية المالكة بدور «مدير شركة» (كما في الوضع المحلي)
    insert into public.membership_roles (membership_id, role_id, assigned_by)
    select v_membership, r.id, v_user from public.roles r
    where r.company_id = v_company.id and r.key = 'company_admin';
  end if;

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after)
  values (v_company.id, v_user, v_membership, 'company.created', 'company', v_company.id::text, 'warning',
          jsonb_build_object('name', v_company.name, 'slug', v_company.slug));

  return v_company;
end;
$$;

-- ------------------------------ إضافة عضوية ----------------------------------

create or replace function public.add_membership_by_email(
  p_company_id uuid,
  p_email text,
  p_full_name text,
  p_job_title text,
  p_primary_branch_id uuid,
  p_role_ids uuid[],
  p_actor_membership_id uuid
) returns public.memberships
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_target_user uuid;
  v_membership public.memberships;
begin
  if not app.has_permission(p_company_id, 'membership.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select u.id into v_target_user from auth.users u where lower(u.email) = lower(p_email) limit 1;
  if v_target_user is null then
    raise exception 'لا يوجد حساب مسجّل بهذا البريد. اطلب من المستخدم إنشاء حساب أولًا.' using errcode = '22023';
  end if;

  insert into public.profiles (id, email, full_name, status)
  values (v_target_user, lower(p_email), coalesce(nullif(p_full_name, ''), lower(p_email)), 'active')
  on conflict (id) do nothing;

  insert into public.memberships (company_id, user_id, job_title, status, primary_branch_id, joined_at)
  values (p_company_id, v_target_user, p_job_title, 'active', p_primary_branch_id, now())
  returning * into v_membership;

  if p_role_ids is not null then
    insert into public.membership_roles (membership_id, role_id, assigned_by)
    select v_membership.id, r.id, p_actor_membership_id
    from public.roles r
    where r.id = any(p_role_ids) and r.company_id = p_company_id and r.deleted_at is null;
  end if;

  insert into public.notifications (company_id, recipient_user_id, type, title, body, payload)
  values (p_company_id, v_target_user, 'membership.added', 'تمت إضافتك إلى شركة',
          coalesce(p_job_title, ''), jsonb_build_object('membershipId', v_membership.id));

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after)
  values (p_company_id, auth.uid(), p_actor_membership_id, 'membership.created', 'membership',
          v_membership.id::text, 'warning', jsonb_build_object('userId', v_target_user, 'email', lower(p_email)));

  return v_membership;
end;
$$;

-- ------------------------------- إنشاء مهمة ----------------------------------

create or replace function public.create_task(
  p_task jsonb,
  p_assignee_ids uuid[],
  p_steps jsonb,
  p_actor_membership_id uuid,
  p_request_id text
) returns public.tasks
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_task public.tasks;
  v_company uuid := (p_task ->> 'company_id')::uuid;
  v_is_personal boolean := coalesce((p_task ->> 'is_personal')::boolean, false);
  v_actor uuid := app.membership_id(v_company);
  v_assignee uuid;
  v_show boolean;
begin
  if v_actor is null then
    raise exception 'لا عضوية نشطة في هذه الشركة' using errcode = '42501';
  end if;
  if v_actor <> p_actor_membership_id then
    raise exception 'هوية التنفيذ غير مطابقة' using errcode = '42501';
  end if;
  if not (app.has_permission(v_company, 'task.create')
          or (v_is_personal and app.has_permission(v_company, 'task.share'))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.tasks (
    company_id, brand_id, branch_id, category_id, template_id, occurrence_key, title, description, instructions,
    task_type, priority, status, approval_state, assignment_mode, completion_rule, requires_proof, requires_approval,
    approver_membership_id, created_by_membership_id, is_personal, visibility, assignee_scope, start_at, due_at,
    local_date, time_zone
  ) values (
    v_company,
    nullif(p_task ->> 'brand_id', '')::uuid,
    nullif(p_task ->> 'branch_id', '')::uuid,
    (p_task ->> 'category_id')::uuid,
    nullif(p_task ->> 'template_id', '')::uuid,
    coalesce(nullif(p_task ->> 'occurrence_key', ''), gen_random_uuid()::text),
    p_task ->> 'title',
    p_task ->> 'description',
    p_task ->> 'instructions',
    coalesce(p_task ->> 'task_type', 'operational'),
    coalesce(p_task ->> 'priority', 'normal'),
    coalesce(p_task ->> 'status', 'pending'),
    coalesce(p_task ->> 'approval_state', 'not_required'),
    coalesce(p_task ->> 'assignment_mode', 'single'),
    coalesce(p_task ->> 'completion_rule', 'each'),
    coalesce((p_task ->> 'requires_proof')::boolean, false),
    coalesce((p_task ->> 'requires_approval')::boolean, false),
    nullif(p_task ->> 'approver_membership_id', '')::uuid,
    v_actor,
    v_is_personal,
    coalesce(p_task ->> 'visibility', 'assignees'),
    coalesce(p_task -> 'assignee_scope', '{}'::jsonb),
    (p_task ->> 'start_at')::timestamptz,
    nullif(p_task ->> 'due_at', '')::timestamptz,
    (p_task ->> 'local_date')::date,
    coalesce(p_task ->> 'time_zone', 'Asia/Riyadh')
  ) returning * into v_task;

  -- لا اعتماد ذاتي
  if v_task.requires_approval and v_task.approver_membership_id = v_actor then
    raise exception 'لا يمكن اختيار المنفّذ نفسه معتمدًا لمهمته' using errcode = '22023';
  end if;

  foreach v_assignee in array coalesce(p_assignee_ids, '{}'::uuid[]) loop
    if not exists (select 1 from public.memberships m
                   where m.id = v_assignee and m.company_id = v_company and m.status = 'active') then
      raise exception 'مسند غير صالح' using errcode = '22023';
    end if;
    insert into public.task_assignees (task_id, membership_id, assigned_by_membership_id)
    values (v_task.id, v_assignee, v_actor);
  end loop;

  if p_steps is not null and jsonb_typeof(p_steps) = 'array' then
    insert into public.task_steps (task_id, title, sort_order)
    select v_task.id, s ->> 'title', coalesce((s ->> 'sortOrder')::int, 0)
    from jsonb_array_elements(p_steps) as s;
  end if;

  insert into public.task_status_history (task_id, from_status, to_status, from_approval, to_approval, actor_membership_id, actor_user_id, reason)
  values (v_task.id, null, v_task.status, null, v_task.approval_state, v_actor, auth.uid(), 'إنشاء');

  -- إشعار المسندين (بعد التأكد من أنهم أعضاء الشركة)
  insert into public.notifications (company_id, recipient_user_id, type, title, body, task_id, payload)
  select v_company, m.user_id, 'task.assigned', 'أُسندت إليك مهمة', v_task.title, v_task.id,
         jsonb_build_object('taskId', v_task.id)
  from public.task_assignees ta
  join public.memberships m on m.id = ta.membership_id
  where ta.task_id = v_task.id and m.user_id <> auth.uid();

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id, after)
  values (v_company, auth.uid(), v_actor, 'task.created', 'task', v_task.id::text, p_request_id,
          jsonb_build_object('title', v_task.title, 'personal', v_is_personal));

  return v_task;
end;
$$;

-- ------------------------------- تحديث مهمة ----------------------------------

create or replace function public.update_task(
  p_task_id uuid,
  p_patch jsonb,
  p_actor_membership_id uuid,
  p_request_id text
) returns public.tasks
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_task public.tasks;
  v_actor uuid;
begin
  select * into v_task from public.tasks where id = p_task_id and deleted_at is null;
  if not found then raise exception 'المهمة غير موجودة' using errcode = 'P0002'; end if;

  v_actor := app.membership_id(v_task.company_id);
  if v_actor is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_actor <> p_actor_membership_id then raise exception 'هوية التنفيذ غير مطابقة' using errcode = '42501'; end if;

  if not (app.has_permission(v_task.company_id, 'task.update')
          or (v_task.is_personal and v_task.created_by_membership_id = v_actor)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.tasks set
    title = coalesce(p_patch ->> 'title', title),
    description = case when p_patch ? 'description' then p_patch ->> 'description' else description end,
    instructions = case when p_patch ? 'instructions' then p_patch ->> 'instructions' else instructions end,
    priority = coalesce(p_patch ->> 'priority', priority),
    category_id = coalesce(nullif(p_patch ->> 'category_id', '')::uuid, category_id),
    brand_id = case when p_patch ? 'brand_id' then nullif(p_patch ->> 'brand_id', '')::uuid else brand_id end,
    branch_id = case when p_patch ? 'branch_id' then nullif(p_patch ->> 'branch_id', '')::uuid else branch_id end,
    start_at = coalesce(nullif(p_patch ->> 'start_at', '')::timestamptz, start_at),
    due_at = case when p_patch ? 'due_at' then nullif(p_patch ->> 'due_at', '')::timestamptz else due_at end,
    updated_at = now(),
    version = version + 1
  where id = p_task_id
  returning * into v_task;

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id, after)
  values (v_task.company_id, auth.uid(), v_actor, 'task.updated', 'task', v_task.id::text, p_request_id,
          jsonb_build_object('fields', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p_patch) k)));

  return v_task;
end;
$$;

-- ------------------------------ إسناد مهمة -----------------------------------

create or replace function public.assign_task(
  p_task_id uuid,
  p_membership_ids uuid[],
  p_actor_membership_id uuid,
  p_request_id text
) returns public.tasks
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_task public.tasks;
  v_actor uuid;
  v_target uuid;
begin
  select * into v_task from public.tasks where id = p_task_id and deleted_at is null;
  if not found then raise exception 'المهمة غير موجودة' using errcode = 'P0002'; end if;
  v_actor := app.membership_id(v_task.company_id);
  if v_actor is null or v_actor <> p_actor_membership_id then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not (app.has_permission(v_task.company_id, 'task.assign') or v_task.created_by_membership_id = v_actor) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.task_assignees set unassigned_at = now(), unassigned_reason = 'إعادة إسناد'
  where task_id = p_task_id and unassigned_at is null
    and membership_id <> all(coalesce(p_membership_ids, '{}'::uuid[]));

  foreach v_target in array coalesce(p_membership_ids, '{}'::uuid[]) loop
    if not exists (select 1 from public.memberships m
                   where m.id = v_target and m.company_id = v_task.company_id and m.status = 'active') then
      raise exception 'مسند غير صالح' using errcode = '22023';
    end if;
    if not exists (select 1 from public.task_assignees ta
                   where ta.task_id = p_task_id and ta.membership_id = v_target and ta.unassigned_at is null) then
      insert into public.task_assignees (task_id, membership_id, assigned_by_membership_id)
      values (p_task_id, v_target, v_actor);
    end if;
  end loop;

  insert into public.task_status_history (task_id, from_status, to_status, from_approval, to_approval, actor_membership_id, actor_user_id, reason)
  values (p_task_id, v_task.status, v_task.status, v_task.approval_state, v_task.approval_state, v_actor, auth.uid(), 'إعادة إسناد');

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id)
  values (v_task.company_id, auth.uid(), v_actor, 'task.assigned', 'task', v_task.id::text, p_request_id);

  select * into v_task from public.tasks where id = p_task_id;
  return v_task;
end;
$$;

-- ------------------------------- إكمال مهمة ----------------------------------

create or replace function public.complete_task(
  p_task_id uuid,
  p_membership_id uuid,
  p_proof_note text,
  p_attachment_ids uuid[],
  p_request_id text
) returns public.tasks
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_task public.tasks;
  v_actor uuid;
  v_pending int;
  v_total int;
  v_completed int;
  v_new_status text;
  v_new_approval text;
  v_prev_status text;
  v_prev_approval text;
begin
  select * into v_task from public.tasks where id = p_task_id and deleted_at is null;
  if not found then raise exception 'المهمة غير موجودة' using errcode = 'P0002'; end if;
  if v_task.status = 'cancelled' then raise exception 'المهمة ملغاة' using errcode = '22023'; end if;
  v_prev_status := v_task.status;
  v_prev_approval := v_task.approval_state;

  v_actor := app.membership_id(v_task.company_id);
  if v_actor is null or v_actor <> p_membership_id then
    raise exception 'هوية التنفيذ غير مطابقة' using errcode = '42501';
  end if;

  if not exists (select 1 from public.task_assignees ta
                 where ta.task_id = p_task_id and ta.membership_id = v_actor and ta.unassigned_at is null) then
    raise exception 'لست مسندًا لهذه المهمة' using errcode = '42501';
  end if;

  if v_task.requires_proof and coalesce(array_length(p_attachment_ids, 1), 0) = 0
     and coalesce(length(p_proof_note), 0) = 0 then
    raise exception 'هذه المهمة تتطلب إثبات إنجاز' using errcode = '22023';
  end if;

  update public.task_assignees
  set state = 'completed', completed_at = now(), completed_by_membership_id = v_actor, proof_note = p_proof_note
  where task_id = p_task_id and membership_id = v_actor and unassigned_at is null;

  if p_attachment_ids is not null then
    update public.attachments set task_assignee_id = (
      select ta.id from public.task_assignees ta
      where ta.task_id = p_task_id and ta.membership_id = v_actor and ta.unassigned_at is null limit 1)
    where id = any(p_attachment_ids) and company_id = v_task.company_id and task_id = p_task_id;
  end if;

  select count(*) filter (where unassigned_at is null),
         count(*) filter (where unassigned_at is null and state = 'completed')
  into v_total, v_completed
  from public.task_assignees where task_id = p_task_id;

  if v_task.completion_rule in ('each', 'each_with_approval') then
    v_new_status := case when v_completed >= v_total then 'completed' else 'in_progress' end;
  else
    v_new_status := 'completed';
  end if;

  v_new_approval := v_task.approval_state;
  if v_new_status = 'completed' and v_task.requires_approval then
    v_new_approval := 'pending';
  elsif v_new_status = 'completed' then
    v_new_approval := 'not_required';
  end if;

  update public.tasks set
    status = v_new_status,
    approval_state = v_new_approval,
    completed_at = case when v_new_status = 'completed' then now() else null end,
    updated_at = now(),
    version = version + 1
  where id = p_task_id
  returning * into v_task;

  insert into public.task_status_history (task_id, from_status, to_status, from_approval, to_approval, actor_membership_id, actor_user_id, reason)
  values (p_task_id, v_prev_status, v_new_status, v_prev_approval, v_new_approval, v_actor, auth.uid(), 'إكمال');

  -- إشعار المنشئ والمعتمد
  insert into public.notifications (company_id, recipient_user_id, type, title, body, task_id, payload)
  select v_task.company_id, m.user_id,
         case when v_new_approval = 'pending' then 'task.awaiting_approval' else 'task.completed' end,
         case when v_new_approval = 'pending' then 'مهمة بانتظار اعتمادك' else 'اكتملت مهمة' end,
         v_task.title, v_task.id, jsonb_build_object('taskId', v_task.id)
  from public.memberships m
  where m.id in (v_task.created_by_membership_id, v_task.approver_membership_id)
    and m.user_id <> auth.uid();

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id, after)
  values (v_task.company_id, auth.uid(), v_actor, 'task.completed', 'task', v_task.id::text, p_request_id,
          jsonb_build_object('status', v_new_status, 'approval', v_new_approval));

  return v_task;
end;
$$;

-- ---------------------------- قرار الاعتماد ---------------------------------

create or replace function public.decide_task_approval(
  p_task_id uuid,
  p_membership_id uuid,
  p_decision text,
  p_reason text,
  p_request_id text
) returns public.tasks
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_task public.tasks;
  v_actor uuid;
  v_new_status text;
  v_new_approval text;
  v_prev_status text;
begin
  select * into v_task from public.tasks where id = p_task_id and deleted_at is null;
  if not found then raise exception 'المهمة غير موجودة' using errcode = 'P0002'; end if;
  v_prev_status := v_task.status;

  v_actor := app.membership_id(v_task.company_id);
  if v_actor is null or v_actor <> p_membership_id then
    raise exception 'هوية التنفيذ غير مطابقة' using errcode = '42501';
  end if;
  if v_task.approval_state <> 'pending' then
    raise exception 'لا يوجد اعتماد معلّق لهذه المهمة' using errcode = '22023';
  end if;
  if v_task.approver_membership_id is not null and v_task.approver_membership_id <> v_actor then
    raise exception 'لست المعتمد لهذه المهمة' using errcode = '42501';
  end if;
  -- منع اعتماد المنفّذ لإنجازه
  if exists (select 1 from public.task_assignees ta
             where ta.task_id = p_task_id and ta.membership_id = v_actor and ta.state = 'completed') then
    raise exception 'لا يمكن اعتماد إنجازك الخاص' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'returned') then
    raise exception 'قرار غير صالح' using errcode = '22023';
  end if;

  if p_decision = 'approved' then
    v_new_approval := 'approved';
    v_new_status := 'completed';
  else
    v_new_approval := 'returned';
    v_new_status := 'in_progress';
  end if;

  update public.tasks set
    status = v_new_status,
    approval_state = v_new_approval,
    approved_at = case when p_decision = 'approved' then now() else approved_at end,
    approved_by_membership_id = case when p_decision = 'approved' then v_actor else approved_by_membership_id end,
    returned_at = case when p_decision = 'returned' then now() else returned_at end,
    returned_by_membership_id = case when p_decision = 'returned' then v_actor else returned_by_membership_id end,
    returned_reason = case when p_decision = 'returned' then p_reason else returned_reason end,
    updated_at = now(),
    version = version + 1
  where id = p_task_id
  returning * into v_task;

  if p_decision = 'returned' then
    -- إعادة المسندين إلى حالة معلّقة ليعيدوا الإنجاز
    update public.task_assignees set state = 'pending', completed_at = null, completed_by_membership_id = null
    where task_id = p_task_id and unassigned_at is null;
  end if;

  insert into public.task_status_history (task_id, from_status, to_status, from_approval, to_approval, actor_membership_id, actor_user_id, reason)
  values (p_task_id, v_prev_status, v_new_status, 'pending', v_new_approval, v_actor, auth.uid(), p_reason);

  insert into public.notifications (company_id, recipient_user_id, type, title, body, task_id, payload)
  select v_task.company_id, m.user_id,
         case when p_decision = 'approved' then 'task.approved' else 'task.returned' end,
         case when p_decision = 'approved' then 'تم اعتماد مهمتك' else 'أُعيدت مهمتك' end,
         coalesce(p_reason, v_task.title), v_task.id, jsonb_build_object('taskId', v_task.id)
  from public.memberships m
  where m.id = v_task.created_by_membership_id and m.user_id <> auth.uid();

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id, after)
  values (v_task.company_id, auth.uid(), v_actor,
          case when p_decision = 'approved' then 'task.approved' else 'task.returned' end,
          'task', v_task.id::text, p_request_id, jsonb_build_object('reason', p_reason));

  return v_task;
end;
$$;

-- ------------------------------ إعادة الفتح ----------------------------------

create or replace function public.reopen_task(
  p_task_id uuid,
  p_membership_id uuid,
  p_reason text,
  p_request_id text
) returns public.tasks
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_task public.tasks;
  v_actor uuid;
  v_prev_status text;
  v_prev_approval text;
begin
  select * into v_task from public.tasks where id = p_task_id and deleted_at is null;
  if not found then raise exception 'المهمة غير موجودة' using errcode = 'P0002'; end if;
  v_actor := app.membership_id(v_task.company_id);
  if v_actor is null or v_actor <> p_membership_id then raise exception 'forbidden' using errcode = '42501'; end if;
  if not app.has_permission(v_task.company_id, 'task.reopen') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_task.status not in ('completed', 'cancelled') then
    raise exception 'لا يمكن إعادة فتح مهمة غير مكتملة أو ملغاة' using errcode = '22023';
  end if;
  v_prev_status := v_task.status;
  v_prev_approval := v_task.approval_state;

  update public.tasks set
    status = 'in_progress', approval_state = 'not_required',
    completed_at = null, approved_at = null, approved_by_membership_id = null,
    cancelled_at = null, cancelled_by_membership_id = null,
    updated_at = now(), version = version + 1
  where id = p_task_id returning * into v_task;

  update public.task_assignees set state = 'pending', completed_at = null, completed_by_membership_id = null
  where task_id = p_task_id and unassigned_at is null;

  insert into public.task_status_history (task_id, from_status, to_status, from_approval, to_approval, actor_membership_id, actor_user_id, reason)
  values (p_task_id, v_prev_status, 'in_progress', v_prev_approval, 'not_required', v_actor, auth.uid(), p_reason);

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id, after)
  values (v_task.company_id, auth.uid(), v_actor, 'task.reopened', 'task', v_task.id::text, p_request_id,
          jsonb_build_object('reason', p_reason));

  return v_task;
end;
$$;

-- --------------------------------- الإلغاء -----------------------------------

create or replace function public.cancel_task(
  p_task_id uuid,
  p_membership_id uuid,
  p_reason text,
  p_request_id text
) returns public.tasks
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_task public.tasks;
  v_actor uuid;
  v_prev_status text;
  v_prev_approval text;
begin
  select * into v_task from public.tasks where id = p_task_id and deleted_at is null;
  if not found then raise exception 'المهمة غير موجودة' using errcode = 'P0002'; end if;
  v_actor := app.membership_id(v_task.company_id);
  if v_actor is null or v_actor <> p_membership_id then raise exception 'forbidden' using errcode = '42501'; end if;
  if not (app.has_permission(v_task.company_id, 'task.cancel') or v_task.created_by_membership_id = v_actor) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_prev_status := v_task.status;
  v_prev_approval := v_task.approval_state;

  update public.tasks set
    status = 'cancelled', cancelled_at = now(), cancelled_by_membership_id = v_actor,
    updated_at = now(), version = version + 1
  where id = p_task_id returning * into v_task;

  insert into public.task_status_history (task_id, from_status, to_status, from_approval, to_approval, actor_membership_id, actor_user_id, reason)
  values (p_task_id, v_prev_status, 'cancelled', v_prev_approval, v_prev_approval, v_actor, auth.uid(), p_reason);

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id, after)
  values (v_task.company_id, auth.uid(), v_actor, 'task.cancelled', 'task', v_task.id::text, p_request_id,
          jsonb_build_object('reason', p_reason));

  return v_task;
end;
$$;


-- ===== 20260101000300_generation_retention.sql =====
-- =============================================================================
-- Taskflow — 0004: توليد المواعيد المتكررة + الاحتفاظ بالمرفقات
--
-- التكرار: القالب منفصل تمامًا عن سجلات التنفيذ. التوليد idempotent عبر
-- occurrence_key الفريد، ويمكن تشغيله أكثر من مرة لنفس المدى دون تكرار.
-- التكرار يعتمد حقل generated_through لتفادي إعادة المسح من البداية.
-- =============================================================================

create or replace function public.generate_occurrences(
  p_template_id uuid,
  p_through_date date,
  p_request_id text
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_template public.task_templates;
  v_actor uuid;
  v_from date;
  v_rec jsonb;
  v_dates date[] := '{}';
  v_d date;
  v_created int := 0;
  v_skipped int := 0;
  v_last date;
  v_start_at timestamptz;
  v_due_at timestamptz;
  v_occurrence_key text;
  v_task_id uuid;
  v_assignee record;
  v_frequency text;
  v_interval int;
  v_weekdays int[];
  v_month_day int;
  v_until date;
  v_max int;
  v_excludes text[];
begin
  select * into v_template from public.task_templates where id = p_template_id and deleted_at is null;
  if not found then raise exception 'القالب غير موجود' using errcode = 'P0002'; end if;

  v_actor := app.membership_id(v_template.company_id);
  if v_actor is null then
    -- تشغيل مجدوَل من الخادم (pg_cron) لا يحمل جلسة مستخدم: نستخدم مُنشئ القالب.
    if auth.uid() is null then
      v_actor := v_template.created_by_membership_id;
    else
      raise exception 'لا عضوية نشطة' using errcode = '42501';
    end if;
  end if;
  if auth.uid() is not null
     and not (app.has_permission(v_template.company_id, 'task.template.manage')
              or v_template.created_by_membership_id = v_actor) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  v_rec := coalesce(v_template.recurrence, '{}'::jsonb);
  v_frequency := coalesce(v_rec ->> 'frequency', 'once');
  v_interval := greatest(coalesce((v_rec ->> 'interval')::int, 1), 1);
  v_weekdays := coalesce(
    (select array_agg((value)::int) from jsonb_array_elements_text(coalesce(v_rec -> 'weekdays', '[]'::jsonb))),
    '{}'::int[]);
  v_month_day := nullif(v_rec ->> 'monthDay', '')::int;
  v_until := nullif(v_rec ->> 'untilDate', '')::date;
  v_max := nullif(v_rec ->> 'maxOccurrences', '')::int;
  v_excludes := coalesce(
    (select array_agg(value) from jsonb_array_elements_text(coalesce(v_rec -> 'excludeDates', '[]'::jsonb))),
    '{}'::text[]);

  v_from := coalesce(v_template.generated_through + 1, v_template.start_date);
  if v_from < v_template.start_date then v_from := v_template.start_date; end if;
  v_last := least(coalesce(p_through_date, now()::date), coalesce(v_until, p_through_date, now()::date));

  if v_last < v_from then
    return jsonb_build_object('created', 0, 'skipped', 0, 'last_date', v_template.generated_through);
  end if;

  if v_frequency = 'once' then
    if v_template.generated_through is null then v_dates := array[v_template.start_date]; end if;
  elsif v_frequency = 'daily' then
    v_dates := array(select d::date from generate_series(v_from, v_last, interval '1 day') d);
  elsif v_frequency = 'interval_days' then
    v_dates := array(select d::date from generate_series(v_from, v_last, interval '1 day') d
                     where ((d::date - v_template.start_date) % v_interval) = 0);
  elsif v_frequency in ('weekly', 'custom') then
    v_dates := array(select d::date from generate_series(v_from, v_last, interval '1 day') d
                     where extract(dow from d)::int = any(v_weekdays));
  elsif v_frequency = 'interval_weeks' then
    v_dates := array(select d::date from generate_series(v_from, v_last, interval '1 day') d
                     where extract(dow from d)::int = any(v_weekdays)
                       and (floor((d::date - v_template.start_date) / 7)::int % v_interval) = 0);
  elsif v_frequency = 'monthly_day' then
    v_dates := array(select d::date from generate_series(v_from, v_last, interval '1 day') d
                     where v_month_day is not null and extract(day from d)::int = v_month_day);
  else
    v_dates := array[v_template.start_date];
  end if;

  foreach v_d in array v_dates loop
    if v_d < v_template.start_date then continue; end if;
    if v_excludes is not null and v_d::text = any(v_excludes) then continue; end if;
    if v_max is not null and v_max > 0 then
      if (select count(*) from public.tasks where template_id = p_template_id and deleted_at is null) >= v_max then
        exit;
      end if;
    end if;

    v_occurrence_key := p_template_id::text || ':' || v_d::text;
    v_start_at := (v_d::date::timestamp + v_template.start_time) at time zone v_template.time_zone;
    v_due_at := v_start_at + make_interval(mins => v_template.duration_minutes);

    insert into public.tasks (
      company_id, brand_id, branch_id, category_id, template_id, occurrence_key, title, description, instructions,
      task_type, priority, status, approval_state, assignment_mode, completion_rule, requires_proof, requires_approval,
      approver_membership_id, created_by_membership_id, is_personal, visibility, assignee_scope,
      start_at, due_at, local_date, time_zone
    ) values (
      v_template.company_id, v_template.brand_id, v_template.branch_id, v_template.category_id, v_template.id,
      v_occurrence_key, v_template.title, v_template.description, v_template.instructions,
      v_template.task_type, v_template.priority,
      case when v_start_at <= now() then 'pending' else 'scheduled' end,
      case when v_template.requires_approval then 'not_required' else 'not_required' end,
      v_template.assignment_mode, v_template.completion_rule, v_template.requires_proof, v_template.requires_approval,
      v_template.approver_membership_id, v_template.created_by_membership_id, v_template.is_personal,
      v_template.visibility, v_template.assignee_scope, v_start_at, v_due_at, v_d, v_template.time_zone
    )
    on conflict (occurrence_key) where deleted_at is null do nothing
    returning id into v_task_id;

    if v_task_id is null then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_created := v_created + 1;

    -- إسناد من قالب الإسناد (العضويات المباشرة)
    for v_assignee in
      select tta.membership_id from public.task_template_assignees tta
      where tta.template_id = v_template.id and tta.membership_id is not null
    loop
      if exists (select 1 from public.memberships m
                 where m.id = v_assignee.membership_id and m.company_id = v_template.company_id and m.status = 'active') then
        insert into public.task_assignees (task_id, membership_id, assigned_by_membership_id)
        values (v_task_id, v_assignee.membership_id, v_actor)
        on conflict do nothing;

        insert into public.notifications (company_id, recipient_user_id, type, title, body, task_id, payload)
        select v_template.company_id, m.user_id, 'task.assigned', 'أُسندت إليك مهمة', v_template.title, v_task_id,
               jsonb_build_object('taskId', v_task_id)
        from public.memberships m
        where m.id = v_assignee.membership_id and (auth.uid() is null or m.user_id <> auth.uid());
      end if;
    end loop;

    insert into public.task_status_history (task_id, from_status, to_status, from_approval, to_approval, actor_membership_id, actor_user_id, reason)
    values (v_task_id, null, case when v_start_at <= now() then 'pending' else 'scheduled' end, null, 'not_required',
            v_actor, auth.uid(), 'توليد تلقائي من قالب');
  end loop;

  update public.task_templates set generated_through = v_last, updated_at = now()
  where id = p_template_id;

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id, after)
  values (v_template.company_id, auth.uid(), v_actor, 'task.occurrences_generated', 'task_template', p_template_id::text,
          p_request_id, jsonb_build_object('created', v_created, 'skipped', v_skipped, 'through', v_last));

  return jsonb_build_object('created', v_created, 'skipped', v_skipped, 'last_date', v_last);
end;
$$;

-- إلغاء مواعيد قالب من تاريخ معيّن (يؤثر على المواعيد المستقبلية فقط)
create or replace function public.cancel_template_occurrences(
  p_template_id uuid,
  p_from_date date,
  p_actor_membership_id uuid,
  p_reason text,
  p_request_id text
) returns integer
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_template public.task_templates;
  v_actor uuid;
  v_count int := 0;
begin
  select * into v_template from public.task_templates where id = p_template_id and deleted_at is null;
  if not found then raise exception 'القالب غير موجود' using errcode = 'P0002'; end if;
  v_actor := app.membership_id(v_template.company_id);
  if v_actor is null or v_actor <> p_actor_membership_id then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not app.has_permission(v_template.company_id, 'task.template.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with cancelled as (
    update public.tasks
    set status = 'cancelled', cancelled_at = now(), cancelled_by_membership_id = v_actor, updated_at = now(), version = version + 1
    where template_id = p_template_id and local_date >= p_from_date
      and status not in ('completed', 'cancelled') and deleted_at is null
    returning id, status
  )
  insert into public.task_status_history (task_id, from_status, to_status, from_approval, to_approval, actor_membership_id, actor_user_id, reason)
  select c.id, 'pending', 'cancelled', 'not_required', 'not_required', v_actor, auth.uid(), p_reason from cancelled c;

  get diagnostics v_count = row_count;

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id, after)
  values (v_template.company_id, auth.uid(), v_actor, 'task.template.occurrences_cancelled', 'task_template',
          p_template_id::text, p_request_id, jsonb_build_object('from', p_from_date, 'reason', p_reason));

  return v_count;
end;
$$;

-- =============================================================================
-- الاحتفاظ بالمرفقات: معاينة → بدء → تأكيد (بعد الحذف الفعلي من التخزين)
-- =============================================================================

create or replace function public._retention_candidates(p_company_id uuid, p_scope jsonb)
  returns table (id uuid, storage_path text, size_bytes bigint)
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select a.id, a.storage_path, a.size_bytes
  from public.attachments a
  where a.company_id = p_company_id
    and a.deleted_at is null
    and a.upload_state = 'uploaded'
    and (
      (coalesce((p_scope ->> 'olderThanDays')::int, 0) > 0
        and a.created_at < now() - make_interval(days => (p_scope ->> 'olderThanDays')::int))
      or coalesce((p_scope ->> 'olderThanDays')::int, 0) = 0
    )
    and (nullif(p_scope ->> 'kind', '') is null or a.kind = (p_scope ->> 'kind'))
    and (coalesce((p_scope ->> 'onlyOrphans')::boolean, false) = false or a.task_id is null);
$$;

create or replace function public.retention_preview(p_company_id uuid, p_scope jsonb default '{}'::jsonb)
  returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_files int;
  v_bytes bigint;
  v_ids jsonb;
begin
  if not app.has_permission(p_company_id, 'attachment.retention.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select count(*), coalesce(sum(size_bytes), 0), coalesce(jsonb_agg(id), '[]'::jsonb)
  into v_files, v_bytes, v_ids
  from public._retention_candidates(p_company_id, p_scope);
  return jsonb_build_object('files_count', v_files, 'bytes_freed', v_bytes, 'attachment_ids', v_ids);
end;
$$;

create or replace function public.retention_begin(
  p_company_id uuid,
  p_scope jsonb default '{}'::jsonb,
  p_request_id text default null
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_deletion uuid;
  v_files jsonb;
  v_ids uuid[];
begin
  if v_user is null then raise exception 'unauthenticated' using errcode = '42501'; end if;
  if not app.has_permission(p_company_id, 'attachment.retention.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.attachment_deletions (company_id, mode, requested_by_user_id, scope, status, started_at)
  values (p_company_id, 'retention_policy', v_user, coalesce(p_scope, '{}'::jsonb), 'in_progress', now())
  returning id into v_deletion;

  select coalesce(jsonb_agg(jsonb_build_object(
           'attachmentId', c.id, 'storagePath', c.storage_path, 'sizeBytes', c.size_bytes)), '[]'::jsonb),
         coalesce(array_agg(c.id), '{}'::uuid[])
  into v_files, v_ids
  from public._retention_candidates(p_company_id, p_scope) c;

  if array_length(v_ids, 1) > 0 then
    update public.attachments set deletion_id = v_deletion, upload_state = 'pending', updated_at = now()
    where id = any(v_ids);
  end if;

  return jsonb_build_object('deletion_id', v_deletion, 'files', v_files);
end;
$$;

create or replace function public.retention_finalize(p_deletion_id uuid, p_failed_attachment_ids uuid[] default '{}'::uuid[])
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_deletion public.attachment_deletions;
  v_failed uuid[] := coalesce(p_failed_attachment_ids, '{}'::uuid[]);
  v_ok_count int;
  v_ok_bytes bigint;
  v_errors jsonb;
begin
  select * into v_deletion from public.attachment_deletions where id = p_deletion_id for update;
  if not found then raise exception 'عملية الحذف غير موجودة' using errcode = 'P0002'; end if;
  if not (app.has_permission(v_deletion.company_id, 'attachment.retention.manage') or app.is_platform_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with done as (
    update public.attachments
    set upload_state = 'deleted', deleted_at = now(), updated_at = now()
    where deletion_id = p_deletion_id and id <> all(v_failed)
      and upload_state <> 'deleted'
    returning size_bytes
  )
  select count(*), coalesce(sum(size_bytes), 0) into v_ok_count, v_ok_bytes from done;

  -- إعادة الملفات الفاشلة إلى الحالة الطبيعية لإتاحة إعادة المحاولة
  update public.attachments set upload_state = 'uploaded', deletion_id = null, updated_at = now()
  where deletion_id = p_deletion_id and id = any(v_failed);

  select coalesce(jsonb_agg(jsonb_build_object('attachmentId', f, 'message', 'فشل حذف الملف من التخزين')), '[]'::jsonb)
  into v_errors from unnest(v_failed) as f;

  update public.attachment_deletions set
    status = case when array_length(v_failed, 1) > 0 then 'failed' else 'completed' end,
    files_count = v_ok_count, bytes_freed = v_ok_bytes, errors = v_errors, finished_at = now()
  where id = p_deletion_id;

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after)
  values (v_deletion.company_id, auth.uid(), app.membership_id(v_deletion.company_id), 'retention.executed',
          'attachment_deletion', p_deletion_id::text, 'warning',
          jsonb_build_object('files', v_ok_count, 'bytes', v_ok_bytes, 'failed', array_length(v_failed, 1)));

  return jsonb_build_object('files_count', v_ok_count, 'bytes_freed', v_ok_bytes, 'failed', coalesce(array_length(v_failed, 1), 0));
end;
$$;

-- --------------------------- حذف مرفق واحد يدويًا ---------------------------

create or replace function public.begin_attachment_deletion(p_attachment_id uuid, p_request_id text default null)
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_attachment public.attachments;
  v_deletion uuid;
begin
  select * into v_attachment from public.attachments where id = p_attachment_id and deleted_at is null;
  if not found then raise exception 'المرفق غير موجود' using errcode = 'P0002'; end if;
  if not (app.has_permission(v_attachment.company_id, 'attachment.delete')
          or v_attachment.uploaded_by_user_id = auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.attachment_deletions (company_id, mode, requested_by_user_id, scope, files_count, bytes_freed, status, started_at)
  values (v_attachment.company_id, 'manual', auth.uid(),
          jsonb_build_object('attachmentId', p_attachment_id), 1, v_attachment.size_bytes, 'in_progress', now())
  returning id into v_deletion;

  update public.attachments set deletion_id = v_deletion, upload_state = 'deleted', updated_at = now()
  where id = p_attachment_id;

  return jsonb_build_object('deletion_id', v_deletion, 'storage_path', v_attachment.storage_path);
end;
$$;

create or replace function public.finalize_attachment_deletion(
  p_attachment_id uuid,
  p_deletion_id uuid,
  p_success boolean
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_attachment public.attachments;
begin
  select * into v_attachment from public.attachments where id = p_attachment_id;
  if not found then raise exception 'المرفق غير موجود' using errcode = 'P0002'; end if;
  if not (app.has_permission(v_attachment.company_id, 'attachment.delete')
          or v_attachment.uploaded_by_user_id = auth.uid() or app.is_platform_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_success then
    update public.attachments set deleted_at = coalesce(deleted_at, now()), upload_state = 'deleted', updated_at = now()
    where id = p_attachment_id;
    update public.attachment_deletions set status = 'completed', finished_at = now() where id = p_deletion_id;
  else
    -- إبقاء السجل لإتاحة إعادة المحاولة، مع تسجيل الفشل
    update public.attachments set upload_state = 'uploaded', deletion_id = null, updated_at = now()
    where id = p_attachment_id;
    update public.attachment_deletions
    set status = 'failed', errors = jsonb_build_array(jsonb_build_object('attachmentId', p_attachment_id, 'message', 'فشل حذف الملف')), finished_at = now()
    where id = p_deletion_id;
  end if;

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after)
  values (v_attachment.company_id, auth.uid(), app.membership_id(v_attachment.company_id), 'attachment.deleted',
          'attachment', p_attachment_id::text, 'warning', jsonb_build_object('success', p_success));

  return jsonb_build_object('ok', p_success);
end;
$$;


-- ===== 20260101000400_notifications.sql =====
-- =============================================================================
-- Taskflow — 0005: الإشعارات
--
-- الإشعارات للإضافة فقط (لا يكتبها العميل مباشرة)، ولا تُرسل إلا لمستخدم
-- مخوّل برؤية المهمة (مسند/معتمد/منشئ). التنبيهات (قريبة/متأخرة) تُولَّد
-- لكل مستخدم على حدة ولا تتكرر (dedup على task+type+recipient).
-- =============================================================================

create or replace function public.mark_notification_read(p_notification_id uuid)
  returns void
  language sql security definer set search_path = public, app, pg_temp as $$
  update public.notifications
  set read_at = now()
  where id = p_notification_id and recipient_user_id = auth.uid() and read_at is null;
$$;

create or replace function public.mark_all_notifications_read(p_company_id uuid)
  returns integer
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_count int;
begin
  if auth.uid() is null then raise exception 'unauthenticated' using errcode = '42501'; end if;
  with updated as (
    update public.notifications
    set read_at = now()
    where company_id = p_company_id and recipient_user_id = auth.uid() and read_at is null
    returning 1
  )
  select count(*) into v_count from updated;
  return v_count;
end;
$$;

create or replace function public.sweep_my_notifications(p_company_id uuid, p_within_hours integer default 24)
  returns integer
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_membership uuid;
  v_hours int := greatest(coalesce(p_within_hours, 24), 1);
  v_count int := 0;
begin
  if v_user is null then raise exception 'unauthenticated' using errcode = '42501'; end if;
  v_membership := app.membership_id(p_company_id);
  if v_membership is null then return 0; end if;

  -- تنبيه "قريب الاستحقاق"
  with inserted as (
    insert into public.notifications (company_id, recipient_user_id, type, title, body, task_id, payload)
    select t.company_id, v_user, 'task.due_soon', 'مهمة تقترب من موعدها', t.title, t.id,
           jsonb_build_object('taskId', t.id, 'dueAt', t.due_at)
    from public.tasks t
    where t.company_id = p_company_id
      and t.deleted_at is null
      and t.status not in ('completed', 'cancelled')
      and t.due_at is not null
      and t.due_at >= now()
      and t.due_at <= now() + make_interval(hours => v_hours)
      and (
        t.approver_membership_id = v_membership
        or t.created_by_membership_id = v_membership
        or exists (select 1 from public.task_assignees ta
                   where ta.task_id = t.id and ta.membership_id = v_membership and ta.unassigned_at is null)
      )
      and not exists (
        select 1 from public.notifications n
        where n.task_id = t.id and n.recipient_user_id = v_user and n.type = 'task.due_soon'
      )
    returning 1
  )
  select count(*) into v_count from inserted;

  -- تنبيه "متأخرة"
  with inserted as (
    insert into public.notifications (company_id, recipient_user_id, type, title, body, task_id, payload)
    select t.company_id, v_user, 'task.overdue', 'مهمة متأخرة', t.title, t.id,
           jsonb_build_object('taskId', t.id, 'dueAt', t.due_at)
    from public.tasks t
    where t.company_id = p_company_id
      and t.deleted_at is null
      and t.status not in ('completed', 'cancelled')
      and t.due_at is not null
      and t.due_at < now()
      and (
        t.approver_membership_id = v_membership
        or t.created_by_membership_id = v_membership
        or exists (select 1 from public.task_assignees ta
                   where ta.task_id = t.id and ta.membership_id = v_membership and ta.unassigned_at is null)
      )
      and not exists (
        select 1 from public.notifications n
        where n.task_id = t.id and n.recipient_user_id = v_user and n.type = 'task.overdue'
      )
    returning 1
  )
  select v_count + count(*) into v_count from inserted;

  return v_count;
end;
$$;

-- منح تنفيذ الدوال للواجهة
grant execute on all functions in schema public to authenticated;


-- ===== 20260101000500_storage.sql =====
-- =============================================================================
-- Taskflow — 0006: التخزين (Storage)
--
-- Bucket خاص باسم attachments. المسار يبدأ دائمًا بمعرّف الشركة:
--   {companyId}/tasks/{taskId}/{attachmentId}-{fileName}
--   {companyId}/general/{attachmentId}-{fileName}
--
-- لا روابط عامة دائمة: العرض عبر Signed URL قصير العمر فقط.
-- الحذف الفعلي يتم من العميل بعد begin_attachment_deletion/retention_begin.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments',
  'attachments',
  false,
  10485760, -- 10MB افتراضيًا؛ تُضبط من سياسات الرفع في طبقة الخدمة
  array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
)
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- قراءة الملفات: أعضاء الشركة المالكة للمسار فقط.
drop policy if exists attachments_obj_select on storage.objects;
create policy attachments_obj_select on storage.objects for select to authenticated using (
  bucket_id = 'attachments'
  and app.is_member(((storage.foldername(name))[1])::uuid)
);

-- رفع الملفات: عضو في الشركة يملك صلاحية الرفع.
drop policy if exists attachments_obj_insert on storage.objects;
create policy attachments_obj_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'attachments'
  and app.has_permission(((storage.foldername(name))[1])::uuid, 'attachment.upload')
);

drop policy if exists attachments_obj_update on storage.objects;
create policy attachments_obj_update on storage.objects for update to authenticated using (
  bucket_id = 'attachments'
  and app.has_permission(((storage.foldername(name))[1])::uuid, 'attachment.upload')
);

-- الحذف الفعلي: صلاحية حذف المرفقات أو إدارة الاحتفاظ.
drop policy if exists attachments_obj_delete on storage.objects;
create policy attachments_obj_delete on storage.objects for delete to authenticated using (
  bucket_id = 'attachments'
  and (
    app.has_permission(((storage.foldername(name))[1])::uuid, 'attachment.delete')
    or app.has_permission(((storage.foldername(name))[1])::uuid, 'attachment.retention.manage')
  )
);


-- ===== 20260101000600_scheduling.sql =====
-- =============================================================================
-- Taskflow — 0007: الجدولة الخادمية (pg_cron)
--
-- توليد المواعيد المتكررة وت reminders الإشعارات يتم على الخادم، لا في الواجهة.
-- الوقت المحلي للشركة يُراعى عبر الاعتماد على LLT اليوم الحالي بتوقيت UTC؛
-- التوليد يستخدم dates محلية ويمكن تشغيله أكثر من مرة بأمان (idempotent).
--
-- ملاحظة: pg_cron متاح في خطط Supabase المدفوعة/المعيّنة. إن لم يكن متاحًا،
-- يبقى التوليد ممكنًا يدويًا عبر واجهة القوالب، ويُوثَّق ذلك.
-- =============================================================================

create or replace function public.run_scheduled_generation(p_through_date date default null)
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_template record;
  v_result jsonb;
  v_created int := 0;
  v_skipped int := 0;
  v_through date := coalesce(p_through_date, (now() at time zone 'UTC')::date + 1);
begin
  for v_template in
    select id from public.task_templates
    where deleted_at is null
      and status = 'active'
      and coalesce(recurrence ->> 'frequency', 'once') <> 'once'
  loop
    begin
      v_result := public.generate_occurrences(v_template.id, v_through, 'cron');
      v_created := v_created + coalesce((v_result ->> 'created')::int, 0);
      v_skipped := v_skipped + coalesce((v_result ->> 'skipped')::int, 0);
    exception when others then
      -- لا نوقف الجدولة بسبب قالب واحد فاسد؛ نسجّل صفًا في التدقيق.
      insert into public.audit_logs (action, entity_type, entity_id, severity, after)
      values ('task.occurrences_generation_failed', 'task_template', v_template.id::text, 'warning',
              jsonb_build_object('error', sqlerrm));
    end;
  end loop;

  return jsonb_build_object('created', v_created, 'skipped', v_skipped, 'through', v_through);
end;
$$;

-- تنظيف دوري لعمليات الحذف العالقة (فشلت أو لم تُنهَ) لإتاحة إعادة المحاولة.
create or replace function public.retry_stale_deletions(p_older_than_hours int default 24)
  returns integer
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_count int;
begin
  with reset as (
    update public.attachment_deletions
    set status = 'failed', finished_at = now()
    where status = 'in_progress' and started_at < now() - make_interval(hours => greatest(p_older_than_hours, 1))
    returning 1
  )
  select count(*) into v_count from reset;
  return v_count;
end;
$$;

-- تسجيل الجدولة إن كان امتداد pg_cron متاحًا.
-- ملاحظة مهمة: نستخدم وسمًا مسمّى ($sched$ / $job$) لتفادي تداخل $$ مع النصوص
-- المحاطة بـ $$ بداخل الكتلة، وهو خطأ يوقف الترحيل.
do $sched$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job
      where jobname = 'taskflow-generate-occurrences';
    perform cron.schedule(
      'taskflow-generate-occurrences',
      '15 2 * * *', -- يوميًا 02:15 UTC
      $job$select public.run_scheduled_generation(null)$job$
    );

    perform cron.unschedule(jobid) from cron.job
      where jobname = 'taskflow-retry-deletions';
    perform cron.schedule(
      'taskflow-retry-deletions',
      '30 3 * * *',
      $job$select public.retry_stale_deletions(24)$job$
    );
  else
    raise notice 'pg_cron غير مفعّل؛ شغّل الدوال run_scheduled_generation/retry_stale_deletions يدويًا أو فعّل الامتداد.';
  end if;
end $sched$;


-- ===== 20260101000700_fix_pgcrypto_search_path.sql =====
-- =============================================================================
-- Taskflow — 0008: تصحيح استدعاء دوال pgcrypto + توحيد حد الرمز
--
-- سبب الترحيل (خطأ ظهر عند أول تنفيذ على قاعدة Supabase حقيقية):
--   في Supabase يُثبَّت امتداد pgcrypto في مخطط `extensions` وليس `public`.
--   ودوال plpgsql لا تُحلّ أسماء الدوال داخلها إلا وقت التنفيذ، لذلك نجح إنشاء
--   الدالتين ثم فشل الاستدعاء بـ:
--       function digest(text, unknown) does not exist
--   الحل: إضافة `extensions` إلى search_path الخاص بالدالتين (منهج Supabase
--   الموصى به)، دون المساس بترتيب المخططات الموثوقة.
--
-- كما يوحّد هذا الترحيل الحد الأدنى لرمز التهيئة إلى 16 محرفًا ليطابق تحقق
-- الواجهة (src/domain/validation.ts)، بدلًا من 12 في التعريف الأول.
--
-- ملاحظة: الترحيلان السابقان يُبقيان كما هما (لا يُعدَّل ترحيل مطبَّق)؛ وهذا
-- الترحيل يستبدل تعريف الدالتين بـ create or replace.
-- =============================================================================

create or replace function public.bootstrap_set_token(p_token text)
  returns jsonb
  language plpgsql security definer
  set search_path = public, app, extensions, pg_temp
as $$
declare
  v_claimed timestamptz;
begin
  if coalesce(length(p_token), 0) < 16 then
    raise exception 'رمز التهيئة يجب أن يكون 16 محرفًا على الأقل' using errcode = '22023';
  end if;
  select claimed_at into v_claimed from public.platform_bootstrap where id;
  if v_claimed is not null then
    raise exception 'التهيئة تمت مسبقًا' using errcode = '42501';
  end if;
  insert into public.platform_bootstrap (id, token_hash, created_at)
  values (true, encode(extensions.digest(p_token, 'sha256'), 'hex'), now())
  on conflict (id) do update set token_hash = excluded.token_hash;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.bootstrap_platform_owner(p_bootstrap_token text, p_full_name text)
  returns jsonb
  language plpgsql security definer
  set search_path = public, app, extensions, pg_temp
as $$
declare
  v_hash text;
  v_token_hash text;
  v_claimed timestamptz;
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  select token_hash, claimed_at into v_token_hash, v_claimed
  from public.platform_bootstrap where id for update;

  if v_claimed is not null then
    raise exception 'التهيئة تمت مسبقًا' using errcode = '42501';
  end if;
  if v_token_hash is null then
    raise exception 'لم يُضبط رمز التهيئة' using errcode = '42501';
  end if;

  v_hash := encode(extensions.digest(p_bootstrap_token, 'sha256'), 'hex');
  if v_hash <> v_token_hash then
    raise exception 'رمز التهيئة غير صحيح' using errcode = '42501';
  end if;

  insert into public.profiles (id, email, full_name, status)
  select u.id, coalesce(u.email, ''), coalesce(nullif(p_full_name, ''), split_part(coalesce(u.email, ''), '@', 1)), 'active'
  from auth.users u where u.id = v_user
  on conflict (id) do update set full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name);

  insert into public.platform_owners (user_id, granted_by, note)
  values (v_user, v_user, 'تهيئة أولية')
  on conflict do nothing;

  update public.platform_bootstrap
  set claimed_by = v_user, claimed_at = now(), token_hash = null
  where id;

  insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, severity, after)
  values (v_user, 'platform.owner.bootstrapped', 'platform_owner', v_user::text, 'critical',
          jsonb_build_object('userId', v_user));

  return jsonb_build_object('ok', true, 'user_id', v_user);
end;
$$;


-- ===== 20260101000800_fix_access_context_scopes.sql =====
-- =============================================================================
-- Taskflow — 0009: تصحيح حساب نطاقات الوصول في my_access_context
--
-- سبب الترحيل (خطأ ظهر على قاعدة حقيقية):
--   التعريف الأول كان يجمع target_id لكل النطاقات في branch_ids دون تمييز،
--   فيعيد [null] لنطاق الشركة، ويخلط علامات الفروع، ولا يعبّئ brand_ids أصلًا،
--   ويتجاهل المنح المباشرة (membership_access_grants) ونطاق الإشراف.
--
-- الآن يطابق التعريفُ منطق الواجهة المحلي (src/domain/access.ts):
--   • company  → company_wide = true
--   • brand    → brandIds (+ كل العلامات إن لم يُحدَّد هدف)، ثم تُوسَّع إلى فروعها
--   • branch   → branchIds (+ الفرع الأساسي إن لم يُحدَّد هدف)، ثم تُوسَّع إلى علاماتها
--   • supervised → membershipIds تشمل المرؤوسين
--   • لا نطاق   → مهام العضوية نفسها فقط (self)
-- =============================================================================

create or replace function public.my_access_context(p_company_id uuid default null)
  returns jsonb
  language plpgsql stable security definer
  set search_path = public, app, pg_temp
as $$
declare
  v_is_owner boolean := app.is_platform_owner();
  v_membership uuid;
  v_primary_branch uuid;
  v_permissions text[] := '{}';
  v_branch_ids uuid[] := '{}';
  v_brand_ids uuid[] := '{}';
  v_membership_ids uuid[] := '{}';
  v_supervised uuid[] := '{}';
  v_company_wide boolean := false;
  v_has_scopes boolean := false;
  v_all_brands boolean := false;
  v_primary_branch_scope boolean := false;
  v_supervised_scope boolean := false;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  v_membership := app.membership_id(p_company_id);

  if v_is_owner then
    v_permissions := array(select distinct 'platform.' || x from unnest(array[
      'company.manage','user.manage','role.manage','settings.manage','module.manage','audit.view','owner.manage'
    ]) as x);
  end if;

  if v_membership is not null then
    v_permissions := v_permissions || array(
      select distinct rp.permission_key
      from public.membership_roles mr
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id = r.id
      where mr.membership_id = v_membership
        and (mr.expires_at is null or mr.expires_at > now())
    );

    select m.primary_branch_id into v_primary_branch
    from public.memberships m
    where m.id = v_membership;

    v_supervised := coalesce((
      select array_agg(distinct sr.subordinate_membership_id)
      from public.supervision_relations sr
      where sr.supervisor_membership_id = v_membership
        and sr.ends_at is null
    ), '{}');

    with scopes as (
      select rs.scope_type, rs.target_id
      from public.role_scopes rs
      join public.membership_roles mr on mr.role_id = rs.role_id
      where mr.membership_id = v_membership
      union
      select g.scope_type, g.target_id
      from public.membership_access_grants g
      where g.membership_id = v_membership and g.revoked_at is null
    )
    select
      count(*) > 0,
      coalesce(bool_or(scope_type = 'company'), false),
      coalesce(array_agg(distinct target_id) filter (
        where scope_type = 'branch' and target_id is not null), '{}'),
      coalesce(array_agg(distinct target_id) filter (
        where scope_type = 'brand' and target_id is not null), '{}'),
      coalesce(bool_or(scope_type = 'brand' and target_id is null), false),
      coalesce(bool_or(scope_type = 'branch' and target_id is null), false),
      coalesce(bool_or(scope_type = 'supervised'), false)
    into v_has_scopes, v_company_wide, v_branch_ids, v_brand_ids,
         v_all_brands, v_primary_branch_scope, v_supervised_scope
    from scopes;

    if v_supervised_scope then
      v_membership_ids := v_membership_ids || v_supervised;
    end if;

    if v_primary_branch_scope and v_primary_branch is not null then
      v_branch_ids := v_branch_ids || v_primary_branch;
    end if;

    if v_all_brands then
      v_brand_ids := v_brand_ids || coalesce((
        select array_agg(b.id)
        from public.brands b
        where b.company_id = p_company_id and b.deleted_at is null
      ), '{}');
    end if;

    -- توسيع الفروع إلى العلامات المرتبطة بها.
    v_brand_ids := v_brand_ids || coalesce((
      select array_agg(distinct b.brand_id)
      from public.branches b
      where b.id = any(v_branch_ids) and b.brand_id is not null
    ), '{}');
    v_brand_ids := v_brand_ids || coalesce((
      select array_agg(distinct l.brand_id)
      from public.brand_branch_links l
      where l.branch_id = any(v_branch_ids)
    ), '{}');

    -- توسيع العلامات إلى فروعها.
    v_branch_ids := v_branch_ids || coalesce((
      select array_agg(distinct b.id)
      from public.branches b
      where b.brand_id = any(v_brand_ids) and b.deleted_at is null
    ), '{}');
    v_branch_ids := v_branch_ids || coalesce((
      select array_agg(distinct l.branch_id)
      from public.brand_branch_links l
      where l.brand_id = any(v_brand_ids)
    ), '{}');

    v_branch_ids := coalesce((
      select array_agg(distinct x) from unnest(v_branch_ids) as x where x is not null
    ), '{}');
    v_brand_ids := coalesce((
      select array_agg(distinct x) from unnest(v_brand_ids) as x where x is not null
    ), '{}');

    -- لا نطاق محدد = مهام العضوية نفسها فقط.
    if not v_has_scopes then
      v_company_wide := false;
      v_branch_ids := '{}';
      v_brand_ids := '{}';
    end if;

    v_membership_ids := v_membership_ids || v_membership;
  end if;

  return jsonb_build_object(
    'company_id', p_company_id,
    'membership_id', v_membership,
    'is_platform_owner', v_is_owner,
    'permissions', to_jsonb(v_permissions),
    'company_wide', v_company_wide,
    'branch_ids', to_jsonb(v_branch_ids),
    'brand_ids', to_jsonb(v_brand_ids),
    'membership_ids', to_jsonb(v_membership_ids),
    'supervised_membership_ids', to_jsonb(v_supervised)
  );
end;
$$;


-- ===== 20260101000900_harden_create_task.sql =====
-- =============================================================================
-- Taskflow — 0010: تحصين create_task
--
-- سبب الترحيل (أخطاء ظهرت على قاعدة حقيقية):
--   1) كانت الدالة تشتق الشركة من p_task->>'company_id' القادم من العميل.
--      الواجهة لا ترسله أصلًا، فتفشل بـ «لا عضوية نشطة في هذه الشركة»، والأهم
--      أن اختيار الشركة يجب ألا يعتمد على قيمة من العميل.
--   2) لم تكن تُتحقق مراجع الفئة/العلامة/الفرع/القالب من انتمائها للشركة.
--   3) عند طلب الاعتماد دون تحديد معتمد، كانت المهمة تُنشأ بحالة اعتماد
--      غير متسقة (not_required) بدل حل المعتمد من سلسلة الإشراف أو الرفض بوضوح.
--
-- الآن:
--   • الشركة تُشتق من عضوية المنفّذ (p_actor_membership_id) بعد التحقق من أنها
--     للمستخدم الحالي ونشطة. أي company_id مُرسل يجب أن يطابقها.
--   • تُتحقق كل المراجع من انتمائها لنفس الشركة.
--   • عند requires_approval: يُحل المعتمد من سلسلة الإشراف إن لم يُحدَّد،
--     وتُضبط الحالة pending، ويُرفض الاعتماد الذاتي أو غياب معتمد صالح.
-- =============================================================================

create or replace function public.create_task(
  p_task jsonb,
  p_assignee_ids uuid[],
  p_steps jsonb,
  p_actor_membership_id uuid,
  p_request_id text
) returns public.tasks
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_task public.tasks;
  v_company uuid;
  v_is_personal boolean := coalesce((p_task ->> 'is_personal')::boolean, false);
  v_requires_approval boolean := coalesce((p_task ->> 'requires_approval')::boolean, false);
  v_actor uuid;
  v_assignee uuid;
  v_category uuid;
  v_brand uuid;
  v_branch uuid;
  v_template uuid;
  v_approver uuid;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  -- الشركة من العضوية، لا من العميل.
  select m.company_id into v_company
  from public.memberships m
  where m.id = p_actor_membership_id
    and m.user_id = auth.uid()
    and m.status = 'active';

  if v_company is null then
    raise exception 'لا عضوية نشطة في هذه الشركة' using errcode = '42501';
  end if;

  if nullif(p_task ->> 'company_id', '') is not null
     and (p_task ->> 'company_id')::uuid <> v_company then
    raise exception 'الشركة غير مطابقة لعضوية المنفّذ' using errcode = '42501';
  end if;

  v_actor := p_actor_membership_id;

  if not (app.has_permission(v_company, 'task.create')
          or (v_is_personal and app.has_permission(v_company, 'task.share'))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- مراجع يجب أن تنتمي لنفس الشركة.
  v_category := nullif(p_task ->> 'category_id', '')::uuid;
  if v_category is null or not exists (
    select 1 from public.task_categories c
    where c.id = v_category and c.company_id = v_company and c.status = 'active'
  ) then
    raise exception 'الفئة غير صالحة لهذه الشركة' using errcode = '22023';
  end if;

  v_brand := nullif(p_task ->> 'brand_id', '')::uuid;
  if v_brand is not null and not exists (
    select 1 from public.brands b
    where b.id = v_brand and b.company_id = v_company and b.deleted_at is null
  ) then
    raise exception 'العلامة غير صالحة لهذه الشركة' using errcode = '22023';
  end if;

  v_branch := nullif(p_task ->> 'branch_id', '')::uuid;
  if v_branch is not null and not exists (
    select 1 from public.branches br
    where br.id = v_branch and br.company_id = v_company and br.deleted_at is null
  ) then
    raise exception 'الفرع غير صالح لهذه الشركة' using errcode = '22023';
  end if;

  v_template := nullif(p_task ->> 'template_id', '')::uuid;
  if v_template is not null and not exists (
    select 1 from public.task_templates t
    where t.id = v_template and t.company_id = v_company and t.deleted_at is null
  ) then
    raise exception 'القالب غير صالح لهذه الشركة' using errcode = '22023';
  end if;

  -- المعتمد: من الطلب أو من سلسلة الإشراف.
  v_approver := nullif(p_task ->> 'approver_membership_id', '')::uuid;
  if v_requires_approval and v_approver is null then
    select sr.supervisor_membership_id into v_approver
    from public.supervision_relations sr
    where sr.subordinate_membership_id = v_actor
      and sr.ends_at is null
    order by sr.created_at desc
    limit 1;
  end if;

  if v_approver is not null and not exists (
    select 1 from public.memberships m
    where m.id = v_approver and m.company_id = v_company and m.status = 'active'
  ) then
    raise exception 'المعتمد غير صالح لهذه الشركة' using errcode = '22023';
  end if;

  -- ملاحظة: لا نرفض أن يكون المنشئ هو المعتمد؛ القاعدة (كما في الوضع المحلي)
  -- هي منع من أكمل المهمة من اعتماد إنجازه، وهي مفروضة في decide_task_approval.
  if v_requires_approval and v_approver is null then
    raise exception 'يلزم معتمد لهذه المهمة: حدّد معتمدًا أو أضف سلسلة إشراف' using errcode = '22023';
  end if;

  insert into public.tasks (
    company_id, brand_id, branch_id, category_id, template_id, occurrence_key, title, description, instructions,
    task_type, priority, status, approval_state, assignment_mode, completion_rule, requires_proof, requires_approval,
    approver_membership_id, created_by_membership_id, is_personal, visibility, assignee_scope, start_at, due_at,
    local_date, time_zone
  ) values (
    v_company,
    v_brand,
    v_branch,
    v_category,
    v_template,
    coalesce(nullif(p_task ->> 'occurrence_key', ''), gen_random_uuid()::text),
    p_task ->> 'title',
    p_task ->> 'description',
    p_task ->> 'instructions',
    coalesce(p_task ->> 'task_type', 'operational'),
    coalesce(p_task ->> 'priority', 'normal'),
    coalesce(p_task ->> 'status', 'pending'),
    case when v_requires_approval then 'pending' else 'not_required' end,
    coalesce(p_task ->> 'assignment_mode', 'single'),
    coalesce(p_task ->> 'completion_rule', 'each'),
    coalesce((p_task ->> 'requires_proof')::boolean, false),
    v_requires_approval,
    v_approver,
    v_actor,
    v_is_personal,
    coalesce(p_task ->> 'visibility', 'assignees'),
    coalesce(p_task -> 'assignee_scope', '{}'::jsonb),
    (p_task ->> 'start_at')::timestamptz,
    nullif(p_task ->> 'due_at', '')::timestamptz,
    (p_task ->> 'local_date')::date,
    coalesce(p_task ->> 'time_zone', 'Asia/Riyadh')
  ) returning * into v_task;

  foreach v_assignee in array coalesce(p_assignee_ids, '{}'::uuid[]) loop
    if not exists (select 1 from public.memberships m
                   where m.id = v_assignee and m.company_id = v_company and m.status = 'active') then
      raise exception 'مسند غير صالح' using errcode = '22023';
    end if;
    insert into public.task_assignees (task_id, membership_id, assigned_by_membership_id)
    values (v_task.id, v_assignee, v_actor);
  end loop;

  if p_steps is not null and jsonb_typeof(p_steps) = 'array' then
    insert into public.task_steps (task_id, title, sort_order)
    select v_task.id, s ->> 'title', coalesce((s ->> 'sortOrder')::int, 0)
    from jsonb_array_elements(p_steps) as s;
  end if;

  insert into public.task_status_history (task_id, from_status, to_status, from_approval, to_approval, actor_membership_id, actor_user_id, reason)
  values (v_task.id, null, v_task.status, null, v_task.approval_state, v_actor, auth.uid(), 'إنشاء');

  -- إشعار المسندين (بعد التأكد من أنهم أعضاء الشركة)
  insert into public.notifications (company_id, recipient_user_id, type, title, body, task_id, payload)
  select v_company, m.user_id, 'task.assigned', 'أُسندت إليك مهمة', v_task.title, v_task.id,
         jsonb_build_object('taskId', v_task.id)
  from public.task_assignees ta
  join public.memberships m on m.id = ta.membership_id
  where ta.task_id = v_task.id and m.user_id <> auth.uid();

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, request_id, after)
  values (v_company, auth.uid(), v_actor, 'task.created', 'task', v_task.id::text, p_request_id,
          jsonb_build_object('title', v_task.title, 'personal', v_is_personal));

  return v_task;
end;
$$;


-- ===== 20260101001000_platform_controls.sql =====
-- ============================================================================
-- 0010 — تحكم مالك المنصة في صفحة الدخول
--   * إظهار/إخفاء رابط «تهيئة المنصة» بعد اكتمال التهيئة.
--   * لا يغيّر صلاحيات التهيئة نفسها: الدالة ترفض أي محاولة جديدة بعد الاستهلاك.
-- ============================================================================

alter table public.platform_bootstrap
  add column if not exists show_link boolean not null default true;

create or replace function public.bootstrap_status()
  returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_has_token boolean;
  v_initialized boolean;
  v_show_link boolean;
begin
  select (b.token_hash is not null), (b.claimed_at is not null), b.show_link
  into v_has_token, v_initialized, v_show_link
  from public.platform_bootstrap b where b.id;

  return jsonb_build_object(
    'initialized', coalesce(v_initialized, false),
    'canBootstrap', (not coalesce(v_initialized, false)) and coalesce(v_has_token, false),
    'showBootstrapLink', coalesce(v_show_link, true),
    'reason', case
      when coalesce(v_initialized, false) then 'تمت تهيئة مالك المنصة مسبقًا'
      when not coalesce(v_has_token, false) then
        'لم يُضبط رمز التهيئة بعد. يضبطه المشغّل عبر bootstrap_set_token ثم يعاد التحميل.'
      else ''
    end
  );
end;
$$;

-- مالك المنصة وحده. يُسجَّل التغيير في تدقيق المنصة.
create or replace function public.set_bootstrap_link_visibility(p_visible boolean)
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if not app.is_platform_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.platform_bootstrap (id, show_link)
  values (true, p_visible)
  on conflict (id) do update set show_link = excluded.show_link;

  insert into public.audit_logs (
    company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after
  ) values (
    null, auth.uid(), null, 'platform.bootstrap_link_visibility', 'platform', 'bootstrap', 'warning',
    jsonb_build_object('visible', p_visible)
  );

  return jsonb_build_object('ok', true, 'visible', p_visible);
end;
$$;


-- ===== 20260101001100_rich_attachments_avatars.sql =====
-- =============================================================================
-- Taskflow — 0011: مرفقات غنية (صور/فيديو/صوت/PDF/مستندات) + صورة شخصية
--
-- 1) توسيع bucket «attachments» ليقبل الفيديو والصوت والأنواع المكتبية،
--    ورفع حد الملف الواحد إلى 50 ميجابايت (قابل للتغيير من إعدادات المنصة).
-- 2) إضافة عمود avatar_data_url إلى profiles لحفظ صورة شخصية مصغّرة
--    (JPEG 256px) يراها أعضاء الشركة وفق سياسات القراءة الحالية.
--    لا نستخدم bucket للمرفقات لأن الصورة الشخصية تعبر الشركات.
-- =============================================================================

update storage.buckets
set
  public = false,
  file_size_limit = 52428800, -- 50MB
  allowed_mime_types = array[
    -- صور
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
    'image/avif',
    'image/bmp',
    -- فيديو
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/x-matroska',
    'video/x-msvideo',
    'video/3gpp',
    -- صوت
    'audio/mpeg',
    'audio/mp4',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'audio/webm',
    'audio/aac',
    -- مستندات
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
where id = 'attachments';

alter table public.profiles
  add column if not exists avatar_data_url text;

-- حد أقصى للصورة المصغّرة (بعد الضغط في الواجهة) لمنع إساءة الاستخدام.
alter table public.profiles
  drop constraint if exists profiles_avatar_size_check;

alter table public.profiles
  add constraint profiles_avatar_size_check
  check (avatar_data_url is null or length(avatar_data_url) <= 400000);


-- ===== 20260101001200_platform_branding.sql =====
-- =============================================================================
-- Taskflow — 0012: هوية المنصة وصفحة الدخول
--
-- * يخزّن نصوص صفحة الدخول العامة (قبل تسجيل الدخول) وسمة المنصة الافتراضية.
-- * القراءة عبر bootstrap_status() (متاحة للزائر) لأن الصفحة عامة.
-- * الكتابة لمالك المنصة فقط، وتُسجَّل في تدقيق المنصة.
-- =============================================================================

alter table public.platform_bootstrap
  add column if not exists branding jsonb,
  add column if not exists theme jsonb;

create or replace function public.bootstrap_status()
  returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_has_token boolean;
  v_initialized boolean;
  v_show_link boolean;
  v_branding jsonb;
  v_theme jsonb;
begin
  select (b.token_hash is not null), (b.claimed_at is not null), b.show_link, b.branding, b.theme
  into v_has_token, v_initialized, v_show_link, v_branding, v_theme
  from public.platform_bootstrap b where b.id;

  return jsonb_build_object(
    'initialized', coalesce(v_initialized, false),
    'canBootstrap', (not coalesce(v_initialized, false)) and coalesce(v_has_token, false),
    'showBootstrapLink', coalesce(v_show_link, true),
    'branding', coalesce(v_branding, '{}'::jsonb),
    'theme', v_theme,
    'reason', case
      when coalesce(v_initialized, false) then 'تمت تهيئة مالك المنصة مسبقًا'
      when not coalesce(v_has_token, false) then
        'لم يُضبط رمز التهيئة بعد. يضبطه المشغّل عبر bootstrap_set_token ثم يعاد التحميل.'
      else ''
    end
  );
end;
$$;

create or replace function public.set_platform_branding(p_branding jsonb, p_theme jsonb)
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_branding jsonb;
  v_theme jsonb;
begin
  if not app.is_platform_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- تنظيف وتقييد الطول: النصوص تُعرض في صفحة عامة.
  v_branding := jsonb_build_object(
    'productName', left(coalesce(p_branding->>'productName', ''), 80),
    'eyebrow', left(coalesce(p_branding->>'eyebrow', ''), 160),
    'headline', left(coalesce(p_branding->>'headline', ''), 200),
    'body', left(coalesce(p_branding->>'body', ''), 500),
    'footer', left(coalesce(p_branding->>'footer', ''), 240)
  );

  -- السمة: نقبل فقط المفاتيح المعروفة، والقيم النصية المحدودة.
  if p_theme is null then
    v_theme := null;
  else
    v_theme := jsonb_build_object(
      'primary', left(coalesce(p_theme->>'primary', '#1f6f6b'), 9),
      'accent', left(coalesce(p_theme->>'accent', '#c9825a'), 9),
      'radius', case when p_theme->>'radius' in ('sm', 'md', 'lg') then p_theme->>'radius' else 'md' end,
      'mode', case when p_theme->>'mode' in ('light', 'dark', 'system') then p_theme->>'mode' else 'system' end,
      'fontFamily', left(coalesce(p_theme->>'fontFamily', ''), 200),
      'logoAttachmentId', null,
      'logoDataUrl', case
        when left(coalesce(p_theme->>'logoDataUrl', ''), 11) = 'data:image/'
          and length(coalesce(p_theme->>'logoDataUrl', '')) <= 500000
        then p_theme->>'logoDataUrl'
        else null
      end,
      'backgroundLight', left(coalesce(p_theme->>'backgroundLight', ''), 9),
      'backgroundDark', left(coalesce(p_theme->>'backgroundDark', ''), 9),
      'surfaceLight', left(coalesce(p_theme->>'surfaceLight', ''), 9),
      'surfaceDark', left(coalesce(p_theme->>'surfaceDark', ''), 9),
      'textLight', left(coalesce(p_theme->>'textLight', ''), 9),
      'textDark', left(coalesce(p_theme->>'textDark', ''), 9)
    );
  end if;

  insert into public.platform_bootstrap (id, branding, theme)
  values (true, v_branding, v_theme)
  on conflict (id) do update
    set branding = excluded.branding,
        theme = excluded.theme;

  insert into public.audit_logs (
    company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after
  ) values (
    null, auth.uid(), null, 'platform.branding_update', 'platform', 'branding', 'warning',
    jsonb_build_object('branding', v_branding)
  );

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.bootstrap_status() to anon, authenticated;
grant execute on function public.set_platform_branding(jsonb, jsonb) to authenticated;


-- ===== 20260101001300_member_profiles.sql =====
-- =============================================================================
-- Taskflow — 0013: دليل أعضاء الشركة (اسم + صورة شخصية فقط)
--
-- سياسة profiles الحالية تسمح بالقراءة فقط لمن يملك user.view. لكي تظهر
-- الأسماء والصور الشخصية لبقية الأعضاء في المهام والإسناد دون كشف البريد
-- أو بقية الحقول، نوفّر دالة security definer تُرجع حقولًا محدودة، وتتحقق
-- من أن الطالب عضو نشط في نفس الشركة.
-- =============================================================================

create or replace function public.company_member_profiles(p_company_id uuid)
  returns table (user_id uuid, full_name text, avatar_data_url text)
  language sql
  stable
  security definer
  set search_path = public, app, pg_temp
as $$
  select p.id, p.full_name, p.avatar_data_url
  from public.profiles p
  where exists (
    select 1 from public.memberships m
    where m.user_id = p.id
      and m.company_id = p_company_id
      and m.status = 'active'
  )
  and exists (
    select 1 from public.memberships me
    where me.user_id = auth.uid()
      and me.company_id = p_company_id
      and me.status = 'active'
  )
  order by p.full_name;
$$;

grant execute on function public.company_member_profiles(uuid) to authenticated;


-- ===== 20260101001400_platform_theme_styles.sql =====
-- =============================================================================
-- Taskflow — 0014: حفظ نمط الثيم الكامل في هوية المنصة
--
-- * 0012 كان يحفظ الألوان الأساسية فقط ويُسقط sidebarTone / surfaceStyle /
--   bgStyle / ألوان التدرّج. هذا الترحيل يحفظها حتى تعمل الثيمات الجديدة
--   (ومنها التدرّجات) على صفحة الدخول أيضًا.
-- * القيم تُقيَّد بقوائم مسموحة، والمصفوفات تُترك للتحقق في الواجهة
--   (sanitizeThemeTokens يرفض أي لون غير hex).
-- =============================================================================

create or replace function public.set_platform_branding(p_branding jsonb, p_theme jsonb)
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_branding jsonb;
  v_theme jsonb;
begin
  if not app.is_platform_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  v_branding := jsonb_build_object(
    'productName', left(coalesce(p_branding->>'productName', ''), 80),
    'eyebrow', left(coalesce(p_branding->>'eyebrow', ''), 160),
    'headline', left(coalesce(p_branding->>'headline', ''), 200),
    'body', left(coalesce(p_branding->>'body', ''), 500),
    'footer', left(coalesce(p_branding->>'footer', ''), 240)
  );

  if p_theme is null then
    v_theme := null;
  else
    v_theme := jsonb_build_object(
      'primary', left(coalesce(p_theme->>'primary', '#1f6f6b'), 9),
      'accent', left(coalesce(p_theme->>'accent', '#c9825a'), 9),
      'radius', case when p_theme->>'radius' in ('sm', 'md', 'lg') then p_theme->>'radius' else 'md' end,
      'mode', case when p_theme->>'mode' in ('light', 'dark', 'system') then p_theme->>'mode' else 'system' end,
      'fontFamily', left(coalesce(p_theme->>'fontFamily', ''), 200),
      'logoAttachmentId', null,
      'logoDataUrl', case
        when left(coalesce(p_theme->>'logoDataUrl', ''), 11) = 'data:image/'
          and length(coalesce(p_theme->>'logoDataUrl', '')) <= 500000
        then p_theme->>'logoDataUrl'
        else null
      end,
      'backgroundLight', left(coalesce(p_theme->>'backgroundLight', ''), 9),
      'backgroundDark', left(coalesce(p_theme->>'backgroundDark', ''), 9),
      'surfaceLight', left(coalesce(p_theme->>'surfaceLight', ''), 9),
      'surfaceDark', left(coalesce(p_theme->>'surfaceDark', ''), 9),
      'textLight', left(coalesce(p_theme->>'textLight', ''), 9),
      'textDark', left(coalesce(p_theme->>'textDark', ''), 9),
      'sidebarTone', case
        when p_theme->>'sidebarTone' in ('surface', 'tinted', 'primary')
        then p_theme->>'sidebarTone' else null end,
      'surfaceStyle', case
        when p_theme->>'surfaceStyle' in ('soft', 'flat', 'outlined', 'glass')
        then p_theme->>'surfaceStyle' else null end,
      'bgStyle', case
        when p_theme->>'bgStyle' in ('plain', 'gradient', 'mesh', 'spectrum')
        then p_theme->>'bgStyle' else null end,
      'gradientLight', case
        when jsonb_typeof(p_theme->'gradientLight') = 'array'
          and jsonb_array_length(p_theme->'gradientLight') between 2 and 4
        then p_theme->'gradientLight' else null end,
      'gradientDark', case
        when jsonb_typeof(p_theme->'gradientDark') = 'array'
          and jsonb_array_length(p_theme->'gradientDark') between 2 and 4
        then p_theme->'gradientDark' else null end
    );
  end if;

  insert into public.platform_bootstrap (id, branding, theme)
  values (true, v_branding, v_theme)
  on conflict (id) do update
    set branding = excluded.branding,
        theme = excluded.theme;

  insert into public.audit_logs (
    company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after
  ) values (
    null, auth.uid(), null, 'platform.branding_update', 'platform', 'branding', 'warning',
    jsonb_build_object('branding', v_branding)
  );

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.set_platform_branding(jsonb, jsonb) to authenticated;


-- ===== 20260101001500_org_lifecycle.sql =====
-- =============================================================================
-- Taskflow — 0015: دورة حياة التنظيم
--
--  * حذف منطقي واستعادة للشركة (المنشأة) والعلامة والفرع والموظف.
--  * ارتباطات تنظيمية مستقلة للموظف بكل فرع/علامة، تُحذف وتُستعاد وحدها.
--  * حالات صريحة: نشط، موقوف، محذوف، وغير متاح بسبب العنصر الأب.
--  * منع تغيير حالة/حذف أي عنصر عبر تحديث مباشر من العميل؛ كل ذلك عبر
--    manage_org_entity بعد تحقق الصلاحية والنطاق، مع تدقيق كامل.
--  * قائمة محذوفات محدودة النطاق لكل مستوى، ولا تكشف بيانات خارج نطاق المستخدم.
--
-- ملاحظة: الحذف النهائي (purge) لا ينفذ تلقائيًا ولا جماعيًا، ويتطلب تأكيدًا
-- بكتابة اسم العنصر، ويرفض العملية إذا وُجد تاريخ تشغيلي يجب حفظه.
-- =============================================================================

-- ----------------------------- 1) الحقول الجديدة ----------------------------

alter table public.companies
  add column if not exists deleted_by uuid,
  add column if not exists deleted_reason text;

alter table public.brands
  add column if not exists deleted_by uuid,
  add column if not exists deleted_reason text;

alter table public.branches
  add column if not exists deleted_by uuid,
  add column if not exists deleted_reason text;

alter table public.memberships
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid,
  add column if not exists deleted_reason text,
  add column if not exists deleted_scope_type text,
  add column if not exists deleted_scope_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'memberships_deleted_scope_type_check'
      and conrelid = 'public.memberships'::regclass
  ) then
    alter table public.memberships
      add constraint memberships_deleted_scope_type_check
      check (deleted_scope_type is null or deleted_scope_type in ('company', 'brand', 'branch'));
  end if;
end $$;

create index if not exists memberships_deleted_idx
  on public.memberships (company_id, deleted_at)
  where deleted_at is not null;

create table if not exists public.membership_placements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  membership_id uuid not null references public.memberships(id) on delete cascade,
  scope_type text not null check (scope_type in ('branch', 'brand')),
  scope_id uuid not null,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid,
  deleted_reason text,
  unique (membership_id, scope_type, scope_id)
);
create index if not exists membership_placements_company_idx
  on public.membership_placements (company_id);
create index if not exists membership_placements_membership_idx
  on public.membership_placements (membership_id);
create index if not exists membership_placements_scope_idx
  on public.membership_placements (scope_type, scope_id);
create index if not exists membership_placements_deleted_idx
  on public.membership_placements (company_id, deleted_at)
  where deleted_at is not null;

-- ترحيل البيانات الحالية دون تكرار: الفرع الأساسي يصبح ارتباطًا أساسيًا،
-- والعلامة الأساسية للفرع وروابط العلامات بالفروع تصبح ارتباطات علامات للموظف.
insert into public.membership_placements
  (company_id, membership_id, scope_type, scope_id, is_primary, created_at)
select m.company_id, m.id, 'branch', m.primary_branch_id, true,
       coalesce(m.joined_at, m.created_at)
from public.memberships m
where m.primary_branch_id is not null
on conflict (membership_id, scope_type, scope_id) do nothing;

insert into public.membership_placements
  (company_id, membership_id, scope_type, scope_id, is_primary, created_at)
select distinct m.company_id, m.id, 'brand', b.brand_id, false,
       coalesce(m.joined_at, m.created_at)
from public.memberships m
join public.branches b on b.id = m.primary_branch_id
where b.brand_id is not null
on conflict (membership_id, scope_type, scope_id) do nothing;

insert into public.membership_placements
  (company_id, membership_id, scope_type, scope_id, is_primary, created_at)
select distinct m.company_id, m.id, 'brand', l.brand_id, false,
       coalesce(m.joined_at, m.created_at)
from public.memberships m
join public.brand_branch_links l on l.branch_id = m.primary_branch_id
on conflict (membership_id, scope_type, scope_id) do nothing;

-- مزامنة ارتباط الفرع الأساسي عند إنشاء العضوية أو تغيير فرعها الأساسي.
create or replace function app.sync_primary_branch_placement() returns trigger
  language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_op = 'UPDATE'
     and old.primary_branch_id is not distinct from new.primary_branch_id then
    return new;
  end if;

  update public.membership_placements
  set is_primary = false
  where membership_id = new.id and scope_type = 'branch' and is_primary;

  if new.primary_branch_id is not null then
    insert into public.membership_placements
      (company_id, membership_id, scope_type, scope_id, is_primary, created_at)
    values
      (new.company_id, new.id, 'branch', new.primary_branch_id, true, now())
    on conflict (membership_id, scope_type, scope_id) do update
      set is_primary = true,
          deleted_at = null,
          deleted_by = null,
          deleted_reason = null;
  end if;
  return new;
end $$;

drop trigger if exists memberships_sync_primary_placement on public.memberships;
create trigger memberships_sync_primary_placement
  after insert or update of primary_branch_id on public.memberships
  for each row execute function app.sync_primary_branch_placement();

-- حارس ضد تجاوز دورة الحياة عبر تحديث مباشر: الحالة والحذف واستعادته
-- لا تُكتب إلا داخل manage_org_entity (أو دوال الخادم الموثوقة).
create or replace function app.guard_org_lifecycle_fields() returns trigger
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
begin
  if coalesce(current_setting('app.org_lifecycle_write', true), '') = 'on' then
    return new;
  end if;

  -- استخدام jsonb يتجنب الوصول إلى عمود غير موجود في جدول الارتباطات.
  if (v_new ->> 'status') is distinct from (v_old ->> 'status') then
    raise exception 'تغيير الحالة يتم عبر إجراءات التنظيم المعتمدة فقط'
      using errcode = '42501';
  end if;

  if (v_new ->> 'deleted_at') is distinct from (v_old ->> 'deleted_at')
     or (v_new ->> 'deleted_by') is distinct from (v_old ->> 'deleted_by')
     or (v_new ->> 'deleted_reason') is distinct from (v_old ->> 'deleted_reason') then
    raise exception 'الحذف والاستعادة يتمان عبر إجراءات التنظيم المعتمدة فقط'
      using errcode = '42501';
  end if;

  if tg_table_name = 'memberships'
     and ((v_new ->> 'deleted_scope_type') is distinct from (v_old ->> 'deleted_scope_type')
          or (v_new ->> 'deleted_scope_id') is distinct from (v_old ->> 'deleted_scope_id')) then
    raise exception 'نطاق حذف العضوية يُدار على الخادم فقط'
      using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists companies_lifecycle_guard on public.companies;
create trigger companies_lifecycle_guard
  before update on public.companies
  for each row execute function app.guard_org_lifecycle_fields();

drop trigger if exists brands_lifecycle_guard on public.brands;
create trigger brands_lifecycle_guard
  before update on public.brands
  for each row execute function app.guard_org_lifecycle_fields();

drop trigger if exists branches_lifecycle_guard on public.branches;
create trigger branches_lifecycle_guard
  before update on public.branches
  for each row execute function app.guard_org_lifecycle_fields();

drop trigger if exists memberships_lifecycle_guard on public.memberships;
create trigger memberships_lifecycle_guard
  before update on public.memberships
  for each row execute function app.guard_org_lifecycle_fields();

drop trigger if exists placements_lifecycle_guard on public.membership_placements;
create trigger placements_lifecycle_guard
  before update on public.membership_placements
  for each row execute function app.guard_org_lifecycle_fields();

-- ------------------------- 2) دوال توفر العناصر -----------------------------

create or replace function app.company_available(p_company uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1 from public.companies c
    where c.id = p_company
      and c.deleted_at is null
      and c.status = 'active'
  );
$$;

create or replace function app.brand_available(p_brand uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1
    from public.brands b
    join public.companies c on c.id = b.company_id
    where b.id = p_brand
      and b.deleted_at is null
      and b.status = 'active'
      and c.deleted_at is null
      and c.status = 'active'
  );
$$;

create or replace function app.branch_available(p_branch uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1
    from public.branches b
    join public.companies c on c.id = b.company_id
    left join public.brands br on br.id = b.brand_id
    where b.id = p_branch
      and b.deleted_at is null
      and b.status = 'active'
      and c.deleted_at is null
      and c.status = 'active'
      and (
        b.brand_id is null
        or (br.deleted_at is null and br.status = 'active')
      )
  );
$$;

-- عضوية نشطة تشغيليًا (تسمح بالدخول والصلاحيات).
create or replace function app.membership_active(p_membership uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1
    from public.memberships m
    join public.companies c on c.id = m.company_id
    where m.id = p_membership
      and m.deleted_at is null
      and m.status = 'active'
      and c.deleted_at is null
      and c.status = 'active'
  );
$$;

-- عضوية ظاهرة في الإدارة (تشمل الموقوفة والمدعوة، ولا تشمل المحذوفة).
create or replace function app.membership_visible(p_membership uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1
    from public.memberships m
    join public.companies c on c.id = m.company_id
    where m.id = p_membership
      and m.deleted_at is null
      and m.status in ('active', 'invited', 'suspended', 'ended')
      and c.deleted_at is null
      and c.status = 'active'
  );
$$;

create or replace function app.membership_id(p_company uuid) returns uuid
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select m.id
  from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.user_id = auth.uid()
    and m.company_id = p_company
    and m.status = 'active'
    and m.deleted_at is null
    and c.deleted_at is null
    and c.status = 'active'
  limit 1;
$$;

create or replace function app.has_permission(p_company uuid, p_permission text) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select
    (p_permission like 'platform.%' and app.is_platform_owner())
    or exists (
      select 1
      from public.memberships m
      join public.companies c on c.id = m.company_id
      join public.membership_roles mr
        on mr.membership_id = m.id
       and (mr.expires_at is null or mr.expires_at > now())
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id = r.id
      where m.user_id = auth.uid()
        and m.company_id = p_company
        and m.status = 'active'
        and m.deleted_at is null
        and c.deleted_at is null
        and c.status = 'active'
        and rp.permission_key = p_permission
    );
$$;

create or replace function app.supervises(p_subordinate uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1
    from public.supervision_relations sr
    join public.memberships sup on sup.id = sr.supervisor_membership_id
    where sup.user_id = auth.uid()
      and sr.subordinate_membership_id = p_subordinate
      and sr.ends_at is null
      and app.membership_active(sr.subordinate_membership_id)
      and app.membership_active(sr.supervisor_membership_id)
  );
$$;

-- هل العضوية المحددة تملك نطاقًا شاملًا للمنشأة؟
create or replace function app.actor_company_wide(p_actor uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1
    from public.membership_roles mr
    join public.roles r on r.id = mr.role_id and r.deleted_at is null
    join public.role_scopes rs on rs.role_id = r.id
    where mr.membership_id = p_actor
      and (mr.expires_at is null or mr.expires_at > now())
      and rs.scope_type = 'company'
  )
  or exists (
    select 1 from public.membership_access_grants g
    where g.membership_id = p_actor
      and g.scope_type = 'company'
      and g.revoked_at is null
  );
$$;

-- هل يغطي نطاق العضو فرعًا معينًا؟ (لإدارة الفروع والموظفين)
create or replace function app.actor_covers_branch(p_actor uuid, p_branch uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select
    app.actor_company_wide(p_actor)
    or exists (
      select 1
      from public.membership_roles mr
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_scopes rs on rs.role_id = r.id
      join public.memberships actor on actor.id = mr.membership_id
      join public.branches b on b.id = p_branch
      where mr.membership_id = p_actor
        and (mr.expires_at is null or mr.expires_at > now())
        and (
          (rs.scope_type = 'branch' and rs.target_id = p_branch)
          or (rs.scope_type = 'branch' and rs.target_id is null
              and actor.primary_branch_id = p_branch)
          or (rs.scope_type = 'brand' and (
                rs.target_id = b.brand_id
                or exists (
                  select 1 from public.brand_branch_links l
                  where l.branch_id = p_branch and l.brand_id = rs.target_id
                )
              ))
        )
    );
$$;

-- هل يغطي نطاق العضو علامة معينة؟ لا نستنتج نطاق علامة من مجرد فرع،
-- حتى لا يرى مدير الفرع محذوفات بقية فروع العلامة.
create or replace function app.actor_covers_brand(p_actor uuid, p_brand uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select
    app.actor_company_wide(p_actor)
    or exists (
      select 1
      from public.membership_roles mr
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_scopes rs on rs.role_id = r.id
      join public.memberships actor on actor.id = mr.membership_id
      join public.branches ab on ab.id = actor.primary_branch_id
      where mr.membership_id = p_actor
        and (mr.expires_at is null or mr.expires_at > now())
        and rs.scope_type = 'brand'
        and (
          rs.target_id = p_brand
          or (rs.target_id is null and ab.brand_id = p_brand)
        )
    );
$$;

-- تغطية عضوية موجودة (نشطة أو موقوفة) لأغراض الإدارة، مع احترام النطاق.
create or replace function app.scope_covers_membership(p_actor uuid, p_target uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  with actor as (
    select m.id, m.company_id, m.primary_branch_id
    from public.memberships m
    where m.id = p_actor and m.deleted_at is null
  ),
  target as (
    select m.id, m.company_id, m.primary_branch_id
    from public.memberships m
    where m.id = p_target and m.deleted_at is null
  ),
  target_branches as (
    select primary_branch_id as branch_id from target where primary_branch_id is not null
    union
    select p.scope_id from public.membership_placements p
    where p.membership_id = p_target and p.scope_type = 'branch' and p.deleted_at is null
  ),
  target_brands as (
    select p.scope_id as brand_id from public.membership_placements p
    where p.membership_id = p_target and p.scope_type = 'brand' and p.deleted_at is null
    union
    select b.brand_id from public.branches b
    where b.id in (select branch_id from target_branches) and b.brand_id is not null
  )
  select exists (
    select 1 from actor, target
    where actor.company_id = target.company_id
      and (
        actor.id = target.id
        or app.actor_company_wide(actor.id)
        or exists (
          select 1
          from public.membership_roles mr
          join public.roles r on r.id = mr.role_id and r.deleted_at is null
          join public.role_scopes rs on rs.role_id = r.id
          where mr.membership_id = actor.id
            and (mr.expires_at is null or mr.expires_at > now())
            and (
              (rs.scope_type = 'branch' and (
                 rs.target_id in (select branch_id from target_branches)
                 or (rs.target_id is null and actor.primary_branch_id in (select branch_id from target_branches))
              ))
              or (rs.scope_type = 'brand' and (
                 rs.target_id in (select brand_id from target_brands)
                 or (rs.target_id is null
                     and actor.primary_branch_id in (
                       select b.id from public.branches b
                       where b.brand_id in (select brand_id from target_brands)
                     ))
              ))
              or (rs.scope_type = 'supervised' and app.supervises(target.id))
            )
        )
      )
  );
$$;

-- --------------------------- 3) تحديث سياسات RLS ----------------------------

-- المنشآت: الأعضاء لا يرون المنشأة الموقوفة أو المحذوفة، ومالك المنصة يرى
-- غير المحذوفة فقط (بما فيها الموقوفة) لأغراض الإدارة.
drop policy if exists companies_select on public.companies;
create policy companies_select on public.companies for select to authenticated using (
  deleted_at is null
  and (app.is_platform_owner() or app.company_available(id))
);

drop policy if exists companies_update on public.companies;
create policy companies_update on public.companies for update to authenticated using (
  app.is_platform_owner()
  or (app.company_available(id) and app.has_permission(id, 'company.manage'))
) with check (
  app.is_platform_owner()
  or (app.company_available(id) and app.has_permission(id, 'company.manage'))
);

-- العلامات: لا حذف مباشر، والقراءة لا تُظهر ما هو غير متاح بسبب الأب.
drop policy if exists brands_write on public.brands;
drop policy if exists brands_insert on public.brands;
create policy brands_insert on public.brands for insert to authenticated with check (
  app.company_available(company_id) and app.has_permission(company_id, 'brand.manage')
);
drop policy if exists brands_update on public.brands;
create policy brands_update on public.brands for update to authenticated using (
  app.company_available(company_id) and app.has_permission(company_id, 'brand.manage')
) with check (
  app.company_available(company_id) and app.has_permission(company_id, 'brand.manage')
);
drop policy if exists brands_delete on public.brands;
create policy brands_delete on public.brands for delete to authenticated using (false);

drop policy if exists brands_select on public.brands;
create policy brands_select on public.brands for select to authenticated using (
  deleted_at is null
  and app.company_available(company_id)
  and (app.is_member(company_id) or app.is_platform_owner())
);

-- الفروع
drop policy if exists branches_write on public.branches;
drop policy if exists branches_insert on public.branches;
create policy branches_insert on public.branches for insert to authenticated with check (
  app.company_available(company_id)
  and app.has_permission(company_id, 'branch.manage')
  and (brand_id is null or app.brand_available(brand_id))
);
drop policy if exists branches_update on public.branches;
create policy branches_update on public.branches for update to authenticated using (
  app.company_available(company_id) and app.has_permission(company_id, 'branch.manage')
) with check (
  app.company_available(company_id)
  and app.has_permission(company_id, 'branch.manage')
  and (brand_id is null or app.brand_available(brand_id))
);
drop policy if exists branches_delete on public.branches;
create policy branches_delete on public.branches for delete to authenticated using (false);

drop policy if exists branches_select on public.branches;
create policy branches_select on public.branches for select to authenticated using (
  deleted_at is null
  and app.company_available(company_id)
  and (brand_id is null or app.brand_available(brand_id))
  and (app.is_member(company_id) or app.is_platform_owner())
);

drop policy if exists bbl_select on public.brand_branch_links;
create policy bbl_select on public.brand_branch_links for select to authenticated using (
  app.company_available(company_id)
  and app.brand_available(brand_id)
  and app.branch_available(branch_id)
  and (app.is_member(company_id) or app.is_platform_owner())
);

-- الفئات والقوالب والوحدات لا تظهر إذا كان الأب موقوفًا/محذوفًا.
drop policy if exists categories_select on public.task_categories;
create policy categories_select on public.task_categories for select to authenticated using (
  app.company_available(company_id) and app.is_member(company_id)
);

drop policy if exists templates_select on public.task_templates;
create policy templates_select on public.task_templates for select to authenticated using (
  deleted_at is null
  and app.company_available(company_id)
  and (brand_id is null or app.brand_available(brand_id))
  and (branch_id is null or app.branch_available(branch_id))
  and app.is_member(company_id)
);

-- العضويات: يرى العضو نفسه، ويرى المدير ذو الصلاحية ضمن نطاقه فقط.
drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships for select to authenticated using (
  deleted_at is null
  and app.company_available(company_id)
  and (
    user_id = auth.uid()
    or app.is_platform_owner()
    or (
      app.has_permission(company_id, 'user.view')
      and app.scope_covers_membership(app.membership_id(company_id), id)
    )
  )
);

drop policy if exists memberships_write on public.memberships;
drop policy if exists memberships_insert on public.memberships;
create policy memberships_insert on public.memberships for insert to authenticated with check (
  app.company_available(company_id) and app.has_permission(company_id, 'membership.manage')
);
drop policy if exists memberships_update on public.memberships;
create policy memberships_update on public.memberships for update to authenticated using (
  app.company_available(company_id) and app.has_permission(company_id, 'membership.manage')
) with check (
  app.company_available(company_id) and app.has_permission(company_id, 'membership.manage')
);
drop policy if exists memberships_delete on public.memberships;
create policy memberships_delete on public.memberships for delete to authenticated using (false);

-- ارتباطات الموظف التنظيمية
alter table public.membership_placements enable row level security;
drop policy if exists placements_select on public.membership_placements;
create policy placements_select on public.membership_placements for select to authenticated using (
  deleted_at is null
  and app.company_available(company_id)
  and (
    app.is_platform_owner()
    or exists (
      select 1 from public.memberships self
      where self.id = membership_id and self.user_id = auth.uid()
    )
    or (
      app.has_permission(company_id, 'user.view')
      and app.scope_covers_membership(app.membership_id(company_id), membership_id)
    )
  )
);
drop policy if exists placements_insert on public.membership_placements;
create policy placements_insert on public.membership_placements for insert to authenticated with check (
  app.company_available(company_id)
  and app.has_permission(company_id, 'membership.manage')
  and app.scope_covers_membership(app.membership_id(company_id), membership_id)
  and (
    (scope_type = 'branch' and app.branch_available(scope_id))
    or (scope_type = 'brand' and app.brand_available(scope_id))
  )
);
drop policy if exists placements_update on public.membership_placements;
create policy placements_update on public.membership_placements for update to authenticated using (
  app.company_available(company_id)
  and app.has_permission(company_id, 'membership.manage')
  and app.scope_covers_membership(app.membership_id(company_id), membership_id)
) with check (
  app.company_available(company_id)
  and app.has_permission(company_id, 'membership.manage')
  and app.scope_covers_membership(app.membership_id(company_id), membership_id)
);
drop policy if exists placements_delete on public.membership_placements;
create policy placements_delete on public.membership_placements for delete to authenticated using (false);

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or app.is_platform_owner()
  or exists (
    select 1
    from public.memberships target
    where target.user_id = profiles.id
      and app.membership_visible(target.id)
      and app.has_permission(target.company_id, 'user.view')
      and app.scope_covers_membership(app.membership_id(target.company_id), target.id)
  )
);

drop policy if exists membership_roles_select on public.membership_roles;
create policy membership_roles_select on public.membership_roles for select to authenticated using (
  exists (
    select 1 from public.memberships self
    where self.id = membership_id and self.user_id = auth.uid()
  )
  or exists (
    select 1 from public.memberships target
    where target.id = membership_id
      and app.membership_visible(target.id)
      and app.has_permission(target.company_id, 'user.view')
      and app.scope_covers_membership(app.membership_id(target.company_id), target.id)
  )
);

drop policy if exists settings_select on public.settings;
create policy settings_select on public.settings for select to authenticated using (
  scope_type = 'platform' and app.is_platform_owner()
  or scope_type = 'company' and app.company_available(scope_id::uuid) and app.is_member(scope_id::uuid)
  or scope_type = 'brand' and app.brand_available(scope_id::uuid)
     and app.is_member((select b.company_id from public.brands b where b.id = scope_id::uuid))
  or scope_type = 'branch' and app.branch_available(scope_id::uuid)
     and app.is_member((select b.company_id from public.branches b where b.id = scope_id::uuid))
  or scope_type = 'user' and scope_id = auth.uid()::text
);

drop policy if exists modules_select on public.company_modules;
create policy modules_select on public.company_modules for select to authenticated using (
  app.company_available(company_id) and app.is_member(company_id)
);

drop policy if exists attachments_select on public.attachments;
create policy attachments_select on public.attachments for select to authenticated using (
  deleted_at is null
  and app.company_available(company_id)
  and (
    app.is_member(company_id)
    and (task_id is null or app.can_view_task(task_id))
  )
);

-- المهام: لا تُقرأ إذا كانت المنشأة أو العلامة أو الفرع غير متاح تشغيليًا.
create or replace function app.can_view_task(p_task uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  with t as (
    select * from public.tasks
    where id = p_task
      and deleted_at is null
      and app.company_available(company_id)
      and (brand_id is null or app.brand_available(brand_id))
      and (branch_id is null or app.branch_available(branch_id))
  ),
  me as (
    select app.membership_id((select company_id from t)) as mid
  )
  select exists (
    select 1 from t, me
    where
      me.mid is not null
      and (
        t.created_by_membership_id = me.mid
        or t.approver_membership_id = me.mid
        or app.is_task_assignee(t.id, me.mid)
        or (
          not t.is_personal
          and app.has_permission(t.company_id, 'task.view')
          and (
            app.has_permission(t.company_id, 'task.review')
            or exists (
              select 1 from public.task_assignees ta
              where ta.task_id = t.id and ta.unassigned_at is null
                and app.scope_covers_membership(me.mid, ta.membership_id)
            )
          )
        )
        or (
          t.is_personal
          and app.has_permission(t.company_id, 'personal_task.view_others')
        )
        or (app.is_platform_owner() and app.has_permission(t.company_id, 'platform.audit.view'))
      )
  );
$$;

-- -------------------------- 4) دوال دورة الحياة -----------------------------

create or replace function app.assert_org_reason(p_reason text) returns void
  language plpgsql immutable as $$
begin
  if p_reason is not null and length(trim(p_reason)) > 500 then
    raise exception 'سبب الحذف أطول من الحد المسموح' using errcode = '22001';
  end if;
end $$;

create or replace function app.org_audit(
  p_company uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb
) returns void
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_membership uuid;
begin
  v_membership := case when p_company is null then null else app.membership_id(p_company) end;
  insert into public.audit_logs
    (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id,
     before, after, severity, created_at)
  values
    (p_company, auth.uid(), v_membership, p_action, p_entity_type, p_entity_id,
     p_before, p_after, 'critical', now());
end $$;

-- فحص مراجع الحذف النهائي. كل عنصر له تاريخ تشغيلي يُرفض حذفه نهائيًا.
create or replace function app.org_purge_blockers(p_entity_type text, p_entity_id uuid)
  returns text[]
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_blockers text[] := '{}';
  v_count bigint;
  v_company uuid;
begin
  if p_entity_type = 'company' then
    select count(*) into v_count from public.tasks where company_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'مهام'); end if;
    select count(*) into v_count from public.task_templates where company_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'قوالب مهام'); end if;
    select count(*) into v_count from public.attachments where company_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'مرفقات'); end if;
    select count(*) into v_count from public.attachment_deletions where company_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'سجلات احتفاظ'); end if;
  elsif p_entity_type = 'brand' then
    select company_id into v_company from public.brands where id = p_entity_id;
    select count(*) into v_count from public.tasks where brand_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'مهام مرتبطة بالعلامة'); end if;
    select count(*) into v_count from public.task_templates where brand_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'قوالب مرتبطة بالعلامة'); end if;
  elsif p_entity_type = 'branch' then
    select company_id into v_company from public.branches where id = p_entity_id;
    select count(*) into v_count from public.tasks where branch_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'مهام مرتبطة بالفرع'); end if;
    select count(*) into v_count from public.task_templates where branch_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'قوالب مرتبطة بالفرع'); end if;
    select count(*) into v_count from public.memberships where primary_branch_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'موظفون مرتبطون بالفرع'); end if;
  elsif p_entity_type = 'membership' then
    select company_id into v_company from public.memberships where id = p_entity_id;
    select count(*) into v_count from public.tasks
      where created_by_membership_id = p_entity_id
         or approver_membership_id = p_entity_id
         or closed_by_membership_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'مهام منشأة أو معتمدة بواسطة الموظف'); end if;
    select count(*) into v_count from public.task_assignees where membership_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'إسنادات مهام'); end if;
    select count(*) into v_count from public.task_status_history where actor_membership_id = p_entity_id;
    if v_count > 0 then v_blockers := array_append(v_blockers, 'سجل حالات المهام'); end if;
  end if;
  return v_blockers;
end $$;

create or replace function public.manage_org_entity(
  p_entity_type text,
  p_entity_id uuid,
  p_action text,
  p_scope_type text default null,
  p_scope_id uuid default null,
  p_reason text default null,
  p_confirmation text default null
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_company uuid;
  v_company_name text;
  v_status text;
  v_deleted timestamptz;
  v_name text;
  v_primary_branch uuid;
  v_membership uuid;
  v_target_membership uuid;
  v_placements record;
  v_blockers text[];
  v_before jsonb;
  v_scope_type text := coalesce(p_scope_type, 'company');
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_permission boolean := false;
  v_owner boolean := app.is_platform_owner();
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if p_action not in ('suspend', 'activate', 'delete', 'restore', 'purge') then
    raise exception 'إجراء غير معروف' using errcode = '22023';
  end if;
  perform app.assert_org_reason(v_reason);
  perform set_config('app.org_lifecycle_write', 'on', true);

  -- ------------------------------------------------------------------ company
  if p_entity_type = 'company' then
    if not v_owner then
      raise exception 'إدارة المنشآت متاحة لمالك المنصة فقط' using errcode = '42501';
    end if;
    select name, status, deleted_at into v_company_name, v_status, v_deleted
    from public.companies where id = p_entity_id for update;
    if not found then raise exception 'المنشأة غير موجودة' using errcode = 'P0002'; end if;

    if p_action = 'suspend' then
      if v_deleted is not null then raise exception 'لا يمكن إيقاف منشأة محذوفة. استعدها أولًا.' using errcode = '22023'; end if;
      update public.companies set status = 'disabled', updated_at = now() where id = p_entity_id;
      perform app.org_audit(p_entity_id, 'company.suspended', 'company', p_entity_id,
        jsonb_build_object('status', v_status), jsonb_build_object('status', 'disabled', 'reason', v_reason));
    elsif p_action = 'activate' then
      if v_deleted is not null then raise exception 'لا يمكن تفعيل منشأة محذوفة. استعدها أولًا.' using errcode = '22023'; end if;
      update public.companies set status = 'active', updated_at = now() where id = p_entity_id;
      perform app.org_audit(p_entity_id, 'company.activated', 'company', p_entity_id,
        jsonb_build_object('status', v_status), jsonb_build_object('status', 'active', 'reason', v_reason));
    elsif p_action = 'delete' then
      if v_deleted is not null then raise exception 'المنشأة محذوفة مسبقًا' using errcode = '22023'; end if;
      update public.companies set deleted_at = now(), deleted_by = auth.uid(),
        deleted_reason = v_reason, updated_at = now() where id = p_entity_id;
      perform app.org_audit(p_entity_id, 'company.deleted', 'company', p_entity_id,
        jsonb_build_object('status', v_status, 'deletedAt', v_deleted),
        jsonb_build_object('deletedAt', now(), 'reason', v_reason));
    elsif p_action = 'restore' then
      if v_deleted is null then raise exception 'المنشأة غير محذوفة' using errcode = '22023'; end if;
      update public.companies set deleted_at = null, deleted_by = null,
        deleted_reason = null, updated_at = now() where id = p_entity_id;
      perform app.org_audit(p_entity_id, 'company.restored', 'company', p_entity_id,
        jsonb_build_object('deletedAt', v_deleted, 'reason', p_reason),
        jsonb_build_object('deletedAt', null, 'status', v_status));
    elsif p_action = 'purge' then
      if v_deleted is null then raise exception 'لا يمكن الحذف النهائي قبل الحذف المنطقي' using errcode = '22023'; end if;
      if coalesce(p_confirmation, '') <> v_company_name then
        raise exception 'اكتب اسم المنشأة حرفيًا لتأكيد الحذف النهائي' using errcode = '22023';
      end if;
      if not app.company_available(p_entity_id) and v_status = 'active' then
        -- المحذوفة أصلًا لا تعد متاحة؛ لا شيء.
        null;
      end if;
      v_blockers := app.org_purge_blockers('company', p_entity_id);
      if cardinality(v_blockers) > 0 then
        raise exception 'لا يمكن الحذف النهائي لوجود تاريخ تشغيلي: %', array_to_string(v_blockers, '، ')
          using errcode = '23503';
      end if;
      perform app.org_audit(p_entity_id, 'company.purged', 'company', p_entity_id,
        jsonb_build_object('name', v_company_name, 'deletedAt', v_deleted), null);
      -- لا توجد مهام/قوالب/مرفقات. احذف البنية فقط، وأبقِ سجل التدقيق.
      -- الإعدادات أولًا لأنها بلا مفتاح أجنبي، ويجب جمع معرفات العلامات
      -- والفروع قبل حذفها.
      delete from public.settings where scope_type in ('company', 'brand', 'branch')
        and (scope_id = p_entity_id::text
             or scope_id in (select id::text from public.brands where company_id = p_entity_id)
             or scope_id in (select id::text from public.branches where company_id = p_entity_id));
      delete from public.memberships where company_id = p_entity_id;
      delete from public.roles where company_id = p_entity_id;
      delete from public.task_categories where company_id = p_entity_id;
      delete from public.brand_branch_links where company_id = p_entity_id;
      delete from public.brands where company_id = p_entity_id;
      delete from public.branches where company_id = p_entity_id;
      delete from public.company_modules where company_id = p_entity_id;
      delete from public.notifications where company_id = p_entity_id;
      delete from public.companies where id = p_entity_id;
    end if;

  -- ------------------------------------------------------------------- brand
  elsif p_entity_type = 'brand' then
    select company_id, name, status, deleted_at into v_company, v_name, v_status, v_deleted
    from public.brands where id = p_entity_id for update;
    if not found then raise exception 'العلامة غير موجودة' using errcode = 'P0002'; end if;
    v_permission := app.has_permission(v_company, 'brand.manage') or app.has_permission(v_company, 'company.manage');
    if not v_permission then raise exception 'لا تملك صلاحية إدارة العلامات' using errcode = '42501'; end if;
    if not app.company_available(v_company) then
      raise exception 'المنشأة غير متاحة. استعد المنشأة أولًا.' using errcode = '42501';
    end if;
    if p_action in ('purge') and not (v_owner or app.has_permission(v_company, 'company.manage')) then
      raise exception 'الحذف النهائي يتطلب صلاحية إدارة المنشأة' using errcode = '42501';
    end if;

    if p_action = 'suspend' then
      if v_deleted is not null then raise exception 'لا يمكن إيقاف علامة محذوفة' using errcode = '22023'; end if;
      update public.brands set status = 'disabled', updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'brand.suspended', 'brand', p_entity_id,
        jsonb_build_object('status', v_status), jsonb_build_object('status', 'disabled', 'reason', v_reason));
    elsif p_action = 'activate' then
      if v_deleted is not null then raise exception 'لا يمكن تفعيل علامة محذوفة' using errcode = '22023'; end if;
      update public.brands set status = 'active', updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'brand.activated', 'brand', p_entity_id,
        jsonb_build_object('status', v_status), jsonb_build_object('status', 'active', 'reason', v_reason));
    elsif p_action = 'delete' then
      if v_deleted is not null then raise exception 'العلامة محذوفة مسبقًا' using errcode = '22023'; end if;
      update public.brands set deleted_at = now(), deleted_by = auth.uid(),
        deleted_reason = v_reason, updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'brand.deleted', 'brand', p_entity_id,
        jsonb_build_object('status', v_status, 'deletedAt', v_deleted),
        jsonb_build_object('deletedAt', now(), 'reason', v_reason));
    elsif p_action = 'restore' then
      if v_deleted is null then raise exception 'العلامة غير محذوفة' using errcode = '22023'; end if;
      if not app.company_available(v_company) then
        raise exception 'لا يمكن استعادة العلامة قبل استعادة المنشأة وتفعيلها' using errcode = '42501';
      end if;
      update public.brands set deleted_at = null, deleted_by = null,
        deleted_reason = null, updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'brand.restored', 'brand', p_entity_id,
        jsonb_build_object('deletedAt', v_deleted, 'reason', p_reason),
        jsonb_build_object('deletedAt', null, 'status', v_status));
    elsif p_action = 'purge' then
      if v_deleted is null then raise exception 'لا يمكن الحذف النهائي قبل الحذف المنطقي' using errcode = '22023'; end if;
      if coalesce(p_confirmation, '') <> v_name then
        raise exception 'اكتب اسم العلامة حرفيًا لتأكيد الحذف النهائي' using errcode = '22023';
      end if;
      v_blockers := app.org_purge_blockers('brand', p_entity_id);
      if cardinality(v_blockers) > 0 then
        raise exception 'لا يمكن الحذف النهائي لوجود تاريخ تشغيلي: %', array_to_string(v_blockers, '، ')
          using errcode = '23503';
      end if;
      perform app.org_audit(v_company, 'brand.purged', 'brand', p_entity_id,
        jsonb_build_object('name', v_name, 'deletedAt', v_deleted), null);
      delete from public.membership_placements where scope_type = 'brand' and scope_id = p_entity_id;
      delete from public.settings where scope_type = 'brand' and scope_id = p_entity_id::text;
      update public.branches set brand_id = null where brand_id = p_entity_id;
      delete from public.brand_branch_links where brand_id = p_entity_id;
      delete from public.brands where id = p_entity_id;
    end if;

  -- ------------------------------------------------------------------ branch
  elsif p_entity_type = 'branch' then
    select company_id, name, status, deleted_at into v_company, v_name, v_status, v_deleted
    from public.branches where id = p_entity_id for update;
    if not found then raise exception 'الفرع غير موجود' using errcode = 'P0002'; end if;
    v_membership := app.membership_id(v_company);
    v_permission := v_owner
      or app.has_permission(v_company, 'branch.manage')
      or app.has_permission(v_company, 'company.manage');
    if not v_permission then raise exception 'لا تملك صلاحية إدارة الفروع' using errcode = '42501'; end if;
    if not v_owner and not app.actor_covers_branch(v_membership, p_entity_id) then
      raise exception 'الفرع خارج نطاقك' using errcode = '42501';
    end if;
    if not app.company_available(v_company) then
      raise exception 'المنشأة غير متاحة. استعد المنشأة أولًا.' using errcode = '42501';
    end if;
    if p_action in ('purge') and not (v_owner or app.has_permission(v_company, 'company.manage')) then
      raise exception 'الحذف النهائي يتطلب صلاحية إدارة المنشأة' using errcode = '42501';
    end if;

    if p_action = 'suspend' then
      if v_deleted is not null then raise exception 'لا يمكن إيقاف فرع محذوف' using errcode = '22023'; end if;
      update public.branches set status = 'disabled', updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'branch.suspended', 'branch', p_entity_id,
        jsonb_build_object('status', v_status), jsonb_build_object('status', 'disabled', 'reason', v_reason));
    elsif p_action = 'activate' then
      if v_deleted is not null then raise exception 'لا يمكن تفعيل فرع محذوف' using errcode = '22023'; end if;
      if exists (
        select 1 from public.branches b
        join public.brands br on br.id = b.brand_id
        where b.id = p_entity_id and (br.deleted_at is not null or br.status <> 'active')
      ) then
        raise exception 'لا يمكن تفعيل الفرع قبل تفعيل علامته' using errcode = '42501';
      end if;
      update public.branches set status = 'active', updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'branch.activated', 'branch', p_entity_id,
        jsonb_build_object('status', v_status), jsonb_build_object('status', 'active', 'reason', v_reason));
    elsif p_action = 'delete' then
      if v_deleted is not null then raise exception 'الفرع محذوف مسبقًا' using errcode = '22023'; end if;
      update public.branches set deleted_at = now(), deleted_by = auth.uid(),
        deleted_reason = v_reason, updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'branch.deleted', 'branch', p_entity_id,
        jsonb_build_object('status', v_status, 'deletedAt', v_deleted),
        jsonb_build_object('deletedAt', now(), 'reason', v_reason));
    elsif p_action = 'restore' then
      if v_deleted is null then raise exception 'الفرع غير محذوف' using errcode = '22023'; end if;
      if not app.company_available(v_company) then
        raise exception 'لا يمكن استعادة الفرع قبل استعادة المنشأة وتفعيلها' using errcode = '42501';
      end if;
      if exists (
        select 1 from public.branches b
        join public.brands br on br.id = b.brand_id
        where b.id = p_entity_id and (br.deleted_at is not null or br.status <> 'active')
      ) then
        raise exception 'لا يمكن استعادة الفرع قبل استعادة علامته وتفعيلها' using errcode = '42501';
      end if;
      update public.branches set deleted_at = null, deleted_by = null,
        deleted_reason = null, updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'branch.restored', 'branch', p_entity_id,
        jsonb_build_object('deletedAt', v_deleted, 'reason', p_reason),
        jsonb_build_object('deletedAt', null, 'status', v_status));
    elsif p_action = 'purge' then
      if v_deleted is null then raise exception 'لا يمكن الحذف النهائي قبل الحذف المنطقي' using errcode = '22023'; end if;
      if coalesce(p_confirmation, '') <> v_name then
        raise exception 'اكتب اسم الفرع حرفيًا لتأكيد الحذف النهائي' using errcode = '22023';
      end if;
      v_blockers := app.org_purge_blockers('branch', p_entity_id);
      if cardinality(v_blockers) > 0 then
        raise exception 'لا يمكن الحذف النهائي لوجود تاريخ تشغيلي: %', array_to_string(v_blockers, '، ')
          using errcode = '23503';
      end if;
      perform app.org_audit(v_company, 'branch.purged', 'branch', p_entity_id,
        jsonb_build_object('name', v_name, 'deletedAt', v_deleted), null);
      delete from public.membership_placements where scope_type = 'branch' and scope_id = p_entity_id;
      delete from public.settings where scope_type = 'branch' and scope_id = p_entity_id::text;
      update public.memberships set primary_branch_id = null where primary_branch_id = p_entity_id;
      delete from public.brand_branch_links where branch_id = p_entity_id;
      delete from public.branches where id = p_entity_id;
    end if;

  -- -------------------------------------------------------------- membership
  elsif p_entity_type = 'membership' then
    select m.company_id, m.status, m.deleted_at, m.primary_branch_id,
           p.full_name
      into v_company, v_status, v_deleted, v_primary_branch, v_name
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    where m.id = p_entity_id
    for update of m;
    if not found then raise exception 'العضوية غير موجودة' using errcode = 'P0002'; end if;
    v_membership := app.membership_id(v_company);
    v_permission := v_owner
      or app.has_permission(v_company, 'membership.manage')
      or app.has_permission(v_company, 'company.manage');
    if not v_permission then raise exception 'لا تملك صلاحية إدارة الموظفين' using errcode = '42501'; end if;
    if not v_owner and not app.scope_covers_membership(v_membership, p_entity_id) then
      raise exception 'الموظف خارج نطاقك' using errcode = '42501';
    end if;
    if p_entity_id = v_membership and p_action in ('delete', 'suspend', 'purge') then
      raise exception 'لا يمكنك حذف أو إيقاف عضويتك الحالية' using errcode = '42501';
    end if;
    if not app.company_available(v_company) then
      raise exception 'المنشأة غير متاحة. استعد المنشأة أولًا.' using errcode = '42501';
    end if;
    if p_action = 'purge' and not (v_owner or app.has_permission(v_company, 'company.manage')) then
      raise exception 'الحذف النهائي يتطلب صلاحية إدارة المنشأة' using errcode = '42501';
    end if;

    if p_action = 'suspend' then
      if v_deleted is not null then raise exception 'لا يمكن إيقاف موظف محذوف' using errcode = '22023'; end if;
      update public.memberships set status = 'suspended', updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'membership.suspended', 'membership', p_entity_id,
        jsonb_build_object('status', v_status), jsonb_build_object('status', 'suspended', 'reason', v_reason));
    elsif p_action = 'activate' then
      if v_deleted is not null then raise exception 'لا يمكن تفعيل موظف محذوف' using errcode = '22023'; end if;
      update public.memberships set status = 'active', updated_at = now() where id = p_entity_id;
      perform app.org_audit(v_company, 'membership.activated', 'membership', p_entity_id,
        jsonb_build_object('status', v_status), jsonb_build_object('status', 'active', 'reason', v_reason));
    elsif p_action = 'delete' then
      if v_deleted is not null then raise exception 'الموظف محذوف مسبقًا' using errcode = '22023'; end if;
      if v_scope_type not in ('company', 'brand', 'branch') then
        raise exception 'نطاق حذف غير صالح' using errcode = '22023';
      end if;
      if v_scope_type = 'branch' then
        if p_scope_id is null or not exists (
          select 1 from public.membership_placements pl
          where pl.membership_id = p_entity_id and pl.scope_type = 'branch'
            and pl.scope_id = p_scope_id and pl.deleted_at is null
        ) then
          raise exception 'الموظف غير مرتبط بهذا الفرع' using errcode = '22023';
        end if;
        if not v_owner and not app.actor_covers_branch(v_membership, p_scope_id) then
          raise exception 'الفرع خارج نطاقك' using errcode = '42501';
        end if;
      elsif v_scope_type = 'brand' then
        if p_scope_id is null or not exists (
          select 1 from public.membership_placements pl
          where pl.membership_id = p_entity_id and pl.scope_type = 'brand'
            and pl.scope_id = p_scope_id and pl.deleted_at is null
        ) then
          raise exception 'الموظف غير مرتبط بهذه العلامة' using errcode = '22023';
        end if;
        if not v_owner and not app.actor_covers_brand(v_membership, p_scope_id) then
          raise exception 'العلامة خارج نطاقك' using errcode = '42501';
        end if;
      elsif not v_owner and not app.actor_company_wide(v_membership) then
        raise exception 'حذف الموظف من المنشأة يتطلب نطاقًا شاملًا' using errcode = '42501';
      end if;
      update public.memberships
        set deleted_at = now(), deleted_by = auth.uid(), deleted_reason = v_reason,
            deleted_scope_type = v_scope_type, deleted_scope_id = p_scope_id,
            updated_at = now()
        where id = p_entity_id;
      perform app.org_audit(v_company, 'membership.deleted', 'membership', p_entity_id,
        jsonb_build_object('status', v_status, 'deletedAt', v_deleted,
                           'primaryBranchId', v_primary_branch),
        jsonb_build_object('deletedAt', now(), 'reason', v_reason,
                           'scopeType', v_scope_type, 'scopeId', p_scope_id));
    elsif p_action = 'restore' then
      if v_deleted is null then raise exception 'الموظف غير محذوف' using errcode = '22023'; end if;
      if not app.company_available(v_company) then
        raise exception 'لا يمكن استعادة الموظف قبل استعادة المنشأة وتفعيلها' using errcode = '42501';
      end if;
      update public.memberships
        set deleted_at = null, deleted_by = null, deleted_reason = null,
            deleted_scope_type = null, deleted_scope_id = null,
            updated_at = now()
        where id = p_entity_id;
      perform app.org_audit(v_company, 'membership.restored', 'membership', p_entity_id,
        jsonb_build_object('deletedAt', v_deleted, 'reason', p_reason),
        jsonb_build_object('deletedAt', null, 'status', v_status));
    elsif p_action = 'purge' then
      if v_deleted is null then raise exception 'لا يمكن الحذف النهائي قبل الحذف المنطقي' using errcode = '22023'; end if;
      if coalesce(p_confirmation, '') <> coalesce(v_name, '') then
        raise exception 'اكتب اسم الموظف حرفيًا لتأكيد الحذف النهائي' using errcode = '22023';
      end if;
      v_blockers := app.org_purge_blockers('membership', p_entity_id);
      if cardinality(v_blockers) > 0 then
        raise exception 'لا يمكن الحذف النهائي لوجود تاريخ تشغيلي: %', array_to_string(v_blockers, '، ')
          using errcode = '23503';
      end if;
      perform app.org_audit(v_company, 'membership.purged', 'membership', p_entity_id,
        jsonb_build_object('name', v_name, 'deletedAt', v_deleted), null);
      delete from public.membership_placements where membership_id = p_entity_id;
      delete from public.membership_roles where membership_id = p_entity_id;
      delete from public.membership_access_grants where membership_id = p_entity_id;
      delete from public.supervision_relations
        where supervisor_membership_id = p_entity_id or subordinate_membership_id = p_entity_id;
      delete from public.memberships where id = p_entity_id;
    end if;

  -- ---------------------------------------------------------------- placement
  elsif p_entity_type = 'placement' then
    select pl.company_id, pl.membership_id, pl.scope_type, pl.scope_id,
           pl.deleted_at,
           case pl.scope_type
             when 'branch' then (select b.name from public.branches b where b.id = pl.scope_id)
             else (select b.name from public.brands b where b.id = pl.scope_id)
           end
      into v_company, v_target_membership, v_scope_type, p_scope_id, v_deleted, v_name
    from public.membership_placements pl
    where pl.id = p_entity_id
    for update;
    if not found then raise exception 'ارتباط الموظف غير موجود' using errcode = 'P0002'; end if;
    v_membership := app.membership_id(v_company);
    v_permission := v_owner
      or app.has_permission(v_company, 'membership.manage')
      or app.has_permission(v_company, 'company.manage');
    if not v_permission then raise exception 'لا تملك صلاحية إدارة الموظفين' using errcode = '42501'; end if;
    if not v_owner and not app.scope_covers_membership(v_membership, v_target_membership) then
      raise exception 'ارتباط الموظف خارج نطاقك' using errcode = '42501';
    end if;
    if p_action = 'purge' and not (v_owner or app.has_permission(v_company, 'company.manage')) then
      raise exception 'الحذف النهائي يتطلب صلاحية إدارة المنشأة' using errcode = '42501';
    end if;

    if p_action = 'delete' then
      if v_deleted is not null then raise exception 'الارتباط محذوف مسبقًا' using errcode = '22023'; end if;
      update public.membership_placements
        set deleted_at = now(), deleted_by = auth.uid(), deleted_reason = v_reason
        where id = p_entity_id;
      if v_scope_type = 'branch' then
        update public.memberships
          set primary_branch_id = null, updated_at = now()
          where id = v_target_membership and primary_branch_id = p_scope_id;
      end if;
      perform app.org_audit(v_company, 'membership.link_deleted', 'membership_placement', p_entity_id,
        jsonb_build_object('scopeType', v_scope_type, 'scopeId', p_scope_id, 'name', v_name),
        jsonb_build_object('deletedAt', now(), 'reason', v_reason));
    elsif p_action = 'restore' then
      if v_deleted is null then raise exception 'الارتباط غير محذوف' using errcode = '22023'; end if;
      if v_scope_type = 'branch' and not app.branch_available(p_scope_id) then
        raise exception 'لا يمكن استعادة الارتباط قبل استعادة الفرع وتفعيله' using errcode = '42501';
      end if;
      if v_scope_type = 'brand' and not app.brand_available(p_scope_id) then
        raise exception 'لا يمكن استعادة الارتباط قبل استعادة العلامة وتفعيلها' using errcode = '42501';
      end if;
      update public.membership_placements
        set deleted_at = null, deleted_by = null, deleted_reason = null
        where id = p_entity_id;
      if v_scope_type = 'branch' and not exists (
        select 1 from public.memberships
        where id = v_target_membership and primary_branch_id is not null
      ) then
        update public.memberships
          set primary_branch_id = p_scope_id, updated_at = now()
          where id = v_target_membership;
      end if;
      perform app.org_audit(v_company, 'membership.link_restored', 'membership_placement', p_entity_id,
        jsonb_build_object('scopeType', v_scope_type, 'scopeId', p_scope_id, 'name', v_name),
        jsonb_build_object('deletedAt', null));
    elsif p_action = 'purge' then
      if v_deleted is null then raise exception 'لا يمكن الحذف النهائي قبل الحذف المنطقي' using errcode = '22023'; end if;
      perform app.org_audit(v_company, 'membership.link_purged', 'membership_placement', p_entity_id,
        jsonb_build_object('scopeType', v_scope_type, 'scopeId', p_scope_id, 'name', v_name), null);
      delete from public.membership_placements where id = p_entity_id;
    elsif p_action in ('suspend', 'activate') then
      raise exception 'الإيقاف والتفعيل لا ينطبقان على ارتباط الموظف' using errcode = '22023';
    end if;
  else
    raise exception 'نوع عنصر غير معروف' using errcode = '22023';
  end if;

  return jsonb_build_object('ok', true, 'entityType', p_entity_type,
                            'entityId', p_entity_id, 'action', p_action);
end $$;

-- ------------------------ 5) استعلام المحذوفات بالنطاق -----------------------

create or replace function public.list_org_archive(
  p_entity_type text,
  p_scope_type text default 'company',
  p_scope_id uuid default null
) returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_company uuid := case when p_scope_type = 'company' then p_scope_id else null end;
  v_membership uuid;
  v_owner boolean := app.is_platform_owner();
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  -- ------------------------------------------------------------- companies
  if p_entity_type = 'company' then
    if not v_owner then
      raise exception 'محذوفات المنشآت متاحة لمالك المنصة فقط' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(row order by deleted_at desc), '[]'::jsonb) into v_result
    from (
      select jsonb_build_object(
        'entityType', 'company', 'id', c.id, 'companyId', c.id,
        'name', c.name, 'subtitle', c.slug, 'status', c.status,
        'deletedAt', c.deleted_at, 'deletedBy', c.deleted_by,
        'deletedReason', c.deleted_reason, 'scopeType', 'company',
        'scopeId', c.id, 'membershipId', null, 'userId', null,
        'email', null, 'branchId', null, 'brandId', null
      ) as row, c.deleted_at
      from public.companies c
      where c.deleted_at is not null
    ) rows;
    return v_result;
  end if;

  -- العلامات والفروع
  if p_entity_type = 'brand' then
    if p_scope_type = 'brand' then
      v_company := (select company_id from public.brands where id = p_scope_id);
      v_membership := app.membership_id(v_company);
      if not v_owner
         and not app.has_permission(v_company, 'brand.manage')
         and not app.has_permission(v_company, 'company.manage') then
        raise exception 'لا تملك صلاحية عرض محذوفات العلامات' using errcode = '42501';
      end if;
      if not v_owner and not app.actor_covers_brand(v_membership, p_scope_id)
         and not app.actor_company_wide(v_membership) then
        raise exception 'العلامة خارج نطاقك' using errcode = '42501';
      end if;
    elsif p_scope_type = 'company' then
      if p_scope_id is null then raise exception 'نطاق المنشأة مطلوب' using errcode = '22023'; end if;
      v_membership := app.membership_id(p_scope_id);
      if not v_owner
         and not app.has_permission(p_scope_id, 'brand.manage')
         and not app.has_permission(p_scope_id, 'company.manage') then
        raise exception 'لا تملك صلاحية عرض محذوفات العلامات' using errcode = '42501';
      end if;
      if not v_owner and not app.actor_company_wide(v_membership) then
        raise exception 'عرض محذوفات كل العلامات يتطلب نطاقًا شاملًا' using errcode = '42501';
      end if;
    else
      raise exception 'نطاق غير صالح لمحذوفات العلامات' using errcode = '22023';
    end if;

    select coalesce(jsonb_agg(row order by deleted_at desc), '[]'::jsonb) into v_result
    from (
      select jsonb_build_object(
        'entityType', 'brand', 'id', b.id, 'companyId', b.company_id,
        'name', b.name, 'subtitle', b.code, 'status', b.status,
        'deletedAt', b.deleted_at, 'deletedBy', b.deleted_by,
        'deletedReason', b.deleted_reason, 'scopeType', 'brand',
        'scopeId', b.id, 'membershipId', null, 'userId', null,
        'email', null, 'branchId', null, 'brandId', b.id
      ) as row, b.deleted_at
      from public.brands b
      where b.company_id = v_company
        and b.deleted_at is not null
        and (p_scope_type = 'company' or b.id = p_scope_id)
    ) rows;
    return v_result;
  end if;

  if p_entity_type = 'branch' then
    if p_scope_type = 'brand' then
      v_company := (select company_id from public.brands where id = p_scope_id);
      v_membership := app.membership_id(v_company);
      if not v_owner
         and not app.has_permission(v_company, 'brand.manage')
         and not app.has_permission(v_company, 'company.manage') then
        raise exception 'لا تملك صلاحية عرض محذوفات الفروع' using errcode = '42501';
      end if;
      if not v_owner and not app.actor_covers_brand(v_membership, p_scope_id)
         and not app.actor_company_wide(v_membership) then
        raise exception 'العلامة خارج نطاقك' using errcode = '42501';
      end if;
    elsif p_scope_type = 'company' then
      if p_scope_id is null then raise exception 'نطاق المنشأة مطلوب' using errcode = '22023'; end if;
      v_company := p_scope_id;
      v_membership := app.membership_id(v_company);
      if not v_owner
         and not app.has_permission(v_company, 'branch.manage')
         and not app.has_permission(v_company, 'company.manage') then
        raise exception 'لا تملك صلاحية عرض محذوفات الفروع' using errcode = '42501';
      end if;
    elsif p_scope_type = 'branch' then
      v_company := (select company_id from public.branches where id = p_scope_id);
      v_membership := app.membership_id(v_company);
      if not v_owner and not app.actor_covers_branch(v_membership, p_scope_id) then
        raise exception 'الفرع خارج نطاقك' using errcode = '42501';
      end if;
    else
      raise exception 'نطاق غير صالح لمحذوفات الفروع' using errcode = '22023';
    end if;

    select coalesce(jsonb_agg(row order by deleted_at desc), '[]'::jsonb) into v_result
    from (
      select jsonb_build_object(
        'entityType', 'branch', 'id', b.id, 'companyId', b.company_id,
        'name', b.name, 'subtitle', b.code, 'status', b.status,
        'deletedAt', b.deleted_at, 'deletedBy', b.deleted_by,
        'deletedReason', b.deleted_reason, 'scopeType', 'branch',
        'scopeId', b.id, 'membershipId', null, 'userId', null,
        'email', null, 'branchId', b.id, 'brandId', b.brand_id
      ) as row, b.deleted_at
      from public.branches b
      where b.company_id = v_company
        and b.deleted_at is not null
        and (
          p_scope_type = 'company'
          or (p_scope_type = 'branch' and b.id = p_scope_id)
          or (p_scope_type = 'brand' and (
            b.brand_id = p_scope_id
            or exists (
              select 1 from public.brand_branch_links l
              where l.branch_id = b.id and l.brand_id = p_scope_id
            )
          ))
        )
        and (
          v_owner
          or p_scope_type = 'company'
          or (p_scope_type = 'brand' and app.actor_covers_brand(v_membership, p_scope_id))
          or (p_scope_type = 'branch' and app.actor_covers_branch(v_membership, p_scope_id))
        )
    ) rows;
    return v_result;
  end if;

  -- ------------------------------------------------------------ memberships
  if p_entity_type = 'membership' then
    if p_scope_type = 'company' then
      if p_scope_id is null then raise exception 'نطاق المنشأة مطلوب' using errcode = '22023'; end if;
      v_company := p_scope_id;
      v_membership := app.membership_id(v_company);
      if not v_owner
         and not app.has_permission(v_company, 'user.view')
         and not app.has_permission(v_company, 'membership.manage')
         and not app.has_permission(v_company, 'company.manage') then
        raise exception 'لا تملك صلاحية عرض محذوفات الموظفين' using errcode = '42501';
      end if;
      if not v_owner and not app.actor_company_wide(v_membership) then
        raise exception 'عرض محذوفات كل الموظفين يتطلب نطاقًا شاملًا' using errcode = '42501';
      end if;
    elsif p_scope_type = 'brand' then
      v_company := (select company_id from public.brands where id = p_scope_id);
      v_membership := app.membership_id(v_company);
      if not v_owner
         and not app.has_permission(v_company, 'user.view')
         and not app.has_permission(v_company, 'membership.manage') then
        raise exception 'لا تملك صلاحية عرض محذوفات الموظفين' using errcode = '42501';
      end if;
      if not v_owner and not app.actor_covers_brand(v_membership, p_scope_id)
         and not app.actor_company_wide(v_membership) then
        raise exception 'العلامة خارج نطاقك' using errcode = '42501';
      end if;
    elsif p_scope_type = 'branch' then
      v_company := (select company_id from public.branches where id = p_scope_id);
      v_membership := app.membership_id(v_company);
      if not v_owner
         and not app.has_permission(v_company, 'user.view')
         and not app.has_permission(v_company, 'membership.manage') then
        raise exception 'لا تملك صلاحية عرض محذوفات الموظفين' using errcode = '42501';
      end if;
      if not v_owner and not app.actor_covers_branch(v_membership, p_scope_id) then
        raise exception 'الفرع خارج نطاقك' using errcode = '42501';
      end if;
    else
      raise exception 'نطاق غير صالح لمحذوفات الموظفين' using errcode = '22023';
    end if;

    -- الموظفون المحذوفون (العضوية نفسها). لا نضمّ ارتباطاتهم المحذوفة هنا.
    select coalesce(jsonb_agg(row order by deleted_at desc), '[]'::jsonb) into v_result
    from (
      select jsonb_build_object(
        'entityType', 'membership', 'id', m.id, 'companyId', m.company_id,
        'name', p.full_name, 'subtitle', coalesce(m.job_title, p.email),
        'status', m.status, 'deletedAt', m.deleted_at, 'deletedBy', m.deleted_by,
        'deletedReason', m.deleted_reason, 'scopeType', m.deleted_scope_type,
        'scopeId', m.deleted_scope_id, 'membershipId', m.id, 'userId', m.user_id,
        'email', p.email, 'branchId', m.primary_branch_id, 'brandId', null
      ) as row, m.deleted_at
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      where m.company_id = v_company
        and m.deleted_at is not null
        and (
          v_owner
          or app.actor_company_wide(v_membership)
          or (p_scope_type = 'branch' and (
            m.primary_branch_id = p_scope_id
            or exists (
              select 1 from public.membership_placements pl
              where pl.membership_id = m.id and pl.scope_type = 'branch'
                and pl.scope_id = p_scope_id
            )
          ))
          or (p_scope_type = 'brand' and (
            exists (
              select 1 from public.membership_placements pl
              where pl.membership_id = m.id and pl.scope_type = 'brand'
                and pl.scope_id = p_scope_id
            )
            or exists (
              select 1
              from public.branches tb
              where tb.id = m.primary_branch_id
                and (
                  tb.brand_id = p_scope_id
                  or exists (
                    select 1 from public.brand_branch_links l
                    where l.branch_id = tb.id and l.brand_id = p_scope_id
                  )
                )
            )
            or exists (
              select 1
              from public.membership_placements pl
              join public.branches tb on tb.id = pl.scope_id
              where pl.membership_id = m.id and pl.scope_type = 'branch'
                and (
                  tb.brand_id = p_scope_id
                  or exists (
                    select 1 from public.brand_branch_links l
                    where l.branch_id = tb.id and l.brand_id = p_scope_id
                  )
                )
            )
          ))
        )
    ) rows;
    return v_result;
  end if;

  -- ------------------------------------------------------------- placements
  if p_entity_type = 'placement' then
    if p_scope_type = 'company' then
      if p_scope_id is null then raise exception 'نطاق المنشأة مطلوب' using errcode = '22023'; end if;
      v_company := p_scope_id;
      v_membership := app.membership_id(v_company);
      if not v_owner and not app.actor_company_wide(v_membership) then
        raise exception 'عرض كل ارتباطات الموظفين يتطلب نطاقًا شاملًا' using errcode = '42501';
      end if;
    elsif p_scope_type = 'brand' then
      v_company := (select company_id from public.brands where id = p_scope_id);
      v_membership := app.membership_id(v_company);
      if not v_owner and not app.actor_covers_brand(v_membership, p_scope_id)
         and not app.actor_company_wide(v_membership) then
        raise exception 'العلامة خارج نطاقك' using errcode = '42501';
      end if;
    elsif p_scope_type = 'branch' then
      v_company := (select company_id from public.branches where id = p_scope_id);
      v_membership := app.membership_id(v_company);
      if not v_owner and not app.actor_covers_branch(v_membership, p_scope_id) then
        raise exception 'الفرع خارج نطاقك' using errcode = '42501';
      end if;
    else
      raise exception 'نطاق غير صالح لارتباطات الموظفين' using errcode = '22023';
    end if;

    if not v_owner
       and not app.has_permission(v_company, 'user.view')
       and not app.has_permission(v_company, 'membership.manage')
       and not app.has_permission(v_company, 'company.manage') then
      raise exception 'لا تملك صلاحية عرض ارتباطات الموظفين' using errcode = '42501';
    end if;

    select coalesce(jsonb_agg(row order by deleted_at desc), '[]'::jsonb) into v_result
    from (
      select jsonb_build_object(
        'entityType', 'placement', 'id', pl.id, 'companyId', pl.company_id,
        'name', p.full_name, 'subtitle', coalesce(m.job_title, p.email),
        'status', 'deleted', 'deletedAt', pl.deleted_at, 'deletedBy', pl.deleted_by,
        'deletedReason', pl.deleted_reason, 'scopeType', pl.scope_type,
        'scopeId', pl.scope_id, 'membershipId', pl.membership_id, 'userId', m.user_id,
        'email', p.email,
        'branchId', case when pl.scope_type = 'branch' then pl.scope_id
                         else m.primary_branch_id end,
        'brandId', case when pl.scope_type = 'brand' then pl.scope_id
                        else (select b.brand_id from public.branches b where b.id = m.primary_branch_id)
                   end
      ) as row, pl.deleted_at
      from public.membership_placements pl
      join public.memberships m on m.id = pl.membership_id
      join public.profiles p on p.id = m.user_id
      where pl.company_id = v_company
        and pl.deleted_at is not null
        and (
          p_scope_type = 'company'
          or (p_scope_type = 'brand' and (
            (pl.scope_type = 'brand' and pl.scope_id = p_scope_id)
            or (pl.scope_type = 'branch' and exists (
              select 1
              from public.branches tb
              where tb.id = pl.scope_id
                and (
                  tb.brand_id = p_scope_id
                  or exists (
                    select 1 from public.brand_branch_links l
                    where l.branch_id = tb.id and l.brand_id = p_scope_id
                  )
                )
            ))
          ))
          or (p_scope_type = 'branch' and pl.scope_type = 'branch' and pl.scope_id = p_scope_id)
        )
    ) rows;
    return v_result;
  end if;

  raise exception 'نوع عنصر غير معروف' using errcode = '22023';
end $$;

grant execute on function public.manage_org_entity(text, uuid, text, text, uuid, text, text) to authenticated;
grant execute on function public.list_org_archive(text, text, uuid) to authenticated;

-- إعادة تحميل مخطط PostgREST ليرى الدوال والجدول الجديد فورًا.
notify pgrst, 'reload schema';


-- ===== 20260101001600_scope_isolation.sql =====
-- =============================================================================
-- Taskflow — 0016: عزل نطاق الفروع عن العلامات المكتسبة
--
-- كان حساب نطاق الوصول يوسّع نطاق الفرع إلى علامته، ثم يعيد توسيع تلك
-- العلامة إلى كل فروعها. النتيجة أن مدير فرع يرى فروعًا شقيقة داخل العلامة
-- نفسها، وهو خرق لعزل النطاق المطلوب في دورة حياة التنظيم.
--
-- الآن:
--   • العلامة الممنوحة صراحةً (دور أو منح مباشر) تُوسَّع إلى فروعها.
--   • العلامة المكتسبة من نطاق فرع تُستخدم لفهم سياق العمل فقط، ولا تفتح
--     فروعًا شقيقة ولا تمنح إدارة على مستوى العلامة.
-- =============================================================================

create or replace function public.my_access_context(p_company_id uuid default null)
  returns jsonb
  language plpgsql stable security definer
  set search_path = public, app, pg_temp
as $$
declare
  v_is_owner boolean := app.is_platform_owner();
  v_membership uuid;
  v_primary_branch uuid;
  v_permissions text[] := '{}';
  v_branch_ids uuid[] := '{}';
  v_brand_ids uuid[] := '{}';
  v_direct_brand_ids uuid[] := '{}';
  v_membership_ids uuid[] := '{}';
  v_supervised uuid[] := '{}';
  v_company_wide boolean := false;
  v_has_scopes boolean := false;
  v_all_brands boolean := false;
  v_primary_branch_scope boolean := false;
  v_supervised_scope boolean := false;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  v_membership := app.membership_id(p_company_id);

  if v_is_owner then
    v_permissions := array(select distinct 'platform.' || x from unnest(array[
      'company.manage','user.manage','role.manage','settings.manage','module.manage','audit.view','owner.manage'
    ]) as x);
  end if;

  if v_membership is not null then
    v_permissions := v_permissions || array(
      select distinct rp.permission_key
      from public.membership_roles mr
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id = r.id
      where mr.membership_id = v_membership
        and (mr.expires_at is null or mr.expires_at > now())
    );

    select m.primary_branch_id into v_primary_branch
    from public.memberships m
    where m.id = v_membership;

    v_supervised := coalesce((
      select array_agg(distinct sr.subordinate_membership_id)
      from public.supervision_relations sr
      where sr.supervisor_membership_id = v_membership
        and sr.ends_at is null
    ), '{}');

    with scopes as (
      select rs.scope_type, rs.target_id
      from public.role_scopes rs
      join public.membership_roles mr on mr.role_id = rs.role_id
      where mr.membership_id = v_membership
      union
      select g.scope_type, g.target_id
      from public.membership_access_grants g
      where g.membership_id = v_membership and g.revoked_at is null
    )
    select
      count(*) > 0,
      coalesce(bool_or(scope_type = 'company'), false),
      coalesce(array_agg(distinct target_id) filter (
        where scope_type = 'branch' and target_id is not null), '{}'),
      coalesce(array_agg(distinct target_id) filter (
        where scope_type = 'brand' and target_id is not null), '{}'),
      coalesce(bool_or(scope_type = 'brand' and target_id is null), false),
      coalesce(bool_or(scope_type = 'branch' and target_id is null), false),
      coalesce(bool_or(scope_type = 'supervised'), false)
    into v_has_scopes, v_company_wide, v_branch_ids, v_brand_ids,
         v_all_brands, v_primary_branch_scope, v_supervised_scope
    from scopes;

    if v_supervised_scope then
      v_membership_ids := v_membership_ids || v_supervised;
    end if;

    if v_primary_branch_scope and v_primary_branch is not null then
      v_branch_ids := v_branch_ids || v_primary_branch;
    end if;

    if v_all_brands then
      v_brand_ids := v_brand_ids || coalesce((
        select array_agg(b.id)
        from public.brands b
        where b.company_id = p_company_id and b.deleted_at is null
      ), '{}');
    end if;

    -- نحفظ العلامات الممنوحة صراحةً قبل إضافة العلامات المكتسبة من الفروع.
    v_direct_brand_ids := v_brand_ids;

    -- توسيع الفروع إلى العلامات المرتبطة بها (سياق فقط، دون فتح الفروع).
    v_brand_ids := v_brand_ids || coalesce((
      select array_agg(distinct b.brand_id)
      from public.branches b
      where b.id = any(v_branch_ids) and b.brand_id is not null
    ), '{}');
    v_brand_ids := v_brand_ids || coalesce((
      select array_agg(distinct l.brand_id)
      from public.brand_branch_links l
      where l.branch_id = any(v_branch_ids)
    ), '{}');

    -- توسيع العلامات الممنوحة صراحةً فقط إلى فروعها.
    v_branch_ids := v_branch_ids || coalesce((
      select array_agg(distinct b.id)
      from public.branches b
      where b.brand_id = any(v_direct_brand_ids) and b.deleted_at is null
    ), '{}');
    v_branch_ids := v_branch_ids || coalesce((
      select array_agg(distinct l.branch_id)
      from public.brand_branch_links l
      where l.brand_id = any(v_direct_brand_ids)
    ), '{}');

    v_branch_ids := coalesce((
      select array_agg(distinct x) from unnest(v_branch_ids) as x where x is not null
    ), '{}');
    v_brand_ids := coalesce((
      select array_agg(distinct x) from unnest(v_brand_ids) as x where x is not null
    ), '{}');

    -- لا نطاق محدد = مهام العضوية نفسها فقط.
    if not v_has_scopes then
      v_company_wide := false;
      v_branch_ids := '{}';
      v_brand_ids := '{}';
    end if;

    v_membership_ids := v_membership_ids || v_membership;
  end if;

  return jsonb_build_object(
    'company_id', p_company_id,
    'membership_id', v_membership,
    'is_platform_owner', v_is_owner,
    'permissions', to_jsonb(v_permissions),
    'company_wide', v_company_wide,
    'branch_ids', to_jsonb(v_branch_ids),
    'brand_ids', to_jsonb(v_brand_ids),
    'membership_ids', to_jsonb(v_membership_ids),
    'supervised_membership_ids', to_jsonb(v_supervised)
  );
end;
$$;

-- المنح المباشرة توسّع النطاق مثل الأدوار، ويجب أن تعمل بها دوال التغطية.
create or replace function app.actor_covers_branch(p_actor uuid, p_branch uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select
    app.actor_company_wide(p_actor)
    or exists (
      select 1
      from public.membership_roles mr
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_scopes rs on rs.role_id = r.id
      join public.memberships actor on actor.id = mr.membership_id
      join public.branches b on b.id = p_branch
      where mr.membership_id = p_actor
        and (mr.expires_at is null or mr.expires_at > now())
        and (
          (rs.scope_type = 'branch' and rs.target_id = p_branch)
          or (rs.scope_type = 'branch' and rs.target_id is null
              and actor.primary_branch_id = p_branch)
          or (rs.scope_type = 'brand' and (
                (rs.target_id is null and (
                  b.brand_id is not null
                  or exists (select 1 from public.brand_branch_links l where l.branch_id = p_branch)
                ))
                or rs.target_id = b.brand_id
                or exists (
                  select 1 from public.brand_branch_links l
                  where l.branch_id = p_branch and l.brand_id = rs.target_id
                )
              ))
        )
    )
    or exists (
      select 1
      from public.membership_access_grants g
      join public.memberships actor on actor.id = g.membership_id
      join public.branches b on b.id = p_branch
      where g.membership_id = p_actor
        and g.revoked_at is null
        and (
          (g.scope_type = 'branch' and g.target_id = p_branch)
          or (g.scope_type = 'branch' and g.target_id is null
              and actor.primary_branch_id = p_branch)
          or (g.scope_type = 'brand' and (
                (g.target_id is null and (
                  b.brand_id is not null
                  or exists (select 1 from public.brand_branch_links l where l.branch_id = p_branch)
                ))
                or g.target_id = b.brand_id
                or exists (
                  select 1 from public.brand_branch_links l
                  where l.branch_id = p_branch and l.brand_id = g.target_id
                )
              ))
        )
    );
$$;

-- تغطية العضو الهدف للإدارة والأرشفة: نفس منطق الواجهة المحلية، مع احتساب
-- المنح المباشرة، واعتبار نطاق العلامة بلا هدف شاملًا لكل علامات المنشأة.
create or replace function app.scope_covers_membership(p_actor uuid, p_target uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  with actor as (
    select m.id, m.company_id, m.primary_branch_id
    from public.memberships m
    where m.id = p_actor and m.deleted_at is null
  ),
  target as (
    select m.id, m.company_id, m.primary_branch_id
    from public.memberships m
    where m.id = p_target and m.deleted_at is null
  ),
  target_branches as (
    select primary_branch_id as branch_id from target where primary_branch_id is not null
    union
    select p.scope_id from public.membership_placements p
    where p.membership_id = p_target and p.scope_type = 'branch' and p.deleted_at is null
  ),
  target_brands as (
    select p.scope_id as brand_id from public.membership_placements p
    where p.membership_id = p_target and p.scope_type = 'brand' and p.deleted_at is null
    union
    select b.brand_id from public.branches b
    where b.id in (select branch_id from target_branches) and b.brand_id is not null
  )
  select exists (
    select 1 from actor, target
    where actor.company_id = target.company_id
      and (
        actor.id = target.id
        or app.actor_company_wide(actor.id)
        or exists (
          select 1
          from public.membership_roles mr
          join public.roles r on r.id = mr.role_id and r.deleted_at is null
          join public.role_scopes rs on rs.role_id = r.id
          where mr.membership_id = actor.id
            and (mr.expires_at is null or mr.expires_at > now())
            and (
              (rs.scope_type = 'branch' and (
                 rs.target_id in (select branch_id from target_branches)
                 or (rs.target_id is null and actor.primary_branch_id in (select branch_id from target_branches))
              ))
              or (rs.scope_type = 'brand' and (
                 (rs.target_id is null and exists (select 1 from target_brands))
                 or rs.target_id in (select brand_id from target_brands)
              ))
              or (rs.scope_type = 'supervised' and app.supervises(target.id))
            )
        )
        or exists (
          select 1
          from public.membership_access_grants g
          where g.membership_id = actor.id
            and g.revoked_at is null
            and (
              (g.scope_type = 'company')
              or (g.scope_type = 'branch' and (
                 g.target_id in (select branch_id from target_branches)
                 or (g.target_id is null and actor.primary_branch_id in (select branch_id from target_branches))
              ))
              or (g.scope_type = 'brand' and (
                 (g.target_id is null and exists (select 1 from target_brands))
                 or g.target_id in (select brand_id from target_brands)
              ))
              or (g.scope_type = 'supervised' and app.supervises(target.id))
            )
        )
      )
  );
$$;

create or replace function app.actor_covers_brand(p_actor uuid, p_brand uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select
    app.actor_company_wide(p_actor)
    or exists (
      select 1
      from public.membership_roles mr
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_scopes rs on rs.role_id = r.id
      join public.memberships actor on actor.id = mr.membership_id
      join public.brands b on b.id = p_brand and b.company_id = actor.company_id
      where mr.membership_id = p_actor
        and (mr.expires_at is null or mr.expires_at > now())
        and rs.scope_type = 'brand'
        and (rs.target_id is null or rs.target_id = p_brand)
    )
    or exists (
      select 1
      from public.membership_access_grants g
      join public.memberships actor on actor.id = g.membership_id
      join public.brands b on b.id = p_brand and b.company_id = actor.company_id
      where g.membership_id = p_actor
        and g.revoked_at is null
        and g.scope_type = 'brand'
        and (g.target_id is null or g.target_id = p_brand)
    );
$$;


-- ===== 20260101001700_saas_registration.sql =====
-- =============================================================================
-- 0017 — التسجيل الذاتي للمنشآت والاشتراكات التجارية
--
-- * إعدادات منصة مستقلة: التسجيل الذاتي، الاشتراكات، تحصيل المدفوعات.
-- * باقات واشتراكات وحالات دفع منفصلة عن حالة المنشأة.
-- * دعوات آمنة لمسؤول المنشأة: يُخزَّن hash للرمز فقط، ولا كلمات مرور افتراضية.
-- * تسجيل ذاتي ذرّي داخل قاعدة البيانات مع مفتاح idempotency.
-- * لا بوابة دفع ولا تحصيل فعلي في هذا الترحيل؛ سجل الدفع لا يغيّر
--   حالة الاشتراك ولا حالة المنشأة تلقائيًا.
-- =============================================================================

-- --------------------------- الباقات والاشتراكات ---------------------------

create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  price_cents bigint not null default 0 check (price_cents >= 0),
  currency text not null default 'SAR',
  billing_interval text not null default 'monthly'
    check (billing_interval in ('monthly', 'yearly', 'custom')),
  trial_days integer not null default 0 check (trial_days between 0 and 365),
  features jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_subscriptions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies(id) on delete cascade,
  plan_id uuid references public.subscription_plans(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'trialing', 'active', 'past_due', 'canceled', 'expired')),
  starts_at timestamptz,
  ends_at timestamptz,
  trial_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  source text not null default 'manual' check (source in ('manual', 'self_service')),
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists company_subscriptions_plan_idx
  on public.company_subscriptions (plan_id);

create table if not exists public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.company_subscriptions(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  action text not null,
  from_status text,
  to_status text,
  metadata jsonb not null default '{}'::jsonb,
  actor_user_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists subscription_events_company_idx
  on public.subscription_events (company_id, created_at desc);

create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  subscription_id uuid references public.company_subscriptions(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'paid', 'failed', 'refunded', 'void')),
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null default 'SAR',
  due_at timestamptz,
  paid_at timestamptz,
  provider text,
  provider_ref text,
  client_ref text,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists subscription_payments_company_idx
  on public.subscription_payments (company_id, created_at desc);
create unique index if not exists subscription_payments_client_ref_idx
  on public.subscription_payments (company_id, client_ref)
  where client_ref is not null;

-- ------------------------------ سجل الدعوات -------------------------------

create table if not exists public.company_invites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  email text not null,
  role_id uuid not null references public.roles(id) on delete cascade,
  token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null,
  created_by uuid not null,
  accepted_by uuid,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists company_invites_company_email_idx
  on public.company_invites (company_id, email, status);

-- --------------------------- منع تكرار التسجيل -----------------------------

create table if not exists public.registration_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id text not null,
  company_id uuid references public.companies(id) on delete set null,
  status text not null default 'processing'
    check (status in ('processing', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_id)
);

-- ------------------------------ إعدادات المنصة ------------------------------

create table if not exists public.platform_settings (
  id text primary key default 'platform' check (id = 'platform'),
  self_registration_enabled boolean not null default false,
  subscriptions_enabled boolean not null default false,
  payments_enabled boolean not null default false,
  default_trial_days integer not null default 14 check (default_trial_days between 0 and 365),
  default_plan_id uuid references public.subscription_plans(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

insert into public.platform_settings (id)
values ('platform')
on conflict (id) do nothing;

-- --------------------------- دوال مساعدة داخلية ----------------------------

create or replace function app.self_registration_enabled() returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((
    select ps.self_registration_enabled
    from public.platform_settings ps
    where ps.id = 'platform'
  ), false);
$$;

create or replace function app.subscriptions_enabled() returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((
    select ps.subscriptions_enabled
    from public.platform_settings ps
    where ps.id = 'platform'
  ), false);
$$;

create or replace function app.payments_enabled() returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((
    select ps.payments_enabled
    from public.platform_settings ps
    where ps.id = 'platform'
  ), false);
$$;

-- تهيئة هيكل منشأة جديدة (أدوار، فئات، وحدات، عضوية المالك).
-- تُستخدم في التسجيل الذاتي، وتطابق ما يفعله create_company للمنشآت اليدوية.
create or replace function app.seed_company_defaults(
  p_company uuid,
  p_user uuid,
  p_membership uuid
) returns void
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_role record;
begin
  insert into public.task_categories (company_id, key, name, kind, is_system, sort_order)
  values (p_company, 'work', 'عمل', 'work', true, 10),
         (p_company, 'personal', 'شخصية', 'personal', true, 20),
         (p_company, 'other', 'مهام أخرى', 'other', true, 30)
  on conflict do nothing;

  for v_role in
    select * from (values
      ('company_admin', 'مسؤول المنشأة', 20),
      ('brands_manager', 'مدير العلامات', 30),
      ('branch_manager', 'مدير فرع', 40),
      ('hr_supervisor', 'HR', 45),
      ('supervisor', 'مشرف', 50),
      ('worker', 'عامل', 80),
      ('cashier', 'كاشير', 80)
    ) as t(role_key, role_name, prio)
  loop
    insert into public.roles (company_id, key, name, priority, is_system)
    values (p_company, v_role.role_key, v_role.role_name, v_role.prio, true);
  end loop;

  insert into public.company_modules (company_id, module_key, enabled, enabled_at, enabled_by)
  values (p_company, 'core_tasks', true, now(), p_user),
         (p_company, 'reports', true, now(), p_user),
         (p_company, 'attachments', true, now(), p_user)
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_key)
  select r.id, bp.permission_key
  from public.roles r
  join (values
    ('company_admin', 'company.manage'), ('company_admin', 'company.view'),
    ('company_admin', 'company.settings.manage'), ('company_admin', 'brand.manage'),
    ('company_admin', 'branch.manage'), ('company_admin', 'user.view'),
    ('company_admin', 'user.manage'), ('company_admin', 'membership.manage'),
    ('company_admin', 'role.view'), ('company_admin', 'role.manage'),
    ('company_admin', 'supervision.manage'), ('company_admin', 'task.view'),
    ('company_admin', 'task.create'), ('company_admin', 'task.update'),
    ('company_admin', 'task.cancel'), ('company_admin', 'task.assign'),
    ('company_admin', 'task.share'), ('company_admin', 'task.complete'),
    ('company_admin', 'task.review'), ('company_admin', 'task.approve'),
    ('company_admin', 'task.return'), ('company_admin', 'task.reopen'),
    ('company_admin', 'task.template.manage'), ('company_admin', 'task.category.manage'),
    ('company_admin', 'attachment.upload'), ('company_admin', 'attachment.delete'),
    ('company_admin', 'attachment.retention.manage'),
    ('company_admin', 'report.view'), ('company_admin', 'report.export'),
    ('company_admin', 'audit.view'),

    ('brands_manager', 'task.view'), ('brands_manager', 'task.create'),
    ('brands_manager', 'task.update'), ('brands_manager', 'task.assign'),
    ('brands_manager', 'task.complete'), ('brands_manager', 'task.review'),
    ('brands_manager', 'task.approve'), ('brands_manager', 'task.return'),
    ('brands_manager', 'task.cancel'), ('brands_manager', 'attachment.upload'),
    ('brands_manager', 'attachment.delete'), ('brands_manager', 'user.view'),
    ('brands_manager', 'role.view'), ('brands_manager', 'company.view'),
    ('brands_manager', 'report.view'), ('brands_manager', 'report.export'),
    ('brands_manager', 'supervision.manage'),

    ('branch_manager', 'task.view'), ('branch_manager', 'task.create'),
    ('branch_manager', 'task.update'), ('branch_manager', 'task.assign'),
    ('branch_manager', 'task.share'), ('branch_manager', 'task.complete'),
    ('branch_manager', 'task.review'), ('branch_manager', 'task.approve'),
    ('branch_manager', 'task.return'), ('branch_manager', 'task.cancel'),
    ('branch_manager', 'task.template.manage'), ('branch_manager', 'task.category.manage'),
    ('branch_manager', 'attachment.upload'), ('branch_manager', 'attachment.delete'),
    ('branch_manager', 'user.view'), ('branch_manager', 'report.view'),

    ('hr_supervisor', 'task.view'), ('hr_supervisor', 'task.review'),
    ('hr_supervisor', 'user.view'), ('hr_supervisor', 'report.view'),
    ('hr_supervisor', 'report.export'), ('hr_supervisor', 'supervision.manage'),

    ('supervisor', 'task.view'), ('supervisor', 'task.create'),
    ('supervisor', 'task.update'), ('supervisor', 'task.assign'),
    ('supervisor', 'task.share'), ('supervisor', 'task.complete'),
    ('supervisor', 'task.review'), ('supervisor', 'attachment.upload'),
    ('supervisor', 'user.view'), ('supervisor', 'report.view'),

    ('worker', 'task.view'), ('worker', 'task.complete'), ('worker', 'task.review'),
    ('worker', 'attachment.upload'), ('worker', 'attachment.delete'),
    ('cashier', 'task.view'), ('cashier', 'task.complete'), ('cashier', 'task.review'),
    ('cashier', 'attachment.upload'), ('cashier', 'attachment.delete')
  ) as bp(role_key, permission_key) on bp.role_key = r.key
  where r.company_id = p_company
  on conflict do nothing;

  insert into public.role_scopes (role_id, scope_type)
  select r.id, s.scope_type
  from public.roles r
  join (values
    ('company_admin', 'company'),
    ('brands_manager', 'company'),
    ('branch_manager', 'branch'),
    ('hr_supervisor', 'supervised'),
    ('supervisor', 'branch'),
    ('worker', 'self'),
    ('cashier', 'self')
  ) as s(role_key, scope_type) on s.role_key = r.key
  where r.company_id = p_company;

  insert into public.membership_roles (membership_id, role_id, assigned_by)
  select p_membership, r.id, p_user
  from public.roles r
  where r.company_id = p_company and r.key = 'company_admin'
  on conflict do nothing;
end;
$$;

-- ------------------------- الإعدادات العامة وصفحة الدخول ---------------------

create or replace function public.bootstrap_status()
  returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_has_token boolean;
  v_initialized boolean;
  v_show_link boolean;
  v_branding jsonb;
  v_theme jsonb;
  v_self_registration boolean := false;
  v_subscriptions boolean := false;
begin
  select (b.token_hash is not null), (b.claimed_at is not null), b.show_link, b.branding, b.theme
  into v_has_token, v_initialized, v_show_link, v_branding, v_theme
  from public.platform_bootstrap b where b.id;

  select ps.self_registration_enabled, ps.subscriptions_enabled
  into v_self_registration, v_subscriptions
  from public.platform_settings ps where ps.id = 'platform';

  return jsonb_build_object(
    'initialized', coalesce(v_initialized, false),
    'canBootstrap', (not coalesce(v_initialized, false)) and coalesce(v_has_token, false),
    'showBootstrapLink', coalesce(v_show_link, true),
    'branding', coalesce(v_branding, '{}'::jsonb),
    'theme', v_theme,
    'selfRegistrationEnabled', coalesce(v_self_registration, false),
    'subscriptionsEnabled', coalesce(v_subscriptions, false),
    'reason', case
      when coalesce(v_initialized, false) then 'تمت تهيئة مالك المنصة مسبقًا'
      when not coalesce(v_has_token, false) then
        'لم يُضبط رمز التهيئة بعد. يضبطه المشغّل عبر bootstrap_set_token ثم يعاد التحميل.'
      else ''
    end
  );
end;
$$;

create or replace function public.get_platform_operations_settings()
  returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_settings public.platform_settings;
begin
  if not app.is_platform_owner() then
    raise exception 'إعدادات المنصة متاحة لمالك المنصة فقط' using errcode = '42501';
  end if;
  select * into v_settings from public.platform_settings where id = 'platform';
  return jsonb_build_object(
    'id', 'platform',
    'selfRegistrationEnabled', coalesce(v_settings.self_registration_enabled, false),
    'subscriptionsEnabled', coalesce(v_settings.subscriptions_enabled, false),
    'paymentsEnabled', coalesce(v_settings.payments_enabled, false),
    'defaultTrialDays', coalesce(v_settings.default_trial_days, 14),
    'defaultPlanId', v_settings.default_plan_id,
    'updatedAt', v_settings.updated_at,
    'updatedBy', v_settings.updated_by
  );
end;
$$;

create or replace function public.set_platform_operations_settings(
  p_self_registration_enabled boolean,
  p_subscriptions_enabled boolean,
  p_payments_enabled boolean,
  p_default_trial_days integer,
  p_default_plan_id uuid
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_before jsonb;
  v_settings public.platform_settings;
begin
  if not app.is_platform_owner() then
    raise exception 'تعديل إعدادات المنصة متاح لمالك المنصة فقط' using errcode = '42501';
  end if;
  if p_default_trial_days is null or p_default_trial_days < 0 or p_default_trial_days > 365 then
    raise exception 'مدة التجربة يجب أن تكون بين 0 و365 يومًا' using errcode = '22023';
  end if;
  if p_default_plan_id is not null and not exists (
    select 1 from public.subscription_plans
    where id = p_default_plan_id and is_active
  ) then
    raise exception 'الباقة الافتراضية غير موجودة أو غير مفعّلة' using errcode = '22023';
  end if;

  select to_jsonb(ps) into v_before from public.platform_settings ps where id = 'platform';

  insert into public.platform_settings (
    id, self_registration_enabled, subscriptions_enabled, payments_enabled,
    default_trial_days, default_plan_id, updated_at, updated_by
  ) values (
    'platform', coalesce(p_self_registration_enabled, false),
    coalesce(p_subscriptions_enabled, false), coalesce(p_payments_enabled, false),
    p_default_trial_days, p_default_plan_id, now(), auth.uid()
  )
  on conflict (id) do update set
    self_registration_enabled = excluded.self_registration_enabled,
    subscriptions_enabled = excluded.subscriptions_enabled,
    payments_enabled = excluded.payments_enabled,
    default_trial_days = excluded.default_trial_days,
    default_plan_id = excluded.default_plan_id,
    updated_at = now(),
    updated_by = auth.uid()
  returning * into v_settings;

  insert into public.audit_logs (
    company_id, actor_user_id, action, entity_type, entity_id, severity, before, after
  ) values (
    null, auth.uid(), 'platform.operations_settings_updated', 'platform_settings', 'platform', 'warning',
    v_before,
    jsonb_build_object(
      'selfRegistrationEnabled', v_settings.self_registration_enabled,
      'subscriptionsEnabled', v_settings.subscriptions_enabled,
      'paymentsEnabled', v_settings.payments_enabled,
      'defaultTrialDays', v_settings.default_trial_days,
      'defaultPlanId', v_settings.default_plan_id
    )
  );

  return jsonb_build_object(
    'id', 'platform',
    'selfRegistrationEnabled', v_settings.self_registration_enabled,
    'subscriptionsEnabled', v_settings.subscriptions_enabled,
    'paymentsEnabled', v_settings.payments_enabled,
    'defaultTrialDays', v_settings.default_trial_days,
    'defaultPlanId', v_settings.default_plan_id,
    'updatedAt', v_settings.updated_at,
    'updatedBy', v_settings.updated_by
  );
end;
$$;

-- ------------------------------- إدارة الباقات ------------------------------

create or replace function public.upsert_subscription_plan(
  p_plan_id uuid,
  p_code text,
  p_name text,
  p_description text,
  p_price_cents bigint,
  p_currency text,
  p_billing_interval text,
  p_trial_days integer,
  p_features jsonb,
  p_is_active boolean,
  p_sort_order integer
) returns public.subscription_plans
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_plan public.subscription_plans;
  v_id uuid := coalesce(p_plan_id, gen_random_uuid());
  v_code text := lower(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_currency text := upper(trim(coalesce(p_currency, 'SAR')));
  v_before jsonb;
begin
  if not app.is_platform_owner() then
    raise exception 'إدارة الباقات متاحة لمالك المنصة فقط' using errcode = '42501';
  end if;
  if v_code !~ '^[a-z0-9-]{2,40}$' then
    raise exception 'رمز الباقة يجب أن يكون أحرفًا إنجليزية صغيرة وأرقامًا وشرطات' using errcode = '22023';
  end if;
  if length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'اسم الباقة يجب أن يكون بين حرفين و120 حرفًا' using errcode = '22023';
  end if;
  if p_price_cents is null or p_price_cents < 0 then
    raise exception 'سعر الباقة غير صالح' using errcode = '22023';
  end if;
  if p_billing_interval not in ('monthly', 'yearly', 'custom') then
    raise exception 'دورة الفوترة غير صالحة' using errcode = '22023';
  end if;
  if p_trial_days is null or p_trial_days < 0 or p_trial_days > 365 then
    raise exception 'مدة التجربة يجب أن تكون بين 0 و365 يومًا' using errcode = '22023';
  end if;
  if v_currency !~ '^[A-Z]{3,8}$' then
    raise exception 'رمز العملة غير صالح' using errcode = '22023';
  end if;
  if p_plan_id is not null then
    select to_jsonb(sp) into v_before from public.subscription_plans sp where sp.id = p_plan_id;
    if v_before is null then
      raise exception 'الباقة غير موجودة' using errcode = '22023';
    end if;
  end if;

  insert into public.subscription_plans (
    id, code, name, description, price_cents, currency, billing_interval,
    trial_days, features, is_active, sort_order, updated_at
  ) values (
    v_id, v_code, v_name, nullif(trim(coalesce(p_description, '')), ''),
    p_price_cents, v_currency, p_billing_interval, p_trial_days,
    coalesce(p_features, '{}'::jsonb), coalesce(p_is_active, true),
    coalesce(p_sort_order, 0), now()
  )
  on conflict (id) do update set
    code = excluded.code,
    name = excluded.name,
    description = excluded.description,
    price_cents = excluded.price_cents,
    currency = excluded.currency,
    billing_interval = excluded.billing_interval,
    trial_days = excluded.trial_days,
    features = excluded.features,
    is_active = excluded.is_active,
    sort_order = excluded.sort_order,
    updated_at = now()
  returning * into v_plan;

  if not v_plan.is_active then
    update public.platform_settings
    set default_plan_id = null, updated_at = now(), updated_by = auth.uid()
    where id = 'platform' and default_plan_id = v_plan.id;
  end if;

  insert into public.audit_logs (
    company_id, actor_user_id, action, entity_type, entity_id, severity, before, after
  ) values (
    null, auth.uid(), 'billing.plan_saved', 'subscription_plan', v_plan.id::text, 'warning',
    v_before,
    jsonb_build_object('code', v_plan.code, 'name', v_plan.name, 'isActive', v_plan.is_active)
  );

  return v_plan;
end;
$$;

-- ----------------------------- إدارة الاشتراك -------------------------------

create or replace function public.upsert_company_subscription(
  p_company_id uuid,
  p_plan_id uuid,
  p_status text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_trial_ends_at timestamptz,
  p_cancel_at_period_end boolean,
  p_source text,
  p_notes text
) returns public.company_subscriptions
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_company public.companies;
  v_plan public.subscription_plans;
  v_existing public.company_subscriptions;
  v_subscription public.company_subscriptions;
  v_starts timestamptz := coalesce(p_starts_at, now());
  v_trial timestamptz := p_trial_ends_at;
  v_action text;
  v_trial_days integer;
begin
  if not app.is_platform_owner() then
    raise exception 'إدارة الاشتراكات متاحة لمالك المنصة فقط' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'trialing', 'active', 'past_due', 'canceled', 'expired') then
    raise exception 'حالة الاشتراك غير صالحة' using errcode = '22023';
  end if;
  if p_source not in ('manual', 'self_service') then
    raise exception 'مصدر الاشتراك غير صالح' using errcode = '22023';
  end if;
  select * into v_company from public.companies where id = p_company_id;
  if v_company.id is null or v_company.deleted_at is not null then
    raise exception 'المنشأة غير موجودة أو محذوفة' using errcode = '22023';
  end if;
  if p_plan_id is not null then
    select * into v_plan from public.subscription_plans where id = p_plan_id;
    if v_plan.id is null then
      raise exception 'الباقة غير موجودة' using errcode = '22023';
    end if;
  end if;
  if p_status = 'trialing' and v_trial is null then
    select default_trial_days into v_trial_days from public.platform_settings where id = 'platform';
    v_trial_days := coalesce(nullif(v_plan.trial_days, 0), nullif(v_trial_days, 0), 14);
    v_trial := now() + make_interval(days => v_trial_days);
  end if;
  if p_ends_at is not null and p_ends_at <= v_starts then
    raise exception 'تاريخ نهاية الاشتراك يجب أن يكون بعد بدايته' using errcode = '22023';
  end if;

  select * into v_existing from public.company_subscriptions
  where company_id = p_company_id for update;

  if v_existing.id is null then
    insert into public.company_subscriptions (
      company_id, plan_id, status, starts_at, ends_at, trial_ends_at,
      cancel_at_period_end, source, notes, created_by
    ) values (
      p_company_id, p_plan_id, p_status, v_starts, p_ends_at, v_trial,
      coalesce(p_cancel_at_period_end, false), p_source,
      nullif(trim(coalesce(p_notes, '')), ''), auth.uid()
    ) returning * into v_subscription;
    v_action := 'created';
  else
    update public.company_subscriptions set
      plan_id = p_plan_id,
      status = p_status,
      starts_at = v_starts,
      ends_at = p_ends_at,
      trial_ends_at = v_trial,
      cancel_at_period_end = coalesce(p_cancel_at_period_end, false),
      source = p_source,
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      updated_at = now()
    where id = v_existing.id
    returning * into v_subscription;
    v_action := case when v_existing.status is distinct from v_subscription.status
      then 'status_changed' else 'updated' end;
  end if;

  insert into public.subscription_events (
    subscription_id, company_id, action, from_status, to_status, metadata, actor_user_id
  ) values (
    v_subscription.id, v_subscription.company_id, v_action,
    v_existing.status, v_subscription.status,
    jsonb_build_object(
      'planId', v_subscription.plan_id,
      'source', v_subscription.source,
      'cancelAtPeriodEnd', v_subscription.cancel_at_period_end
    ),
    auth.uid()
  );

  insert into public.audit_logs (
    company_id, actor_user_id, action, entity_type, entity_id, severity, before, after
  ) values (
    p_company_id, auth.uid(), 'billing.subscription_saved', 'company_subscription',
    v_subscription.id::text, 'warning',
    case when v_existing.id is null then null else to_jsonb(v_existing) end,
    jsonb_build_object(
      'status', v_subscription.status,
      'planId', v_subscription.plan_id,
      'startsAt', v_subscription.starts_at,
      'endsAt', v_subscription.ends_at,
      'trialEndsAt', v_subscription.trial_ends_at
    )
  );

  return v_subscription;
end;
$$;

-- ------------------------------- سجل المدفوعات ------------------------------

create or replace function public.record_subscription_payment(
  p_company_id uuid,
  p_subscription_id uuid,
  p_status text,
  p_amount_cents bigint,
  p_currency text,
  p_due_at timestamptz,
  p_paid_at timestamptz,
  p_provider text,
  p_provider_ref text,
  p_client_ref text,
  p_notes text
) returns public.subscription_payments
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_company public.companies;
  v_subscription public.company_subscriptions;
  v_payment public.subscription_payments;
  v_currency text := upper(trim(coalesce(p_currency, 'SAR')));
begin
  if not app.is_platform_owner() then
    raise exception 'إدارة المدفوعات متاحة لمالك المنصة فقط' using errcode = '42501';
  end if;
  if not app.payments_enabled() then
    raise exception 'تحصيل المدفوعات معطّل من إعدادات المنصة' using errcode = '22023';
  end if;
  if p_status not in ('pending', 'processing', 'paid', 'failed', 'refunded', 'void') then
    raise exception 'حالة الدفع غير صالحة' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents < 0 then
    raise exception 'مبلغ الدفع غير صالح' using errcode = '22023';
  end if;
  if v_currency !~ '^[A-Z]{3,8}$' then
    raise exception 'رمز العملة غير صالح' using errcode = '22023';
  end if;
  select * into v_company from public.companies where id = p_company_id;
  if v_company.id is null or v_company.deleted_at is not null then
    raise exception 'المنشأة غير موجودة أو محذوفة' using errcode = '22023';
  end if;
  if p_subscription_id is not null then
    select * into v_subscription from public.company_subscriptions
    where id = p_subscription_id and company_id = p_company_id;
    if v_subscription.id is null then
      raise exception 'الاشتراك لا يتبع هذه المنشأة' using errcode = '22023';
    end if;
  end if;

  if p_client_ref is not null and length(trim(p_client_ref)) > 0 then
    select * into v_payment from public.subscription_payments
    where company_id = p_company_id and client_ref = trim(p_client_ref);
    if v_payment.id is not null then
      return v_payment;
    end if;
  end if;

  insert into public.subscription_payments (
    company_id, subscription_id, status, amount_cents, currency,
    due_at, paid_at, provider, provider_ref, client_ref, notes, created_by
  ) values (
    p_company_id, p_subscription_id, p_status, p_amount_cents, v_currency,
    p_due_at, p_paid_at, nullif(trim(coalesce(p_provider, '')), ''),
    nullif(trim(coalesce(p_provider_ref, '')), ''),
    nullif(trim(coalesce(p_client_ref, '')), ''),
    nullif(trim(coalesce(p_notes, '')), ''), auth.uid()
  ) returning * into v_payment;

  if p_subscription_id is not null then
    insert into public.subscription_events (
      subscription_id, company_id, action, from_status, to_status, metadata, actor_user_id
    ) values (
      p_subscription_id, p_company_id, 'payment_recorded', v_subscription.status, v_subscription.status,
      jsonb_build_object('paymentId', v_payment.id, 'paymentStatus', v_payment.status,
                         'amountCents', v_payment.amount_cents, 'currency', v_payment.currency),
      auth.uid()
    );
  end if;

  insert into public.audit_logs (
    company_id, actor_user_id, action, entity_type, entity_id, severity, after
  ) values (
    p_company_id, auth.uid(), 'billing.payment_recorded', 'subscription_payment',
    v_payment.id::text, 'warning',
    jsonb_build_object('status', v_payment.status, 'amountCents', v_payment.amount_cents,
                       'currency', v_payment.currency, 'subscriptionId', v_payment.subscription_id)
  );

  return v_payment;
end;
$$;

create or replace function public.update_subscription_payment(
  p_payment_id uuid,
  p_status text,
  p_paid_at timestamptz,
  p_notes text
) returns public.subscription_payments
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_payment public.subscription_payments;
  v_before public.subscription_payments;
begin
  if not app.is_platform_owner() then
    raise exception 'إدارة المدفوعات متاحة لمالك المنصة فقط' using errcode = '42501';
  end if;
  if not app.payments_enabled() then
    raise exception 'تحصيل المدفوعات معطّل من إعدادات المنصة' using errcode = '22023';
  end if;
  if p_status not in ('pending', 'processing', 'paid', 'failed', 'refunded', 'void') then
    raise exception 'حالة الدفع غير صالحة' using errcode = '22023';
  end if;
  select * into v_before from public.subscription_payments where id = p_payment_id for update;
  if v_before.id is null then
    raise exception 'سجل الدفع غير موجود' using errcode = '22023';
  end if;

  update public.subscription_payments set
    status = p_status,
    paid_at = p_paid_at,
    notes = nullif(trim(coalesce(p_notes, '')), ''),
    updated_at = now()
  where id = p_payment_id
  returning * into v_payment;

  if v_payment.subscription_id is not null then
    insert into public.subscription_events (
      subscription_id, company_id, action, from_status, to_status, metadata, actor_user_id
    ) values (
      v_payment.subscription_id, v_payment.company_id, 'payment_updated', null, null,
      jsonb_build_object('paymentId', v_payment.id, 'paymentStatus', v_payment.status,
                         'previousStatus', v_before.status),
      auth.uid()
    );
  end if;

  insert into public.audit_logs (
    company_id, actor_user_id, action, entity_type, entity_id, severity, before, after
  ) values (
    v_payment.company_id, auth.uid(), 'billing.payment_updated', 'subscription_payment',
    v_payment.id::text, 'warning',
    jsonb_build_object('status', v_before.status),
    jsonb_build_object('status', v_payment.status, 'paidAt', v_payment.paid_at)
  );

  return v_payment;
end;
$$;

-- ------------------------------ دعوة المسؤول -------------------------------

create or replace function public.create_company_invite(
  p_company_id uuid,
  p_email text,
  p_role_id uuid,
  p_expires_hours integer
) returns jsonb
  language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare
  v_company public.companies;
  v_role public.roles;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_hours integer := coalesce(p_expires_hours, 168);
  v_token text;
  v_invite public.company_invites;
begin
  if not app.is_platform_owner() then
    raise exception 'دعوة مسؤول المنشأة متاحة لمالك المنصة فقط' using errcode = '42501';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'البريد الإلكتروني غير صالح' using errcode = '22023';
  end if;
  if v_hours < 1 or v_hours > 720 then
    raise exception 'صلاحية الدعوة يجب أن تكون بين ساعة و720 ساعة' using errcode = '22023';
  end if;
  select * into v_company from public.companies where id = p_company_id;
  if v_company.id is null or v_company.deleted_at is not null then
    raise exception 'المنشأة غير موجودة أو محذوفة' using errcode = '22023';
  end if;
  if v_company.status <> 'active' then
    raise exception 'لا يمكن دعوة مسؤول إلى منشأة غير نشطة' using errcode = '22023';
  end if;

  if p_role_id is null then
    select * into v_role from public.roles
    where company_id = p_company_id and key = 'company_admin' and deleted_at is null
    limit 1;
  else
    select * into v_role from public.roles
    where id = p_role_id and company_id = p_company_id and deleted_at is null;
  end if;
  if v_role.id is null or v_role.is_platform_role then
    raise exception 'دور المسؤول غير صالح لهذه المنشأة' using errcode = '22023';
  end if;

  update public.company_invites
  set status = 'revoked'
  where company_id = p_company_id and lower(email) = v_email and status = 'pending';

  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.company_invites (
    company_id, email, role_id, token_hash, status, expires_at, created_by
  ) values (
    p_company_id, v_email, v_role.id, encode(digest(v_token, 'sha256'), 'hex'),
    'pending', now() + make_interval(hours => v_hours), auth.uid()
  ) returning * into v_invite;

  insert into public.audit_logs (
    company_id, actor_user_id, action, entity_type, entity_id, severity, after
  ) values (
    p_company_id, auth.uid(), 'company.invite_created', 'company_invite',
    v_invite.id::text, 'warning',
    jsonb_build_object('roleId', v_role.id, 'roleKey', v_role.key, 'expiresAt', v_invite.expires_at)
  );

  -- الرمز الصريح يُعاد مرة واحدة فقط للمالك ولا يُخزَّن في قاعدة البيانات.
  return jsonb_build_object(
    'inviteId', v_invite.id,
    'token', v_token,
    'expiresAt', v_invite.expires_at
  );
end;
$$;

create or replace function public.accept_company_invite(p_token text)
  returns jsonb
  language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_invite public.company_invites;
  v_company public.companies;
  v_role public.roles;
  v_membership public.memberships;
  v_existing public.memberships;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if p_token is null or length(trim(p_token)) < 16 then
    raise exception 'رابط الدعوة غير صالح' using errcode = '22023';
  end if;

  select * into v_invite from public.company_invites
  where token_hash = encode(digest(trim(p_token), 'sha256'), 'hex')
  for update;
  if v_invite.id is null then
    raise exception 'رابط الدعوة غير صالح أو منتهي' using errcode = '22023';
  end if;

  if v_invite.status = 'accepted' then
    if v_invite.accepted_by = v_user then
      select * into v_membership from public.memberships
      where company_id = v_invite.company_id and user_id = v_user;
      if v_membership.id is not null then
        select * into v_company from public.companies where id = v_invite.company_id;
        select * into v_role from public.roles where id = v_invite.role_id;
        return jsonb_build_object(
          'membershipId', v_membership.id,
          'companyId', v_company.id,
          'companyName', v_company.name,
          'roleKey', coalesce(v_role.key, '')
        );
      end if;
    end if;
    raise exception 'تم استخدام رابط الدعوة مسبقًا' using errcode = '22023';
  end if;
  if v_invite.status <> 'pending' then
    raise exception 'رابط الدعوة ملغى أو غير صالح' using errcode = '22023';
  end if;
  if v_invite.expires_at <= now() then
    update public.company_invites set status = 'expired' where id = v_invite.id;
    raise exception 'انتهت صلاحية رابط الدعوة. اطلب دعوة جديدة.' using errcode = '22023';
  end if;

  select lower(email) into v_email from auth.users where id = v_user;
  if v_email is null or v_email <> lower(v_invite.email) then
    raise exception 'رابط الدعوة مخصص لبريد إلكتروني آخر. سجّل الدخول بالبريد المدعو.' using errcode = '42501';
  end if;
  select * into v_company from public.companies where id = v_invite.company_id;
  if v_company.id is null or v_company.deleted_at is not null or v_company.status <> 'active' then
    raise exception 'المنشأة غير متاحة لقبول الدعوة حاليًا' using errcode = '22023';
  end if;
  select * into v_role from public.roles
  where id = v_invite.role_id and company_id = v_invite.company_id and deleted_at is null;
  if v_role.id is null or v_role.is_platform_role then
    raise exception 'الدور المرتبط بالدعوة لم يعد صالحًا' using errcode = '22023';
  end if;

  insert into public.profiles (id, email, full_name, status)
  values (v_user, v_email, split_part(v_email, '@', 1), 'active')
  on conflict (id) do update set email = excluded.email, updated_at = now();

  select * into v_existing from public.memberships
  where company_id = v_invite.company_id and user_id = v_user for update;

  if v_existing.id is null then
    insert into public.memberships (
      company_id, user_id, job_title, status, is_company_owner, joined_at
    ) values (
      v_invite.company_id, v_user, v_role.name, 'active',
      (v_role.key = 'company_admin'), now()
    ) returning * into v_membership;
  else
    update public.memberships set
      status = 'active',
      deleted_at = null,
      deleted_by = null,
      deleted_reason = null,
      deleted_scope_type = null,
      deleted_scope_id = null,
      ended_at = null,
      joined_at = coalesce(joined_at, now()),
      is_company_owner = is_company_owner or (v_role.key = 'company_admin'),
      updated_at = now()
    where id = v_existing.id
    returning * into v_membership;
  end if;

  insert into public.membership_roles (membership_id, role_id, assigned_by)
  values (v_membership.id, v_role.id, auth.uid())
  on conflict (membership_id, role_id) do nothing;

  update public.company_invites set
    status = 'accepted',
    accepted_by = v_user,
    accepted_at = now()
  where id = v_invite.id;

  insert into public.notifications (company_id, recipient_user_id, type, title, body, payload)
  values (
    v_invite.company_id, v_user, 'membership.added', 'تم ربطك بالمنشأة',
    v_company.name, jsonb_build_object('membershipId', v_membership.id)
  );

  insert into public.audit_logs (
    company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after
  ) values (
    v_invite.company_id, v_user, v_membership.id, 'company.invite_accepted',
    'membership', v_membership.id::text, 'warning',
    jsonb_build_object('inviteId', v_invite.id, 'roleId', v_role.id, 'roleKey', v_role.key)
  );

  return jsonb_build_object(
    'membershipId', v_membership.id,
    'companyId', v_company.id,
    'companyName', v_company.name,
    'roleKey', v_role.key
  );
end;
$$;

-- ---------------------------- التسجيل الذاتي للمنشأة -------------------------

create or replace function public.create_company_self_service(
  p_name text,
  p_slug text,
  p_time_zone text,
  p_locale text,
  p_currency text,
  p_request_id text
) returns public.companies
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_request public.registration_requests;
  v_request_id text := trim(coalesce(p_request_id, ''));
  v_name text := trim(coalesce(p_name, ''));
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_company public.companies;
  v_membership uuid;
  v_settings public.platform_settings;
  v_plan public.subscription_plans;
  v_subscription public.company_subscriptions;
  v_trial_days integer;
  v_status text;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if length(v_request_id) < 8 or length(v_request_id) > 120 then
    raise exception 'معرّف الطلب غير صالح' using errcode = '22023';
  end if;

  -- idempotency: نفس الطلب لا ينشئ منشأة ثانية حتى لو أعيد الإرسال.
  insert into public.registration_requests (user_id, request_id, status)
  values (v_user, v_request_id, 'processing')
  on conflict (user_id, request_id) do nothing
  returning * into v_request;

  if v_request.id is null then
    select * into v_request from public.registration_requests
    where user_id = v_user and request_id = v_request_id for update;
    if v_request.id is null then
      raise exception 'تعذّر تثبيت طلب التسجيل. أعد المحاولة.' using errcode = '40001';
    end if;
    if v_request.status = 'completed' and v_request.company_id is not null then
      select * into v_company from public.companies where id = v_request.company_id;
      return v_company;
    end if;
    raise exception 'طلب التسجيل قيد المعالجة. انتظر لحظات ثم أعد المحاولة.' using errcode = '23505';
  end if;

  if not app.self_registration_enabled() then
    raise exception 'التسجيل الذاتي للمنشآت معطّل من إدارة المنصة' using errcode = '42501';
  end if;
  if length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'اسم المنشأة يجب أن يكون بين حرفين و120 حرفًا' using errcode = '22023';
  end if;
  if v_slug !~ '^[a-z0-9-]{2,40}$' then
    raise exception 'معرّف المنشأة يجب أن يكون أحرفًا إنجليزية صغيرة وأرقامًا وشرطات' using errcode = '22023';
  end if;
  if exists (select 1 from public.companies where slug = v_slug) then
    raise exception 'معرّف المنشأة مستخدم مسبقًا' using errcode = '23505';
  end if;

  select lower(email) into v_email from auth.users where id = v_user;
  insert into public.profiles (id, email, full_name, status)
  values (
    v_user, coalesce(v_email, ''), coalesce(nullif(split_part(coalesce(v_email, ''), '@', 1), ''), 'مسؤول المنشأة'), 'active'
  )
  on conflict (id) do update set email = excluded.email, updated_at = now();

  insert into public.companies (
    name, slug, status, time_zone, locale, currency, settings, limits, created_by
  ) values (
    v_name, v_slug, 'active', coalesce(p_time_zone, 'Asia/Riyadh'),
    coalesce(p_locale, 'ar'), p_currency,
    '{}'::jsonb,
    jsonb_build_object('maxBrands', null, 'maxBranches', null, 'maxMembers', null, 'maxStorageBytes', null),
    v_user
  ) returning * into v_company;

  insert into public.memberships (
    company_id, user_id, job_title, status, is_company_owner, joined_at
  ) values (
    v_company.id, v_user, 'مسؤول المنشأة', 'active', true, now()
  ) returning id into v_membership;

  perform app.seed_company_defaults(v_company.id, v_user, v_membership);

  select * into v_settings from public.platform_settings where id = 'platform';
  if coalesce(v_settings.subscriptions_enabled, false) and v_settings.default_plan_id is not null then
    select * into v_plan from public.subscription_plans
    where id = v_settings.default_plan_id and is_active;
    if v_plan.id is not null then
      v_trial_days := coalesce(nullif(v_plan.trial_days, 0), nullif(v_settings.default_trial_days, 0), 0);
      v_status := case when v_trial_days > 0 then 'trialing' else 'pending' end;
      insert into public.company_subscriptions (
        company_id, plan_id, status, starts_at, ends_at, trial_ends_at,
        cancel_at_period_end, source, notes, created_by
      ) values (
        v_company.id, v_plan.id, v_status, now(), null,
        case when v_trial_days > 0 then now() + make_interval(days => v_trial_days) else null end,
        false, 'self_service', 'اشتراك تجريبي أُنشئ عند التسجيل الذاتي', v_user
      ) returning * into v_subscription;

      insert into public.subscription_events (
        subscription_id, company_id, action, from_status, to_status, metadata, actor_user_id
      ) values (
        v_subscription.id, v_company.id, 'created', null, v_subscription.status,
        jsonb_build_object('planId', v_plan.id, 'source', 'self_service'), v_user
      );
    end if;
  end if;

  update public.registration_requests set
    status = 'completed',
    company_id = v_company.id,
    updated_at = now()
  where id = v_request.id;

  insert into public.audit_logs (
    company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after
  ) values (
    v_company.id, v_user, v_membership, 'company.self_registered', 'company',
    v_company.id::text, 'warning',
    jsonb_build_object('name', v_company.name, 'slug', v_company.slug, 'requestId', v_request_id)
  );

  return v_company;
end;
$$;

-- ---------------------------------- RLS ------------------------------------

alter table public.platform_settings enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.company_subscriptions enable row level security;
alter table public.subscription_events enable row level security;
alter table public.subscription_payments enable row level security;
alter table public.company_invites enable row level security;
alter table public.registration_requests enable row level security;

drop policy if exists platform_settings_select on public.platform_settings;
create policy platform_settings_select on public.platform_settings
  for select to authenticated using (app.is_platform_owner());

drop policy if exists subscription_plans_select on public.subscription_plans;
create policy subscription_plans_select on public.subscription_plans
  for select to authenticated using (app.is_platform_owner());

drop policy if exists company_subscriptions_select on public.company_subscriptions;
create policy company_subscriptions_select on public.company_subscriptions
  for select to authenticated using (app.is_platform_owner() or app.is_member(company_id));

drop policy if exists subscription_events_select on public.subscription_events;
create policy subscription_events_select on public.subscription_events
  for select to authenticated using (app.is_platform_owner() or app.is_member(company_id));

drop policy if exists subscription_payments_select on public.subscription_payments;
create policy subscription_payments_select on public.subscription_payments
  for select to authenticated using (app.is_platform_owner() or app.is_member(company_id));

-- الدعوات وطلبات التسجيل تُقرأ وتُكتب عبر RPC فقط؛ لا سياسات قراءة مباشرة.

grant select on public.platform_settings to authenticated;
grant select on public.subscription_plans to authenticated;
grant select on public.company_subscriptions to authenticated;
grant select on public.subscription_events to authenticated;
grant select on public.subscription_payments to authenticated;

grant execute on function public.get_platform_operations_settings() to authenticated;
grant execute on function public.set_platform_operations_settings(boolean, boolean, boolean, integer, uuid) to authenticated;
grant execute on function public.upsert_subscription_plan(uuid, text, text, text, bigint, text, text, integer, jsonb, boolean, integer) to authenticated;
grant execute on function public.upsert_company_subscription(uuid, uuid, text, timestamptz, timestamptz, timestamptz, boolean, text, text) to authenticated;
grant execute on function public.record_subscription_payment(uuid, uuid, text, bigint, text, timestamptz, timestamptz, text, text, text, text) to authenticated;
grant execute on function public.update_subscription_payment(uuid, text, timestamptz, text) to authenticated;
grant execute on function public.create_company_invite(uuid, text, uuid, integer) to authenticated;
grant execute on function public.accept_company_invite(text) to authenticated;
grant execute on function public.create_company_self_service(text, text, text, text, text, text) to authenticated;
grant execute on function public.bootstrap_status() to anon, authenticated;

-- دالة تهيئة داخلية تُستدعى من دوال SECURITY DEFINER فقط، ولا تُتاح للعملاء.
revoke all on function app.seed_company_defaults(uuid, uuid, uuid) from public, anon, authenticated;


-- ===== 20260101001800_membership_and_platform_profiles.sql =====
-- 0018: فصل ملف المنشأة عن ملف الحساب وإضافة مشغلي المنصة المفوضين.
-- لا يُحذف أو يُعدّل ملف الحساب العالمي؛ تُنسخ بيانات البداية مرة واحدة لكل عضوية.
create table if not exists public.membership_profiles (
  id uuid primary key,
  membership_id uuid not null unique references public.memberships(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  full_name text not null default '',
  phone text,
  avatar_data_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, user_id)
);
insert into public.membership_profiles (id,membership_id,user_id,company_id,full_name,phone,avatar_data_url)
select m.id,m.id,m.user_id,m.company_id,coalesce(nullif(p.full_name,''), split_part(p.email,'@',1)),p.phone,p.avatar_data_url
from public.memberships m join public.profiles p on p.id=m.user_id
where not exists (select 1 from public.platform_owners po where po.user_id=m.user_id and po.revoked_at is null)
on conflict (membership_id) do nothing;

create table if not exists public.platform_members (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active','suspended')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.platform_member_permissions (
  user_id uuid not null references public.platform_members(user_id) on delete cascade,
  permission_key text not null check (permission_key in (
    'platform.company.manage','platform.user.manage','platform.role.manage',
    'platform.settings.manage','platform.module.manage','platform.audit.view'
  )),
  created_at timestamptz not null default now(),
  primary key (user_id, permission_key)
);

alter table public.membership_profiles enable row level security;
alter table public.platform_members enable row level security;
alter table public.platform_member_permissions enable row level security;
drop policy if exists membership_profiles_read on public.membership_profiles;
create policy membership_profiles_read on public.membership_profiles for select to authenticated using (
  app.is_member(company_id) and exists (select 1 from public.memberships m where m.id=membership_profiles.membership_id and m.status='active')
);
drop policy if exists membership_profiles_insert on public.membership_profiles;
create policy membership_profiles_insert on public.membership_profiles for insert to authenticated with check (
  user_id=auth.uid() and id=membership_id and app.is_member(membership_profiles.company_id) and exists (select 1 from public.memberships m where m.id=membership_profiles.membership_id and m.user_id=auth.uid() and m.company_id=membership_profiles.company_id)
);
drop policy if exists membership_profiles_update on public.membership_profiles;
create policy membership_profiles_update on public.membership_profiles for update to authenticated using (
  user_id=auth.uid() and app.is_member(company_id)
) with check (user_id=auth.uid() and app.is_member(company_id));
drop policy if exists platform_members_self on public.platform_members;
create policy platform_members_self on public.platform_members for select to authenticated using (user_id=auth.uid() or app.is_platform_owner());
drop policy if exists platform_permissions_self on public.platform_member_permissions;
create policy platform_permissions_self on public.platform_member_permissions for select to authenticated using (user_id=auth.uid() or app.is_platform_owner());

create or replace function app.has_platform_permission(p_permission text) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.is_platform_owner() or exists (
    select 1 from public.platform_members pm join public.platform_member_permissions pp using(user_id)
    where pm.user_id=auth.uid() and pm.status='active' and pp.permission_key=p_permission
  );
$$;
create or replace function app.has_permission(p_company uuid, p_permission text) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.is_platform_owner()
    or (p_permission like 'platform.%' and app.has_platform_permission(p_permission))
    or exists (
      select 1 from public.memberships m
      join public.membership_roles mr on mr.membership_id=m.id and (mr.expires_at is null or mr.expires_at>now())
      join public.roles r on r.id=mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id=r.id
      where m.user_id=auth.uid() and m.company_id=p_company and m.status='active' and rp.permission_key=p_permission
    );
$$;

drop function if exists public.company_member_profiles(uuid);
create function public.company_member_profiles(p_company_id uuid)
  returns table (membership_id uuid,user_id uuid,full_name text,phone text,avatar_data_url text)
  language sql stable security definer set search_path=public,app,pg_temp as $$
  select mp.membership_id,mp.user_id,mp.full_name,mp.phone,mp.avatar_data_url
  from public.membership_profiles mp
  join public.memberships m on m.id=mp.membership_id and m.status='active'
  where mp.company_id=p_company_id and app.is_member(p_company_id)
  order by mp.full_name;
$$;
grant execute on function public.company_member_profiles(uuid) to authenticated;

create or replace function public.company_member_emails(p_company_id uuid)
  returns table (membership_id uuid,email text)
  language plpgsql stable security definer set search_path=public,app,pg_temp as $$
begin
  if not app.is_member(p_company_id) or not app.has_permission(p_company_id,'user.view') then
    raise exception 'يتطلب عرض البريد صلاحية عرض المستخدمين' using errcode='42501';
  end if;
  return query select m.id,p.email from public.memberships m join public.profiles p on p.id=m.user_id
    where m.company_id=p_company_id and m.status='active';
end; $$;
grant execute on function public.company_member_emails(uuid) to authenticated;

create or replace function public.list_platform_members() returns jsonb
 language plpgsql stable security definer set search_path=public,app,pg_temp as $$
begin
 if not app.is_platform_owner() then raise exception 'يتطلب مالك المنصة' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('user_id',pm.user_id,'email',p.email,'full_name',p.full_name,'status',pm.status,
   'permissions',coalesce((select jsonb_agg(pp.permission_key) from public.platform_member_permissions pp where pp.user_id=pm.user_id),'[]'::jsonb)))
   from public.platform_members pm join public.profiles p on p.id=pm.user_id),'[]'::jsonb);
end; $$;
create or replace function public.save_platform_member(p_email text,p_permissions text[]) returns jsonb
 language plpgsql security definer set search_path=public,app,pg_temp as $$
declare v_user uuid; v_bad integer;
begin
 if not app.is_platform_owner() then raise exception 'يتطلب مالك المنصة' using errcode='42501'; end if;
 if exists(select 1 from unnest(coalesce(p_permissions,'{}')) x where x not in
  ('platform.company.manage','platform.user.manage','platform.role.manage','platform.settings.manage','platform.module.manage','platform.audit.view')) then
  raise exception 'صلاحية منصة غير قابلة للتفويض' using errcode='22023'; end if;
 select id into v_user from public.profiles where lower(email)=lower(trim(p_email));
 if v_user is null then raise exception 'لا يوجد حساب بهذا البريد؛ يجب أن يسجل المستخدم حسابًا أولًا' using errcode='P0001'; end if;
 insert into public.platform_members(user_id,status,created_by) values(v_user,'active',auth.uid())
 on conflict(user_id) do update set status='active',updated_at=now();
 delete from public.platform_member_permissions where user_id=v_user;
 insert into public.platform_member_permissions(user_id,permission_key) select v_user,x from unnest(coalesce(p_permissions,'{}')) x on conflict do nothing;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,severity,after)
 values(auth.uid(),'platform.member_permissions_updated','platform_member',v_user::text,'warning',jsonb_build_object('permissions',p_permissions));
 return jsonb_build_object('ok',true);
end; $$;
create or replace function public.remove_platform_member(p_user_id uuid) returns jsonb
 language plpgsql security definer set search_path=public,app,pg_temp as $$
begin
 if not app.is_platform_owner() then raise exception 'يتطلب مالك المنصة' using errcode='42501'; end if;
 if p_user_id=auth.uid() then raise exception 'لا يمكنك إزالة صلاحياتك بنفسك' using errcode='22023'; end if;
 delete from public.platform_members where user_id=p_user_id;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,severity)
 values(auth.uid(),'platform.member_removed','platform_member',p_user_id::text,'warning');
 return jsonb_build_object('ok',true);
end; $$;
grant execute on function public.list_platform_members() to authenticated;
grant execute on function public.save_platform_member(text,text[]) to authenticated;
grant execute on function public.remove_platform_member(uuid) to authenticated;


-- إرجاع الصلاحيات المفوضة في نفس لقطة الوصول، مع الإبقاء على علامة المالك مستقلة.
create or replace function public.my_access_context(p_company_id uuid default null)
  returns jsonb
  language plpgsql stable security definer
  set search_path = public, app, pg_temp
as $$
declare
  v_is_owner boolean := app.is_platform_owner();
  v_membership uuid;
  v_primary_branch uuid;
  v_permissions text[] := '{}';
  v_platform_permissions text[] := '{}';
  v_branch_ids uuid[] := '{}';
  v_brand_ids uuid[] := '{}';
  v_direct_brand_ids uuid[] := '{}';
  v_membership_ids uuid[] := '{}';
  v_supervised uuid[] := '{}';
  v_company_wide boolean := false;
  v_has_scopes boolean := false;
  v_all_brands boolean := false;
  v_primary_branch_scope boolean := false;
  v_supervised_scope boolean := false;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  v_membership := app.membership_id(p_company_id);

  if v_is_owner then
    v_permissions := array(select distinct 'platform.' || x from unnest(array[
      'company.manage','user.manage','role.manage','settings.manage','module.manage','audit.view','owner.manage'
    ]) as x);
  end if;

  if v_is_owner then
    v_platform_permissions := array(select distinct 'platform.' || x from unnest(array['company.manage','user.manage','role.manage','settings.manage','module.manage','audit.view','owner.manage']) as x);
  else
    v_platform_permissions := coalesce((select array_agg(pp.permission_key) from public.platform_members pm join public.platform_member_permissions pp using(user_id) where pm.user_id=auth.uid() and pm.status='active'), '{}');
    v_permissions := v_permissions || v_platform_permissions;
  end if;

  if v_membership is not null then
    v_permissions := v_permissions || array(
      select distinct rp.permission_key
      from public.membership_roles mr
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id = r.id
      where mr.membership_id = v_membership
        and (mr.expires_at is null or mr.expires_at > now())
    );

    select m.primary_branch_id into v_primary_branch
    from public.memberships m
    where m.id = v_membership;

    v_supervised := coalesce((
      select array_agg(distinct sr.subordinate_membership_id)
      from public.supervision_relations sr
      where sr.supervisor_membership_id = v_membership
        and sr.ends_at is null
    ), '{}');

    with scopes as (
      select rs.scope_type, rs.target_id
      from public.role_scopes rs
      join public.membership_roles mr on mr.role_id = rs.role_id
      where mr.membership_id = v_membership
      union
      select g.scope_type, g.target_id
      from public.membership_access_grants g
      where g.membership_id = v_membership and g.revoked_at is null
    )
    select
      count(*) > 0,
      coalesce(bool_or(scope_type = 'company'), false),
      coalesce(array_agg(distinct target_id) filter (
        where scope_type = 'branch' and target_id is not null), '{}'),
      coalesce(array_agg(distinct target_id) filter (
        where scope_type = 'brand' and target_id is not null), '{}'),
      coalesce(bool_or(scope_type = 'brand' and target_id is null), false),
      coalesce(bool_or(scope_type = 'branch' and target_id is null), false),
      coalesce(bool_or(scope_type = 'supervised'), false)
    into v_has_scopes, v_company_wide, v_branch_ids, v_brand_ids,
         v_all_brands, v_primary_branch_scope, v_supervised_scope
    from scopes;

    if v_supervised_scope then
      v_membership_ids := v_membership_ids || v_supervised;
    end if;

    if v_primary_branch_scope and v_primary_branch is not null then
      v_branch_ids := v_branch_ids || v_primary_branch;
    end if;

    if v_all_brands then
      v_brand_ids := v_brand_ids || coalesce((
        select array_agg(b.id)
        from public.brands b
        where b.company_id = p_company_id and b.deleted_at is null
      ), '{}');
    end if;

    -- نحفظ العلامات الممنوحة صراحةً قبل إضافة العلامات المكتسبة من الفروع.
    v_direct_brand_ids := v_brand_ids;

    -- توسيع الفروع إلى العلامات المرتبطة بها (سياق فقط، دون فتح الفروع).
    v_brand_ids := v_brand_ids || coalesce((
      select array_agg(distinct b.brand_id)
      from public.branches b
      where b.id = any(v_branch_ids) and b.brand_id is not null
    ), '{}');
    v_brand_ids := v_brand_ids || coalesce((
      select array_agg(distinct l.brand_id)
      from public.brand_branch_links l
      where l.branch_id = any(v_branch_ids)
    ), '{}');

    -- توسيع العلامات الممنوحة صراحةً فقط إلى فروعها.
    v_branch_ids := v_branch_ids || coalesce((
      select array_agg(distinct b.id)
      from public.branches b
      where b.brand_id = any(v_direct_brand_ids) and b.deleted_at is null
    ), '{}');
    v_branch_ids := v_branch_ids || coalesce((
      select array_agg(distinct l.branch_id)
      from public.brand_branch_links l
      where l.brand_id = any(v_direct_brand_ids)
    ), '{}');

    v_branch_ids := coalesce((
      select array_agg(distinct x) from unnest(v_branch_ids) as x where x is not null
    ), '{}');
    v_brand_ids := coalesce((
      select array_agg(distinct x) from unnest(v_brand_ids) as x where x is not null
    ), '{}');

    -- لا نطاق محدد = مهام العضوية نفسها فقط.
    if not v_has_scopes then
      v_company_wide := false;
      v_branch_ids := '{}';
      v_brand_ids := '{}';
    end if;

    v_membership_ids := v_membership_ids || v_membership;
  end if;

  return jsonb_build_object(
    'company_id', p_company_id,
    'membership_id', v_membership,
    'is_platform_owner', v_is_owner,
    'platform_permissions', to_jsonb(v_platform_permissions),
    'permissions', to_jsonb(v_permissions),
    'company_wide', v_company_wide,
    'branch_ids', to_jsonb(v_branch_ids),
    'brand_ids', to_jsonb(v_brand_ids),
    'membership_ids', to_jsonb(v_membership_ids),
    'supervised_membership_ids', to_jsonb(v_supervised)
  );
end;
$$;


create or replace function app.seed_membership_profile() returns trigger
 language plpgsql security definer set search_path=public,app,pg_temp as $$
begin
 insert into public.membership_profiles(id,membership_id,user_id,company_id,full_name,phone,avatar_data_url)
 select new.id,new.id,new.user_id,new.company_id,coalesce(nullif(p.full_name,''),split_part(p.email,'@',1)),p.phone,p.avatar_data_url
 from public.profiles p where p.id=new.user_id
 on conflict(membership_id) do nothing;
 return new;
end; $$;
drop trigger if exists memberships_seed_profile on public.memberships;
create trigger memberships_seed_profile after insert on public.memberships
 for each row execute function app.seed_membership_profile();

drop policy if exists companies_select on public.companies;
create policy companies_select on public.companies for select to authenticated using (
 deleted_at is null and (app.is_platform_owner() or app.has_platform_permission('platform.company.manage') or app.company_available(id))
);
drop policy if exists companies_insert on public.companies;
create policy companies_insert on public.companies for insert to authenticated with check (
 app.has_platform_permission('platform.company.manage')
);


-- إنشاء منشأة من لوحة المنصة لا يضيف مشغّل المنصة إلى عضويات العميل.
create or replace function public.create_company(
  p_name text,
  p_slug text,
  p_time_zone text,
  p_locale text,
  p_currency text,
  p_settings jsonb,
  p_limits jsonb,
  p_seed_defaults boolean,
  p_request_id text,
  p_create_owner_membership boolean
) returns public.companies
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_company public.companies;
  v_membership uuid;
  v_role_record record;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if not app.has_platform_permission('platform.company.manage') then
    raise exception 'إنشاء الشركات متاح لمالك المنصة فقط' using errcode = '42501';
  end if;
  if p_slug !~ '^[a-z0-9-]{2,40}$' then
    raise exception 'معرّف الشركة غير صالح' using errcode = '22023';
  end if;

  insert into public.companies (name, slug, status, time_zone, locale, currency, settings, limits, created_by)
  values (p_name, p_slug, 'active', coalesce(p_time_zone, 'Asia/Riyadh'), coalesce(p_locale, 'ar'), p_currency,
          coalesce(p_settings, '{}'::jsonb), coalesce(p_limits, '{}'::jsonb), v_user)
  returning * into v_company;

  if p_create_owner_membership then
    insert into public.memberships (company_id,user_id,job_title,status,is_company_owner,joined_at)
    values (v_company.id,v_user,'مسؤول المنشأة','active',true,now()) returning id into v_membership;
  end if;

  if p_seed_defaults then
    -- أدوار نظامية مطابقة لقوالب الأدوار في التطبيق (7 أدوار، قابلة للتعديل)
    for v_role_record in
      select * from (values
        ('company_admin', 'مدير شركة', 20),
        ('brands_manager', 'مدير فروع', 30),
        ('branch_manager', 'مدير فرع', 40),
        ('hr_supervisor', 'HR', 45),
        ('supervisor', 'مشرف', 50),
        ('worker', 'عامل', 80),
        ('cashier', 'كاشير', 80)
      ) as t(role_key, role_name, prio)
    loop
      insert into public.roles (company_id, key, name, priority, is_system)
      values (v_company.id, v_role_record.role_key, v_role_record.role_name, v_role_record.prio, true);
    end loop;

    -- فئات افتراضية
    insert into public.task_categories (company_id, key, name, kind, is_system, sort_order)
    values (v_company.id, 'work', 'عمل', 'work', true, 10),
           (v_company.id, 'personal', 'شخصية', 'personal', true, 20),
           (v_company.id, 'other', 'مهام أخرى', 'other', true, 30);

    -- وحدات أساسية مفعّلة
    insert into public.company_modules (company_id, module_key, enabled, enabled_at, enabled_by)
    values (v_company.id, 'core_tasks', true, now(), v_user),
           (v_company.id, 'reports', true, now(), v_user),
           (v_company.id, 'attachments', true, now(), v_user);

    -- صلاحيات كل دور (مطابقة لـ DEFAULT_ROLE_BLUEPRINTS في domain/permissions.ts)
    insert into public.role_permissions (role_id, permission_key)
    select r.id, bp.permission_key
    from public.roles r
    join (values
      ('company_admin', 'company.manage'), ('company_admin', 'company.view'),
      ('company_admin', 'company.settings.manage'), ('company_admin', 'brand.manage'),
      ('company_admin', 'branch.manage'), ('company_admin', 'user.view'),
      ('company_admin', 'user.manage'), ('company_admin', 'membership.manage'),
      ('company_admin', 'role.view'), ('company_admin', 'role.manage'),
      ('company_admin', 'supervision.manage'), ('company_admin', 'task.view'),
      ('company_admin', 'task.create'), ('company_admin', 'task.update'),
      ('company_admin', 'task.cancel'), ('company_admin', 'task.assign'),
      ('company_admin', 'task.share'), ('company_admin', 'task.complete'),
      ('company_admin', 'task.review'), ('company_admin', 'task.approve'),
      ('company_admin', 'task.return'), ('company_admin', 'task.reopen'),
      ('company_admin', 'task.template.manage'), ('company_admin', 'task.category.manage'),
      ('company_admin', 'attachment.upload'), ('company_admin', 'attachment.delete'),
      ('company_admin', 'attachment.retention.manage'),
      ('company_admin', 'report.view'), ('company_admin', 'report.export'),
      ('company_admin', 'audit.view'),

      ('brands_manager', 'task.view'), ('brands_manager', 'task.create'),
      ('brands_manager', 'task.update'), ('brands_manager', 'task.assign'),
      ('brands_manager', 'task.complete'), ('brands_manager', 'task.review'),
      ('brands_manager', 'task.approve'), ('brands_manager', 'task.return'),
      ('brands_manager', 'task.cancel'), ('brands_manager', 'attachment.upload'),
      ('brands_manager', 'attachment.delete'), ('brands_manager', 'user.view'),
      ('brands_manager', 'role.view'), ('brands_manager', 'company.view'),
      ('brands_manager', 'report.view'), ('brands_manager', 'report.export'),
      ('brands_manager', 'supervision.manage'),

      ('branch_manager', 'task.view'), ('branch_manager', 'task.create'),
      ('branch_manager', 'task.update'), ('branch_manager', 'task.assign'),
      ('branch_manager', 'task.share'), ('branch_manager', 'task.complete'),
      ('branch_manager', 'task.review'), ('branch_manager', 'task.approve'),
      ('branch_manager', 'task.return'), ('branch_manager', 'task.cancel'),
      ('branch_manager', 'task.template.manage'), ('branch_manager', 'task.category.manage'),
      ('branch_manager', 'attachment.upload'), ('branch_manager', 'attachment.delete'),
      ('branch_manager', 'user.view'), ('branch_manager', 'report.view'),

      ('hr_supervisor', 'task.view'), ('hr_supervisor', 'task.review'),
      ('hr_supervisor', 'user.view'), ('hr_supervisor', 'report.view'),
      ('hr_supervisor', 'report.export'), ('hr_supervisor', 'supervision.manage'),

      ('supervisor', 'task.view'), ('supervisor', 'task.create'),
      ('supervisor', 'task.update'), ('supervisor', 'task.assign'),
      ('supervisor', 'task.share'), ('supervisor', 'task.complete'),
      ('supervisor', 'task.review'), ('supervisor', 'attachment.upload'),
      ('supervisor', 'user.view'), ('supervisor', 'report.view'),

      ('worker', 'task.view'), ('worker', 'task.complete'), ('worker', 'task.review'),
      ('worker', 'attachment.upload'), ('worker', 'attachment.delete'),
      ('cashier', 'task.view'), ('cashier', 'task.complete'), ('cashier', 'task.review'),
      ('cashier', 'attachment.upload'), ('cashier', 'attachment.delete')
    ) as bp(role_key, permission_key) on bp.role_key = r.key
    where r.company_id = v_company.id;

    -- نطاقات الأدوار
    insert into public.role_scopes (role_id, scope_type)
    select r.id, s.scope_type
    from public.roles r
    join (values
      ('company_admin', 'company'),
      ('brands_manager', 'company'),
      ('branch_manager', 'branch'),
      ('hr_supervisor', 'supervised'),
      ('supervisor', 'branch'),
      ('worker', 'self'),
      ('cashier', 'self')
    ) as s(role_key, scope_type) on s.role_key = r.key
    where r.company_id = v_company.id;
    if v_membership is not null then
      insert into public.membership_roles (membership_id,role_id,assigned_by)
      select v_membership,r.id,v_user from public.roles r where r.company_id=v_company.id and r.key='company_admin';
    end if;
  end if;

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after)
  values (v_company.id, v_user, v_membership, 'company.created', 'company', v_company.id::text, 'warning',
          jsonb_build_object('name', v_company.name, 'slug', v_company.slug));

  return v_company;
end;
$$;

-- إبقاء السجلات التاريخية للمالك، مع إنهاء العضوية النشطة كي لا يظهر كموظف أو يكتسب صلاحية شركة.
-- هذا استخدام ترحيل موثوق لمفتاح الحارس الموجود؛ يظل الإعداد محصورًا داخل الكتلة والمعاملة الحالية.
do $$
begin
  perform set_config('app.org_lifecycle_write', 'on', true);
  update public.memberships m
  set status='ended', ended_at=coalesce(m.ended_at,now()), is_company_owner=false, updated_at=now()
  where m.status='active'
    and exists (select 1 from public.platform_owners po where po.user_id=m.user_id and po.revoked_at is null);
end;
$$;


create or replace function public.create_company(
 p_name text,p_slug text,p_time_zone text,p_locale text,p_currency text,
 p_settings jsonb,p_limits jsonb,p_seed_defaults boolean,p_request_id text
) returns public.companies
 language sql security definer set search_path=public,app,pg_temp as $$
 select public.create_company(p_name,p_slug,p_time_zone,p_locale,p_currency,p_settings,p_limits,p_seed_defaults,p_request_id,true);
$$;


-- ===== 20260101001900_platform_member_roles.sql =====
-- 0019: دور وصلاحيات أعضاء فريق المنصة.
-- لا تُمنح ملكية المنصة عبر هذا المسار؛ قائمة الصلاحيات مفحوصة صراحةً.

alter table public.platform_members
  add column if not exists role_name text not null default 'مخصص';

create or replace function public.list_platform_members() returns jsonb
 language plpgsql stable security definer set search_path=public,app,pg_temp as $$
begin
 if not app.is_platform_owner() then raise exception 'يتطلب مالك المنصة' using errcode='42501'; end if;
 return coalesce((
   select jsonb_agg(jsonb_build_object(
     'user_id',pm.user_id,
     'email',p.email,
     'full_name',p.full_name,
     'status',pm.status,
     'role_name',pm.role_name,
     'permissions',coalesce((select jsonb_agg(pp.permission_key) from public.platform_member_permissions pp where pp.user_id=pm.user_id),'[]'::jsonb)
   ))
   from public.platform_members pm
   join public.profiles p on p.id=pm.user_id
 ),'[]'::jsonb);
end; $$;

create or replace function public.save_platform_member_with_role(
 p_email text,
 p_permissions text[],
 p_role_name text
) returns jsonb
 language plpgsql security definer set search_path=public,app,pg_temp as $$
declare
 v_user uuid;
 v_role_name text := nullif(trim(p_role_name),'');
begin
 if not app.is_platform_owner() then
   raise exception 'يتطلب مالك المنصة' using errcode='42501';
 end if;
 if v_role_name is null or length(v_role_name)>60 then
   raise exception 'اسم الدور مطلوب وبحد أقصى 60 حرفًا' using errcode='22023';
 end if;
 if exists(
   select 1 from unnest(coalesce(p_permissions,'{}')) x
   where x not in (
     'platform.company.manage','platform.user.manage','platform.role.manage',
     'platform.settings.manage','platform.module.manage','platform.audit.view'
   )
 ) then
   raise exception 'صلاحية منصة غير قابلة للتفويض' using errcode='22023';
 end if;
 select id into v_user from public.profiles where lower(email)=lower(trim(p_email));
 if v_user is null then
   raise exception 'لا يوجد حساب بهذا البريد' using errcode='P0001';
 end if;
 insert into public.platform_members(user_id,status,created_by,role_name)
 values(v_user,'active',auth.uid(),v_role_name)
 on conflict(user_id) do update
   set status='active',role_name=excluded.role_name,updated_at=now();
 delete from public.platform_member_permissions where user_id=v_user;
 insert into public.platform_member_permissions(user_id,permission_key)
 select v_user,x from unnest(coalesce(p_permissions,'{}')) x
 on conflict do nothing;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,severity,after)
 values(auth.uid(),'platform.member_permissions_updated','platform_member',v_user::text,'warning',
   jsonb_build_object('role_name',v_role_name,'permissions',coalesce(p_permissions,'{}')));
 return jsonb_build_object('ok',true,'user_id',v_user,'role_name',v_role_name);
end; $$;

grant execute on function public.list_platform_members() to authenticated;
grant execute on function public.save_platform_member_with_role(text,text[],text) to authenticated;


-- ===== 20260101002000_organization_contact_identity.sql =====
-- هوية مستقلة لكل مستوى تنظيمي: المنشأة، العلامة التجارية، والفرع.
-- IF NOT EXISTS يجعل الترحيل آمنًا إذا كانت بعض الأعمدة أُنشئت مسبقًا يدويًا.

alter table public.companies
  add column if not exists phone text;

alter table public.brands
  add column if not exists phone text;

alter table public.branches
  add column if not exists phone text,
  add column if not exists logo_attachment_id uuid,
  add column if not exists inherit_brand_logo boolean not null default false;

update public.branches
set inherit_brand_logo = false
where inherit_brand_logo is null;

alter table public.branches
  alter column inherit_brand_logo set default false,
  alter column inherit_brand_logo set not null;

comment on column public.companies.phone is 'رقم التواصل الخاص بالمنشأة، مستقل عن أرقام ملفات الأعضاء.';
comment on column public.brands.phone is 'رقم التواصل الخاص بالعلامة التجارية.';
comment on column public.branches.phone is 'رقم التواصل الخاص بالفرع.';
comment on column public.branches.logo_attachment_id is 'معرّف مرفق شعار الفرع عند عدم توريث شعار العلامة.';
comment on column public.branches.inherit_brand_logo is 'عند التفعيل يستخدم الفرع شعار العلامة المرتبطة به.';


-- ===== 20260101002100_platform_emergency_support.sql =====
-- 0021: وصول طارئ صريح لمالك المنصة دون إنشاء عضوية أو انتحال موظف.
-- الجلسة لا تنتهي تلقائيًا؛ تنتهي فقط بطلب مالك المنصة. لا تظهر عمليات الدعم
-- لأعضاء المنشأة ولا تُرسل عنها إشعارات؛ يُحفظ أثرها في سجل محمي للمالك.

create table if not exists public.platform_support_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id),
  company_id uuid not null references public.companies(id),
  reason text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  check (ended_at is null or ended_at >= started_at)
);
create unique index if not exists platform_support_one_active_session_per_owner
  on public.platform_support_sessions(owner_user_id) where ended_at is null;
create index if not exists platform_support_company_idx
  on public.platform_support_sessions(company_id, started_at desc);
alter table public.platform_support_sessions enable row level security;
revoke all on public.platform_support_sessions from anon, authenticated;

create table if not exists public.platform_support_audit (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.platform_support_sessions(id) on delete set null,
  owner_user_id uuid not null references auth.users(id),
  company_id uuid not null references public.companies(id),
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists platform_support_audit_company_time_idx
  on public.platform_support_audit(company_id, created_at desc);
create index if not exists platform_support_audit_owner_time_idx
  on public.platform_support_audit(owner_user_id, created_at desc);
alter table public.platform_support_audit enable row level security;
drop policy if exists platform_support_audit_owner_read on public.platform_support_audit;
create policy platform_support_audit_owner_read on public.platform_support_audit
  for select to authenticated using (app.is_platform_owner() and owner_user_id = auth.uid());
revoke all on public.platform_support_audit from anon, authenticated;
grant select on public.platform_support_audit to authenticated;

create or replace function app.has_platform_support_access(p_company_id uuid)
returns boolean language sql stable security definer
set search_path = public, app, pg_temp as $$
  select p_company_id is not null and app.is_platform_owner() and exists (
    select 1 from public.platform_support_sessions s
    where s.owner_user_id = auth.uid() and s.company_id = p_company_id and s.ended_at is null
  );
$$;
revoke all on function app.has_platform_support_access(uuid) from public, anon;
grant execute on function app.has_platform_support_access(uuid) to authenticated;

-- يُستخدم is_member في سياسات RLS القائمة؛ يظل المعنى "وصول إلى مساحة الشركة"
-- ولا ينشئ عضوية أو يجعل membership_id غير فارغ.
create or replace function app.is_member(p_company uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.membership_id(p_company) is not null or app.has_platform_support_access(p_company);
$$;

-- المنشآت الموقوفة تظل قابلة للإصلاح من وضع الدعم، والمحذوفة منطقيًا يجب
-- استعادتها أولًا من لوحة المنصة قبل فتح مساحة عملها.
create or replace function app.company_available(p_company uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.has_platform_support_access(p_company) or exists (
    select 1 from public.companies c where c.id = p_company and c.deleted_at is null and c.status = 'active'
  );
$$;

create or replace function public.current_platform_support_session() returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.is_platform_owner() then return null; end if;
  return (select jsonb_build_object(
    'id', s.id, 'ownerUserId', s.owner_user_id, 'companyId', s.company_id,
    'reason', s.reason, 'startedAt', s.started_at, 'endedAt', s.ended_at
  ) from public.platform_support_sessions s
    where s.owner_user_id = auth.uid() and s.ended_at is null
    order by s.started_at desc limit 1);
end;
$$;

create or replace function public.begin_platform_support_access(p_company_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_old public.platform_support_sessions;
  v_session public.platform_support_sessions;
begin
  if not app.is_platform_owner() then
    raise exception 'يتطلب دخول الدعم مالك المنصة' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 5 or length(trim(p_reason)) > 500 then
    raise exception 'اكتب سببًا واضحًا من 5 إلى 500 حرف' using errcode = '22023';
  end if;
  if not exists (select 1 from public.companies c where c.id = p_company_id and c.deleted_at is null) then
    raise exception 'المنشأة غير موجودة أو محذوفة؛ استعدها أولًا من لوحة المنصة' using errcode = 'P0002';
  end if;

  update public.platform_support_sessions
    set ended_at = now()
    where owner_user_id = auth.uid() and ended_at is null
    returning * into v_old;
  if found then
    insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after)
    values (v_old.company_id, auth.uid(), null, 'platform.support.ended', 'company', v_old.company_id::text,
            'warning', jsonb_build_object('sessionId', v_old.id, 'reason', v_old.reason, 'endReason', 'switched_company'));
  end if;

  insert into public.platform_support_sessions (owner_user_id, company_id, reason)
  values (auth.uid(), p_company_id, trim(p_reason)) returning * into v_session;

  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after)
  values (p_company_id, auth.uid(), null, 'platform.support.entered', 'company', p_company_id::text,
          'warning', jsonb_build_object('sessionId', v_session.id, 'reason', v_session.reason));

  return jsonb_build_object('id', v_session.id, 'ownerUserId', v_session.owner_user_id,
    'companyId', v_session.company_id, 'reason', v_session.reason,
    'startedAt', v_session.started_at, 'endedAt', v_session.ended_at);
end;
$$;

create or replace function public.end_platform_support_access(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_session public.platform_support_sessions;
begin
  if not app.is_platform_owner() then raise exception 'يتطلب إنهاء الدعم مالك المنصة' using errcode = '42501'; end if;
  update public.platform_support_sessions s set ended_at = now()
    where s.id = p_session_id and s.owner_user_id = auth.uid() and s.ended_at is null
    returning * into v_session;
  if not found then raise exception 'جلسة الدعم غير نشطة أو لا تخص حسابك' using errcode = 'P0002'; end if;
  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after)
  values (v_session.company_id, auth.uid(), null, 'platform.support.ended', 'company', v_session.company_id::text,
          'warning', jsonb_build_object('sessionId', v_session.id, 'reason', v_session.reason, 'endReason', 'manual'));
  return jsonb_build_object('ended', true, 'companyId', v_session.company_id, 'sessionId', v_session.id);
end;
$$;
revoke all on function public.current_platform_support_session() from public, anon;
revoke all on function public.begin_platform_support_access(uuid, text) from public, anon;
revoke all on function public.end_platform_support_access(uuid) from public, anon;
grant execute on function public.current_platform_support_session() to authenticated;
grant execute on function public.begin_platform_support_access(uuid, text) to authenticated;
grant execute on function public.end_platform_support_access(uuid) to authenticated;

-- كل سجل عملية دعم يظهر للمنشأة باسم "المنصة" (action يبدأ بـ platform.support.)
-- وتُنسخ بيانات التعريف إلى سجل أمني خاص بالمالك، دون نسخ محتوى البيانات نفسه.
create or replace function app.capture_platform_support_audit() returns trigger
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_session_id uuid;
begin
  if new.company_id is not null and new.actor_user_id = auth.uid() and app.is_platform_owner() then
    if app.has_platform_support_access(new.company_id) and new.action not like 'platform.support.%' then
      new.action := 'platform.support.' || new.action;
    end if;
    if new.action like 'platform.support.%' then
      new.actor_membership_id := null;
      select s.id into v_session_id from public.platform_support_sessions s
        where s.owner_user_id = auth.uid() and s.company_id = new.company_id
        order by s.started_at desc limit 1;
      insert into public.platform_support_audit
        (session_id, owner_user_id, company_id, action, entity_type, entity_id, details)
      values (v_session_id, auth.uid(), new.company_id, new.action, new.entity_type, new.entity_id,
        jsonb_build_object('severity', new.severity, 'requestId', new.request_id));
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists audit_logs_platform_support_capture on public.audit_logs;
create trigger audit_logs_platform_support_capture before insert on public.audit_logs
  for each row execute function app.capture_platform_support_audit();

-- تدقيق دفاعي لعمليات الكتابة المباشرة التي لا تمر عبر record_audit.
create or replace function app.audit_platform_support_mutation() returns trigger
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_old jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  v_new jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_company_id uuid;
  v_entity_id text;
  v_changed jsonb;
begin
  if auth.uid() is null or not app.is_platform_owner() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_table_name = 'companies' then
    v_company_id := nullif(v_row->>'id', '')::uuid;
  else
    v_company_id := nullif(v_row->>'company_id', '')::uuid;
  end if;
  if v_company_id is null then
    case tg_table_name
      when 'task_assignees' then select t.company_id into v_company_id from public.tasks t where t.id = nullif(v_row->>'task_id','')::uuid;
      when 'task_steps' then select t.company_id into v_company_id from public.tasks t where t.id = nullif(v_row->>'task_id','')::uuid;
      when 'task_status_history' then select t.company_id into v_company_id from public.tasks t where t.id = nullif(v_row->>'task_id','')::uuid;
      when 'task_template_assignees' then select t.company_id into v_company_id from public.task_templates t where t.id = nullif(v_row->>'template_id','')::uuid;
      when 'membership_roles' then select m.company_id into v_company_id from public.memberships m where m.id = nullif(v_row->>'membership_id','')::uuid;
      when 'role_permissions' then select r.company_id into v_company_id from public.roles r where r.id = nullif(v_row->>'role_id','')::uuid;
      when 'role_scopes' then select r.company_id into v_company_id from public.roles r where r.id = nullif(v_row->>'role_id','')::uuid;
      when 'settings' then
        if v_row->>'scope_type' = 'company' then v_company_id := nullif(v_row->>'scope_id','')::uuid;
        elsif v_row->>'scope_type' = 'brand' then select b.company_id into v_company_id from public.brands b where b.id = nullif(v_row->>'scope_id','')::uuid;
        elsif v_row->>'scope_type' = 'branch' then select b.company_id into v_company_id from public.branches b where b.id = nullif(v_row->>'scope_id','')::uuid;
        end if;
      else null;
    end case;
  end if;
  if v_company_id is null or not app.has_platform_support_access(v_company_id) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  v_entity_id := coalesce(v_row->>'id', v_row->>'membership_id', v_row->>'task_id', v_row->>'template_id');
  select coalesce(jsonb_agg(k), '[]'::jsonb) into v_changed
    from jsonb_object_keys(v_new) as x(k) where v_old->k is distinct from v_new->k;
  insert into public.audit_logs (company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id, severity, after)
  values (v_company_id, auth.uid(), null, 'platform.support.data_' || lower(tg_op), tg_table_name,
    v_entity_id, case when tg_op = 'DELETE' then 'warning' else 'info' end,
    jsonb_build_object('table', tg_table_name, 'operation', lower(tg_op), 'changedFields', v_changed));
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

do $$
declare v_table text;
begin
  foreach v_table in array array[
    'companies','brands','branches','brand_branch_links','memberships','membership_profiles','membership_placements',
    'roles','role_permissions','role_scopes','membership_roles','membership_access_grants','supervision_relations',
    'task_categories','task_templates','task_template_assignees','tasks','task_assignees','task_steps',
    'task_status_history','attachments','attachment_deletions','settings','company_modules',
    'company_subscriptions','subscription_events','subscription_payments','company_invites'
  ] loop
    if to_regclass('public.' || v_table) is not null then
      execute format('drop trigger if exists platform_support_audit_mutation on public.%I', v_table);
      execute format('create trigger platform_support_audit_mutation after insert or update or delete on public.%I for each row execute function app.audit_platform_support_mutation()', v_table);
    end if;
  end loop;
end;
$$;

-- لا تنشئ عمليات الدعم إشعارات للموظفين. لا يتأثر أي تغيير ينفذه عضو عادي.
create or replace function app.suppress_support_notifications() returns trigger
  language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if auth.uid() is not null and app.has_platform_support_access(new.company_id) then return null; end if;
  return new;
end;
$$;
drop trigger if exists notifications_suppress_platform_support on public.notifications;
create trigger notifications_suppress_platform_support before insert on public.notifications
  for each row execute function app.suppress_support_notifications();

-- حقول منشئ المهمة تسمح بنسبة العمل إلى حساب المنصة دون عضوية مزيفة.
alter table public.tasks alter column created_by_membership_id drop not null;
alter table public.tasks add column if not exists created_by_user_id uuid references public.profiles(id);
update public.tasks t set created_by_user_id = m.user_id from public.memberships m
  where t.created_by_membership_id = m.id and t.created_by_user_id is null;
alter table public.task_templates alter column created_by_membership_id drop not null;
alter table public.task_templates add column if not exists created_by_user_id uuid references public.profiles(id);
update public.task_templates t set created_by_user_id = m.user_id from public.memberships m
  where t.created_by_membership_id = m.id and t.created_by_user_id is null;

create or replace function app.fill_task_creator_user_id() returns trigger
  language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.created_by_user_id is null and new.created_by_membership_id is not null then
    select m.user_id into new.created_by_user_id from public.memberships m where m.id = new.created_by_membership_id;
  end if;
  if new.created_by_user_id is null and new.template_id is not null then
    select coalesce(t.created_by_user_id, m.user_id) into new.created_by_user_id
      from public.task_templates t left join public.memberships m on m.id = t.created_by_membership_id where t.id = new.template_id;
  end if;
  return new;
end;
$$;
drop trigger if exists tasks_fill_creator_user_id on public.tasks;
create trigger tasks_fill_creator_user_id before insert on public.tasks
  for each row execute function app.fill_task_creator_user_id();

-- سياسات المهام المرتبطة مباشرة بعضوية أو نطاق تمنع رؤية بيانات دعم المالك؛
-- أضف استثناءً محصورًا بالجلسة النشطة دون تغيير صلاحيات المستخدمين العاديين.
drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated using (
  app.has_platform_support_access(company_id) or app.can_view_task(id)
);
drop policy if exists task_assignees_select on public.task_assignees;
create policy task_assignees_select on public.task_assignees for select to authenticated using (
  exists (select 1 from public.tasks t where t.id = task_id and app.has_platform_support_access(t.company_id))
  or app.can_view_task(task_id)
);
drop policy if exists task_steps_select on public.task_steps;
create policy task_steps_select on public.task_steps for select to authenticated using (
  exists (select 1 from public.tasks t where t.id = task_id and app.has_platform_support_access(t.company_id))
  or app.can_view_task(task_id)
);
drop policy if exists task_history_select on public.task_status_history;
create policy task_history_select on public.task_status_history for select to authenticated using (
  exists (select 1 from public.tasks t where t.id = task_id and app.has_platform_support_access(t.company_id))
  or app.can_view_task(task_id)
);
drop policy if exists attachments_select on public.attachments;
create policy attachments_select on public.attachments for select to authenticated using (
  app.has_platform_support_access(company_id)
  or (app.is_member(company_id) and (task_id is null or app.can_view_task(task_id)))
);

-- أوامر المهام المخصصة لوضع الدعم: لا تقبل هوية عضوية من العميل، وتتحقق
-- من المنشأة النشطة من سجل الجلسة نفسه.
create or replace function public.platform_support_create_task(
  p_task jsonb, p_assignee_ids uuid[], p_steps jsonb, p_request_id text
) returns public.tasks language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_company uuid;
  v_task public.tasks;
  v_assignee uuid;
  v_count int;
begin
  select s.company_id into v_company from public.platform_support_sessions s
    where s.owner_user_id = auth.uid() and s.ended_at is null order by s.started_at desc limit 1;
  if v_company is null or not app.is_platform_owner() then raise exception 'لا توجد جلسة دعم نشطة' using errcode = '42501'; end if;
  if coalesce((p_task->>'is_personal')::boolean, false) then
    raise exception 'لا يمكن للمنصة إنشاء مهمة شخصية باسم عضو؛ أنشئ مهمة تشغيلية أو إدارية' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_task->>'title',''))) < 2 then raise exception 'عنوان المهمة قصير جدًا' using errcode = '22023'; end if;
  if not exists (select 1 from public.task_categories c where c.id = nullif(p_task->>'category_id','')::uuid and c.company_id = v_company) then
    raise exception 'فئة المهمة لا تتبع المنشأة' using errcode = '42501';
  end if;
  if nullif(p_task->>'brand_id','') is not null and not exists
    (select 1 from public.brands b where b.id = (p_task->>'brand_id')::uuid and b.company_id = v_company) then
    raise exception 'العلامة لا تتبع المنشأة' using errcode = '42501';
  end if;
  if nullif(p_task->>'branch_id','') is not null and not exists
    (select 1 from public.branches b where b.id = (p_task->>'branch_id')::uuid and b.company_id = v_company) then
    raise exception 'الفرع لا يتبع المنشأة' using errcode = '42501';
  end if;
  select count(*) into v_count from (select distinct x from unnest(coalesce(p_assignee_ids,'{}'::uuid[])) x) a
    join public.memberships m on m.id = a.x and m.company_id = v_company and m.status = 'active';
  if v_count <> (select count(distinct x) from unnest(coalesce(p_assignee_ids,'{}'::uuid[])) x) then
    raise exception 'أحد المسند إليهم لا يتبع المنشأة أو غير نشط' using errcode = '42501';
  end if;
  insert into public.tasks (
    company_id, brand_id, branch_id, category_id, template_id, occurrence_key, title, description, instructions,
    task_type, priority, status, approval_state, assignment_mode, completion_rule, requires_proof, requires_approval,
    approver_membership_id, created_by_membership_id, created_by_user_id, is_personal, visibility, assignee_scope,
    start_at, due_at, local_date, time_zone
  ) values (
    v_company, nullif(p_task->>'brand_id','')::uuid, nullif(p_task->>'branch_id','')::uuid,
    (p_task->>'category_id')::uuid, nullif(p_task->>'template_id','')::uuid,
    coalesce(nullif(p_task->>'occurrence_key',''), gen_random_uuid()::text), trim(p_task->>'title'),
    p_task->>'description', p_task->>'instructions', coalesce(p_task->>'task_type','operational'),
    coalesce(p_task->>'priority','normal'), 'pending', 'not_required', coalesce(p_task->>'assignment_mode','single'),
    coalesce(p_task->>'completion_rule','each'), coalesce((p_task->>'requires_proof')::boolean,false),
    coalesce((p_task->>'requires_approval')::boolean,false), nullif(p_task->>'approver_membership_id','')::uuid,
    null, auth.uid(), false, coalesce(p_task->>'visibility','assignees'), '{}'::jsonb,
    (p_task->>'start_at')::timestamptz, nullif(p_task->>'due_at','')::timestamptz,
    (p_task->>'local_date')::date, coalesce(p_task->>'time_zone','Asia/Riyadh')
  ) returning * into v_task;
  foreach v_assignee in array coalesce(p_assignee_ids,'{}'::uuid[]) loop
    insert into public.task_assignees(task_id,membership_id,assigned_by_membership_id)
    values(v_task.id,v_assignee,null);
  end loop;
  if jsonb_typeof(coalesce(p_steps,'[]'::jsonb)) = 'array' then
    insert into public.task_steps(task_id,title,sort_order)
    select v_task.id, trim(s.value), (s.ordinality - 1)::integer
      from jsonb_array_elements_text(coalesce(p_steps,'[]'::jsonb)) with ordinality s(value, ordinality)
      where length(trim(s.value)) >= 2;
  end if;
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,request_id,severity,after)
  values(v_company,auth.uid(),null,'task.created','task',v_task.id::text,p_request_id,'info',jsonb_build_object('title',v_task.title));
  return v_task;
end;
$$;

create or replace function public.platform_support_update_task(p_task_id uuid, p_patch jsonb, p_request_id text)
returns public.tasks language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_task public.tasks; v_company uuid;
begin
  select s.company_id into v_company from public.platform_support_sessions s where s.owner_user_id=auth.uid() and s.ended_at is null limit 1;
  if v_company is null or not app.is_platform_owner() then raise exception 'لا توجد جلسة دعم نشطة' using errcode='42501'; end if;
  select * into v_task from public.tasks where id=p_task_id and company_id=v_company and deleted_at is null for update;
  if not found then raise exception 'المهمة غير موجودة ضمن المنشأة الحالية' using errcode='P0002'; end if;
  if p_patch ? 'task_type' and p_patch->>'task_type' = 'personal' then raise exception 'لا يمكن تحويل المهمة إلى شخصية للمنصة' using errcode='22023'; end if;
  update public.tasks set
    brand_id=case when p_patch ? 'brand_id' then nullif(p_patch->>'brand_id','')::uuid else brand_id end,
    branch_id=case when p_patch ? 'branch_id' then nullif(p_patch->>'branch_id','')::uuid else branch_id end,
    category_id=case when p_patch ? 'category_id' then (p_patch->>'category_id')::uuid else category_id end,
    title=case when p_patch ? 'title' then trim(p_patch->>'title') else title end,
    description=case when p_patch ? 'description' then p_patch->>'description' else description end,
    instructions=case when p_patch ? 'instructions' then p_patch->>'instructions' else instructions end,
    task_type=case when p_patch ? 'task_type' then p_patch->>'task_type' else task_type end,
    priority=case when p_patch ? 'priority' then p_patch->>'priority' else priority end,
    visibility=case when p_patch ? 'visibility' then p_patch->>'visibility' else visibility end,
    completion_rule=case when p_patch ? 'completion_rule' then p_patch->>'completion_rule' else completion_rule end,
    requires_proof=case when p_patch ? 'requires_proof' then (p_patch->>'requires_proof')::boolean else requires_proof end,
    requires_approval=case when p_patch ? 'requires_approval' then (p_patch->>'requires_approval')::boolean else requires_approval end,
    approver_membership_id=case when p_patch ? 'approver_membership_id' then nullif(p_patch->>'approver_membership_id','')::uuid else approver_membership_id end,
    start_at=case when p_patch ? 'start_at' then (p_patch->>'start_at')::timestamptz else start_at end,
    due_at=case when p_patch ? 'due_at' then nullif(p_patch->>'due_at','')::timestamptz else due_at end,
    local_date=case when p_patch ? 'local_date' then (p_patch->>'local_date')::date else local_date end,
    updated_at=now(), version=version+1
    where id=p_task_id returning * into v_task;
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,request_id,after)
  values(v_company,auth.uid(),null,'task.updated','task',p_task_id::text,p_request_id,p_patch);
  return v_task;
end;
$$;

create or replace function public.platform_support_assign_task(p_task_id uuid, p_membership_ids uuid[], p_request_id text)
returns public.tasks language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_task public.tasks; v_company uuid; v_count int;
begin
  select s.company_id into v_company from public.platform_support_sessions s where s.owner_user_id=auth.uid() and s.ended_at is null limit 1;
  if v_company is null or not app.is_platform_owner() then raise exception 'لا توجد جلسة دعم نشطة' using errcode='42501'; end if;
  select * into v_task from public.tasks where id=p_task_id and company_id=v_company and deleted_at is null for update;
  if not found then raise exception 'المهمة غير موجودة ضمن المنشأة الحالية' using errcode='P0002'; end if;
  select count(*) into v_count from (select distinct x from unnest(coalesce(p_membership_ids,'{}'::uuid[])) x) a
    join public.memberships m on m.id=a.x and m.company_id=v_company and m.status='active';
  if v_count <> (select count(distinct x) from unnest(coalesce(p_membership_ids,'{}'::uuid[])) x) then
    raise exception 'أحد المسند إليهم لا يتبع المنشأة أو غير نشط' using errcode='42501';
  end if;
  update public.task_assignees set unassigned_at=now(),unassigned_reason='إعادة إسناد من المنصة'
    where task_id=p_task_id and unassigned_at is null and membership_id <> all(coalesce(p_membership_ids,'{}'::uuid[]));
  insert into public.task_assignees(task_id,membership_id,assigned_by_membership_id)
    select p_task_id,x,null from unnest(coalesce(p_membership_ids,'{}'::uuid[])) x
    where not exists(select 1 from public.task_assignees ta where ta.task_id=p_task_id and ta.membership_id=x and ta.unassigned_at is null);
  update public.tasks set updated_at=now(),version=version+1 where id=p_task_id returning * into v_task;
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,request_id,after)
  values(v_company,auth.uid(),null,'task.assignees_updated','task',p_task_id::text,p_request_id,jsonb_build_object('membershipIds',p_membership_ids));
  return v_task;
end;
$$;

create or replace function public.platform_support_complete_task(p_task_id uuid,p_proof_note text,p_attachment_ids uuid[],p_request_id text)
returns public.tasks language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_task public.tasks; v_company uuid; v_prev_status text; v_prev_approval text; v_new_approval text;
begin
  select s.company_id into v_company from public.platform_support_sessions s where s.owner_user_id=auth.uid() and s.ended_at is null limit 1;
  if v_company is null or not app.is_platform_owner() then raise exception 'لا توجد جلسة دعم نشطة' using errcode='42501'; end if;
  select * into v_task from public.tasks where id=p_task_id and company_id=v_company and deleted_at is null for update;
  if not found then raise exception 'المهمة غير موجودة ضمن المنشأة الحالية' using errcode='P0002'; end if;
  if v_task.status='cancelled' then raise exception 'المهمة ملغاة' using errcode='22023'; end if;
  if v_task.requires_proof and coalesce(length(trim(p_proof_note)),0)=0 and coalesce(array_length(p_attachment_ids,1),0)=0 then
    raise exception 'هذه المهمة تتطلب إثبات إنجاز' using errcode='22023';
  end if;
  v_prev_status:=v_task.status; v_prev_approval:=v_task.approval_state;
  update public.task_assignees set state='completed',completed_at=now(),completed_by_membership_id=null,
    proof_note=coalesce(p_proof_note,proof_note)
    where task_id=p_task_id and unassigned_at is null;
  v_new_approval:=case when v_task.requires_approval then 'pending' else 'not_required' end;
  update public.tasks set status='completed',approval_state=v_new_approval,completed_at=now(),updated_at=now(),version=version+1
    where id=p_task_id returning * into v_task;
  if coalesce(array_length(p_attachment_ids,1),0)>0 then
    update public.attachments set task_assignee_id=(select ta.id from public.task_assignees ta where ta.task_id=p_task_id and ta.unassigned_at is null order by ta.assigned_at limit 1)
      where id=any(p_attachment_ids) and company_id=v_company and task_id=p_task_id;
  end if;
  insert into public.task_status_history(task_id,from_status,to_status,from_approval,to_approval,actor_membership_id,actor_user_id,reason)
    values(p_task_id,v_prev_status,'completed',v_prev_approval,v_new_approval,null,auth.uid(),coalesce(p_proof_note,'إكمال إداري من المنصة'));
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,request_id,after)
    values(v_company,auth.uid(),null,'task.completed','task',p_task_id::text,p_request_id,jsonb_build_object('status','completed','approval',v_new_approval));
  return v_task;
end;
$$;

create or replace function public.platform_support_decide_task_approval(p_task_id uuid,p_decision text,p_reason text,p_request_id text)
returns public.tasks language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_task public.tasks; v_company uuid; v_prev_status text; v_status text; v_approval text;
begin
  select s.company_id into v_company from public.platform_support_sessions s where s.owner_user_id=auth.uid() and s.ended_at is null limit 1;
  if v_company is null or not app.is_platform_owner() then raise exception 'لا توجد جلسة دعم نشطة' using errcode='42501'; end if;
  if p_decision not in ('approve','return') then raise exception 'قرار غير صالح' using errcode='22023'; end if;
  select * into v_task from public.tasks where id=p_task_id and company_id=v_company and deleted_at is null for update;
  if not found then raise exception 'المهمة غير موجودة ضمن المنشأة الحالية' using errcode='P0002'; end if;
  if v_task.approval_state <> 'pending' then raise exception 'لا يوجد اعتماد معلّق لهذه المهمة' using errcode='22023'; end if;
  v_prev_status:=v_task.status; v_status:=case when p_decision='approve' then 'completed' else 'in_progress' end;
  v_approval:=case when p_decision='approve' then 'approved' else 'returned' end;
  update public.tasks set status=v_status,approval_state=v_approval,
    approved_at=case when p_decision='approve' then now() else approved_at end,
    approved_by_membership_id=case when p_decision='approve' then null else approved_by_membership_id end,
    returned_at=case when p_decision='return' then now() else returned_at end,
    returned_by_membership_id=case when p_decision='return' then null else returned_by_membership_id end,
    returned_reason=case when p_decision='return' then p_reason else returned_reason end,
    updated_at=now(),version=version+1 where id=p_task_id returning * into v_task;
  if p_decision='return' then update public.task_assignees set state='pending',completed_at=null,completed_by_membership_id=null where task_id=p_task_id and unassigned_at is null; end if;
  insert into public.task_status_history(task_id,from_status,to_status,from_approval,to_approval,actor_membership_id,actor_user_id,reason)
    values(p_task_id,v_prev_status,v_status,'pending',v_approval,null,auth.uid(),p_reason);
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,request_id,after)
    values(v_company,auth.uid(),null,case when p_decision='approve' then 'task.approved' else 'task.returned' end,'task',p_task_id::text,p_request_id,jsonb_build_object('reason',p_reason));
  return v_task;
end;
$$;

create or replace function public.platform_support_reopen_task(p_task_id uuid,p_reason text,p_request_id text)
returns public.tasks language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_task public.tasks; v_company uuid; v_prev_status text; v_prev_approval text;
begin
  select s.company_id into v_company from public.platform_support_sessions s where s.owner_user_id=auth.uid() and s.ended_at is null limit 1;
  if v_company is null or not app.is_platform_owner() then raise exception 'لا توجد جلسة دعم نشطة' using errcode='42501'; end if;
  select * into v_task from public.tasks where id=p_task_id and company_id=v_company and deleted_at is null for update;
  if not found then raise exception 'المهمة غير موجودة ضمن المنشأة الحالية' using errcode='P0002'; end if;
  if v_task.status not in ('completed','cancelled') then raise exception 'لا يمكن إعادة فتح هذه المهمة' using errcode='22023'; end if;
  v_prev_status:=v_task.status; v_prev_approval:=v_task.approval_state;
  update public.tasks set status='in_progress',approval_state='not_required',completed_at=null,approved_at=null,
    approved_by_membership_id=null,cancelled_at=null,cancelled_by_membership_id=null,updated_at=now(),version=version+1
    where id=p_task_id returning * into v_task;
  update public.task_assignees set state='pending',completed_at=null,completed_by_membership_id=null where task_id=p_task_id and unassigned_at is null;
  insert into public.task_status_history(task_id,from_status,to_status,from_approval,to_approval,actor_membership_id,actor_user_id,reason)
    values(p_task_id,v_prev_status,'in_progress',v_prev_approval,'not_required',null,auth.uid(),p_reason);
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,request_id,after)
    values(v_company,auth.uid(),null,'task.reopened','task',p_task_id::text,p_request_id,jsonb_build_object('reason',p_reason));
  return v_task;
end;
$$;

create or replace function public.platform_support_cancel_task(p_task_id uuid,p_reason text,p_request_id text)
returns public.tasks language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_task public.tasks; v_company uuid; v_prev_status text; v_prev_approval text;
begin
  select s.company_id into v_company from public.platform_support_sessions s where s.owner_user_id=auth.uid() and s.ended_at is null limit 1;
  if v_company is null or not app.is_platform_owner() then raise exception 'لا توجد جلسة دعم نشطة' using errcode='42501'; end if;
  select * into v_task from public.tasks where id=p_task_id and company_id=v_company and deleted_at is null for update;
  if not found then raise exception 'المهمة غير موجودة ضمن المنشأة الحالية' using errcode='P0002'; end if;
  if v_task.status='cancelled' then raise exception 'المهمة ملغاة بالفعل' using errcode='22023'; end if;
  v_prev_status:=v_task.status; v_prev_approval:=v_task.approval_state;
  update public.tasks set status='cancelled',cancelled_at=now(),cancelled_by_membership_id=null,updated_at=now(),version=version+1
    where id=p_task_id returning * into v_task;
  insert into public.task_status_history(task_id,from_status,to_status,from_approval,to_approval,actor_membership_id,actor_user_id,reason)
    values(p_task_id,v_prev_status,'cancelled',v_prev_approval,v_prev_approval,null,auth.uid(),p_reason);
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,request_id,after)
    values(v_company,auth.uid(),null,'task.cancelled','task',p_task_id::text,p_request_id,jsonb_build_object('reason',p_reason));
  return v_task;
end;
$$;

revoke all on function public.platform_support_create_task(jsonb,uuid[],jsonb,text) from public, anon;
revoke all on function public.platform_support_update_task(uuid,jsonb,text) from public, anon;
revoke all on function public.platform_support_assign_task(uuid,uuid[],text) from public, anon;
revoke all on function public.platform_support_complete_task(uuid,text,uuid[],text) from public, anon;
revoke all on function public.platform_support_decide_task_approval(uuid,text,text,text) from public, anon;
revoke all on function public.platform_support_reopen_task(uuid,text,text) from public, anon;
revoke all on function public.platform_support_cancel_task(uuid,text,text) from public, anon;
grant execute on function public.platform_support_create_task(jsonb,uuid[],jsonb,text) to authenticated;
grant execute on function public.platform_support_update_task(uuid,jsonb,text) to authenticated;
grant execute on function public.platform_support_assign_task(uuid,uuid[],text) to authenticated;
grant execute on function public.platform_support_complete_task(uuid,text,uuid[],text) to authenticated;
grant execute on function public.platform_support_decide_task_approval(uuid,text,text,text) to authenticated;
grant execute on function public.platform_support_reopen_task(uuid,text,text) to authenticated;
grant execute on function public.platform_support_cancel_task(uuid,text,text) to authenticated;


-- دعم إنشاء العضويات القائمة مع منع إرسال معرف عضوية مُنتحل؛ يُسمح بـ NULL
-- فقط عندما توجد جلسة دعم نشطة لنفس المنشأة.
create or replace function public.add_membership_by_email(
  p_company_id uuid, p_email text, p_full_name text, p_job_title text,
  p_primary_branch_id uuid, p_role_ids uuid[], p_actor_membership_id uuid
) returns public.memberships
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_target_user uuid; v_membership public.memberships; v_actor uuid;
begin
  v_actor := app.membership_id(p_company_id);
  if app.has_platform_support_access(p_company_id) then
    if p_actor_membership_id is not null then raise exception 'لا تُرسل هوية عضوية في وضع دعم المنصة' using errcode='42501'; end if;
  elsif p_actor_membership_id is not null and v_actor is not null and v_actor <> p_actor_membership_id then
    raise exception 'العضوية المنفذة لا تطابق المستخدم الحالي' using errcode='42501';
  end if;
  if not app.has_permission(p_company_id, 'membership.manage') then raise exception 'forbidden' using errcode='42501'; end if;
  if p_primary_branch_id is not null and not exists(select 1 from public.branches b where b.id=p_primary_branch_id and b.company_id=p_company_id) then
    raise exception 'الفرع لا يتبع المنشأة' using errcode='42501';
  end if;
  select u.id into v_target_user from auth.users u where lower(u.email)=lower(p_email) limit 1;
  if v_target_user is null then raise exception 'لا يوجد حساب مسجل بهذا البريد. أنشئ الحساب أولًا أو أرسل دعوة.' using errcode='22023'; end if;
  insert into public.profiles(id,email,full_name,status)
    values(v_target_user,lower(p_email),coalesce(nullif(p_full_name,''),lower(p_email)),'active') on conflict(id) do nothing;
  insert into public.memberships(company_id,user_id,job_title,status,primary_branch_id,joined_at)
    values(p_company_id,v_target_user,p_job_title,'active',p_primary_branch_id,now()) returning * into v_membership;
  if p_role_ids is not null then
    insert into public.membership_roles(membership_id,role_id,assigned_by)
      select v_membership.id,r.id,p_actor_membership_id from public.roles r
      where r.id=any(p_role_ids) and r.company_id=p_company_id and r.deleted_at is null;
  end if;
  insert into public.notifications(company_id,recipient_user_id,type,title,body,payload)
    values(p_company_id,v_target_user,'membership.added','تمت إضافتك إلى شركة',coalesce(p_job_title,''),jsonb_build_object('membershipId',v_membership.id));
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,severity,after)
    values(p_company_id,auth.uid(),p_actor_membership_id,'membership.created','membership',v_membership.id::text,'warning',jsonb_build_object('userId',v_target_user,'email',lower(p_email)));
  return v_membership;
end;
$$;

-- يسمح وضع الدعم بتحرير ملف العضوية الخاص بالمنشأة النشطة، ولا يغير الملف
-- الشخصي العام للمستخدم ولا يسمح بتعديل ملفات عضويات منشآت أخرى.
drop policy if exists membership_profiles_update on public.membership_profiles;
create policy membership_profiles_update on public.membership_profiles for update to authenticated using (
  app.is_member(company_id) and (user_id=auth.uid() or app.has_platform_support_access(company_id))
) with check (
  app.is_member(company_id) and (user_id=auth.uid() or app.has_platform_support_access(company_id))
);

create or replace function public.platform_support_cancel_template_occurrences(
  p_template_id uuid, p_from_date date, p_reason text, p_request_id text
) returns integer language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_company uuid; v_count integer := 0;
begin
  select s.company_id into v_company from public.platform_support_sessions s
    where s.owner_user_id=auth.uid() and s.ended_at is null order by s.started_at desc limit 1;
  if v_company is null or not app.is_platform_owner() then raise exception 'لا توجد جلسة دعم نشطة' using errcode='42501'; end if;
  if not exists(select 1 from public.task_templates t where t.id=p_template_id and t.company_id=v_company and t.deleted_at is null) then
    raise exception 'القالب غير موجود ضمن المنشأة الحالية' using errcode='P0002';
  end if;
  with targets as (
    select id, status as prior_status from public.tasks where template_id=p_template_id and company_id=v_company
      and local_date>=p_from_date and status not in ('completed','cancelled') and deleted_at is null
  ), cancelled as (
    update public.tasks t set status='cancelled',cancelled_at=now(),cancelled_by_membership_id=null,updated_at=now(),version=version+1
      from targets x where t.id=x.id returning t.id,x.prior_status
  )
  insert into public.task_status_history(task_id,from_status,to_status,from_approval,to_approval,actor_membership_id,actor_user_id,reason)
    select c.id,c.prior_status,'cancelled','not_required','not_required',null,auth.uid(),p_reason from cancelled c;
  get diagnostics v_count = row_count;
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,request_id,severity,after)
    values(v_company,auth.uid(),null,'task.template.occurrences_cancelled','task_template',p_template_id::text,p_request_id,'warning',jsonb_build_object('from',p_from_date,'reason',p_reason));
  return v_count;
end;
$$;
revoke all on function public.platform_support_cancel_template_occurrences(uuid,date,text,text) from public, anon;
grant execute on function public.platform_support_cancel_template_occurrences(uuid,date,text,text) to authenticated;


-- تفصل صلاحيات المنصة عن صلاحيات بيانات المنشأة: مالك المنصة لا يملك
-- صلاحيات شركة ضمنية خارج جلسة دعم نشطة؛ العضوية الفعلية تبقى صالحة كالمعتاد.
create or replace function app.has_permission(p_company uuid, p_permission text) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select (p_permission like 'platform.%' and app.has_platform_permission(p_permission))
    or (p_permission not like 'platform.%' and app.has_platform_support_access(p_company))
    or exists (
      select 1 from public.memberships m
      join public.membership_roles mr on mr.membership_id=m.id and (mr.expires_at is null or mr.expires_at>now())
      join public.roles r on r.id=mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id=r.id
      where m.user_id=auth.uid() and m.company_id=p_company and m.status='active' and rp.permission_key=p_permission
    );
$$;

-- لا تُظهر قائمة الموظفين/الملفات/الأدوار للمالك من الخارج؛ الجلسة النشطة
-- تفتح النطاق الكامل للمنشأة دون تصنيع membership_id.
drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships for select to authenticated using (
  deleted_at is null and app.company_available(company_id) and (
    user_id=auth.uid() or app.has_platform_support_access(company_id) or
    (app.has_permission(company_id,'user.view') and app.scope_covers_membership(app.membership_id(company_id),id))
  )
);
drop policy if exists membership_roles_select on public.membership_roles;
create policy membership_roles_select on public.membership_roles for select to authenticated using (
  exists(select 1 from public.memberships target where target.id=membership_id and (
    target.user_id=auth.uid() or app.has_platform_support_access(target.company_id) or
    (app.membership_visible(target.id) and app.has_permission(target.company_id,'user.view')
      and app.scope_covers_membership(app.membership_id(target.company_id),target.id))
  ))
);
drop policy if exists placements_select on public.membership_placements;
create policy placements_select on public.membership_placements for select to authenticated using (
  deleted_at is null and app.company_available(company_id) and (
    app.has_platform_support_access(company_id) or exists(select 1 from public.memberships self where self.id=membership_id and self.user_id=auth.uid())
    or (app.has_permission(company_id,'user.view') and app.scope_covers_membership(app.membership_id(company_id),membership_id))
  )
);
drop policy if exists placements_insert on public.membership_placements;
create policy placements_insert on public.membership_placements for insert to authenticated with check (
  app.company_available(company_id) and app.has_permission(company_id,'membership.manage')
  and (app.has_platform_support_access(company_id) or app.scope_covers_membership(app.membership_id(company_id),membership_id))
  and ((scope_type='branch' and app.branch_available(scope_id)) or (scope_type='brand' and app.brand_available(scope_id)))
);
drop policy if exists placements_update on public.membership_placements;
create policy placements_update on public.membership_placements for update to authenticated using (
  app.company_available(company_id) and app.has_permission(company_id,'membership.manage')
  and (app.has_platform_support_access(company_id) or app.scope_covers_membership(app.membership_id(company_id),membership_id))
) with check (
  app.company_available(company_id) and app.has_permission(company_id,'membership.manage')
  and (app.has_platform_support_access(company_id) or app.scope_covers_membership(app.membership_id(company_id),membership_id))
);

create or replace function app.is_platform_profile(p_user_id uuid) returns boolean
  language sql stable security definer set search_path=public,app,pg_temp as $$
  select exists(select 1 from public.platform_members pm where pm.user_id=p_user_id);
$$;
revoke all on function app.is_platform_profile(uuid) from public,anon;
grant execute on function app.is_platform_profile(uuid) to authenticated;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id=auth.uid()
  or (app.has_platform_permission('platform.user.manage') and app.is_platform_profile(profiles.id))
  or exists(
    select 1 from public.memberships target where target.user_id=profiles.id and target.deleted_at is null
      and (app.has_platform_support_access(target.company_id) or
        (app.has_permission(target.company_id,'user.view') and app.scope_covers_membership(app.membership_id(target.company_id),target.id)))
  )
);


-- إزالة أي تجاوز مباشر قديم يمنح المالك قراءة تشغيلية أو تحديث بيانات شركة
-- خارج وضع الدعم. تبقى أسماء المنشآت ظاهرة في لوحة المنصة لإدارة الاشتراك والدعوة.
drop policy if exists brands_select on public.brands;
create policy brands_select on public.brands for select to authenticated using (
  deleted_at is null and app.company_available(company_id) and app.is_member(company_id)
);
drop policy if exists branches_select on public.branches;
create policy branches_select on public.branches for select to authenticated using (
  deleted_at is null and app.company_available(company_id)
  and (brand_id is null or app.brand_available(brand_id)) and app.is_member(company_id)
);
drop policy if exists companies_update on public.companies;
create policy companies_update on public.companies for update to authenticated using (
  app.company_available(id) and app.has_permission(id,'company.manage')
) with check (
  app.company_available(id) and app.has_permission(id,'company.manage')
);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());

-- سجلات المنشآت لا تُقرأ كمالك من الخارج؛ كما تبقى أحداث وضع الدعم مخفية
-- حتى عن المالك بعد إنهاء الجلسة. سجلات المنصة ذات company_id فارغ تبقى للمالك.
drop policy if exists audit_select on public.audit_logs;
create policy audit_select on public.audit_logs for select to authenticated using (
  (company_id is null and app.is_platform_owner())
  or (company_id is not null and app.has_permission(company_id,'audit.view')
      and (not app.is_platform_owner() or app.has_platform_support_access(company_id)))
);

-- دعم كامل داخل جلسة الدعم، مع إبقاء قواعد الرؤية الأصلية للأعضاء وحذف التجاوز
-- القديم الذي كان يفتح مهام الشركة لمجرد كون المستخدم مالكًا للمنصة.
create or replace function app.can_view_task(p_task uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  with t as (select * from public.tasks where id=p_task and deleted_at is null),
  me as (select app.membership_id((select company_id from t)) as mid)
  select exists(select 1 from t,me where
    app.has_platform_support_access(t.company_id)
    or (me.mid is not null and (
      t.created_by_membership_id=me.mid or t.approver_membership_id=me.mid or app.is_task_assignee(t.id,me.mid)
      or (not t.is_personal and app.has_permission(t.company_id,'task.view') and (
        app.has_permission(t.company_id,'task.review') or exists(select 1 from public.task_assignees ta
          where ta.task_id=t.id and ta.unassigned_at is null and app.scope_covers_membership(me.mid,ta.membership_id))
      ))
      or (t.is_personal and app.has_permission(t.company_id,'personal_task.view_others'))
    ))
  );
$$;

create or replace function public.record_audit(
  p_company_id uuid, p_action text, p_entity_type text, p_entity_id text, p_before jsonb, p_after jsonb
) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_membership uuid := app.membership_id(p_company_id);
begin
  if auth.uid() is null then raise exception 'unauthenticated' using errcode='42501'; end if;
  if p_company_id is not null and not (app.is_member(p_company_id) or app.has_platform_support_access(p_company_id)) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  insert into public.audit_logs(company_id,actor_user_id,actor_membership_id,action,entity_type,entity_id,before,after,severity)
    values(p_company_id,auth.uid(),v_membership,p_action,p_entity_type,p_entity_id,p_before,p_after,
      case when p_action like '%.deleted' then 'warning' else 'info' end);
end;
$$;


drop policy if exists bbl_select on public.brand_branch_links;
create policy bbl_select on public.brand_branch_links for select to authenticated using (
  app.company_available(company_id) and app.brand_available(brand_id) and app.branch_available(branch_id)
  and app.is_member(company_id)
);


-- ===== 20261022211700_member_profile_management.sql =====
-- تعديل ملف الموظف داخل المنشأة فقط. لا يغيّر البريد أو كلمة المرور أو
-- ملف الحساب العالمي؛ طلبات الأمان تبقى عبر تدفقات Supabase الموثقة.
create or replace function public.update_company_member_profile(
  p_company_id uuid,
  p_membership_id uuid,
  p_full_name text,
  p_job_title text
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_membership public.memberships;
  v_profile public.membership_profiles;
  v_old_name text;
  v_actor_membership uuid;
  v_full_name text := trim(coalesce(p_full_name, ''));
  v_job_title text := nullif(trim(coalesce(p_job_title, '')), '');
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if v_full_name !~ '.{2,120}' or length(v_full_name) < 2 or length(v_full_name) > 120 then
    raise exception 'الاسم يجب أن يكون بين حرفين و120 حرفًا' using errcode = '22023';
  end if;
  if v_job_title is not null and length(v_job_title) > 120 then
    raise exception 'المسمى الوظيفي أطول من الحد المسموح' using errcode = '22023';
  end if;

  v_actor_membership := app.membership_id(p_company_id);
  if not app.has_platform_support_access(p_company_id) and (
    v_actor_membership is null
    or not app.has_permission(p_company_id, 'membership.manage')
  ) then
    raise exception 'تعديل بيانات الموظف يتطلب صلاحية إدارة العضويات' using errcode = '42501';
  end if;

  select * into v_membership
  from public.memberships m
  where m.id = p_membership_id
    and m.company_id = p_company_id
    and m.deleted_at is null;
  if not found then
    raise exception 'العضوية غير موجودة أو محذوفة' using errcode = 'P0002';
  end if;

  if not app.has_platform_support_access(p_company_id)
     and not app.actor_company_wide(v_actor_membership)
     and not app.scope_covers_membership(v_actor_membership, p_membership_id) then
    raise exception 'الموظف خارج نطاقك' using errcode = '42501';
  end if;

  select mp.full_name into v_old_name
  from public.membership_profiles mp
  where mp.membership_id = p_membership_id;
  if v_old_name is null then
    select p.full_name into v_old_name from public.profiles p where p.id = v_membership.user_id;
  end if;

  insert into public.membership_profiles (
    id, membership_id, user_id, company_id, full_name, phone, avatar_data_url, created_at, updated_at
  ) values (
    v_membership.id, v_membership.id, v_membership.user_id, v_membership.company_id,
    v_full_name,
    (select mp.phone from public.membership_profiles mp where mp.membership_id = p_membership_id),
    (select mp.avatar_data_url from public.membership_profiles mp where mp.membership_id = p_membership_id),
    now(), now()
  )
  on conflict (membership_id) do update
    set full_name = excluded.full_name,
        updated_at = now();

  update public.memberships
    set job_title = v_job_title, updated_at = now()
    where id = p_membership_id;

  -- في جلسة الدعم، مشغّل التغيير يسجل الحدث في سجل الدعم المحمي؛ لا نكرر
  -- سجلًا عاديًا إضافيًا. أعضاء المنشأة يسجل تعديلهم في السجل التشغيلي.
  if not app.has_platform_support_access(p_company_id) then
    insert into public.audit_logs (
      company_id, actor_user_id, actor_membership_id, action,
      entity_type, entity_id, severity, before, after
    ) values (
      p_company_id, auth.uid(), v_actor_membership, 'membership.updated',
      'membership', p_membership_id::text, 'warning',
      jsonb_build_object('fullName', v_old_name, 'jobTitle', v_membership.job_title),
      jsonb_build_object('fullName', v_full_name, 'jobTitle', v_job_title)
    );
  end if;

  return jsonb_build_object(
    'membershipId', p_membership_id,
    'fullName', v_full_name,
    'jobTitle', v_job_title
  );
end;
$$;
revoke all on function public.update_company_member_profile(uuid, uuid, text, text) from public, anon;
grant execute on function public.update_company_member_profile(uuid, uuid, text, text) to authenticated;


-- ===== 20261022212000_platform_audit_retention.sql =====
-- حذف شامل لسجلات التدقيق متاح لمالك المنصة وحده، مع عبارة تأكيد حرفية.
-- يُحتفظ بأثر صيانة مختصر (أعداد فقط) خارج سجلات التشغيل والدعم لتوثيق عملية المسح.
create table if not exists public.audit_purge_events (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users(id),
  audit_logs_deleted integer not null default 0,
  support_audit_deleted integer not null default 0,
  support_sessions_deleted integer not null default 0,
  active_support_sessions_retained integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.audit_purge_events enable row level security;
revoke all on public.audit_purge_events from public, anon, authenticated;

create or replace function public.purge_platform_audit_logs(p_confirmation text)
returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_audit_logs_deleted integer := 0;
  v_support_audit_deleted integer := 0;
  v_support_sessions_deleted integer := 0;
  v_active_support_sessions_retained integer := 0;
begin
  if auth.uid() is null or not app.is_platform_owner() then
    raise exception 'حذف سجلات التدقيق متاح لمالك المنصة فقط' using errcode = '42501';
  end if;
  if p_confirmation is distinct from 'حذف سجلات التدقيق نهائيًا' then
    raise exception 'عبارة التأكيد غير مطابقة' using errcode = '22023';
  end if;

  select count(*) into v_active_support_sessions_retained
  from public.platform_support_sessions where ended_at is null;

  delete from public.audit_logs;
  get diagnostics v_audit_logs_deleted = row_count;

  delete from public.platform_support_audit;
  get diagnostics v_support_audit_deleted = row_count;

  delete from public.platform_support_sessions where ended_at is not null;
  get diagnostics v_support_sessions_deleted = row_count;

  insert into public.audit_purge_events (
    actor_user_id, audit_logs_deleted, support_audit_deleted,
    support_sessions_deleted, active_support_sessions_retained
  ) values (
    auth.uid(), v_audit_logs_deleted, v_support_audit_deleted,
    v_support_sessions_deleted, v_active_support_sessions_retained
  );

  return jsonb_build_object(
    'auditLogsDeleted', v_audit_logs_deleted,
    'supportAuditDeleted', v_support_audit_deleted,
    'supportSessionsDeleted', v_support_sessions_deleted,
    'activeSupportSessionsRetained', v_active_support_sessions_retained
  );
end;
$$;
revoke all on function public.purge_platform_audit_logs(text) from public, anon;
grant execute on function public.purge_platform_audit_logs(text) to authenticated;


-- ===== 20261022224500_platform_activity_retention.sql =====
-- سجل نشاط موحد للمنصة، حذف نطاقي، واحتفاظ يومي قابل للضبط.
-- ينفذ الحذف فقط عند تفعيل مالك المنصة مدة الاحتفاظ صراحةً.

-- استعادة العضوية عبر النطاق الذي حُذفت منه، لا عبر primary_branch_id الحالي.
-- هذا يحل حالات العضوية المرتبطة بنطاق آخر أو التي تغير نطاقها بعد الحذف،
-- ولا يمنح المدير صلاحية خارج نطاق الحذف الأصلي.
create or replace function public.restore_org_membership(
  p_membership_id uuid,
  p_reason text default null
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_company uuid;
  v_deleted timestamptz;
  v_deleted_scope_type text;
  v_deleted_scope_id uuid;
  v_status text;
  v_actor uuid;
  v_owner boolean := app.is_platform_owner();
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  perform app.assert_org_reason(v_reason);
  perform set_config('app.org_lifecycle_write', 'on', true);

  select m.company_id, m.deleted_at, m.deleted_scope_type, m.deleted_scope_id, m.status
    into v_company, v_deleted, v_deleted_scope_type, v_deleted_scope_id, v_status
  from public.memberships m
  where m.id = p_membership_id
  for update;
  if not found then raise exception 'العضوية غير موجودة' using errcode = 'P0002'; end if;
  if v_deleted is null then raise exception 'الموظف غير محذوف' using errcode = '22023'; end if;

  v_actor := app.membership_id(v_company);
  if not (
    v_owner
    or app.has_permission(v_company, 'membership.manage')
    or app.has_permission(v_company, 'company.manage')
  ) then
    raise exception 'لا تملك صلاحية إدارة الموظفين' using errcode = '42501';
  end if;

  if not v_owner then
    if v_deleted_scope_type = 'company' then
      if not app.actor_company_wide(v_actor) then
        raise exception 'استعادة موظف محذوف من المنشأة تتطلب نطاقًا شاملًا' using errcode = '42501';
      end if;
    elsif v_deleted_scope_type = 'branch' then
      if v_deleted_scope_id is null or not app.actor_covers_branch(v_actor, v_deleted_scope_id) then
        raise exception 'الموظف خارج نطاقك' using errcode = '42501';
      end if;
    elsif v_deleted_scope_type = 'brand' then
      if v_deleted_scope_id is null or not app.actor_covers_brand(v_actor, v_deleted_scope_id) then
        raise exception 'الموظف خارج نطاقك' using errcode = '42501';
      end if;
    elsif not app.scope_covers_membership(v_actor, p_membership_id) then
      -- السجلات الأقدم التي لا تحفظ نطاق الحذف لا تمنح استعادة أوسع.
      raise exception 'الموظف خارج نطاقك' using errcode = '42501';
    end if;
  end if;

  if not app.company_available(v_company) then
    raise exception 'المنشأة غير متاحة. استعد المنشأة وتأكد من تفعيلها أولًا.' using errcode = '42501';
  end if;

  update public.memberships
    set deleted_at = null, deleted_by = null, deleted_reason = null,
        deleted_scope_type = null, deleted_scope_id = null, updated_at = now()
  where id = p_membership_id;

  perform app.org_audit(v_company, 'membership.restored', 'membership', p_membership_id,
    jsonb_build_object('deletedAt', v_deleted, 'status', v_status, 'reason', v_reason),
    jsonb_build_object('deletedAt', null, 'status', v_status));

  return jsonb_build_object('restored', true, 'membershipId', p_membership_id);
end;
$$;
revoke all on function public.restore_org_membership(uuid, text) from public, anon;
grant execute on function public.restore_org_membership(uuid, text) to authenticated;

-- توسعة سجل ملخصات المسح. لا يحتوي على بيانات تشغيلية أو أسرار.
alter table public.audit_purge_events
  alter column actor_user_id drop not null,
  add column if not exists company_id uuid references public.companies(id) on delete set null,
  add column if not exists purge_scope text not null default 'platform';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'audit_purge_events_scope_check'
      and conrelid = 'public.audit_purge_events'::regclass
  ) then
    alter table public.audit_purge_events
      add constraint audit_purge_events_scope_check
      check (purge_scope in ('platform', 'company', 'retention'));
  end if;
end $$;
create index if not exists audit_purge_events_company_time_idx
  on public.audit_purge_events(company_id, created_at desc);

create table if not exists public.platform_activity_retention (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  retention_days integer,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint platform_activity_retention_days_check
    check (retention_days is null or retention_days between 1 and 3650),
  constraint platform_activity_retention_enabled_days_check
    check (not enabled or retention_days is not null)
);
insert into public.platform_activity_retention(id, enabled, retention_days)
values (true, false, null)
on conflict (id) do nothing;
alter table public.platform_activity_retention enable row level security;
revoke all on public.platform_activity_retention from public, anon, authenticated;

create or replace function public.get_platform_activity_retention()
returns jsonb
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_setting public.platform_activity_retention;
begin
  if auth.uid() is null or not app.is_platform_owner() then
    raise exception 'إعداد الاحتفاظ بسجل النشاط متاح لمالك المنصة فقط' using errcode = '42501';
  end if;
  select * into v_setting from public.platform_activity_retention where id = true;
  return jsonb_build_object(
    'enabled', coalesce(v_setting.enabled, false),
    'retentionDays', v_setting.retention_days,
    'updatedAt', v_setting.updated_at,
    'updatedBy', v_setting.updated_by
  );
end;
$$;
revoke all on function public.get_platform_activity_retention() from public, anon;
grant execute on function public.get_platform_activity_retention() to authenticated;

create or replace function public.set_platform_activity_retention(
  p_enabled boolean,
  p_retention_days integer
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_before jsonb;
  v_setting public.platform_activity_retention;
begin
  if auth.uid() is null or not app.is_platform_owner() then
    raise exception 'إعداد الاحتفاظ بسجل النشاط متاح لمالك المنصة فقط' using errcode = '42501';
  end if;
  if p_enabled and (p_retention_days is null or p_retention_days < 1 or p_retention_days > 3650) then
    raise exception 'اختر مدة من يوم واحد إلى 3650 يومًا' using errcode = '22023';
  end if;
  if p_retention_days is not null and (p_retention_days < 1 or p_retention_days > 3650) then
    raise exception 'مدة الاحتفاظ يجب أن تكون بين يوم واحد و3650 يومًا' using errcode = '22023';
  end if;

  select jsonb_build_object('enabled', enabled, 'retentionDays', retention_days)
    into v_before from public.platform_activity_retention where id = true;
  insert into public.platform_activity_retention(id, enabled, retention_days, updated_by, updated_at)
    values (true, coalesce(p_enabled, false), p_retention_days, auth.uid(), now())
  on conflict (id) do update set
    enabled = excluded.enabled,
    retention_days = excluded.retention_days,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at
  returning * into v_setting;

  insert into public.audit_logs(
    company_id, actor_user_id, actor_membership_id, action, entity_type, entity_id,
    before, after, severity
  ) values (
    null, auth.uid(), null, 'platform.activity_retention.updated', 'platform_setting',
    'activity_retention', v_before,
    jsonb_build_object('enabled', v_setting.enabled, 'retentionDays', v_setting.retention_days),
    'warning'
  );
  return jsonb_build_object(
    'enabled', v_setting.enabled,
    'retentionDays', v_setting.retention_days,
    'updatedAt', v_setting.updated_at,
    'updatedBy', v_setting.updated_by
  );
end;
$$;
revoke all on function public.set_platform_activity_retention(boolean, integer) from public, anon;
grant execute on function public.set_platform_activity_retention(boolean, integer) to authenticated;

create or replace function public.list_platform_activity(p_limit integer default 300)
returns table (
  id text,
  company_id uuid,
  company_name text,
  actor_user_id uuid,
  actor_name text,
  actor_membership_id uuid,
  action text,
  entity_type text,
  entity_id text,
  severity text,
  created_at timestamptz,
  source text
)
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if auth.uid() is null or not app.is_platform_owner() then
    raise exception 'سجل نشاط المنصة متاح لمالك المنصة فقط' using errcode = '42501';
  end if;

  return query
  select events.id, events.company_id, events.company_name, events.actor_user_id,
         events.actor_name, events.actor_membership_id, events.action, events.entity_type,
         events.entity_id, events.severity, events.created_at, events.source
  from (
    select 'organization:' || a.id::text as id,
           a.company_id,
           c.name as company_name,
           a.actor_user_id,
           coalesce(nullif(mp.full_name, ''), nullif(p.full_name, ''), 'النظام') as actor_name,
           a.actor_membership_id,
           a.action,
           a.entity_type,
           a.entity_id,
           a.severity,
           a.created_at,
           'organization'::text as source
    from public.audit_logs a
    left join public.companies c on c.id = a.company_id
    left join public.memberships am on am.id = a.actor_membership_id
    left join public.membership_profiles mp on mp.membership_id = am.id
    left join public.profiles p on p.id = a.actor_user_id
    where not exists (
      select 1 from public.platform_support_audit s
      where s.owner_user_id = a.actor_user_id
        and s.company_id is not distinct from a.company_id
        and s.action = a.action
        and s.entity_type = a.entity_type
        and s.entity_id is not distinct from a.entity_id
        and s.created_at = a.created_at
    )

    union all

    select 'support:' || s.id::text,
           s.company_id,
           c.name,
           s.owner_user_id,
           coalesce(nullif(p.full_name, ''), 'مالك المنصة'),
           null::uuid,
           s.action,
           s.entity_type,
           s.entity_id,
           'warning'::text,
           s.created_at,
           'support'::text
    from public.platform_support_audit s
    left join public.companies c on c.id = s.company_id
    left join public.profiles p on p.id = s.owner_user_id

    union all

    select 'maintenance:' || e.id::text,
           e.company_id,
           c.name,
           e.actor_user_id,
           coalesce(nullif(p.full_name, ''), case when e.actor_user_id is null then 'النظام' else 'مالك المنصة' end),
           null::uuid,
           case e.purge_scope
             when 'company' then 'activity.company_logs.purged'
             when 'retention' then 'platform.activity.retention_purged'
             else 'platform.activity.purged'
           end,
           'activity_log'::text,
           null::text,
           'warning'::text,
           e.created_at,
           'maintenance'::text
    from public.audit_purge_events e
    left join public.companies c on c.id = e.company_id
    left join public.profiles p on p.id = e.actor_user_id
  ) events
  order by events.created_at desc
  limit greatest(1, least(coalesce(p_limit, 300), 500));
end;
$$;
revoke all on function public.list_platform_activity(integer) from public, anon;
grant execute on function public.list_platform_activity(integer) to authenticated;

create or replace function public.purge_company_activity_logs(
  p_company_id uuid,
  p_confirmation text
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_deleted integer := 0;
  v_support_retained integer := 0;
  v_active_sessions integer := 0;
  v_owner boolean := app.is_platform_owner();
begin
  if auth.uid() is null then raise exception 'unauthenticated' using errcode = '42501'; end if;
  if p_confirmation is distinct from 'حذف سجل نشاط المنشأة نهائيًا' then
    raise exception 'عبارة التأكيد غير مطابقة' using errcode = '22023';
  end if;
  if not (
    app.has_permission(p_company_id, 'company.manage')
    or (v_owner and app.has_platform_support_access(p_company_id))
  ) then
    raise exception 'حذف سجل نشاط المنشأة يتطلب صلاحية إدارة المنشأة أو جلسة دعم موثقة' using errcode = '42501';
  end if;
  if not exists (select 1 from public.companies c where c.id = p_company_id) then
    raise exception 'المنشأة غير موجودة' using errcode = 'P0002';
  end if;

  delete from public.audit_logs a
  where a.company_id = p_company_id
    and not exists (
      select 1 from public.platform_support_audit s
      where s.owner_user_id = a.actor_user_id
        and s.company_id is not distinct from a.company_id
        and s.action = a.action
        and s.entity_type = a.entity_type
        and s.entity_id is not distinct from a.entity_id
        and s.created_at = a.created_at
    );
  get diagnostics v_deleted = row_count;

  select count(*)::integer into v_support_retained
    from public.platform_support_audit where company_id = p_company_id;
  select count(*)::integer into v_active_sessions
    from public.platform_support_sessions where company_id = p_company_id and ended_at is null;

  insert into public.audit_purge_events(
    actor_user_id, company_id, purge_scope, audit_logs_deleted,
    support_audit_deleted, support_sessions_deleted, active_support_sessions_retained
  ) values (auth.uid(), p_company_id, 'company', v_deleted, 0, 0, v_active_sessions);

  return jsonb_build_object(
    'auditLogsDeleted', v_deleted,
    'supportAuditRetained', v_support_retained,
    'activeSupportSessionsRetained', v_active_sessions
  );
end;
$$;
revoke all on function public.purge_company_activity_logs(uuid, text) from public, anon;
grant execute on function public.purge_company_activity_logs(uuid, text) to authenticated;

create or replace function public.purge_platform_audit_logs(p_confirmation text)
returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_audit_logs_deleted integer := 0;
  v_support_audit_deleted integer := 0;
  v_support_sessions_deleted integer := 0;
  v_active_support_sessions_retained integer := 0;
begin
  if auth.uid() is null or not app.is_platform_owner() then
    raise exception 'حذف سجل نشاط المنصة متاح لمالك المنصة فقط' using errcode = '42501';
  end if;
  if p_confirmation is distinct from 'حذف سجل نشاط المنصة نهائيًا' then
    raise exception 'عبارة التأكيد غير مطابقة' using errcode = '22023';
  end if;

  select count(*)::integer into v_active_support_sessions_retained
    from public.platform_support_sessions where ended_at is null;
  delete from public.audit_logs;
  get diagnostics v_audit_logs_deleted = row_count;
  delete from public.platform_support_audit;
  get diagnostics v_support_audit_deleted = row_count;
  delete from public.platform_support_sessions where ended_at is not null;
  get diagnostics v_support_sessions_deleted = row_count;

  insert into public.audit_purge_events(
    actor_user_id, company_id, purge_scope, audit_logs_deleted, support_audit_deleted,
    support_sessions_deleted, active_support_sessions_retained
  ) values (
    auth.uid(), null, 'platform', v_audit_logs_deleted, v_support_audit_deleted,
    v_support_sessions_deleted, v_active_support_sessions_retained
  );

  return jsonb_build_object(
    'auditLogsDeleted', v_audit_logs_deleted,
    'supportAuditDeleted', v_support_audit_deleted,
    'supportSessionsDeleted', v_support_sessions_deleted,
    'activeSupportSessionsRetained', v_active_support_sessions_retained
  );
end;
$$;
revoke all on function public.purge_platform_audit_logs(text) from public, anon;
grant execute on function public.purge_platform_audit_logs(text) to authenticated;

create or replace function public.purge_expired_platform_activity_logs()
returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_days integer;
  v_cutoff timestamptz;
  v_audit_deleted integer := 0;
  v_support_deleted integer := 0;
  v_sessions_deleted integer := 0;
  v_purge_events_deleted integer := 0;
begin
  select retention_days into v_days
  from public.platform_activity_retention
  where id = true and enabled = true;
  if v_days is null then
    return jsonb_build_object('ran', false, 'reason', 'retention_disabled');
  end if;
  v_cutoff := now() - make_interval(days => v_days);

  delete from public.audit_logs where created_at < v_cutoff;
  get diagnostics v_audit_deleted = row_count;
  delete from public.platform_support_audit where created_at < v_cutoff;
  get diagnostics v_support_deleted = row_count;
  delete from public.platform_support_sessions
    where ended_at is not null and ended_at < v_cutoff;
  get diagnostics v_sessions_deleted = row_count;
  delete from public.audit_purge_events where created_at < v_cutoff;
  get diagnostics v_purge_events_deleted = row_count;

  if v_audit_deleted + v_support_deleted + v_sessions_deleted + v_purge_events_deleted > 0 then
    insert into public.audit_purge_events(
      actor_user_id, purge_scope, audit_logs_deleted, support_audit_deleted,
      support_sessions_deleted, active_support_sessions_retained
    )
    select null, 'retention', v_audit_deleted, v_support_deleted,
           v_sessions_deleted,
           (select count(*)::integer from public.platform_support_sessions where ended_at is null);
  end if;

  return jsonb_build_object(
    'ran', true,
    'cutoff', v_cutoff,
    'auditLogsDeleted', v_audit_deleted,
    'supportAuditDeleted', v_support_deleted,
    'supportSessionsDeleted', v_sessions_deleted,
    'purgeEventsDeleted', v_purge_events_deleted
  );
end;
$$;
revoke all on function public.purge_expired_platform_activity_logs() from public, anon, authenticated;
grant execute on function public.purge_expired_platform_activity_logs() to postgres, service_role;

-- pg_cron is already enabled in the TaskFlow Supabase project. On a fresh
-- database without that extension, the app remains safe but the job must be
-- enabled from Supabase Cron after pg_cron is installed.
do $$
begin
  if to_regnamespace('cron') is not null then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = ''taskflow-platform-activity-retention''';
    execute 'select cron.schedule(''taskflow-platform-activity-retention'', ''15 3 * * *'', ''select public.purge_expired_platform_activity_logs()'')';
  else
    raise notice 'pg_cron is not enabled; platform activity retention remains inactive until Cron is configured.';
  end if;
end $$;


-- ===== 20261023010000_company_owner_access.sql =====
-- 0023: مالك المنشأة يملك منشأته بالكامل دون أن يصبح مالكًا للمنصة.
-- يعالج العضويات القديمة التي لم تُربط بدور company_admin، مع الحفاظ على
-- صلاحيات الشركة قابلة للتخصيص لبقية الموظفين.

create or replace function app.is_company_owner(p_company_id uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1
    from public.memberships m
    where m.company_id = p_company_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.deleted_at is null
      and m.is_company_owner = true
  );
$$;

create or replace function app.has_permission(p_company uuid, p_permission text) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select (p_permission like 'platform.%' and app.has_platform_permission(p_permission))
    or (p_permission not like 'platform.%' and app.has_platform_support_access(p_company))
    or (p_permission not like 'platform.%' and app.is_company_owner(p_company))
    or exists (
      select 1
      from public.memberships m
      join public.membership_roles mr on mr.membership_id=m.id
        and (mr.expires_at is null or mr.expires_at>now())
      join public.roles r on r.id=mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id=r.id
      where m.user_id=auth.uid() and m.company_id=p_company and m.status='active'
        and m.deleted_at is null and rp.permission_key=p_permission
    );
$$;

create or replace function app.actor_company_wide(p_actor uuid) returns boolean
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1 from public.memberships m
    where m.id=p_actor and m.status='active' and m.deleted_at is null
      and m.is_company_owner=true
  )
  or exists (
    select 1
    from public.membership_roles mr
    join public.roles r on r.id = mr.role_id and r.deleted_at is null
    join public.role_scopes rs on rs.role_id = r.id
    where mr.membership_id = p_actor
      and (mr.expires_at is null or mr.expires_at > now())
      and rs.scope_type = 'company'
  )
  or exists (
    select 1 from public.membership_access_grants g
    where g.membership_id = p_actor and g.scope_type = 'company'
      and g.revoked_at is null
  );
$$;

-- نحافظ على الدالة السابقة كتنفيذ أساسي ونضيف طبقة إثراء صغيرة؛ هذا يقلل
-- احتمال اختلاف سياق الفروع والعلامات عن المنطق الموجود في الإصدار المنشور.
alter function public.my_access_context(uuid) rename to my_access_context_base;

create or replace function public.my_access_context(p_company_id uuid default null)
  returns jsonb
  language plpgsql stable security definer
  set search_path = public, app, pg_temp
as $$
declare
  v_context jsonb;
  v_permissions jsonb;
begin
  v_context := public.my_access_context_base(p_company_id);
  if p_company_id is not null and app.is_company_owner(p_company_id) then
    v_permissions := coalesce(v_context->'permissions', '[]'::jsonb)
      || to_jsonb(array[
        'task.view','task.create','task.update','task.cancel','task.assign',
        'task.share','task.complete','task.review','task.approve','task.return',
        'task.reopen','task.template.manage','task.category.manage',
        'personal_task.view_others','attachment.upload','attachment.delete',
        'attachment.retention.manage','user.view','user.manage','membership.manage',
        'role.view','role.manage','supervision.manage','company.view',
        'company.manage','brand.manage','branch.manage','company.settings.manage',
        'report.view','report.export','audit.view'
      ]);
    v_context := jsonb_set(v_context, '{permissions}', v_permissions, true);
    v_context := jsonb_set(v_context, '{company_wide}', 'true'::jsonb, true);
  end if;
  return v_context;
end;
$$;

grant execute on function public.my_access_context(uuid) to authenticated;
revoke all on function public.my_access_context_base(uuid) from public, anon;
grant execute on function public.my_access_context_base(uuid) to authenticated;


-- ===== 20261023020000_support_role_management.sql =====
-- 0024: توحيد سياسات الأدوار مع جلسة دعم مالك المنصة.
-- كانت الكتابة تعتمد على has_permission، بينما القراءة القديمة تعتمد على
-- is_member فقط؛ فكان الدعم يُمنع من تحميل الصلاحيات قبل محاولة حفظها.

alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.role_scopes enable row level security;

drop policy if exists roles_select on public.roles;
create policy roles_select on public.roles for select to authenticated using (
  deleted_at is null and (
    (company_id is null and app.is_platform_owner())
    or (
      company_id is not null
      and app.company_available(company_id)
      and (
        app.has_platform_support_access(company_id)
        or app.is_member(company_id)
      )
    )
  )
);

drop policy if exists roles_write on public.roles;
create policy roles_write on public.roles for all to authenticated
using (
  (company_id is null and app.is_platform_owner())
  or (
    company_id is not null
    and app.company_available(company_id)
    and app.has_permission(company_id, 'role.manage')
  )
)
with check (
  (company_id is null and app.is_platform_owner())
  or (
    company_id is not null
    and app.company_available(company_id)
    and app.has_permission(company_id, 'role.manage')
  )
);

drop policy if exists role_permissions_select on public.role_permissions;
create policy role_permissions_select on public.role_permissions for select to authenticated using (
  exists (
    select 1
    from public.roles r
    where r.id = role_id
      and r.deleted_at is null
      and (
        (r.company_id is null and app.is_platform_owner())
        or (
          r.company_id is not null
          and app.company_available(r.company_id)
          and (
            app.has_platform_support_access(r.company_id)
            or app.is_member(r.company_id)
          )
        )
      )
  )
);

drop policy if exists role_permissions_write on public.role_permissions;
create policy role_permissions_write on public.role_permissions for all to authenticated using (
  exists (
    select 1
    from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (
          r.company_id is not null
          and app.company_available(r.company_id)
          and app.has_permission(r.company_id, 'role.manage')
        )
      )
  )
) with check (
  exists (
    select 1
    from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (
          r.company_id is not null
          and app.company_available(r.company_id)
          and app.has_permission(r.company_id, 'role.manage')
        )
      )
  )
);

drop policy if exists role_scopes_select on public.role_scopes;
create policy role_scopes_select on public.role_scopes for select to authenticated using (
  exists (
    select 1
    from public.roles r
    where r.id = role_id
      and r.deleted_at is null
      and (
        (r.company_id is null and app.is_platform_owner())
        or (
          r.company_id is not null
          and app.company_available(r.company_id)
          and (
            app.has_platform_support_access(r.company_id)
            or app.is_member(r.company_id)
          )
        )
      )
  )
);

drop policy if exists role_scopes_write on public.role_scopes;
create policy role_scopes_write on public.role_scopes for all to authenticated using (
  exists (
    select 1
    from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (
          r.company_id is not null
          and app.company_available(r.company_id)
          and app.has_permission(r.company_id, 'role.manage')
        )
      )
  )
) with check (
  exists (
    select 1
    from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (
          r.company_id is not null
          and app.company_available(r.company_id)
          and app.has_permission(r.company_id, 'role.manage')
        )
      )
  )
);


-- ===== 20261023030000_harden_role_management_access.sql =====
-- 0025: إصلاح نهائي لإدارة الأدوار.
-- يستخدم تحققًا مباشرًا حتى تعمل الصلاحية عند وجود بيانات قديمة أو أدوار
-- نظامية غير مرتبطة بعضوية المالك.

create or replace function app.can_manage_company_roles(p_company_id uuid)
returns boolean
language sql stable security definer
set search_path = public, app, pg_temp as $$
  select
    app.has_platform_support_access(p_company_id)
    or exists (
      select 1
      from public.memberships m
      where m.company_id = p_company_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.deleted_at is null
        and m.is_company_owner = true
    )
    or exists (
      select 1
      from public.memberships m
      join public.membership_roles mr on mr.membership_id = m.id
        and (mr.expires_at is null or mr.expires_at > now())
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id = r.id
      where m.company_id = p_company_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.deleted_at is null
        and rp.permission_key = 'role.manage'
    );
$$;

create or replace function app.can_view_company_roles(p_company_id uuid)
returns boolean
language sql stable security definer
set search_path = public, app, pg_temp as $$
  select app.can_manage_company_roles(p_company_id)
    or app.has_platform_support_access(p_company_id)
    or app.is_member(p_company_id);
$$;

revoke all on function app.can_manage_company_roles(uuid) from public, anon;
revoke all on function app.can_view_company_roles(uuid) from public, anon;
grant execute on function app.can_manage_company_roles(uuid) to authenticated;
grant execute on function app.can_view_company_roles(uuid) to authenticated;

drop policy if exists roles_select on public.roles;
create policy roles_select on public.roles for select to authenticated using (
  deleted_at is null
  and (
    (company_id is null and app.is_platform_owner())
    or (company_id is not null and app.company_available(company_id)
        and app.can_view_company_roles(company_id))
  )
);

drop policy if exists roles_write on public.roles;
create policy roles_write on public.roles for all to authenticated
using (
  (company_id is null and app.is_platform_owner())
  or (company_id is not null and app.company_available(company_id)
      and app.can_manage_company_roles(company_id))
)
with check (
  (company_id is null and app.is_platform_owner())
  or (company_id is not null and app.company_available(company_id)
      and app.can_manage_company_roles(company_id))
);

drop policy if exists role_permissions_select on public.role_permissions;
create policy role_permissions_select on public.role_permissions
for select to authenticated using (
  exists (
    select 1 from public.roles r
    where r.id = role_id and r.deleted_at is null
      and r.company_id is not null
      and app.company_available(r.company_id)
      and app.can_view_company_roles(r.company_id)
  )
  or exists (
    select 1 from public.roles r
    where r.id = role_id and r.company_id is null
      and app.is_platform_owner()
  )
);

drop policy if exists role_permissions_write on public.role_permissions;
create policy role_permissions_write on public.role_permissions
for all to authenticated using (
  exists (
    select 1 from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (r.company_id is not null and app.company_available(r.company_id)
            and app.can_manage_company_roles(r.company_id))
      )
  )
) with check (
  exists (
    select 1 from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (r.company_id is not null and app.company_available(r.company_id)
            and app.can_manage_company_roles(r.company_id))
      )
  )
);

drop policy if exists role_scopes_select on public.role_scopes;
create policy role_scopes_select on public.role_scopes
for select to authenticated using (
  exists (
    select 1 from public.roles r
    where r.id = role_id
      and r.deleted_at is null
      and (
        (r.company_id is null and app.is_platform_owner())
        or (r.company_id is not null and app.company_available(r.company_id)
            and app.can_view_company_roles(r.company_id))
      )
  )
);

drop policy if exists role_scopes_write on public.role_scopes;
create policy role_scopes_write on public.role_scopes
for all to authenticated using (
  exists (
    select 1 from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (r.company_id is not null and app.company_available(r.company_id)
            and app.can_manage_company_roles(r.company_id))
      )
  )
) with check (
  exists (
    select 1 from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (r.company_id is not null and app.company_available(r.company_id)
            and app.can_manage_company_roles(r.company_id))
      )
  )
);


-- ===== 20261023040000_assignment_only_task_visibility.sql =====
-- 0026: رؤية المهام للمسؤول أو المشرف فقط.
-- صلاحية task.view وحدها لا تفتح كل مهام الشركة؛ يجب أن يكون المستخدم
-- منشئ المهمة أو مسؤولًا عنها أو معتمدًا لها أو مشرفًا على أحد مسؤوليها.

create or replace function app.can_view_task(p_task uuid)
returns boolean
language sql stable security definer
set search_path = public, app, pg_temp as $$
  with t as (
    select *
    from public.tasks
    where id = p_task
      and deleted_at is null
      and app.company_available(company_id)
      and (brand_id is null or app.brand_available(brand_id))
      and (branch_id is null or app.branch_available(branch_id))
  ),
  me as (
    select app.membership_id((select company_id from t)) as mid
  )
  select exists (
    select 1
    from t, me
    where app.has_platform_support_access(t.company_id)
      or (
        me.mid is not null
        and app.has_permission(t.company_id, 'task.view')
        and (
          t.created_by_membership_id = me.mid
          or t.approver_membership_id = me.mid
          or app.is_task_assignee(t.id, me.mid)
          or (
            app.has_permission(t.company_id, 'task.review')
            and (
              app.actor_company_wide(me.mid)
              or (t.branch_id is not null and app.actor_covers_branch(me.mid, t.branch_id))
              or (t.brand_id is not null and app.actor_covers_brand(me.mid, t.brand_id))
            )
          )
          or exists (
            select 1
            from public.supervision_relations sr
            join public.task_assignees ta
              on ta.task_id = t.id
             and ta.membership_id = sr.subordinate_membership_id
             and ta.unassigned_at is null
            where sr.company_id = t.company_id
              and sr.supervisor_membership_id = me.mid
              and sr.can_view_tasks = true
              and sr.ends_at is null
              and app.membership_active(sr.subordinate_membership_id)
              and app.membership_active(sr.supervisor_membership_id)
          )
        )
      )
  );
$$;


-- ===== 20261023050000_supervision_role_hierarchy.sql =====
-- 0027: تسلسل إشرافي مستقل قابل للضبط لكل دور.
-- يضيف العمود ويهيئ إعدادًا ابتدائيًا مرة واحدة فقط؛ لا يغيّر سجلات الأعضاء أو العلاقات.
do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'roles'
      and column_name = 'supervises_role_ids'
  ) then
    alter table public.roles
      add column supervises_role_ids uuid[] not null default '{}'::uuid[];

    -- بداية متوافقة مع ترتيب الأولوية الحالي (الأقل رقمًا أقوى).
    -- يمكن تعديل هذه القواعد لاحقًا من صفحة تحرير الدور.
    update public.roles as supervisor_role
    set supervises_role_ids = coalesce(
      (
        select array_agg(subordinate_role.id order by subordinate_role.priority, subordinate_role.name)
        from public.roles as subordinate_role
        where subordinate_role.company_id = supervisor_role.company_id
          and subordinate_role.id <> supervisor_role.id
          and subordinate_role.deleted_at is null
          and subordinate_role.priority > supervisor_role.priority
      ),
      '{}'::uuid[]
    )
    where supervisor_role.company_id is not null
      and supervisor_role.deleted_at is null;
  end if;
end;
$$;


-- ===== 20261023060000_confirmed_role_deletion_and_owner_delegation.sql =====
-- 0028: تأكيد حذف الدور مع تنظيف الإسنادات والتسلسل داخل معاملة واحدة.
-- يحذف رابط الدور فقط، ويُبقي حساب العضو وملفه وعضوياته وسجلات النشاط كما هي.
-- إدارة الأدوار لمالك المنشأة أو لحامل role.manage المفوّض؛ منح/سحب role.manage للمالك وحده.

create or replace function app.is_company_owner(p_company_id uuid)
returns boolean
language sql stable security definer
set search_path = public, app, pg_temp as $$
  select exists (
    select 1
    from public.memberships m
    where m.company_id = p_company_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.deleted_at is null
      and m.is_company_owner = true
  );
$$;

create or replace function app.can_manage_company_roles(p_company_id uuid)
returns boolean
language sql stable security definer
set search_path = public, app, pg_temp as $$
  select app.is_company_owner(p_company_id)
    or exists (
      select 1
      from public.memberships m
      join public.membership_roles mr on mr.membership_id = m.id
        and (mr.expires_at is null or mr.expires_at > now())
      join public.roles r on r.id = mr.role_id and r.deleted_at is null
      join public.role_permissions rp on rp.role_id = r.id
      where m.company_id = p_company_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.deleted_at is null
        and rp.permission_key = 'role.manage'
    );
$$;

-- يستطيع موظف role.manage إدارة بقية الصلاحيات، لكن تفويض role.manage نفسه
-- أو سحبه يبقى حصريًا لمالك المنشأة.
revoke all on function app.is_company_owner(uuid) from public, anon;
revoke all on function app.can_manage_company_roles(uuid) from public, anon;
grant execute on function app.is_company_owner(uuid) to authenticated;
grant execute on function app.can_manage_company_roles(uuid) to authenticated;

-- الكتابة المباشرة مسموحة للأدوار النشطة فقط. الحذف (حتى المنطقي) يمر
-- عبر RPC الذي يتحقق من معاينة الأثر وينظف الإسنادات والتسلسل ذريًا.
drop policy if exists roles_write on public.roles;
drop policy if exists roles_insert on public.roles;
drop policy if exists roles_update on public.roles;
drop policy if exists roles_delete on public.roles;
create policy roles_insert on public.roles
for insert to authenticated
with check (
  deleted_at is null
  and (
    (company_id is null and app.is_platform_owner())
    or (
      company_id is not null
      and app.company_available(company_id)
      and app.can_manage_company_roles(company_id)
    )
  )
);
create policy roles_update on public.roles
for update to authenticated
using (
  deleted_at is null
  and (
    (company_id is null and app.is_platform_owner())
    or (company_id is not null and app.company_available(company_id) and app.can_manage_company_roles(company_id))
  )
)
with check (
  deleted_at is null
  and (
    (company_id is null and app.is_platform_owner())
    or (company_id is not null and app.company_available(company_id) and app.can_manage_company_roles(company_id))
  )
);
create policy roles_delete on public.roles
for delete to authenticated
using (false);

drop policy if exists role_permissions_write on public.role_permissions;
create policy role_permissions_write on public.role_permissions
for all to authenticated
using (
  exists (
    select 1 from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (
          r.company_id is not null
          and app.company_available(r.company_id)
          and app.can_manage_company_roles(r.company_id)
          and (permission_key <> 'role.manage' or app.is_company_owner(r.company_id))
        )
      )
  )
)
with check (
  exists (
    select 1 from public.roles r
    where r.id = role_id
      and (
        (r.company_id is null and app.is_platform_owner())
        or (
          r.company_id is not null
          and app.company_available(r.company_id)
          and app.can_manage_company_roles(r.company_id)
          and (permission_key <> 'role.manage' or app.is_company_owner(r.company_id))
        )
      )
  )
);

create or replace function public.company_role_deletion_impact(
  p_company_id uuid,
  p_role_id uuid
) returns jsonb
language plpgsql stable security definer
set search_path = public, app, pg_temp as $$
declare
  v_role public.roles%rowtype;
  v_members jsonb;
  v_dependent_roles jsonb;
begin
  if auth.uid() is null then
    raise exception 'يلزم تسجيل الدخول لمعاينة حذف الدور' using errcode = '42501';
  end if;

  select r.* into v_role
  from public.roles r
  where r.id = p_role_id
    and r.company_id = p_company_id
    and r.deleted_at is null;
  if not found then
    raise exception 'الدور غير موجود أو حُذف مسبقًا' using errcode = 'P0001';
  end if;
  if not app.company_available(p_company_id) or not app.can_manage_company_roles(p_company_id) then
    raise exception 'إدارة الأدوار متاحة لمالك المنشأة أو للمفوّضين بهذه الصلاحية فقط' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'membershipId', m.id,
        'fullName', coalesce(nullif(btrim(mp.full_name), ''), nullif(btrim(p.full_name), ''), nullif(btrim(m.employee_no), ''), 'عضو بدون اسم'),
        'membershipStatus', m.status,
        'isDeleted', (m.deleted_at is not null),
        'assignmentExpiresAt', mr.expires_at
      )
      order by coalesce(nullif(btrim(mp.full_name), ''), nullif(btrim(p.full_name), ''), nullif(btrim(m.employee_no), ''), 'عضو بدون اسم'), m.id
    ),
    '[]'::jsonb
  ) into v_members
  from public.membership_roles mr
  join public.memberships m on m.id = mr.membership_id and m.company_id = p_company_id
  left join public.membership_profiles mp on mp.membership_id = m.id
  left join public.profiles p on p.id = m.user_id
  where mr.role_id = v_role.id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', r.id, 'name', r.name, 'isDeleted', (r.deleted_at is not null))
      order by r.name, r.id
    ),
    '[]'::jsonb
  ) into v_dependent_roles
  from public.roles r
  where r.company_id = p_company_id
    and r.id <> v_role.id
    and v_role.id = any(coalesce(r.supervises_role_ids, '{}'::uuid[]));

  return jsonb_build_object(
    'roleId', v_role.id,
    'roleName', v_role.name,
    'assignedMembers', v_members,
    'dependentRoles', v_dependent_roles
  );
end;
$$;

create or replace function public.delete_company_role(
  p_company_id uuid,
  p_role_id uuid,
  p_expected_member_ids uuid[],
  p_expected_dependent_role_ids uuid[]
) returns jsonb
language plpgsql security definer
set search_path = public, app, pg_temp as $$
declare
  v_role public.roles%rowtype;
  v_member_ids uuid[] := '{}'::uuid[];
  v_expected_member_ids uuid[] := '{}'::uuid[];
  v_dependent_role_ids uuid[] := '{}'::uuid[];
  v_expected_dependent_role_ids uuid[] := '{}'::uuid[];
  v_deleted_assignments integer := 0;
  v_cleaned_roles integer := 0;
  v_now timestamptz := now();
begin
  if auth.uid() is null then
    raise exception 'يلزم تسجيل الدخول لحذف الدور' using errcode = '42501';
  end if;

  select r.* into v_role
  from public.roles r
  where r.id = p_role_id
    and r.company_id = p_company_id
    and r.deleted_at is null
  for update;
  if not found then
    raise exception 'الدور غير موجود أو حُذف مسبقًا' using errcode = 'P0001';
  end if;
  if not app.company_available(p_company_id) or not app.can_manage_company_roles(p_company_id) then
    raise exception 'إدارة الأدوار متاحة لمالك المنشأة أو للمفوّضين بهذه الصلاحية فقط' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.membership_roles mr
    left join public.memberships m on m.id = mr.membership_id
    where mr.role_id = v_role.id
      and (m.id is null or m.company_id <> p_company_id)
  ) then
    raise exception 'تعذّر الحذف لوجود إسناد خارج نطاق المنشأة؛ لم يتم تغيير أي بيانات' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(distinct mr.membership_id order by mr.membership_id), '{}'::uuid[])
  into v_member_ids
  from public.membership_roles mr
  join public.memberships m on m.id = mr.membership_id and m.company_id = p_company_id
  where mr.role_id = v_role.id;

  select coalesce(array_agg(r.id order by r.id), '{}'::uuid[])
  into v_dependent_role_ids
  from public.roles r
  where r.company_id = p_company_id
    and r.id <> v_role.id
    and v_role.id = any(coalesce(r.supervises_role_ids, '{}'::uuid[]));

  select coalesce(array_agg(x.id order by x.id), '{}'::uuid[])
  into v_expected_member_ids
  from (select distinct unnest(coalesce(p_expected_member_ids, '{}'::uuid[])) as id) x;
  select coalesce(array_agg(x.id order by x.id), '{}'::uuid[])
  into v_expected_dependent_role_ids
  from (select distinct unnest(coalesce(p_expected_dependent_role_ids, '{}'::uuid[])) as id) x;

  if v_member_ids is distinct from v_expected_member_ids
     or v_dependent_role_ids is distinct from v_expected_dependent_role_ids then
    raise exception 'تغيّرت ارتباطات الدور. أغلق التنبيه وافتح الحذف مجددًا لمراجعة الأسماء قبل الموافقة' using errcode = 'P0001';
  end if;

  -- حذف منطقي للدور أولًا؛ لا تُحذف بيانات العضويات أو الملفات الشخصية.
  update public.roles
  set deleted_at = v_now, updated_at = v_now
  where id = v_role.id and company_id = p_company_id;

  delete from public.membership_roles mr
  using public.memberships m
  where mr.role_id = v_role.id
    and m.id = mr.membership_id
    and m.company_id = p_company_id;
  get diagnostics v_deleted_assignments = row_count;

  update public.roles r
  set supervises_role_ids = array_remove(coalesce(r.supervises_role_ids, '{}'::uuid[]), v_role.id),
      updated_at = v_now
  where r.company_id = p_company_id
    and r.id <> v_role.id
    and v_role.id = any(coalesce(r.supervises_role_ids, '{}'::uuid[]));
  get diagnostics v_cleaned_roles = row_count;

  perform public.record_audit(
    p_company_id,
    'role.deleted',
    'role',
    v_role.id::text,
    jsonb_build_object(
      'name', v_role.name,
      'key', v_role.key,
      'assignedMembershipIds', to_jsonb(v_member_ids),
      'dependentRoleIds', to_jsonb(v_dependent_role_ids)
    ),
    jsonb_build_object(
      'deletedAt', v_now,
      'assignmentsRemoved', v_deleted_assignments,
      'hierarchyReferencesRemoved', v_cleaned_roles
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'assignmentsRemoved', v_deleted_assignments,
    'hierarchyReferencesRemoved', v_cleaned_roles
  );
end;
$$;

revoke all on function public.company_role_deletion_impact(uuid, uuid) from public, anon;
revoke all on function public.delete_company_role(uuid, uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.company_role_deletion_impact(uuid, uuid) to authenticated;
grant execute on function public.delete_company_role(uuid, uuid, uuid[], uuid[]) to authenticated;


-- ===== 20261023070000_role_trash_and_restore.sql =====
-- 0029: سلة محذوفات الأدوار واستعادتها بأمان.
-- لا تحذف هذه الوظائف بيانات الأعضاء، ولا تعيد تلقائيًا الإسنادات أو مراجع التسلسل السابقة.

create or replace function public.list_deleted_company_roles(
  p_company_id uuid
) returns setof public.roles
language plpgsql stable security definer
set search_path = public, app, pg_temp as $$
begin
  if auth.uid() is null then
    raise exception 'يلزم تسجيل الدخول لعرض سلة محذوفات الأدوار' using errcode = '42501';
  end if;
  if not app.company_available(p_company_id) or not app.can_manage_company_roles(p_company_id) then
    raise exception 'عرض سلة الأدوار متاح لمالك المنشأة أو للمفوّضين بإدارة الأدوار فقط' using errcode = '42501';
  end if;

  return query
    select r.*
    from public.roles r
    where r.company_id = p_company_id
      and r.deleted_at is not null
    order by r.deleted_at desc, r.name asc, r.id;
end;
$$;

create or replace function public.restore_company_role(
  p_company_id uuid,
  p_role_id uuid
) returns public.roles
language plpgsql security definer
set search_path = public, app, pg_temp as $$
declare
  v_role public.roles%rowtype;
  v_previous_deleted_at timestamptz;
  v_now timestamptz := now();
begin
  if auth.uid() is null then
    raise exception 'يلزم تسجيل الدخول لاستعادة الدور' using errcode = '42501';
  end if;
  if not app.company_available(p_company_id) or not app.can_manage_company_roles(p_company_id) then
    raise exception 'استعادة الأدوار متاحة لمالك المنشأة أو للمفوّضين بإدارة الأدوار فقط' using errcode = '42501';
  end if;

  select r.* into v_role
  from public.roles r
  where r.id = p_role_id
    and r.company_id = p_company_id
    and r.deleted_at is not null
  for update;
  if not found then
    raise exception 'الدور غير موجود في سلة المحذوفات' using errcode = 'P0001';
  end if;

  v_previous_deleted_at := v_role.deleted_at;
  update public.roles
  set deleted_at = null,
      updated_at = v_now
  where id = v_role.id
    and company_id = p_company_id
  returning * into v_role;

  perform public.record_audit(
    p_company_id,
    'role.restored',
    'role',
    v_role.id::text,
    jsonb_build_object('name', v_role.name, 'deletedAt', v_previous_deleted_at),
    jsonb_build_object(
      'restoredAt', v_now,
      'assignmentsRestored', false,
      'hierarchyReferencesRestored', false
    )
  );

  return v_role;
end;
$$;

revoke all on function public.list_deleted_company_roles(uuid) from public, anon;
revoke all on function public.restore_company_role(uuid, uuid) from public, anon;
grant execute on function public.list_deleted_company_roles(uuid) to authenticated;
grant execute on function public.restore_company_role(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';


-- ===== 20261023080000_recurring_generation_company_setting.sql =====
-- =============================================================================
-- TaskFlow: تحكم التوليد التلقائي للقوالب على مستوى المنشأة
--
-- الإعداد company-scoped: tasks.auto_generate_recurring = true.
-- القيمة الافتراضية غائبة/false، لذلك لا يبدأ إنشاء مهام تلقائيًا دون اختيار
-- مالك المنشأة أو المفوّض. زر التوليد اليدوي يستمر عبر generate_occurrences.
-- =============================================================================

create or replace function public.run_scheduled_generation(p_through_date date default null)
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_template record;
  v_result jsonb;
  v_created int := 0;
  v_skipped int := 0;
  v_through date := coalesce(p_through_date, (now() at time zone 'Asia/Riyadh')::date + 1);
  v_template_through date;
begin
  for v_template in
    select t.id, t.time_zone
      from public.task_templates t
     where t.deleted_at is null
       and t.status = 'active'
       and coalesce(t.recurrence ->> 'frequency', 'once') <> 'once'
       and exists (
         select 1
           from public.settings s
          where s.scope_type = 'company'
            and s.scope_id = t.company_id::text
            and s.key = 'tasks.auto_generate_recurring'
            and s.value = 'true'::jsonb
       )
  loop
    begin
      v_template_through := coalesce(
        p_through_date,
        (now() at time zone coalesce(v_template.time_zone, 'Asia/Riyadh'))::date + 1
      );
      v_result := public.generate_occurrences(v_template.id, v_template_through, 'cron');
      v_created := v_created + coalesce((v_result ->> 'created')::int, 0);
      v_skipped := v_skipped + coalesce((v_result ->> 'skipped')::int, 0);
    exception when others then
      -- لا نوقف الجدولة بسبب قالب واحد فاسد؛ نسجّل الخطأ دون إيقاف بقية القوالب.
      insert into public.audit_logs (action, entity_type, entity_id, severity, after)
      values ('task.occurrences_generation_failed', 'task_template', v_template.id::text, 'warning',
              jsonb_build_object('error', sqlerrm));
    end;
  end loop;

  return jsonb_build_object('created', v_created, 'skipped', v_skipped, 'through', v_through);
end;
$$;

-- تأكد من وجود مهمة واحدة فقط. إن لم يكن pg_cron متاحًا/مفعّلًا، لا يُفشل
-- الترحيل؛ يبقى التشغيل اليدوي متاحًا ويظهر تنبيه التفعيل في الواجهة.
do $sched$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid)
      from cron.job
     where jobname = 'taskflow-generate-occurrences';

    perform cron.schedule(
      'taskflow-generate-occurrences',
      '15 2 * * *', -- 02:15 UTC = 05:15 Asia/Riyadh
      $job$select public.run_scheduled_generation(null)$job$
    );
  else
    raise notice 'pg_cron غير مفعّل؛ فعّله من Supabase Database Extensions لتشغيل التوليد التلقائي.';
  end if;
end $sched$;


-- ===== 20261024060000_flexible_intraday_task_schedules.sql =====
-- =============================================================================
-- TaskFlow: جداول مرنة متعددة الجولات داخل اليوم
--
-- يحافظ على generate_occurrences القديم للقوالب الحالية، ويضيف مسارًا منفصلًا
-- لقوالب recurrence.frequency = 'flexible'. كل موعد يحمل مفتاحًا فريدًا
-- template:date:HHmm، لذلك لا يكرر تشغيل المجدول أو التشغيل اليدوي الجولة.
-- شكل window: { weekdays: [0..6], startTime: '08:30', endTime: '23:00',
--               intervalMinutes: 30 }. وقت النهاية غير شامل.
-- =============================================================================

alter function public.generate_occurrences(uuid, date, text)
  rename to generate_occurrences_legacy;

create or replace function public.generate_flexible_occurrences(
  p_template_id uuid,
  p_through_date date,
  p_request_id text
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_template public.task_templates;
  v_actor uuid;
  v_user uuid := auth.uid();
  v_rec jsonb;
  v_window jsonb;
  v_dates date[] := '{}';
  v_day date;
  v_weekday int;
  v_start_time time;
  v_end_time time;
  v_interval int;
  v_local_start timestamp without time zone;
  v_local_end timestamp without time zone;
  v_local_occurrence timestamp without time zone;
  v_occurrence_date date;
  v_start_at timestamptz;
  v_due_at timestamptz;
  v_key text;
  v_title text;
  v_task_id uuid;
  v_assignee record;
  v_from date;
  v_last date;
  v_until date;
  v_max int;
  v_excludes text[];
  v_created int := 0;
  v_skipped int := 0;
  v_total_occurrences int := 0;
  v_completed_through date;
  v_stop boolean := false;
  v_hit_max boolean := false;
begin
  select * into v_template from public.task_templates
   where id = p_template_id and deleted_at is null;
  if not found then raise exception 'القالب غير موجود' using errcode = 'P0002'; end if;

  if coalesce(v_template.recurrence ->> 'frequency', 'once') <> 'flexible' then
    raise exception 'القالب ليس جدولًا مرنًا' using errcode = '22023';
  end if;

  v_actor := app.membership_id(v_template.company_id);
  if v_actor is null then
    if v_user is null then
      v_actor := v_template.created_by_membership_id;
    else
      raise exception 'لا عضوية نشطة' using errcode = '42501';
    end if;
  end if;
  if v_user is not null
     and not (app.has_permission(v_template.company_id, 'task.template.manage')
              or v_template.created_by_membership_id = v_actor) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  v_rec := coalesce(v_template.recurrence, '{}'::jsonb);
  v_from := greatest(coalesce(v_template.generated_through + 1, v_template.start_date), v_template.start_date);
  v_until := nullif(v_rec ->> 'untilDate', '')::date;
  v_max := nullif(v_rec ->> 'maxOccurrences', '')::int;
  v_excludes := coalesce(
    (select array_agg(value) from jsonb_array_elements_text(coalesce(v_rec -> 'excludeDates', '[]'::jsonb))),
    '{}'::text[]);
  v_last := least(
    coalesce(p_through_date, (now() at time zone v_template.time_zone)::date),
    coalesce(v_until, p_through_date, (now() at time zone v_template.time_zone)::date));

  if v_last < v_from then
    return jsonb_build_object('created', 0, 'skipped', 0, 'last_date', v_template.generated_through);
  end if;
  if coalesce(jsonb_typeof(v_rec -> 'windows'), 'null') <> 'array'
     or jsonb_array_length(coalesce(v_rec -> 'windows', '[]'::jsonb)) = 0 then
    raise exception 'الجدول المرن يحتاج فترة واحدة على الأقل' using errcode = '22023';
  end if;

  select count(*) into v_total_occurrences
    from public.tasks where template_id = p_template_id and deleted_at is null;

  for v_day in select d::date from generate_series(v_from, v_last, interval '1 day') d loop
    if v_day < v_template.start_date then continue; end if;
    if v_day::text = any(v_excludes) then continue; end if;
    v_weekday := extract(dow from v_day)::int;

    for v_window in select value from jsonb_array_elements(v_rec -> 'windows') as w(value) loop
      if not exists (
        select 1
          from jsonb_array_elements_text(coalesce(v_window -> 'weekdays', '[]'::jsonb)) as day_item(value)
         where day_item.value::int = v_weekday
      ) then continue; end if;

      v_start_time := (v_window ->> 'startTime')::time;
      v_end_time := (v_window ->> 'endTime')::time;
      v_interval := (v_window ->> 'intervalMinutes')::int;
      if v_interval < 1 or v_interval > 1440 then
        raise exception 'إعداد فترة زمنية غير صالح' using errcode = '22023';
      end if;
      v_local_start := v_day::timestamp + v_start_time;
      v_local_end := v_day::timestamp + v_end_time;
      if v_end_time <= v_start_time then
        v_local_end := v_local_end + interval '1 day';
      end if;

      for v_local_occurrence in
        select tick from generate_series(v_local_start, v_local_end - interval '1 microsecond', make_interval(mins => v_interval)) tick
      loop
        v_occurrence_date := v_local_occurrence::date;
        v_key := p_template_id::text || ':' || v_occurrence_date::text || ':' || to_char(v_local_occurrence, 'HH24MI');
        if exists (select 1 from public.tasks where occurrence_key = v_key and deleted_at is null) then
          v_skipped := v_skipped + 1;
          continue;
        end if;
        if v_max is not null and v_max > 0
           and v_total_occurrences >= v_max then
          v_stop := true;
          v_hit_max := true;
          exit;
        end if;
        if v_created >= 10000 then
          v_stop := true;
          exit;
        end if;

        v_start_at := v_local_occurrence at time zone v_template.time_zone;
        v_due_at := v_start_at + make_interval(mins => v_template.duration_minutes);
        v_title := v_template.title || ' — ' || to_char(v_local_occurrence, 'HH24:MI');

        insert into public.tasks (
          company_id, brand_id, branch_id, category_id, template_id, occurrence_key,
          title, description, instructions, task_type, priority, status, approval_state,
          assignment_mode, completion_rule, requires_proof, requires_approval,
          approver_membership_id, created_by_membership_id, is_personal, visibility,
          assignee_scope, start_at, due_at, local_date, time_zone
        ) values (
          v_template.company_id, v_template.brand_id, v_template.branch_id, v_template.category_id,
          v_template.id, v_key, v_title, v_template.description, v_template.instructions,
          v_template.task_type, v_template.priority,
          case when v_start_at <= now() then 'pending' else 'scheduled' end,
          'not_required', v_template.assignment_mode, v_template.completion_rule,
          v_template.requires_proof, v_template.requires_approval,
          v_template.approver_membership_id, v_template.created_by_membership_id,
          v_template.is_personal, v_template.visibility, v_template.assignee_scope,
          v_start_at, v_due_at, v_occurrence_date, v_template.time_zone
        ) on conflict (occurrence_key) where deleted_at is null do nothing
        returning id into v_task_id;

        if v_task_id is null then
          v_skipped := v_skipped + 1;
          continue;
        end if;
        v_created := v_created + 1;
        v_total_occurrences := v_total_occurrences + 1;

        for v_assignee in
          select tta.membership_id
            from public.task_template_assignees tta
           where tta.template_id = v_template.id and tta.membership_id is not null
        loop
          if exists (select 1 from public.memberships m
                      where m.id = v_assignee.membership_id
                        and m.company_id = v_template.company_id and m.status = 'active') then
            insert into public.task_assignees (task_id, membership_id, assigned_by_membership_id)
            values (v_task_id, v_assignee.membership_id, v_actor)
            on conflict do nothing;

            insert into public.notifications (company_id, recipient_user_id, type, title, body, task_id, payload)
            select v_template.company_id, m.user_id, 'task.assigned', 'جولة جديدة', v_title, v_task_id,
                   jsonb_build_object('taskId', v_task_id)
              from public.memberships m
             where m.id = v_assignee.membership_id and (v_user is null or m.user_id <> v_user);
          end if;
        end loop;

        insert into public.task_status_history (
          task_id, from_status, to_status, from_approval, to_approval,
          actor_membership_id, actor_user_id, reason
        ) values (
          v_task_id, null, case when v_start_at <= now() then 'pending' else 'scheduled' end,
          null, 'not_required', v_actor, v_user, 'توليد جولة من جدول مرن'
        );
      end loop;
      if v_stop then exit; end if;
    end loop;
    if not v_stop then
      v_completed_through := v_day;
    end if;
    if v_stop then exit; end if;
  end loop;

  if v_hit_max then
    v_completed_through := v_last;
  end if;
  update public.task_templates
     set generated_through = coalesce(v_completed_through, generated_through), updated_at = now()
   where id = p_template_id;

  insert into public.audit_logs (
    company_id, actor_user_id, actor_membership_id, action, entity_type,
    entity_id, request_id, after
  ) values (
    v_template.company_id, v_user, v_actor, 'task.occurrences_generated',
    'task_template', p_template_id::text, p_request_id,
    jsonb_build_object('created', v_created, 'skipped', v_skipped,
                       'through', coalesce(v_completed_through, v_template.generated_through),
                       'requested_through', v_last, 'schedule', 'flexible')
  );

  return jsonb_build_object('created', v_created, 'skipped', v_skipped,
                            'last_date', coalesce(v_completed_through, v_template.generated_through));
end;
$$;

revoke all on function public.generate_flexible_occurrences(uuid, date, text) from public, anon, authenticated;

create or replace function public.generate_occurrences(
  p_template_id uuid,
  p_through_date date,
  p_request_id text
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_frequency text;
begin
  select coalesce(recurrence ->> 'frequency', 'once') into v_frequency
    from public.task_templates where id = p_template_id and deleted_at is null;
  if not found then raise exception 'القالب غير موجود' using errcode = 'P0002'; end if;
  if v_frequency = 'flexible' then
    return public.generate_flexible_occurrences(p_template_id, p_through_date, p_request_id);
  end if;
  return public.generate_occurrences_legacy(p_template_id, p_through_date, p_request_id);
end;
$$;
-- تقييد التنفيذ إلى مستخدمي التطبيق والخدمة، وعدم ترك دالة النسخة القديمة
-- (المعاد تسميتها) كمدخل RPC عام يتجاوز التوجيه والصلاحيات الجديدين.
revoke all on function public.generate_occurrences_legacy(uuid, date, text) from public, anon, authenticated;
revoke all on function public.generate_occurrences(uuid, date, text) from public, anon;
grant execute on function public.generate_occurrences(uuid, date, text) to authenticated, service_role;

-- ===== 20261025080000_task_deletion_and_completed_retention.sql =====
-- =============================================================================
-- TaskFlow: الحذف النهائي للمهام في جميع الحالات + الحذف التلقائي للمهام المكتملة
--           مع الاحتفاظ الاختياري بعدّاد المهام المكتملة في لوحة التحكم
-- =============================================================================

-- منح صلاحية حذف المهمة لمدير العلامات ومدير الفرع بالإضافة لمدير الشركة
insert into public.role_permissions (role_id, permission_key)
select r.id, 'task.delete'
from public.roles r
where r.key in ('company_admin', 'brands_manager', 'branch_manager')
  and r.deleted_at is null
on conflict do nothing;

-- دالة مساعدة لزيادة عدّاد المهام المكتملة المؤرشفة عند حذف مهام مكتملة
create or replace function public._increment_archived_completed_tasks(
  p_company_id uuid,
  p_delta integer,
  p_actor_user_id uuid default null
) returns void
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_current jsonb;
  v_count integer;
  v_next jsonb;
begin
  if p_delta is null or p_delta <= 0 then
    return;
  end if;

  select s.value
    into v_current
    from public.settings s
   where s.scope_type = 'company'
     and s.scope_id = p_company_id::text
     and s.key = 'tasks.completed_retention'
   for update;

  v_current := coalesce(
    v_current,
    jsonb_build_object(
      'autoDeleteEnabled', false,
      'autoDeleteAfterDays', 7,
      'preserveCompletedCount', true,
      'archivedCompletedCount', 0
    )
  );

  v_count := greatest(0, coalesce((v_current ->> 'archivedCompletedCount')::integer, 0)) + p_delta;
  v_next := v_current || jsonb_build_object('archivedCompletedCount', v_count);

  insert into public.settings (scope_type, scope_id, key, value, updated_by, updated_at)
  values ('company', p_company_id::text, 'tasks.completed_retention', v_next, p_actor_user_id, now())
  on conflict (scope_type, scope_id, key)
  do update set
    value = excluded.value,
    updated_by = coalesce(excluded.updated_by, public.settings.updated_by),
    updated_at = now();
end;
$$;

-- الحذف النهائي لمهمة واحدة (بأي حالة: مجدولة، معلقة، قيد التنفيذ، مكتملة، ملغاة)
create or replace function public.delete_task(
  p_task_id uuid,
  p_request_id text default null
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_task public.tasks;
  v_actor uuid;
  v_storage_paths jsonb := '[]'::jsonb;
  v_attachments_count integer := 0;
begin
  select * into v_task
    from public.tasks
   where id = p_task_id
     and deleted_at is null
   for update;

  if not found then
    raise exception 'المهمة غير موجودة' using errcode = 'P0002';
  end if;

  v_actor := app.membership_id(v_task.company_id);

  if not (
    app.has_platform_support_access(v_task.company_id)
    or (
      v_actor is not null
      and app.can_view_task(v_task.id)
      and (
        v_task.created_by_membership_id = v_actor
        or app.has_permission(v_task.company_id, 'task.delete')
      )
    )
  ) then
    raise exception 'لا تملك صلاحية حذف هذه المهمة' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(a.storage_path), '[]'::jsonb),
         count(*)
    into v_storage_paths, v_attachments_count
    from public.attachments a
   where a.task_id = v_task.id
     and a.deleted_at is null
     and a.upload_state = 'uploaded'
     and a.storage_path is not null;

  delete from public.attachments where task_id = v_task.id;
  delete from public.notifications where task_id = v_task.id;
  delete from public.task_assignees where task_id = v_task.id;
  delete from public.task_steps where task_id = v_task.id;
  delete from public.task_status_history where task_id = v_task.id;
  delete from public.tasks where id = v_task.id;

  if v_task.status = 'completed' then
    perform public._increment_archived_completed_tasks(v_task.company_id, 1, auth.uid());
  end if;

  insert into public.audit_logs (
    company_id,
    actor_user_id,
    actor_membership_id,
    action,
    entity_type,
    entity_id,
    severity,
    request_id,
    before
  )
  values (
    v_task.company_id,
    auth.uid(),
    v_actor,
    'task.deleted',
    'task',
    v_task.id::text,
    'critical',
    p_request_id,
    jsonb_build_object(
      'title', v_task.title,
      'status', v_task.status,
      'approvalState', v_task.approval_state,
      'attachmentsCount', v_attachments_count
    )
  );

  return jsonb_build_object('storage_paths', v_storage_paths);
end;
$$;

-- دالة داخلية لتنفيذ أو معاينة تنظيف المهام المكتملة لمنشأة محددة
create or replace function public._purge_company_completed_tasks(
  p_company_id uuid,
  p_older_than_days integer,
  p_dry_run boolean,
  p_actor_user_id uuid,
  p_actor_membership_id uuid,
  p_request_id text default null
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_days integer := greatest(0, coalesce(p_older_than_days, 0));
  v_task_ids uuid[];
  v_tasks_count integer := 0;
  v_files_count integer := 0;
  v_bytes_freed bigint := 0;
  v_storage_paths jsonb := '[]'::jsonb;
begin
  select coalesce(array_agg(t.id), '{}'::uuid[])
    into v_task_ids
    from public.tasks t
   where t.company_id = p_company_id
     and t.deleted_at is null
     and t.status = 'completed'
     and (
       v_days <= 0
       or coalesce(t.completed_at, t.approved_at, t.updated_at, t.created_at) <= now() - make_interval(days => v_days)
     );

  v_tasks_count := coalesce(array_length(v_task_ids, 1), 0);

  if v_tasks_count = 0 then
    return jsonb_build_object(
      'tasks_count', 0,
      'files_count', 0,
      'bytes_freed', 0,
      'storage_paths', '[]'::jsonb
    );
  end if;

  select count(*),
         coalesce(sum(a.size_bytes), 0),
         coalesce(jsonb_agg(a.storage_path) filter (where a.storage_path is not null), '[]'::jsonb)
    into v_files_count, v_bytes_freed, v_storage_paths
    from public.attachments a
   where a.company_id = p_company_id
     and a.task_id = any(v_task_ids)
     and a.deleted_at is null
     and a.upload_state = 'uploaded';

  if coalesce(p_dry_run, false) then
    return jsonb_build_object(
      'tasks_count', v_tasks_count,
      'files_count', v_files_count,
      'bytes_freed', v_bytes_freed,
      'storage_paths', v_storage_paths
    );
  end if;

  delete from public.attachments where task_id = any(v_task_ids);
  delete from public.notifications where task_id = any(v_task_ids);
  delete from public.task_assignees where task_id = any(v_task_ids);
  delete from public.task_steps where task_id = any(v_task_ids);
  delete from public.task_status_history where task_id = any(v_task_ids);
  delete from public.tasks where id = any(v_task_ids);

  perform public._increment_archived_completed_tasks(p_company_id, v_tasks_count, p_actor_user_id);

  insert into public.audit_logs (
    company_id,
    actor_user_id,
    actor_membership_id,
    action,
    entity_type,
    entity_id,
    severity,
    request_id,
    after
  )
  values (
    p_company_id,
    p_actor_user_id,
    p_actor_membership_id,
    'task.completed_purged',
    'company',
    p_company_id::text,
    'critical',
    p_request_id,
    jsonb_build_object(
      'tasksCount', v_tasks_count,
      'filesCount', v_files_count,
      'bytesFreed', v_bytes_freed,
      'olderThanDays', v_days
    )
  );

  return jsonb_build_object(
    'tasks_count', v_tasks_count,
    'files_count', v_files_count,
    'bytes_freed', v_bytes_freed,
    'storage_paths', v_storage_paths
  );
end;
$$;

-- أمر تنظيف المهام المكتملة (يدويًا من الإعدادات أو تلقائيًا عند فتح الجلسة)
create or replace function public.purge_completed_tasks(
  p_company_id uuid,
  p_older_than_days integer default 7,
  p_dry_run boolean default false,
  p_request_id text default null
) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_actor uuid;
  v_auto_enabled boolean := false;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  v_actor := app.membership_id(p_company_id);

  select coalesce((s.value ->> 'autoDeleteEnabled')::boolean, false)
    into v_auto_enabled
    from public.settings s
   where s.scope_type = 'company'
     and s.scope_id = p_company_id::text
     and s.key = 'tasks.completed_retention';

  if not (
    app.has_platform_support_access(p_company_id)
    or app.has_permission(p_company_id, 'task.delete')
    or app.has_permission(p_company_id, 'company.settings.manage')
    or app.has_permission(p_company_id, 'attachment.retention.manage')
    or (v_actor is not null and v_auto_enabled = true)
  ) then
    raise exception 'لا تملك صلاحية تنظيف المهام المكتملة' using errcode = '42501';
  end if;

  return public._purge_company_completed_tasks(
    p_company_id,
    p_older_than_days,
    p_dry_run,
    v_user,
    v_actor,
    p_request_id
  );
end;
$$;

-- دالة الجدولة الدورية لتنظيف المهام المكتملة تلقائيًا للمنشآت المفعّلة
create or replace function public.run_scheduled_completed_tasks_purge()
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_row record;
  v_days integer;
  v_res jsonb;
  v_total_tasks integer := 0;
  v_total_files integer := 0;
  v_total_bytes bigint := 0;
begin
  for v_row in
    select c.id as company_id, s.value as policy
      from public.companies c
      join public.settings s
        on s.scope_type = 'company'
       and s.scope_id = c.id::text
       and s.key = 'tasks.completed_retention'
     where c.deleted_at is null
       and coalesce((s.value ->> 'autoDeleteEnabled')::boolean, false) = true
  loop
    begin
      v_days := greatest(1, coalesce((v_row.policy ->> 'autoDeleteAfterDays')::integer, 7));
      v_res := public._purge_company_completed_tasks(
        v_row.company_id,
        v_days,
        false,
        null,
        null,
        'cron'
      );
      v_total_tasks := v_total_tasks + coalesce((v_res ->> 'tasks_count')::integer, 0);
      v_total_files := v_total_files + coalesce((v_res ->> 'files_count')::integer, 0);
      v_total_bytes := v_total_bytes + coalesce((v_res ->> 'bytes_freed')::bigint, 0);
    exception when others then
      insert into public.audit_logs (company_id, action, entity_type, entity_id, severity, after)
      values (
        v_row.company_id,
        'task.completed_purged',
        'company',
        v_row.company_id::text,
        'warning',
        jsonb_build_object('error', sqlerrm)
      );
    end;
  end loop;

  return jsonb_build_object(
    'tasks_count', v_total_tasks,
    'files_count', v_total_files,
    'bytes_freed', v_total_bytes
  );
end;
$$;

do $sched$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid)
      from cron.job
     where jobname = 'taskflow-purge-completed-tasks';

    perform cron.schedule(
      'taskflow-purge-completed-tasks',
      '45 2 * * *',
      $job$select public.run_scheduled_completed_tasks_purge()$job$
    );
  end if;
end $sched$;


-- ===== 20261027040000_daily_only_recurring_generation.sql =====
-- =============================================================================
-- TaskFlow: التوليد التلقائي اليومي للقوالب بنظام «اليوم بيومه فقط»
--
-- 1) يولّد المجدول التلقائي مهام اليوم المحلي الحالي فقط (بدون + 1 ليوم الغد).
-- 2) لا يعيد توليد أيام ماضية فائتة، بل يبدأ دائمًا من اليوم الحالي على الأقل.
-- 3) يعمل تلقائيًا لجميع القوالب النشطة ما لم يُوقف صراحةً من إعدادات المنشأة.
-- =============================================================================

create or replace function public.run_scheduled_generation(p_through_date date default null)
  returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_template record;
  v_result jsonb;
  v_created int := 0;
  v_skipped int := 0;
  v_through date := coalesce(p_through_date, (now() at time zone 'Asia/Riyadh')::date);
  v_template_today date;
  v_template_yesterday date;
begin
  for v_template in
    select t.id, t.time_zone, t.generated_through
      from public.task_templates t
     where t.deleted_at is null
       and t.status = 'active'
       and coalesce(t.recurrence ->> 'frequency', 'once') <> 'once'
       and exists (
         select 1
           from public.settings s
          where s.scope_type = 'company'
            and s.scope_id = t.company_id::text
            and s.key = 'tasks.auto_generate_recurring'
            and s.value = 'true'::jsonb
       )
  loop
    begin
      v_template_today := coalesce(
        p_through_date,
        (now() at time zone coalesce(v_template.time_zone, 'Asia/Riyadh'))::date
      );
      v_template_yesterday := v_template_today - 1;

      -- ضمان التوليد لليوم الحالي فقط دون توليد أيام ماضية فائتة
      if v_template.generated_through is null or v_template.generated_through < v_template_yesterday then
        update public.task_templates
           set generated_through = v_template_yesterday,
               updated_at = now()
         where id = v_template.id;
      end if;

      v_result := public.generate_occurrences(v_template.id, v_template_today, 'cron');
      v_created := v_created + coalesce((v_result ->> 'created')::int, 0);
      v_skipped := v_skipped + coalesce((v_result ->> 'skipped')::int, 0);
    exception when others then
      insert into public.audit_logs (action, entity_type, entity_id, severity, after)
      values ('task.occurrences_generation_failed', 'task_template', v_template.id::text, 'warning',
              jsonb_build_object('error', sqlerrm));
    end;
  end loop;

  return jsonb_build_object('created', v_created, 'skipped', v_skipped, 'through', v_through);
end;
$$;


-- ===== 20261027070000_store_manual_and_staff_roles.sql =====
-- =============================================================================
-- TaskFlow: الدليل التشغيلي للمتجر وقسم «دور كل موظف»
--
-- 1) توثيق المواد التشغيلية (وصفات، منتجات، معايير تشغيل، تعليمات)
--    مفصولة بالبراندات (مثل Canelés و Chezzz) والتشغيل المشترك.
-- 2) توثيق وتحديد مسؤوليات ومهام كل وظيفة داخل المنشأة في قسم «دور كل موظف».
-- 3) تدعيم الفهارس والأمان لعزل منشآت كامل دون تسريب بين الشركات.
-- =============================================================================

-- فهرس تسريع استعلامات المواد التشغيلية وأدوار الموظفين حسب المسار
create index if not exists attachments_manual_meta_idx
  on public.attachments (company_id, storage_path)
  where deleted_at is null and storage_path like 'tf-meta://%';

comment on index public.attachments_manual_meta_idx is
  'فهرس تسريع استعلامات الدليل التشغيلي وأدوار الموظفين والعمليات الميدانية';


-- ===== 20261106030000_enable_task_steps_rls.sql =====
-- 0038: تمكين إدارة خطوات الفحص للمهام المتاحة للمستخدم
-- يلغي سياسة المنع القديمة ويسمح بالإدخال والتعديل والحذف لمن يملك رؤية المهمة

drop policy if exists task_steps_no_write on public.task_steps;
drop policy if exists task_steps_write on public.task_steps;
drop policy if exists task_steps_insert on public.task_steps;
drop policy if exists task_steps_update on public.task_steps;
drop policy if exists task_steps_delete on public.task_steps;

create policy task_steps_insert on public.task_steps
  for insert to authenticated
  with check (app.can_view_task(task_id));

create policy task_steps_update on public.task_steps
  for update to authenticated
  using (app.can_view_task(task_id))
  with check (app.can_view_task(task_id));

create policy task_steps_delete on public.task_steps
  for delete to authenticated
  using (app.can_view_task(task_id));


commit;
