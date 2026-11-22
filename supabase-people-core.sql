-- طلبية | Talabia — المصدر المركزي للأشخاص والأدوار والارتباطات والإشراف
-- ─────────────────────────────────────────────────────────────────────────
-- يُشغَّل بعد: supabase-security.sql، supabase-roles.sql، supabase-scope.sql،
--            supabase-hr.sql، supabase-one-staff.sql، supabase-taskflow-bridge.sql
-- SQL Editor ← New query ← الصق الملف كاملاً ← Run. آمن لإعادة التشغيل.
--
-- ما يفعله:
--   * شخص واحد لكل إنسان (private.talabia_people) بمعرّف ثابت، وحساب دخول اختياري،
--     وملف HR واحد، بلا تكرار وبلا سجلات يتيمة.
--   * ارتباطات متعددة (شخص × فرع × دور وظيفي) مع ارتباط أساسي واحد.
--   * أدوار وظيفية هرمية منفصلة عن أدوار الصلاحيات التقنية.
--   * قواعد تبعية قابلة للتعديل (talabia_role_reports) بدل برمجة العلاقات.
--   * محرك إشراف تلقائي (talabia_supervision) بثلاث حالات: auto / manual / unassigned،
--     مع كشف الالتباس (needs_review)، ومنع الدوران، وعدم اختراع مدير عند غيابه.
--   * إعادة تقييم تلقائية عند إضافة شخص/مدير أو تغيير ارتباطاته أو نقله.
--   * تجاوز يدوي كامل: تعيين، تغيير، إلغاء، واستعادة التلقائي.
--   * مزامنة أحادية الاتجاه للاسم والحالة بين الأشخاص وHR، وبين الأشخاص وإدارة المهام.
--
-- لا يحذف أي بيانات: لا DROP TABLE ولا DELETE على الجداول القائمة.
-- ─────────────────────────────────────────────────────────────────────────

begin;

-- 0) المتطلبات ───────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('private.talabia_users') is null or to_regclass('private.talabia_roles') is null then
    raise exception 'شغّل supabase-roles.sql أولاً';
  end if;
  if to_regclass('private.hr_employees') is null then
    raise exception 'شغّل supabase-hr.sql ثم supabase-one-staff.sql أولاً';
  end if;
  if to_regclass('public.daftar_branches') is null then
    raise exception 'شغّل supabase-security.sql أولاً';
  end if;
end $$;

-- 1) الأدوار: فصل الدور الوظيفي عن دور الصلاحيات ────────────────────────
alter table private.talabia_roles add column if not exists kind       text not null default 'access';
alter table private.talabia_roles add column if not exists rank       int  not null default 100;
alter table private.talabia_roles add column if not exists name_en    text;
alter table private.talabia_roles add column if not exists deleted_at timestamptz;
alter table private.talabia_roles add column if not exists is_system  boolean not null default false;
do $$ begin
  alter table private.talabia_roles add constraint talabia_roles_kind_chk check (kind in ('access', 'job'));
exception when duplicate_object then null; end $$;

-- الأدوار الوظيفية الهرمية (المالك ← تنفيذي ← مالي/تشغيل ← فروع ← فرع ← مشرف ← عامل)
insert into private.talabia_roles (id, name, name_en, kind, rank, perms, is_system) values
  ('job-owner',             'المالك',        'Owner',              'job', 100, '{}'::jsonb, true),
  ('job-executive',         'مدير تنفيذي',   'Executive',          'job',  90, '{}'::jsonb, true),
  ('job-finance-manager',   'مدير مالي',     'Finance Manager',    'job',  80, '{}'::jsonb, true),
  ('job-operations-manager','مدير تشغيل',    'Operations Manager', 'job',  75, '{}'::jsonb, true),
  ('job-area-manager',      'مدير فروع',     'Area Manager',       'job',  70, '{}'::jsonb, true),
  ('job-hr',                'موارد بشرية',   'HR',                 'job',  65, '{}'::jsonb, true),
  ('job-branch-manager',    'مدير فرع',      'Branch Manager',     'job',  60, '{}'::jsonb, true),
  ('job-accountant',        'محاسب',         'Accountant',         'job',  55, '{}'::jsonb, true),
  ('job-cashier',           'كاشير',         'Cashier',            'job',  40, '{}'::jsonb, true),
  ('job-supervisor',        'مشرف عمال',     'Supervisor',         'job',  30, '{}'::jsonb, true),
  ('job-worker',            'عامل',          'Worker',             'job',  20, '{}'::jsonb, true)
on conflict (id) do update
  set name = excluded.name, name_en = excluded.name_en, kind = 'job',
      rank = excluded.rank, is_system = true
  where private.talabia_roles.kind = 'job';

-- 2) الجداول ────────────────────────────────────────────────────────────
-- الشخص: المعرّف الوحيد. لا يخزّن حساب الدخول ولا ملف HR (كلٌّ يشير إليه).
create table if not exists private.talabia_people (
  id              uuid primary key default gen_random_uuid(),
  est_id          text not null default 'est-main',
  full_name       text not null check (char_length(btrim(full_name)) between 1 and 120),
  full_name_en    text,
  phone           text,
  email           text,
  national_id     text,
  hire_date       date,
  employment_type text not null default 'full'
                  check (employment_type in ('full', 'part', 'contract', 'temporary', 'intern')),
  status          text not null default 'active'
                  check (status in ('active', 'on_leave', 'suspended', 'resigned', 'terminated', 'archived')),
  photo_url       text,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      text,
  updated_by      text,
  deleted_at      timestamptz
);
create index if not exists talabia_people_est_ix  on private.talabia_people (est_id, status);
create index if not exists talabia_people_name_ix on private.talabia_people (lower(full_name));

-- حساب الدخول وملف HR: كلٌّ يشير إلى الشخص، وواحد لواحد
alter table private.talabia_users   add column if not exists person_id uuid references private.talabia_people(id) on delete set null;
alter table private.hr_employees    add column if not exists person_id uuid references private.talabia_people(id) on delete set null;
alter table private.hr_employees    add column if not exists role_id   text;
create unique index if not exists talabia_users_person_uq on private.talabia_users (person_id) where person_id is not null;
create unique index if not exists hr_employees_person_uq  on private.hr_employees  (person_id) where person_id is not null;
create index        if not exists hr_employees_role_ix    on private.hr_employees  (role_id) where role_id is not null;

-- الارتباطات: شخص × فرع × دور وظيفي. ارتباط أساسي واحد لكل شخص.
create table if not exists private.talabia_person_links (
  id          uuid primary key default gen_random_uuid(),
  person_id   uuid not null references private.talabia_people(id) on delete cascade,
  est_id      text not null default 'est-main',
  brand_key   text,
  branch_id   text references public.daftar_branches(id) on delete set null,
  role_id     text not null references private.talabia_roles(id),
  is_primary  boolean not null default false,
  active      boolean not null default true,
  start_date  date not null default current_date,
  end_date    date,
  created_at  timestamptz not null default now(),
  created_by  text,
  updated_at  timestamptz not null default now(),
  updated_by  text,
  check (end_date is null or end_date >= start_date)
);
create unique index if not exists talabia_person_links_uq
  on private.talabia_person_links (person_id, coalesce(branch_id, ''), coalesce(brand_key, '')) where active;
create unique index if not exists talabia_person_links_primary_uq
  on private.talabia_person_links (person_id) where is_primary and active;
create index if not exists talabia_person_links_scope_ix
  on private.talabia_person_links (est_id, branch_id, role_id) where active;
create index if not exists talabia_person_links_person_ix
  on private.talabia_person_links (person_id) where active;

-- قواعد التبعية: من يرأس من، وفي أي نطاق، وبأي أولوية
create table if not exists private.talabia_role_reports (
  id              uuid primary key default gen_random_uuid(),
  role_id         text not null references private.talabia_roles(id) on delete cascade,
  manager_role_id text not null references private.talabia_roles(id) on delete cascade,
  scope           text not null default 'branch' check (scope in ('branch', 'brand', 'org')),
  priority        int  not null default 10,
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  created_by      text,
  check (role_id <> manager_role_id),
  unique (role_id, manager_role_id, scope)
);
create index if not exists talabia_role_reports_role_ix on private.talabia_role_reports (role_id, priority) where active;

