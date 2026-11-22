-- ============================================================================
-- supabase-day-label.sql — كلمة «تسجيل» بدل «إقفال» في رسالة الخادم (1.7.112)
--
-- ما يفعله: يعيد تعريف الدالّة private.talabia_edit_violation كما هي تماماً، والفرق
-- الوحيد نصّ الرسالة حين يفتح حسابٌ يوماً أو يسجّله بلا صلاحية:
--   كانت «إقفال اليوم أو فتحه» وصارت «تسجيل اليوم أو فتحه».
-- لا جداول ولا بيانات ولا صلاحيات تتغيّر، ولا RLS. آمنٌ أن يُشغَّل أكثر من مرّة.
--
-- التشغيل: Supabase ← SQL Editor ← الصق الملفّ كلّه ← Run.
-- ============================================================================

create or replace function private.talabia_edit_violation(o jsonb, n jsonb, p jsonb) returns text
language plpgsql stable set search_path = '' as $$
declare
  op jsonb := private.tn_products(o -> 'products');
  np jsonb := private.tn_products(n -> 'products');
  od jsonb := private.tn_days(o -> 'days');
  nd jsonb := private.tn_days(n -> 'days');
  r record; a jsonb; b jsonb; k text;
begin
  -- الاستعادة من نسخة تستبدل بيانات الفرع كلّها، فصلاحيتها تشمل كلّ تعديل
  if private.tp(p, 'data.import') then return null; end if;

  for r in select x.key from jsonb_each(np) x where not op ? x.key loop
    if not (private.tp(p, 'items.add') or private.tp(p, 'entry.import')) then return 'إضافة صنف'; end if;
  end loop;
  for r in select x.key from jsonb_each(op) x where not np ? x.key loop
    if not private.tp(p, 'items.delete') then return 'حذف صنف'; end if;
  end loop;
  for r in select x.key, x.value as a, np -> x.key as b from jsonb_each(op) x where np ? x.key and (np -> x.key) <> x.value loop
    if (r.a - 'aliases') <> (r.b - 'aliases') then
      if not private.tp(p, 'items.edit') then return 'تعديل صنف'; end if;
    elsif not (private.tp(p, 'items.edit') or private.tp(p, 'entry.import')) then
      return 'تعديل الأسماء البديلة لصنف';
    end if;
  end loop;

  for k in select key from jsonb_each(od) union select key from jsonb_each(nd) loop
    a := od -> k; b := nd -> k;
    if a is not distinct from b then continue; end if;
    if coalesce(a -> 'closed', 'false'::jsonb) is distinct from coalesce(b -> 'closed', 'false'::jsonb)
       and not (private.tp(p, 'entry.close') or private.tp(p, 'entry.import')) then
      return 'تسجيل اليوم أو فتحه';
    end if;
    if coalesce(a -> 'items', '{}'::jsonb) is distinct from coalesce(b -> 'items', '{}'::jsonb)
       and not (private.tp(p, 'entry.record') or private.tp(p, 'entry.import')) then
      return 'تسجيل المبيعات';
    end if;
  end loop;

  if private.tn_stock(o -> 'stock') <> private.tn_stock(n -> 'stock') and not private.tp(p, 'order.stock') then return 'الجرد'; end if;
  if private.tn_orders(o -> 'orders') <> private.tn_orders(n -> 'orders') and not private.tp(p, 'order.save') then return 'اعتماد الطلبية'; end if;
  if private.tn_events(o -> 'events') <> private.tn_events(n -> 'events') and not private.tp(p, 'setup.events') then return 'المناسبات'; end if;
  if private.tn_schedule(private.tobj(o -> 'cfg')) <> private.tn_schedule(private.tobj(n -> 'cfg')) and not private.tp(p, 'setup.schedule') then return 'جدول الطلب'; end if;
  if private.tn_tracking(private.tobj(o -> 'cfg')) <> private.tn_tracking(private.tobj(n -> 'cfg')) and not private.tp(p, 'setup.tracking') then return 'ما يُسجَّل يومياً'; end if;
  if private.tnum(o -> 'cfg' -> 'tendency', 50) <> private.tnum(n -> 'cfg' -> 'tendency', 50) and not private.tp(p, 'setup.tendency') then return 'ميل النظام'; end if;
  return null;
end $$;
