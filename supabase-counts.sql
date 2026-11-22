-- ============================================================================
-- supabase-counts.sql — حماية «جرد المخزون» على الخادم (1.7.110)
--
-- ما يفعله: يضيف حارساً على جدول daftar_branches:
--   ١) جرد المخزون (data -> 'counts') لا يغيّره ولا يمسحه حسابٌ غير المالك إلا إذا
--      كان دوره يملك صلاحية «الجرد» (order.stock) أو «استعادة نسخة» (data.import).
--   ٢) مفتاح «شاشة جرد المخزون» (data -> 'cfg' -> 'stockCountOn') لا يشغّله ولا
--      يطفئه إلا دورٌ يملك «ما يُسجَّل يومياً» (setup.tracking) أو «استعادة نسخة».
--
-- لماذا: الجرد يُخزَّن في السحاب مع سجلّ الفرع نفسه (صفّ الفرع في daftar_branches)،
-- فيحميه RLS الموجود: كلّ فرعٍ صفّه، ولا يرى المستخدم إلا فروعه، فلا تختلط
-- الفروع ولا البراندات. لكنّ حارس الصلاحيات الحالي (talabia_guard_perms) لا ينظر
-- إلى هذا المفتاح الجديد، والجرد يُطرح من الطلبية حين تكون الشاشة مشغّلة.
--
-- يُقارن بالمعنى لا بالنصّ: يومٌ ← صنفٌ ← الكمية المعدودة. وقت الاستيراد واسم
-- الملفّ ليسا الجرد، والرقم المكتوب نصّاً هو الرقم نفسه، وغياب المفتاح = {}.
--
-- إضافةٌ فقط: دالّتان جديدتان وحارسٌ جديد. لا يغيّر أيّ بيانات، ولا جدولاً، ولا
-- سياسةً، ولا يمسّ الحارس الموجود. يُشغَّل مرّةً (أو أكثر بأمان) في SQL Editor
-- بعد supabase-security.sql و supabase-roles.sql.
-- ============================================================================

-- الجرد بالمعنى: {يوم: {صنف: كمية}}، ويومٌ بلا أصناف كأنه غير موجود
create or replace function private.tn_counts(j jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(c.k, c.v), '{}'::jsonb) from (
    select y.k, (select jsonb_object_agg(x.ik, private.tnum(x.iv, null))
                   from jsonb_each(private.tobj(y.v -> 'items')) as x(ik, iv)
                  where private.tnum(x.iv, null) is not null) as v
      from jsonb_each(private.tobj(j)) as y(k, v)
     where jsonb_typeof(y.v) = 'object'
  ) c where c.v is not null;
$$;

create or replace function private.talabia_guard_counts() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_perms jsonb;
begin
  if (select auth.uid()) is null then return new; end if;           -- SQL Editor / خدمة داخلية
  if private.talabia_is_admin() then return new; end if;           -- المالك
  if new.data is not distinct from old.data then return new; end if;
  select coalesce(r.perms, '{}'::jsonb) into v_perms
    from private.talabia_users t left join private.talabia_roles r on r.id = t.role_id
   where t.user_id = (select auth.uid());
  v_perms := coalesce(v_perms, '{}'::jsonb);
  if private.tp(v_perms, 'data.import') then return new; end if;   -- الاستعادة من نسخة
  if private.tn_counts(old.data -> 'counts') <> private.tn_counts(new.data -> 'counts')
     and not private.tp(v_perms, 'order.stock') then
    raise exception 'غير مسموح: «جرد المخزون» ليس من صلاحيات دورك' using errcode = '42501';
  end if;
  if (coalesce(old.data -> 'cfg' -> 'stockCountOn', 'false'::jsonb) = 'true'::jsonb)
     <> (coalesce(new.data -> 'cfg' -> 'stockCountOn', 'false'::jsonb) = 'true'::jsonb)
     and not private.tp(v_perms, 'setup.tracking') then
    raise exception 'غير مسموح: «شاشة جرد المخزون» ليس من صلاحيات دورك' using errcode = '42501';
  end if;
  return new;
end $$;

revoke all on function private.tn_counts(jsonb), private.talabia_guard_counts() from public, anon, authenticated;

drop trigger if exists talabia_guard_counts on public.daftar_branches;
create trigger talabia_guard_counts before update on public.daftar_branches
  for each row execute function private.talabia_guard_counts();