insert into private.talabia_role_reports (role_id, manager_role_id, scope, priority, created_by) values
  ('job-worker',             'job-supervisor',         'branch', 10, 'seed'),
  ('job-worker',             'job-branch-manager',     'branch', 20, 'seed'),
  ('job-supervisor',         'job-branch-manager',     'branch', 10, 'seed'),
  ('job-cashier',            'job-branch-manager',     'branch', 10, 'seed'),
  ('job-accountant',         'job-finance-manager',    'org',    10, 'seed'),
  ('job-branch-manager',     'job-area-manager',       'brand',  10, 'seed'),
  ('job-branch-manager',     'job-operations-manager', 'org',    20, 'seed'),
  ('job-area-manager',       'job-operations-manager', 'org',    10, 'seed'),
  ('job-operations-manager', 'job-executive',          'org',    10, 'seed'),
  ('job-hr',                 'job-executive',          'org',    10, 'seed'),
  ('job-finance-manager',    'job-executive',          'org',    10, 'seed'),
  ('job-executive',          'job-owner',              'org',    10, 'seed')
on conflict (role_id, manager_role_id, scope) do nothing;

-- الإشراف: سطر واحد لكل ارتباط، بمصدره وحالته
create table if not exists private.talabia_supervision (
  link_id           uuid primary key references private.talabia_person_links(id) on delete cascade,
  manager_link_id   uuid references private.talabia_person_links(id) on delete set null,
  manager_person_id uuid references private.talabia_people(id) on delete set null,
  source            text not null default 'auto' check (source in ('auto', 'manual')),
  status            text not null default 'unassigned' check (status in ('ok', 'unassigned', 'needs_review', 'none')),
  rule_id           uuid references private.talabia_role_reports(id) on delete set null,
  note              text,
  updated_at        timestamptz not null default now(),
  updated_by        text
);
create index if not exists talabia_supervision_manager_ix on private.talabia_supervision (manager_person_id);

revoke all on private.talabia_people, private.talabia_person_links,
              private.talabia_role_reports, private.talabia_supervision
  from public, anon, authenticated;

-- 3) أدوات مشتركة ───────────────────────────────────────────────────────

/** فروع المستدعي: null = كل الفروع (المالك أو نطاق المنشأة)، وإلا معرّفات فروعه. */
create or replace function private.tp_reach() returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare u private.talabia_users;
begin
  if (select auth.uid()) is null then return '{}'::text[]; end if;
  select * into u from private.talabia_users
   where user_id = (select auth.uid()) and coalesce(active, true);
  if not found then return '{}'::text[]; end if;
  if coalesce(u.is_owner, false) then return null; end if;
  if to_regprocedure('private.talabia_reach(private.talabia_users)') is not null then
    return private.talabia_reach(u);
  end if;
  return coalesce(u.branches, '{}'::text[]);
end $$;
revoke all on function private.tp_reach() from public, anon, authenticated;

/** صلاحية في المصدر المركزي. المالك يملكها كلها، وصلاحيات HR القديمة تُقبل كمرادف. */
create or replace function private.tp_can(p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.talabia_users t
    left join private.talabia_roles r on r.id = t.role_id
    where t.user_id = (select auth.uid()) and coalesce(t.active, true)
      and (coalesce(t.is_owner, false)
           or coalesce(r.perms ->> p_perm, '') = 'true'
           or (p_perm = 'people.view' and coalesce(r.perms ->> 'hr.view', '') = 'true')
           or (p_perm = 'people.edit' and coalesce(r.perms ->> 'hr.edit', '') = 'true')
           or (p_perm like 'people.%' and coalesce(r.perms ->> 'admin.users', '') = 'true')
           or (p_perm like 'org.%'    and coalesce(r.perms ->> 'admin.users', '') = 'true'))
  );
$$;
revoke all on function private.tp_can(text) from public, anon, authenticated;

/** هل الفرع ضمن نطاق المستدعي؟ السجلات بلا فرع (منشأة/براند) لمن له نطاق المنشأة فقط. */
create or replace function private.tp_in_scope(p_branch text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v text[];
begin
  v := private.tp_reach();
  if v is null then return true; end if;
  if p_branch is null then
    return exists (select 1 from private.talabia_users t
                    where t.user_id = (select auth.uid()) and coalesce(t.active, true)
                      and coalesce(t.scope, 'branches') = 'org');
  end if;
  return p_branch = any(v);
end $$;
revoke all on function private.tp_in_scope(text) from public, anon, authenticated;

create or replace function private.tp_audit(p_action text, p_entity text, p_id text, p_est text, p_details jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  begin
    insert into private.audit_log (actor, action, entity, entity_id, est_id, details)
    values (coalesce((select auth.uid())::text, '?'), p_action, p_entity, p_id, p_est, p_details);
  exception when undefined_table then null;
  end;
end $$;
revoke all on function private.tp_audit(text, text, text, text, jsonb) from public, anon, authenticated;

/** تمثيل الشخص الكامل: حسابه، ملف HR، ارتباطاته، ومديره في كل ارتباط. */
create or replace function private.tp_person_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'est_id', p.est_id, 'full_name', p.full_name, 'full_name_en', p.full_name_en,
    'phone', p.phone, 'email', p.email, 'national_id', p.national_id,
    'hire_date', p.hire_date, 'employment_type', p.employment_type, 'status', p.status,
    'photo_url', p.photo_url, 'notes', p.notes, 'deleted_at', p.deleted_at,
    'created_at', p.created_at, 'updated_at', p.updated_at,
    'user_id', u.user_id, 'account_active', u.active, 'account_email', au.email,
    'access_role_id', u.role_id, 'access_role_name', ar.name,
    'hr_employee_id', e.id, 'job_title', e.job_title,
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'branch_id', l.branch_id, 'branch_name', b.name,
        'brand_key', coalesce(l.brand_key, b.brand),
        'role_id', l.role_id, 'role_name', lr.name, 'role_rank', lr.rank,
        'is_primary', l.is_primary, 'active', l.active,
        'manager_person_id', s.manager_person_id, 'manager_name', mp.full_name,
        'manager_link_id', s.manager_link_id,
        'source', coalesce(s.source, 'auto'), 'status', coalesce(s.status, 'unassigned'),
        'note', s.note
      ) order by l.is_primary desc, b.name nulls last, l.created_at)
      from private.talabia_person_links l
      left join public.daftar_branches b on b.id = l.branch_id
      left join private.talabia_roles lr on lr.id = l.role_id
      left join private.talabia_supervision s on s.link_id = l.id
      left join private.talabia_people mp on mp.id = s.manager_person_id
      where l.person_id = p.id and l.active), '[]'::jsonb)
  )
  from private.talabia_people p
  left join private.talabia_users u on u.person_id = p.id
  left join auth.users au on au.id = u.user_id
  left join private.talabia_roles ar on ar.id = u.role_id
  left join private.hr_employees e on e.person_id = p.id
  where p.id = p_id;
$$;
revoke all on function private.tp_person_json(uuid) from public, anon, authenticated;

