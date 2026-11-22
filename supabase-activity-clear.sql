-- Talabia 1.7.111 — «مسح السجل» (لوحة التحكم ← سجل النشاط) كان يفشل بـ «DELETE requires a WHERE clause».
-- Supabase يرفض الحذف بلا شرط حين يأتي من التطبيق، فأُضيف شرطٌ يشمل كلّ الصفوف. نفس الدالّة ونفس الصلاحية (المالك وحده).
-- يُشغَّل مرّة واحدة في SQL Editor، وتشغيله مرّة ثانية آمن. لا يمسّ أيّ جدولٍ أو بيانات.
create or replace function public.talabia_admin_clear_activity() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.talabia_is_owner() then raise exception 'غير مسموح: للمالك فقط'; end if;
  delete from private.talabia_activity where id is not null;
end $$;