/** حساب الدخول يرى فروع ارتباطات الشخص النشطة (ما لم يكن له نطاق أوسع). */
create or replace function private.tp_sync_account_branches(p_person uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v text[];
begin
  select coalesce(array_agg(distinct l.branch_id order by l.branch_id), '{}'::text[])
    into v
    from private.talabia_person_links l
   where l.person_id = p_person and l.active and l.branch_id is not null;
  update private.talabia_users u
     set branches = v
   where u.person_id = p_person
     and not coalesce(u.is_owner, false)
     and coalesce(u.scope, 'branches') = 'branches'
     and u.branches is distinct from v;
end $$;
revoke all on function private.tp_sync_account_branches(uuid) from public, anon, authenticated;

/** ملف HR يتبع الارتباط الأساسي (الفرع والبراند والدور والمسمى). */
create or replace function private.tp_sync_hr(p_person uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_link uuid; v_branch text; v_brand text; v_role text; v_role_name text;
  v_branch_name text; v_branch_brand text;
begin
  select l2.id, l2.branch_id, l2.brand_key, l2.role_id, r.name
    into v_link, v_branch, v_brand, v_role, v_role_name
    from private.talabia_person_links l2
    left join private.talabia_roles r on r.id = l2.role_id
   where l2.person_id = p_person and l2.active
   order by l2.is_primary desc, l2.created_at, l2.id
   limit 1;
  if v_link is null then return; end if;
  if v_branch is not null then
    select b.name, b.brand into v_branch_name, v_branch_brand
      from public.daftar_branches b where b.id = v_branch;
  end if;
  update private.hr_employees e
     set branch    = coalesce(v_branch_name, e.branch),
         brand_key = coalesce(v_branch_brand, v_brand, e.brand_key),
         role_id   = v_role,
         job_title = coalesce(v_role_name, e.job_title),
         updated_at = now(), updated_by = 'people'
   where e.person_id = p_person;
end $$;
revoke all on function private.tp_sync_hr(uuid) from public, anon, authenticated;

-- 4) محرك الإشراف ──────────────────────────────────────────────────────

/** مرشّحو الإدارة لقاعدة تبعية: عددهم، وعدد الأساسيين فيهم، وأولهم. */
create or replace function private.tp_candidates(
  p_person uuid, p_est text, p_role text, p_scope text, p_branch text, p_brand text)
returns table (link_id uuid, person_id uuid, total int, primaries int)
language sql stable security definer set search_path = '' as $$
  with c as (
    select l.id, l.person_id, l.is_primary
      from private.talabia_person_links l
      left join public.daftar_branches b on b.id = l.branch_id
     where l.active and l.est_id = p_est and l.person_id <> p_person and l.role_id = p_role
       and (p_scope <> 'branch' or l.branch_id = p_branch)
       and (p_scope <> 'brand'  or coalesce(l.brand_key, b.brand) = p_brand)
  ), n as (
    select (count(*))::int as total,
           (count(*) filter (where c.is_primary))::int as primaries
      from c
  )
  select c.id, c.person_id, n.total, n.primaries
    from c, n
   order by c.is_primary desc, c.id
   limit 1;
$$;
revoke all on function private.tp_candidates(uuid, text, text, text, text, text) from public, anon, authenticated;

/** هل يصبح المدير المرشّح تابعاً لمن نُسب إليه؟ (منع الدوران) */
create or replace function private.tp_is_cycle(p_person uuid, p_manager_link uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v uuid := p_manager_link; i int := 0;
begin
  while v is not null and i < 60 loop
    if (select l.person_id from private.talabia_person_links l where l.id = v) = p_person then
      return true;
    end if;
    select s.manager_link_id into v from private.talabia_supervision s where s.link_id = v;
    i := i + 1;
  end loop;
  return false;
end $$;
revoke all on function private.tp_is_cycle(uuid, uuid) from public, anon, authenticated;

/** يحسب مدير ارتباط واحد ويكتبه. الارتباط اليدوي لا يُمسّ إلا بـ p_force. */
create or replace function private.tp_supervise_one(p_link uuid, p_force boolean default false)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  l private.talabia_person_links;
  cur private.talabia_supervision;
  v_brand text; v_rule uuid; v_status text := 'unassigned';
  v_cand_link uuid; v_cand_person uuid; v_total int; v_prim int;
  r record;
begin
  select * into l from private.talabia_person_links where id = p_link;
  if l.id is null then return; end if;
  if not l.active then
    delete from private.talabia_supervision where link_id = p_link;
    return;
  end if;

  select * into cur from private.talabia_supervision where link_id = p_link;
  if found and cur.source = 'manual' and not p_force then return; end if;

  select b.brand into v_brand from public.daftar_branches b where b.id = l.branch_id;
  v_brand := coalesce(l.brand_key, v_brand);

  if not exists (select 1 from private.talabia_role_reports rr
                  where rr.role_id = l.role_id and rr.active) then
    insert into private.talabia_supervision
      (link_id, manager_link_id, manager_person_id, source, status, rule_id, updated_at, updated_by)
    values (p_link, null, null, 'auto', 'none', null, now(), 'auto')
    on conflict (link_id) do update
      set manager_link_id = null, manager_person_id = null, source = 'auto',
          status = 'none', rule_id = null, updated_at = now(), updated_by = 'auto';
    return;
  end if;

  for r in select * from private.talabia_role_reports
            where role_id = l.role_id and active
            order by priority, created_at, id loop
    v_cand_link := null; v_cand_person := null; v_total := 0; v_prim := 0;
    select c.link_id, c.person_id, c.total, c.primaries
      into v_cand_link, v_cand_person, v_total, v_prim
      from private.tp_candidates(l.person_id, l.est_id, r.manager_role_id, r.scope,
                                 l.branch_id, v_brand) c;
    if coalesce(v_total, 0) = 0 then continue; end if;
    if v_total > 1 and v_prim <> 1 then
      v_status := 'needs_review'; v_rule := r.id; v_cand_link := null; v_cand_person := null;
      exit;
    end if;
    if private.tp_is_cycle(l.person_id, v_cand_link) then
      v_cand_link := null; v_cand_person := null; continue;
    end if;
    v_status := 'ok'; v_rule := r.id;
    exit;
  end loop;

  insert into private.talabia_supervision
    (link_id, manager_link_id, manager_person_id, source, status, rule_id, updated_at, updated_by)
  values (p_link, v_cand_link, v_cand_person, 'auto', v_status, v_rule, now(), 'auto')
  on conflict (link_id) do update
    set manager_link_id = excluded.manager_link_id,
        manager_person_id = excluded.manager_person_id,
        source = 'auto', status = excluded.status, rule_id = excluded.rule_id,
        updated_at = now(), updated_by = 'auto';
end $$;
revoke all on function private.tp_supervise_one(uuid, boolean) from public, anon, authenticated;

/** يعيد تقييم كل ارتباطات منشأة (مرّتين حتى تستقر السلاسل). */
create or replace function private.tp_recompute(p_est text default null)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare x record; n int := 0; pass int;
begin
  for pass in 1..2 loop
    n := 0;
    for x in select l.id from private.talabia_person_links l
              where l.active and (p_est is null or l.est_id = p_est)
              order by l.person_id, l.created_at loop
      perform private.tp_supervise_one(x.id);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function private.tp_recompute(text) from public, anon, authenticated;

-- حارس الارتباط: دور وظيفي صالح، وفرع قائم، والبراند من الفرع
create or replace function private.tp_link_guard_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.est_id := coalesce(nullif(btrim(new.est_id), ''), 'est-main');
  if not exists (select 1 from private.talabia_roles r
                  where r.id = new.role_id and r.kind = 'job' and r.deleted_at is null) then
    raise exception 'الدور % ليس دوراً وظيفياً صالحاً', new.role_id;
  end if;
  if new.branch_id is not null then
    if not exists (select 1 from public.daftar_branches b
                    where b.id = new.branch_id and not coalesce(b.deleted, false)) then
      raise exception 'الفرع غير موجود أو محذوف';
    end if;
    select b.brand into new.brand_key from public.daftar_branches b where b.id = new.branch_id;
  end if;
  if new.active and new.end_date is not null then new.active := false; end if;
  if not new.active then new.is_primary := false; end if;
  return new;
end $$;
revoke all on function private.tp_link_guard_tg() from public, anon, authenticated;

-- بعد أي تغيير في الارتباطات: حدّث الحساب وHR وأعد تقييم الإشراف
create or replace function private.tp_links_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform private.tp_recompute(old.est_id);
    return old;
  end if;
  perform private.tp_sync_account_branches(new.person_id);
  perform private.tp_sync_hr(new.person_id);
  perform private.tp_recompute(new.est_id);
  if tg_op = 'UPDATE' and old.person_id is distinct from new.person_id then
    perform private.tp_sync_account_branches(old.person_id);
    perform private.tp_sync_hr(old.person_id);
    perform private.tp_recompute(old.est_id);
  end if;
  return new;
end $$;
revoke all on function private.tp_links_tg() from public, anon, authenticated;

create or replace function private.tp_people_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (old.status is distinct from new.status
                           or old.deleted_at is distinct from new.deleted_at) then
    perform private.tp_recompute(new.est_id);
  end if;
  return new;
end $$;
revoke all on function private.tp_people_tg() from public, anon, authenticated;

-- 5) قراءة الأشخاص وحفظهم ──────────────────────────────────────────────

create or replace function public.talabia_people_list(
  p_token text default null, p_est text default null, p_include_archived boolean default false)
returns json language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (private.tp_can('people.view') or private.tp_can('people.edit') or private.tp_can('org.view')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(private.tp_person_json(p.id) order by p.full_name)
      from private.talabia_people p
     where (p_est is null or p.est_id = p_est)
       and (p_include_archived or (p.deleted_at is null and p.status <> 'archived'))
       and (private.tp_reach() is null
            or exists (select 1 from private.talabia_person_links l
                        where l.person_id = p.id and l.active
                          and (l.branch_id is null or l.branch_id = any(private.tp_reach())))
            or not exists (select 1 from private.talabia_person_links l where l.person_id = p.id and l.active))
  ), '[]'::jsonb));
end $$;
revoke all on function public.talabia_people_list(text, text, boolean) from public, anon;
grant execute on function public.talabia_people_list(text, text, boolean) to authenticated;

create or replace function public.talabia_people_get(p_token text, p_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (private.tp_can('people.view') or private.tp_can('people.edit') or private.tp_can('org.view')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not exists (select 1 from private.talabia_people where id = p_id) then
    return json_build_object('ok', false, 'code', 'not_found');
  end if;
  return json_build_object('ok', true, 'data', private.tp_person_json(p_id));
end $$;
revoke all on function public.talabia_people_get(text, uuid) from public, anon;
grant execute on function public.talabia_people_get(text, uuid) to authenticated;

/** بيانات النموذج: الفروع والأدوار والحسابات المتاحة — نداء واحد بدل عدة نداءات. */
create or replace function public.talabia_people_meta(p_token text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare v_reach text[] := private.tp_reach();
begin
  if not (private.tp_can('people.view') or private.tp_can('people.edit') or private.tp_can('org.view')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  return json_build_object('ok', true, 'data', jsonb_build_object(
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'brand', b.brand) order by b.name)
        from public.daftar_branches b
       where not coalesce(b.deleted, false) and (v_reach is null or b.id = any(v_reach))), '[]'::jsonb),
    'job_roles', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'name_en', r.name_en, 'rank', r.rank)
                       order by r.rank desc, r.name)
        from private.talabia_roles r where r.kind = 'job' and r.deleted_at is null), '[]'::jsonb),
    'access_roles', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) order by r.name)
        from private.talabia_roles r where r.kind = 'access' and r.deleted_at is null), '[]'::jsonb),
    'accounts', case when private.tp_can('people.edit') then coalesce((
      select jsonb_agg(jsonb_build_object('user_id', u.user_id, 'email', au.email,
                                          'name', u.display_name, 'person_id', u.person_id,
                                          'active', u.active) order by au.email)
        from private.talabia_users u left join auth.users au on au.id = u.user_id), '[]'::jsonb)
      else '[]'::jsonb end,
    'me', jsonb_build_object('owner', private.tp_reach() is null,
                             'can_edit', private.tp_can('people.edit'),
                             'can_link', private.tp_can('people.link') or private.tp_can('people.edit'),
                             'can_supervise', private.tp_can('people.supervise') or private.tp_can('people.edit'))
  ));
end $$;
revoke all on function public.talabia_people_meta(text) from public, anon;
grant execute on function public.talabia_people_meta(text) to authenticated;

/** ينشئ/يحدّث ارتباطاً واحداً (شخص × فرع × دور). */
create or replace function private.tp_upsert_link(
  p_person uuid, p_est text, p_branch text, p_role text, p_primary boolean)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_brand text; v_primary boolean := coalesce(p_primary, false);
begin
  if p_role is null or p_role = '' then raise exception 'الدور الوظيفي مطلوب'; end if;
  if p_branch is not null then
    select b.brand into v_brand from public.daftar_branches b
     where b.id = p_branch and not coalesce(b.deleted, false);
    if not found then raise exception 'الفرع غير موجود أو محذوف'; end if;
  end if;
  if v_primary then
    update private.talabia_person_links set is_primary = false, updated_at = now()
     where person_id = p_person and is_primary and active;
  elsif not exists (select 1 from private.talabia_person_links
                     where person_id = p_person and is_primary and active) then
    v_primary := true;   -- أول ارتباط يصبح أساسياً تلقائياً
  end if;
  select l.id into v_id
    from private.talabia_person_links l
   where l.person_id = p_person and l.active
     and coalesce(l.branch_id, '') = coalesce(p_branch, '')
     and coalesce(l.brand_key, '') = coalesce(v_brand, '')
   limit 1;
  if v_id is null then
    insert into private.talabia_person_links
      (person_id, est_id, brand_key, branch_id, role_id, is_primary, active, created_by, updated_by)
    values (p_person, coalesce(nullif(p_est, ''), 'est-main'), v_brand, p_branch, p_role,
            v_primary, true, (select auth.uid())::text, (select auth.uid())::text)
    returning id into v_id;
  else
    update private.talabia_person_links
       set role_id = p_role, is_primary = (is_primary or v_primary),
           updated_at = now(), updated_by = (select auth.uid())::text
     where id = v_id;
  end if;
  return v_id;
end $$;
revoke all on function private.tp_upsert_link(uuid, text, text, text, boolean) from public, anon, authenticated;

/** إضافة شخص أو تعديله. يقبل حساب دخول ودوراً تقنياً وارتباطاً أساسياً اختيارياً. */
create or replace function public.talabia_people_save(p_token text, p_person jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p_person ->> 'id', '')::uuid;
  v_est text := coalesce(nullif(p_person ->> 'est_id', ''), 'est-main');
  v_name text := btrim(coalesce(p_person ->> 'full_name', ''));
  v_status text := coalesce(nullif(p_person ->> 'status', ''), 'active');
  v_type text := coalesce(nullif(p_person ->> 'employment_type', ''), 'full');
  v_user uuid := nullif(p_person ->> 'user_id', '')::uuid;
  v_role text := nullif(p_person ->> 'access_role_id', '');
  v_old private.talabia_people;
  v_link uuid;
begin
  if not private.tp_can('people.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  if v_name = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الاسم مطلوب'); end if;
  if v_status not in ('active', 'on_leave', 'suspended', 'resigned', 'terminated', 'archived') then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'حالة غير معروفة');
  end if;
  if v_type not in ('full', 'part', 'contract', 'temporary', 'intern') then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'نوع تعيين غير معروف');
  end if;

  if v_id is null then
    insert into private.talabia_people
      (est_id, full_name, full_name_en, phone, email, national_id, hire_date,
       employment_type, status, photo_url, notes, created_by, updated_by)
    values (v_est, v_name, nullif(btrim(coalesce(p_person ->> 'full_name_en', '')), ''),
            nullif(btrim(coalesce(p_person ->> 'phone', '')), ''),
            nullif(btrim(coalesce(p_person ->> 'email', '')), ''),
            nullif(btrim(coalesce(p_person ->> 'national_id', '')), ''),
            nullif(p_person ->> 'hire_date', '')::date,
            v_type, v_status, nullif(p_person ->> 'photo_url', ''), nullif(p_person ->> 'notes', ''),
            (select auth.uid())::text, (select auth.uid())::text)
    returning * into v_old;
    v_id := v_old.id;
    perform private.tp_audit('people.add', 'person', v_id::text, v_est,
                             jsonb_build_object('name', v_name, 'status', v_status));
  else
    select * into v_old from private.talabia_people where id = v_id for update;
    if v_old.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    if not private.tp_can('people.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
    if not private.talabia_is_owner()
       and not exists (select 1 from private.talabia_person_links l
                        where l.person_id = v_id and l.active and private.tp_in_scope(l.branch_id))
       and not private.tp_in_scope(null) then
      return json_build_object('ok', false, 'code', 'forbidden', 'message', 'خارج نطاق فروعك');
    end if;
    update private.talabia_people set
      est_id = v_est, full_name = v_name,
      full_name_en = nullif(btrim(coalesce(p_person ->> 'full_name_en', '')), ''),
      phone = nullif(btrim(coalesce(p_person ->> 'phone', '')), ''),
      email = nullif(btrim(coalesce(p_person ->> 'email', '')), ''),
      national_id = case when p_person ? 'national_id'
                         then nullif(btrim(coalesce(p_person ->> 'national_id', '')), '') else national_id end,
      hire_date = nullif(p_person ->> 'hire_date', '')::date,
      employment_type = v_type, status = v_status,
      photo_url = nullif(p_person ->> 'photo_url', ''), notes = nullif(p_person ->> 'notes', ''),
      updated_at = now(), updated_by = (select auth.uid())::text,
      deleted_at = case when v_status = 'archived' then coalesce(deleted_at, now()) else null end
    where id = v_id;
    perform private.tp_audit('people.edit', 'person', v_id::text, v_est,
                             jsonb_build_object('name', v_name, 'status', v_status));
  end if;

  -- حساب الدخول: ربط أو فكّ ربط، مع منع الحساب المزدوج
  if p_person ? 'user_id' then
    if v_user is not null then
      if not exists (select 1 from private.talabia_users where user_id = v_user) then
        return json_build_object('ok', false, 'code', 'invalid', 'message', 'حساب الدخول غير موجود');
      end if;
      if exists (select 1 from private.talabia_users
                  where user_id = v_user and person_id is not null and person_id <> v_id) then
        return json_build_object('ok', false, 'code', 'conflict', 'message', 'هذا الحساب مرتبط بشخص آخر');
      end if;
      update private.talabia_users set person_id = v_id where user_id = v_user;
    else
      update private.talabia_users set person_id = null where person_id = v_id;
    end if;
  end if;

  -- الدور التقني (صلاحيات) — لا يمنح الحسّاس إلا المالك
  if p_person ? 'access_role_id' then
    begin
      perform private.talabia_guard_role(v_role);
    exception when others then
      return json_build_object('ok', false, 'code', 'forbidden', 'message', sqlerrm);
    end;
    update private.talabia_users set role_id = v_role where person_id = v_id;
  end if;

  -- ارتباط أساسي سريع من نفس النموذج
  if nullif(p_person ->> 'branch_id', '') is not null or nullif(p_person ->> 'role_id', '') is not null then
    v_link := private.tp_upsert_link(v_id, v_est, nullif(p_person ->> 'branch_id', ''),
                                     nullif(p_person ->> 'role_id', ''), true);
  end if;

  perform private.tp_sync_account_name(v_id);
  perform private.tp_sync_account_branches(v_id);
  perform private.tp_sync_hr(v_id);
  perform private.tp_recompute(v_est);

  return json_build_object('ok', true, 'data', private.tp_person_json(v_id));
exception when others then
  return json_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end $$;
revoke all on function public.talabia_people_save(text, jsonb) from public, anon;
grant execute on function public.talabia_people_save(text, jsonb) to authenticated;

/** أرشفة/استعادة شخص. الأرشفة تعطّل حسابه وتبقي كل سجلاته. */
create or replace function public.talabia_people_archive(p_token text, p_id uuid, p_archive boolean default true)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare v_est text;
begin
  if not private.tp_can('people.edit') then return json_build_object('ok', false, 'code', 'forbidden'); end if;
  select est_id into v_est from private.talabia_people where id = p_id for update;
  if v_est is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  update private.talabia_people
     set status = case when p_archive then 'archived' else 'active' end,
         deleted_at = case when p_archive then now() else null end,
         updated_at = now(), updated_by = (select auth.uid())::text
   where id = p_id;
  update private.hr_employees
     set status = case when p_archive then 'archived' else 'active' end,
         updated_at = now(), updated_by = 'people'
   where person_id = p_id;
  if p_archive then
    update private.talabia_users set active = false where person_id = p_id and not coalesce(is_owner, false);
  end if;
  perform private.tp_audit(case when p_archive then 'people.archive' else 'people.restore' end,
                           'person', p_id::text, v_est, '{}'::jsonb);
  perform private.tp_recompute(v_est);
  return json_build_object('ok', true, 'data', private.tp_person_json(p_id));
end $$;
revoke all on function public.talabia_people_archive(text, uuid, boolean) from public, anon;
grant execute on function public.talabia_people_archive(text, uuid, boolean) to authenticated;

-- 6) الارتباطات والإشراف اليدوي ─────────────────────────────────────────

create or replace function public.talabia_people_link_save(p_token text, p_link jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p_link ->> 'id', '')::uuid;
  v_person uuid := nullif(p_link ->> 'person_id', '')::uuid;
  v_role text := nullif(p_link ->> 'role_id', '');
  v_branch text := nullif(p_link ->> 'branch_id', '');
  v_primary boolean := coalesce((p_link ->> 'is_primary')::boolean, false);
  v_active boolean := coalesce((p_link ->> 'active')::boolean, true);
  v_brand text; v_est text; v_owner uuid;
begin
  if not (private.tp_can('people.link') or private.tp_can('people.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  select est_id into v_est from private.talabia_people where id = v_person and deleted_at is null;
  if v_est is null then return json_build_object('ok', false, 'code', 'not_found', 'message', 'الشخص غير موجود'); end if;
  if v_branch is not null then
    select b.brand into v_brand from public.daftar_branches b
     where b.id = v_branch and not coalesce(b.deleted, false);
    if not found then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الفرع غير موجود'); end if;
    if not private.tp_in_scope(v_branch) then
      return json_build_object('ok', false, 'code', 'forbidden', 'message', 'الفرع خارج نطاقك');
    end if;
  end if;

  if v_id is null then
    begin
      v_id := private.tp_upsert_link(v_person, v_est, v_branch, v_role, v_primary);
    exception when others then
      return json_build_object('ok', false, 'code', 'invalid', 'message', sqlerrm);
    end;
    if not v_active then
      update private.talabia_person_links
         set active = false, is_primary = false, end_date = current_date, updated_at = now()
       where id = v_id;
    end if;
  else
    select person_id into v_owner from private.talabia_person_links where id = v_id for update;
    if v_owner is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
    if v_owner <> v_person then return json_build_object('ok', false, 'code', 'invalid', 'message', 'الارتباط لشخص آخر'); end if;
    if v_primary then
      update private.talabia_person_links set is_primary = false, updated_at = now()
       where person_id = v_person and is_primary and id <> v_id;
    end if;
    update private.talabia_person_links
       set role_id = v_role, branch_id = v_branch, brand_key = v_brand,
           is_primary = v_primary, active = v_active,
           end_date = case when v_active then null else coalesce(end_date, current_date) end,
           updated_at = now(), updated_by = (select auth.uid())::text
     where id = v_id;
  end if;

  perform private.tp_audit('people.link', 'person_link', v_id::text, v_est,
                           jsonb_build_object('person', v_person, 'branch', v_branch,
                                              'role', v_role, 'primary', v_primary, 'active', v_active));
  return json_build_object('ok', true, 'data', jsonb_build_object(
    'id', v_id, 'person', private.tp_person_json(v_person)));
exception when others then
  return json_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end $$;
revoke all on function public.talabia_people_link_save(text, jsonb) from public, anon;
grant execute on function public.talabia_people_link_save(text, jsonb) to authenticated;

/** إنهاء ارتباط (نقل/استقالة) دون حذف سطره. */
create or replace function public.talabia_people_link_remove(p_token text, p_link uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare l private.talabia_person_links;
begin
  if not (private.tp_can('people.link') or private.tp_can('people.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  select * into l from private.talabia_person_links where id = p_link for update;
  if l.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;
  update private.talabia_person_links
     set active = false, is_primary = false, end_date = coalesce(end_date, current_date),
         updated_at = now(), updated_by = (select auth.uid())::text
   where id = p_link;
  perform private.tp_audit('people.unlink', 'person_link', p_link::text, l.est_id,
                           jsonb_build_object('person', l.person_id, 'branch', l.branch_id, 'role', l.role_id));
  return json_build_object('ok', true, 'data', jsonb_build_object(
    'id', p_link, 'person', private.tp_person_json(l.person_id)));
end $$;
revoke all on function public.talabia_people_link_remove(text, uuid) from public, anon;
grant execute on function public.talabia_people_link_remove(text, uuid) to authenticated;

/** تجاوز يدوي كامل: تعيين مدير، أو إلغاء العلاقة، أو استعادة الحساب التلقائي. */
create or replace function public.talabia_people_supervise(
  p_token text, p_link uuid, p_manager uuid default null, p_mode text default 'manual')
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  l private.talabia_person_links;
  v_mlink uuid; v_mode text := coalesce(nullif(p_mode, ''), 'manual');
begin
  if not (private.tp_can('people.supervise') or private.tp_can('people.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  select * into l from private.talabia_person_links where id = p_link and active;
  if l.id is null then return json_build_object('ok', false, 'code', 'not_found'); end if;

  if v_mode = 'auto' then
    delete from private.talabia_supervision where link_id = p_link;
    perform private.tp_supervise_one(p_link, true);
  elsif v_mode = 'clear' then
    insert into private.talabia_supervision
      (link_id, manager_link_id, manager_person_id, source, status, rule_id, note, updated_at, updated_by)
    values (p_link, null, null, 'manual', 'none', null, nullif(p_token, ''), now(), (select auth.uid())::text)
    on conflict (link_id) do update
      set manager_link_id = null, manager_person_id = null, source = 'manual',
          status = 'none', rule_id = null, updated_at = now(), updated_by = (select auth.uid())::text;
  else
    if p_manager is null then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اختر المدير'); end if;
    if p_manager = l.person_id then return json_build_object('ok', false, 'code', 'invalid', 'message', 'لا يُربط الشخص بنفسه'); end if;
    if not exists (select 1 from private.talabia_people where id = p_manager and deleted_at is null) then
      return json_build_object('ok', false, 'code', 'invalid', 'message', 'المدير غير موجود');
    end if;
    select lm.id into v_mlink
      from private.talabia_person_links lm
     where lm.person_id = p_manager and lm.active and lm.est_id = l.est_id
       and (lm.branch_id = l.branch_id or lm.branch_id is null)
     order by (lm.branch_id = l.branch_id) desc, lm.is_primary desc, lm.created_at
     limit 1;
    if v_mlink is null then
      return json_build_object('ok', false, 'code', 'invalid',
        'message', 'المدير ليس له ارتباط في هذا الفرع أو في مستوى أعلى');
    end if;
    if private.tp_is_cycle(l.person_id, v_mlink) then
      return json_build_object('ok', false, 'code', 'invalid', 'message', 'هذه العلاقة تُنشئ دوراناً في التسلسل');
    end if;
    insert into private.talabia_supervision
      (link_id, manager_link_id, manager_person_id, source, status, rule_id, updated_at, updated_by)
    values (p_link, v_mlink, p_manager, 'manual', 'ok', null, now(), (select auth.uid())::text)
    on conflict (link_id) do update
      set manager_link_id = v_mlink, manager_person_id = p_manager, source = 'manual',
          status = 'ok', rule_id = null, updated_at = now(), updated_by = (select auth.uid())::text;
  end if;

  perform private.tp_audit('people.supervise', 'person_link', p_link::text, l.est_id,
                           jsonb_build_object('mode', v_mode, 'manager', p_manager));
  return json_build_object('ok', true, 'data', private.tp_person_json(l.person_id));
end $$;
revoke all on function public.talabia_people_supervise(text, uuid, uuid, text) from public, anon;
grant execute on function public.talabia_people_supervise(text, uuid, uuid, text) to authenticated;

/** الشجرة الإدارية: الأشخاص وارتباطاتهم ومدير كل ارتباط. */
create or replace function public.talabia_org_tree(p_token text default null, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (private.tp_can('org.view') or private.tp_can('people.view') or private.tp_can('people.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(private.tp_person_json(p.id) order by p.full_name)
      from private.talabia_people p
     where p.deleted_at is null and p.status <> 'archived'
       and (p_est is null or p.est_id = p_est)
       and (private.tp_reach() is null
            or exists (select 1 from private.talabia_person_links l
                        where l.person_id = p.id and l.active
                          and (l.branch_id is null or l.branch_id = any(private.tp_reach()))))
  ), '[]'::jsonb));
end $$;
revoke all on function public.talabia_org_tree(text, text) from public, anon;
grant execute on function public.talabia_org_tree(text, text) to authenticated;

create or replace function public.talabia_people_recompute(p_token text default null, p_est text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (private.tp_can('org.edit') or private.tp_can('people.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  return json_build_object('ok', true, 'data', private.tp_recompute(p_est));
end $$;
revoke all on function public.talabia_people_recompute(text, text) from public, anon;
grant execute on function public.talabia_people_recompute(text, text) to authenticated;

-- 7) إدارة الأدوار الوظيفية وقواعد التبعية ───────────────────────────────

create or replace function public.talabia_roles_rules(p_token text default null)
returns json language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (private.tp_can('org.view') or private.tp_can('org.edit') or private.tp_can('people.view')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  return json_build_object('ok', true, 'data', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'name_en', r.name_en, 'rank', r.rank,
      'people', (select count(distinct l.person_id) from private.talabia_person_links l
                  where l.role_id = r.id and l.active),
      'rules', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', rr.id, 'manager_role_id', rr.manager_role_id, 'manager_name', mr.name,
          'scope', rr.scope, 'priority', rr.priority, 'active', rr.active) order by rr.priority, mr.rank desc)
          from private.talabia_role_reports rr
          join private.talabia_roles mr on mr.id = rr.manager_role_id
         where rr.role_id = r.id), '[]'::jsonb)
    ) order by r.rank desc, r.name)
      from private.talabia_roles r
     where r.kind = 'job' and r.deleted_at is null), '[]'::jsonb));
end $$;
revoke all on function public.talabia_roles_rules(text) from public, anon;
grant execute on function public.talabia_roles_rules(text) to authenticated;

create or replace function public.talabia_roles_job_save(p_token text, p_role jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id text := nullif(p_role ->> 'id', '');
  v_name text := btrim(coalesce(p_role ->> 'name', ''));
  v_name_en text := nullif(btrim(coalesce(p_role ->> 'name_en', '')), '');
  v_rank int := coalesce((p_role ->> 'rank')::int, 50);
  v_kind text;
begin
  if not (private.tp_can('org.edit') or private.tp_can('people.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  if v_name = '' then return json_build_object('ok', false, 'code', 'invalid', 'message', 'اسم الدور مطلوب'); end if;
  if v_id is null then
    v_id := 'job-' || trim(both '-' from lower(regexp_replace(coalesce(v_name_en, v_name), '[^a-zA-Z0-9]+', '-', 'g')));
    if v_id = 'job-' then v_id := 'job-' || substr(md5(random()::text), 1, 8); end if;
    v_id := left(v_id, 34);
    while exists (select 1 from private.talabia_roles where id = v_id) loop
      v_id := left(v_id, 34) || '-' || substr(md5(random()::text), 1, 3);
    end loop;
  else
    select kind into v_kind from private.talabia_roles where id = v_id;
    if v_kind is not null and v_kind <> 'job' then
      return json_build_object('ok', false, 'code', 'conflict', 'message', 'هذا المعرّف لدور صلاحيات تقنية');
    end if;
  end if;
  insert into private.talabia_roles (id, name, name_en, kind, rank, perms, is_system, deleted_at)
  values (v_id, v_name, v_name_en, 'job', greatest(1, least(999, v_rank)), '{}'::jsonb, false, null)
  on conflict (id) do update
    set name = excluded.name, name_en = excluded.name_en, rank = excluded.rank, deleted_at = null
    where private.talabia_roles.kind = 'job';
  perform private.tp_audit('org.role.save', 'job_role', v_id, 'est-main',
                           jsonb_build_object('name', v_name, 'rank', v_rank));
  return json_build_object('ok', true, 'data', jsonb_build_object('id', v_id));
exception when others then
  return json_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end $$;
revoke all on function public.talabia_roles_job_save(text, jsonb) from public, anon;
grant execute on function public.talabia_roles_job_save(text, jsonb) to authenticated;

create or replace function public.talabia_roles_job_archive(p_token text, p_id text, p_archive boolean default true)
returns json language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (private.tp_can('org.edit') or private.tp_can('people.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not exists (select 1 from private.talabia_roles where id = p_id and kind = 'job') then
    return json_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_archive and exists (select 1 from private.talabia_person_links where role_id = p_id and active) then
    return json_build_object('ok', false, 'code', 'conflict',
      'message', 'هذا الدور مرتبط بأشخاص — انقلهم لدور آخر أولاً');
  end if;
  update private.talabia_roles set deleted_at = case when p_archive then now() else null end
   where id = p_id and kind = 'job';
  perform private.tp_audit(case when p_archive then 'org.role.archive' else 'org.role.restore' end,
                           'job_role', p_id, 'est-main', '{}'::jsonb);
  return json_build_object('ok', true, 'data', jsonb_build_object('id', p_id));
end $$;
revoke all on function public.talabia_roles_job_archive(text, text, boolean) from public, anon;
grant execute on function public.talabia_roles_job_archive(text, text, boolean) to authenticated;

create or replace function public.talabia_roles_rule_save(p_token text, p_rule jsonb)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  v_role text := nullif(p_rule ->> 'role_id', '');
  v_mgr text := nullif(p_rule ->> 'manager_role_id', '');
  v_scope text := coalesce(nullif(p_rule ->> 'scope', ''), 'branch');
  v_prio int := coalesce((p_rule ->> 'priority')::int, 10);
  v_id uuid;
begin
  if not (private.tp_can('org.edit') or private.tp_can('people.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  if v_role is null or v_mgr is null then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'اختر الدور والمدير');
  end if;
  if v_role = v_mgr then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'لا يشرف الدور على نفسه');
  end if;
  if v_scope not in ('branch', 'brand', 'org') then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'نطاق غير معروف');
  end if;
  if not exists (select 1 from private.talabia_roles where id = v_role and kind = 'job' and deleted_at is null)
     or not exists (select 1 from private.talabia_roles where id = v_mgr and kind = 'job' and deleted_at is null) then
    return json_build_object('ok', false, 'code', 'invalid', 'message', 'دور وظيفي غير موجود');
  end if;
  insert into private.talabia_role_reports (role_id, manager_role_id, scope, priority, active, created_by)
  values (v_role, v_mgr, v_scope, greatest(1, least(999, v_prio)), true, (select auth.uid())::text)
  on conflict (role_id, manager_role_id, scope) do update
    set priority = excluded.priority, active = true
  returning id into v_id;
  perform private.tp_recompute(null);
  perform private.tp_audit('org.rule.save', 'role_report', v_id::text, 'est-main',
                           jsonb_build_object('role', v_role, 'manager', v_mgr,
                                              'scope', v_scope, 'priority', v_prio));
  return json_build_object('ok', true, 'data', jsonb_build_object('id', v_id));
exception when others then
  return json_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end $$;
revoke all on function public.talabia_roles_rule_save(text, jsonb) from public, anon;
grant execute on function public.talabia_roles_rule_save(text, jsonb) to authenticated;

create or replace function public.talabia_roles_rule_remove(p_token text, p_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (private.tp_can('org.edit') or private.tp_can('people.edit')) then
    return json_build_object('ok', false, 'code', 'forbidden');
  end if;
  delete from private.talabia_role_reports where id = p_id;
  perform private.tp_recompute(null);
  perform private.tp_audit('org.rule.remove', 'role_report', p_id::text, 'est-main', '{}'::jsonb);
  return json_build_object('ok', true, 'data', true);
end $$;
revoke all on function public.talabia_roles_rule_remove(text, uuid) from public, anon;
grant execute on function public.talabia_roles_rule_remove(text, uuid) to authenticated;

-- 8) الربط مع الحساب وHR والمهام ─────────────────────────────────────────

create or replace function private.tp_default_job_role(p_access text) returns text
language sql immutable set search_path = '' as $$
  select case coalesce(p_access, '')
    when 'manager' then 'job-branch-manager'
    when 'admin'   then 'job-owner'
    else 'job-worker' end;
$$;
revoke all on function private.tp_default_job_role(text) from public, anon, authenticated;

create or replace function private.tp_sync_account_name(p_person uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  update private.talabia_users u
     set display_name = p.full_name
    from private.talabia_people p
   where p.id = p_person and u.person_id = p_person
     and u.display_name is distinct from p.full_name;
end $$;
revoke all on function private.tp_sync_account_name(uuid) from public, anon, authenticated;

-- HR جديد بلا شخص: أنشئ الشخص أو اربطه بالموجود
create or replace function private.tp_hr_person_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if new.person_id is not null then return new; end if;
  if new.user_id is not null then
    select t.person_id into v from private.talabia_users t
     where t.user_id = new.user_id and t.person_id is not null;
  end if;
  if v is null and new.email is not null then
    select p.id into v from private.talabia_people p
     where lower(p.email) = lower(new.email) and p.deleted_at is null
     order by p.created_at limit 1;
  end if;
  if v is null then
    insert into private.talabia_people
      (est_id, full_name, phone, email, hire_date, status, created_by, updated_by)
    values (coalesce(nullif(new.est_id, ''), 'est-main'), new.full_name, new.phone, new.email, new.hire_date,
            case when new.status in ('active', 'on_leave', 'suspended', 'resigned', 'terminated', 'archived')
                 then new.status else 'active' end,
            'hr', 'hr')
    returning id into v;
  end if;
  new.person_id := v;
  return new;
end $$;
revoke all on function private.tp_hr_person_tg() from public, anon, authenticated;

-- شخص جديد: له ملف HR واحد
create or replace function private.tp_person_hr_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if not exists (select 1 from private.hr_employees e where e.person_id = new.id) then
    insert into private.hr_employees
      (est_id, full_name, phone, email, hire_date, status, person_id, created_by, updated_by)
    values (new.est_id, new.full_name, new.phone, new.email, new.hire_date, new.status,
            new.id, 'people', 'people');
  end if;
  return new;
end $$;
revoke all on function private.tp_person_hr_tg() from public, anon, authenticated;

-- تعديل في HR: الاسم والهاتف والحالة تتبع الشخص (المصدر المركزي)
create or replace function private.tp_hr_to_person_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 or new.person_id is null then return new; end if;
  update private.talabia_people p
     set full_name = new.full_name,
         phone = coalesce(new.phone, p.phone),
         email = coalesce(new.email, p.email),
         status = new.status,
         hire_date = coalesce(new.hire_date, p.hire_date),
         updated_at = now(), updated_by = 'hr'
   where p.id = new.person_id
     and (p.full_name is distinct from new.full_name
          or (new.phone is not null and p.phone is distinct from new.phone)
          or (new.email is not null and p.email is distinct from new.email)
          or p.status is distinct from new.status
          or (new.hire_date is not null and p.hire_date is distinct from new.hire_date));
  return new;
end $$;
revoke all on function private.tp_hr_to_person_tg() from public, anon, authenticated;

-- تعديل في المصدر: يصل إلى ملف HR
create or replace function private.tp_people_to_hr_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;
  update private.hr_employees e
     set full_name = new.full_name, phone = new.phone, email = new.email,
         status = new.status, hire_date = new.hire_date,
         updated_at = now(), updated_by = 'people'
   where e.person_id = new.id
     and (e.full_name is distinct from new.full_name
          or e.phone is distinct from new.phone
          or e.email is distinct from new.email
          or e.status is distinct from new.status
          or e.hire_date is distinct from new.hire_date);
  return new;
end $$;
revoke all on function private.tp_people_to_hr_tg() from public, anon, authenticated;

-- حساب دخول جديد: له شخص. وتغيير اسم الحساب يتبع الشخص.
create or replace function private.tp_user_person_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if tg_op = 'INSERT' then
    if new.person_id is not null then return new; end if;
    select e.person_id into v from private.hr_employees e
     where e.user_id = new.user_id and e.person_id is not null limit 1;
    if v is null then
      select p.id into v from private.talabia_people p
        join auth.users au on lower(au.email) = lower(p.email)
       where au.id = new.user_id and p.deleted_at is null
       order by p.created_at limit 1;
    end if;
    if v is null then
      insert into private.talabia_people (full_name, email, status, created_by, updated_by)
      select coalesce(nullif(btrim(new.display_name), ''), split_part(au.email, '@', 1)),
             au.email,
             case when new.active is false then 'suspended' else 'active' end,
             'account', 'account'
        from auth.users au where au.id = new.user_id
      returning id into v;
    end if;
    if v is not null then
      update private.talabia_users set person_id = v
       where user_id = new.user_id and person_id is null;
      if not exists (select 1 from private.hr_employees he where he.person_id = v) then
        insert into private.hr_employees
          (est_id, full_name, email, status, user_id, person_id, created_by, updated_by)
        select 'est-main', p.full_name, p.email, p.status, new.user_id, p.id, 'account', 'account'
          from private.talabia_people p where p.id = v;
      end if;
    end if;
  elsif new.person_id is not null and new.display_name is not null and pg_trigger_depth() = 1 then
    update private.talabia_people
       set full_name = new.display_name, updated_at = now(), updated_by = 'account'
     where id = new.person_id and full_name is distinct from new.display_name;
  end if;
  return new;
end $$;
revoke all on function private.tp_user_person_tg() from public, anon, authenticated;

-- 9) الترحيل: كل HR وكل حساب له شخص واحد، وكل شخص له ارتباط ────────────
do $$
declare
  e record; u record; v uuid; v_role text; v_branch text; v_est text; v_made int;
  v_hr_branch text; v_hr_brand text;
begin
  -- 9.1 ملفات HR القائمة → أشخاص
  for e in select * from private.hr_employees where person_id is null order by created_at loop
    v := null;
    if e.user_id is not null then
      select t.person_id into v from private.talabia_users t
       where t.user_id = e.user_id and t.person_id is not null;
    end if;
    if v is null and e.email is not null then
      select p.id into v from private.talabia_people p
       where lower(p.email) = lower(e.email) order by p.created_at limit 1;
    end if;
    if v is null then
      insert into private.talabia_people
        (est_id, full_name, phone, email, hire_date, status, created_by, updated_by)
      values (coalesce(nullif(e.est_id, ''), 'est-main'), e.full_name, e.phone, e.email, e.hire_date,
              case when e.status in ('active', 'on_leave', 'suspended', 'resigned', 'terminated', 'archived')
                   then e.status else 'active' end,
              'migrate', 'migrate')
      returning id into v;
    end if;
    update private.hr_employees set person_id = v where id = e.id;
    if e.user_id is not null then
      update private.talabia_users set person_id = v where user_id = e.user_id and person_id is null;
    end if;
  end loop;

  -- 9.2 الحسابات التي لا شخص لها
  for u in select t.*, au.email as auth_email
             from private.talabia_users t join auth.users au on au.id = t.user_id
            where t.person_id is null loop
    v := null;
    select he.person_id into v from private.hr_employees he
     where he.user_id = u.user_id and he.person_id is not null limit 1;
    if v is null then
      insert into private.talabia_people (full_name, email, status, created_by, updated_by)
      values (coalesce(nullif(btrim(u.display_name), ''), split_part(u.auth_email, '@', 1)),
              u.auth_email,
              case when u.active is false then 'suspended' else 'active' end,
              'migrate', 'migrate')
      returning id into v;
    end if;
    update private.talabia_users set person_id = v where user_id = u.user_id;
    if not exists (select 1 from private.hr_employees he where he.person_id = v) then
      insert into private.hr_employees
        (est_id, full_name, email, status, user_id, person_id, created_by, updated_by)
      values ('est-main',
              coalesce(nullif(btrim(u.display_name), ''), split_part(u.auth_email, '@', 1)),
              u.auth_email,
              case when u.active is false then 'suspended' else 'active' end,
              u.user_id, v, 'migrate', 'migrate');
    end if;
  end loop;

  -- 9.3 كل شخص بلا ارتباط: ارتباط من فروعه أو من ملف HR
  for v in select p.id from private.talabia_people p
            where not exists (select 1 from private.talabia_person_links l
                               where l.person_id = p.id and l.active)
            order by p.created_at loop
    select he.role_id, he.branch, he.brand_key, he.est_id
      into v_role, v_hr_branch, v_hr_brand, v_est
      from private.hr_employees he where he.person_id = v limit 1;
    if v_role is null or not exists (select 1 from private.talabia_roles r
                                      where r.id = v_role and r.kind = 'job') then
      select case when coalesce(t.is_owner, false) then 'job-owner'
                  else private.tp_default_job_role(coalesce(t.role_id, t.role)) end
        into v_role
        from private.talabia_users t where t.person_id = v limit 1;
    end if;
    v_role := coalesce(v_role, 'job-worker');
    v_est := coalesce(nullif(v_est, ''), 'est-main');
    v_made := 0;

    for v_branch in
      select x from unnest(coalesce((select t.branches from private.talabia_users t
                                      where t.person_id = v limit 1), '{}'::text[])) x
    loop
      if exists (select 1 from public.daftar_branches b
                  where b.id = v_branch and not coalesce(b.deleted, false)) then
        perform private.tp_upsert_link(v, v_est, v_branch, v_role, v_made = 0);
        v_made := v_made + 1;
      end if;
    end loop;

    if v_made = 0 and v_hr_branch is not null then
      select b.id into v_branch from public.daftar_branches b
       where b.name = v_hr_branch and not coalesce(b.deleted, false)
         and (v_hr_brand is null or b.brand = v_hr_brand)
       order by b.id limit 1;
      if v_branch is not null then
        perform private.tp_upsert_link(v, v_est, v_branch, v_role, true);
        v_made := 1;
      end if;
    end if;

    if v_made = 0 then
      perform private.tp_upsert_link(v, v_est, null, v_role, true);
    end if;
  end loop;

  -- 9.4 ارتباط أساسي واحد على الأقل لكل شخص نشط
  for v in select l.person_id from private.talabia_person_links l
            where l.active group by l.person_id
           having (count(*) filter (where l.is_primary)) = 0 loop
    update private.talabia_person_links
       set is_primary = true
     where id = (select l2.id from private.talabia_person_links l2
                  where l2.person_id = v and l2.active
                  order by l2.created_at, l2.id limit 1);
  end loop;

  perform private.tp_recompute(null);
end $$;

-- 10) تفعيل المراقبة بعد اكتمال الترحيل ──────────────────────────────────
drop trigger if exists tp_link_guard on private.talabia_person_links;
create trigger tp_link_guard before insert or update on private.talabia_person_links
  for each row execute function private.tp_link_guard_tg();

drop trigger if exists tp_links on private.talabia_person_links;
create trigger tp_links after insert or update or delete on private.talabia_person_links
  for each row execute function private.tp_links_tg();

drop trigger if exists tp_people on private.talabia_people;
create trigger tp_people after update of status, deleted_at on private.talabia_people
  for each row execute function private.tp_people_tg();

drop trigger if exists tp_person_hr on private.talabia_people;
create trigger tp_person_hr after insert on private.talabia_people
  for each row execute function private.tp_person_hr_tg();

drop trigger if exists tp_people_to_hr on private.talabia_people;
create trigger tp_people_to_hr after update of full_name, phone, email, status, hire_date on private.talabia_people
  for each row execute function private.tp_people_to_hr_tg();

drop trigger if exists tp_hr_person on private.hr_employees;
create trigger tp_hr_person before insert or update of user_id, email on private.hr_employees
  for each row execute function private.tp_hr_person_tg();

drop trigger if exists tp_hr_to_person on private.hr_employees;
create trigger tp_hr_to_person after update of full_name, phone, email, status, hire_date on private.hr_employees
  for each row execute function private.tp_hr_to_person_tg();

drop trigger if exists tp_user_person on private.talabia_users;
create trigger tp_user_person after insert or update of display_name on private.talabia_users
  for each row execute function private.tp_user_person_tg();

commit;

-- ما فعله الملف:
select
  (select count(*) from private.talabia_people)                                   as people,
  (select count(*) from private.talabia_person_links where active)                as active_links,
  (select count(*) from private.talabia_supervision where status = 'ok')          as supervised,
  (select count(*) from private.talabia_supervision where status = 'unassigned')  as unassigned,
  (select count(*) from private.talabia_supervision where status = 'needs_review') as needs_review,
  (select count(*) from private.hr_employees where person_id is null)             as hr_without_person,
  (select count(*) from private.talabia_users where person_id is null)            as accounts_without_person;
