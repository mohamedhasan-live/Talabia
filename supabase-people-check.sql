-- طلبية | Talabia — فحص محرك الإشراف والتسلسل الإداري
-- ─────────────────────────────────────────────────────────────────────────
-- يُشغَّل بعد supabase-people-core.sql. يُلصق كاملاً في SQL Editor ثم Run.
--
-- لا يترك أثراً: كل ما يفعله داخل معاملة واحدة تُلغى في آخر الملف (rollback)،
-- ولا يلمس أي شخص أو ارتباط حقيقي: كل الأشخاص والارتباطات هنا في منشأة
-- تجريبية اسمها est-check-main، وأي شخص أو فرع أو دور يُنشأ هنا يُلغى مع المعاملة.
--
-- كله جملة واحدة (do block) بلا جداول أو دوال مؤقتة: النتيجة تظهر في لوحة
-- الرسائل (Messages / Notices) في SQL Editor، سطر لكل فحص: PASS أو FAIL.
--
-- يفحص ما وعد به المحرك:
--   1. العامل يتبع مشرفه في نفس الفرع.
--   2. المشرف يتبع مدير الفرع.
--   3. لا مدير في الفرع ← لا يُخترع مدير (unassigned).
--   4. لا يُربط أبداً بمدير من فرع آخر.
--   5. إضافة المدير بعد الموظفين تُعيد بناء التسلسل وحدها.
--   6. تغيير مدير الفرع ينقل تابعيه إليه.
--   7. التجاوز اليدوي لا يُستبدل بإعادة الحساب، ويُستعاد بالتلقائي عند الطلب.
--   8. مديران لنفس الفرع بلا ارتباط أساسي ← يحتاج مراجعة، بلا اختيار عشوائي.
--   9. دور بلا قاعدة تبعية ← none (لا علاقة مخترعة).
--  10. إيقاف الارتباط يُغلق سطره بتاريخ ولا يحذفه، ويُخرج الإشراف.
-- ─────────────────────────────────────────────────────────────────────────

begin;

do $$
declare
  b1 text; b2 text;
  p_w uuid; p_s uuid; p_m uuid; p_w2 uuid; p_b2 uuid; p_new uuid; p_new2 uuid;
  l_w uuid; l_s uuid; l_w2 uuid; l_new uuid;
  s record; n int; n2 int; ok int := 0; bad int := 0;
  v boolean; d text; err text;
begin
  begin
    select id into b1 from public.daftar_branches where not coalesce(deleted, false) order by id limit 1;
    select id into b2 from public.daftar_branches where not coalesce(deleted, false) order by id offset 1 limit 1;

    if b1 is null or b2 is null then
      raise notice 'FAIL | إعداد | الفحص يحتاج فرعين على الأقل في daftar_branches | وجدت %', coalesce(b1, 'لا شيء');
      return;
    end if;

    insert into private.talabia_people (est_id, full_name, created_by, updated_by)
    values ('est-check-main', 'فحص — عامل', 'check', 'check') returning id into p_w;
    insert into private.talabia_people (est_id, full_name, created_by, updated_by)
    values ('est-check-main', 'فحص — مشرف', 'check', 'check') returning id into p_s;
    insert into private.talabia_people (est_id, full_name, created_by, updated_by)
    values ('est-check-main', 'فحص — مدير فرع', 'check', 'check') returning id into p_m;
    insert into private.talabia_people (est_id, full_name, created_by, updated_by)
    values ('est-check-main', 'فحص — عامل فرع آخر', 'check', 'check') returning id into p_w2;

    insert into private.talabia_person_links (person_id, est_id, branch_id, role_id, is_primary)
    values (p_w, 'est-check-main', b1, 'job-worker', true) returning id into l_w;
    insert into private.talabia_person_links (person_id, est_id, branch_id, role_id, is_primary)
    values (p_s, 'est-check-main', b1, 'job-supervisor', true) returning id into l_s;
    insert into private.talabia_person_links (person_id, est_id, branch_id, role_id, is_primary)
    values (p_m, 'est-check-main', b1, 'job-branch-manager', true);
    insert into private.talabia_person_links (person_id, est_id, branch_id, role_id, is_primary)
    values (p_w2, 'est-check-main', b2, 'job-worker', true) returning id into l_w2;

    perform private.tp_recompute('est-check-main');

    -- 1) العامل ← المشرف (نفس الفرع، أولوية أعلى من مدير الفرع)
    select * into s from private.talabia_supervision where link_id = l_w;
    v := (s.manager_person_id = p_s and s.status = 'ok' and s.source = 'auto');
    d := format('المدير=%s الحالة=%s المصدر=%s', s.manager_person_id, s.status, s.source);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | التسلسل | العامل يتبع مشرفه في نفس الفرع | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 2) المشرف ← مدير الفرع
    select * into s from private.talabia_supervision where link_id = l_s;
    v := (s.manager_person_id = p_m and s.status = 'ok');
    d := format('المدير=%s الحالة=%s', s.manager_person_id, s.status);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | التسلسل | المشرف يتبع مدير الفرع | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 3) فرع بلا أي مسؤول ← بلا مدير، لا اختيار من فرع آخر
    select * into s from private.talabia_supervision where link_id = l_w2;
    v := (s.manager_person_id is null and s.status = 'unassigned');
    d := format('المدير=%s الحالة=%s', s.manager_person_id, s.status);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | لا اختراع | عامل في فرع بلا مسؤول يبقى بلا مدير | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 4) لا ربط بمدير من فرع آخر: مدير الفرع (b1) لم يُسند لعامل (b2)
    select count(*) into n from private.talabia_supervision
     where link_id = l_w2 and manager_person_id = p_m;
    v := (n = 0);
    d := format('عدد الربطات الخاطئة=%s', n);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | العزل | لا يُربط عامل بمدير من فرع آخر | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 5) إضافة المدير بعد الموظفين: يدخل التسلسل وحده
    insert into private.talabia_people (est_id, full_name, created_by, updated_by)
    values ('est-check-main', 'فحص — مدير الفرع الثاني', 'check', 'check') returning id into p_b2;
    insert into private.talabia_person_links (person_id, est_id, branch_id, role_id, is_primary)
    values (p_b2, 'est-check-main', b2, 'job-branch-manager', true);
    select * into s from private.talabia_supervision where link_id = l_w2;
    v := (s.manager_person_id = p_b2 and s.status = 'ok' and s.source = 'auto');
    d := format('المدير=%s الحالة=%s', s.manager_person_id, s.status);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | إعادة البناء | إضافة مدير بعد الموظف تكفي بلا لمس سجلاته | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 6) تغيير مدير الفرع: الأساسي الجديد يصير المدير، والقديم يبقى بلا أساسية
    insert into private.talabia_people (est_id, full_name, created_by, updated_by)
    values ('est-check-main', 'فحص — مدير فرع بديل', 'check', 'check') returning id into p_new;
    update private.talabia_person_links l set is_primary = false
      from private.talabia_people p
     where p.id = l.person_id and p.est_id = 'est-check-main'
       and l.role_id = 'job-branch-manager' and l.active;
    insert into private.talabia_person_links (person_id, est_id, branch_id, role_id, is_primary)
    values (p_new, 'est-check-main', b1, 'job-branch-manager', true);
    perform private.tp_recompute('est-check-main');
    select * into s from private.talabia_supervision where link_id = l_s;
    v := (s.manager_person_id = p_new and s.status = 'ok');
    d := format('المدير=%s الحالة=%s', s.manager_person_id, s.status);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | تغيير المدير | المشرف يتبع مدير الفرع الجديد | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 7) تجاوز يدوي: يُثبت ولا تُغيّره إعادة الحساب
    update private.talabia_supervision
       set manager_person_id = p_s, manager_link_id = l_s, source = 'manual', status = 'ok',
           rule_id = null, note = 'فحص', updated_at = now()
     where link_id = l_w;
    perform private.tp_recompute('est-check-main');
    select * into s from private.talabia_supervision where link_id = l_w;
    v := (s.source = 'manual' and s.manager_person_id = p_s);
    d := format('المصدر=%s المدير=%s', s.source, s.manager_person_id);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | تجاوز يدوي | التجاوز اليدوي ينجو من إعادة الحساب | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 8) استعادة التلقائي تُرجع العلاقة المحسوبة
    delete from private.talabia_supervision where link_id = l_w;
    perform private.tp_supervise_one(l_w, true);
    select * into s from private.talabia_supervision where link_id = l_w;
    v := (s.source = 'auto' and s.status = 'ok');
    d := format('المصدر=%s الحالة=%s', s.source, s.status);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | استعادة التلقائي | الاستعادة تُرجع المصدر auto | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 9) مديران لنفس الدور في نفس الفرع بلا أساسي ← يحتاج مراجعة
    insert into private.talabia_people (est_id, full_name, created_by, updated_by)
    values ('est-check-main', 'فحص — مدير ثالث', 'check', 'check') returning id into p_new2;
    insert into private.talabia_person_links (person_id, est_id, branch_id, role_id, is_primary)
    values (p_new2, 'est-check-main', b1, 'job-branch-manager', false);
    -- اجعل كل مديري الفرع غير أساسيين حتى يكون الالتباس حقيقياً
    update private.talabia_person_links l set is_primary = false
      from private.talabia_people p
     where p.id = l.person_id and p.est_id = 'est-check-main'
       and l.role_id = 'job-branch-manager' and l.active;
    perform private.tp_recompute('est-check-main');
    select * into s from private.talabia_supervision where link_id = l_s;
    v := (s.status = 'needs_review' and s.manager_person_id is null);
    d := format('الحالة=%s المدير=%s', s.status, s.manager_person_id);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | الالتباس | مديران بلا أساسي ← يحتاج مراجعة بلا مدير مخترع | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 10) دور وظيفي بلا قاعدة تبعية ← none
    insert into private.talabia_roles (id, name, name_en, kind, rank, perms, is_system)
    values ('job-check-none', 'فحص — بلا قاعدة', 'Check', 'job', 15, '{}'::jsonb, false)
    on conflict (id) do nothing;
    insert into private.talabia_people (est_id, full_name, created_by, updated_by)
    values ('est-check-main', 'فحص — بلا قاعدة', 'check', 'check') returning id into p_new;
    insert into private.talabia_person_links (person_id, est_id, branch_id, role_id, is_primary)
    values (p_new, 'est-check-main', b1, 'job-check-none', true) returning id into l_new;
    perform private.tp_recompute('est-check-main');
    select * into s from private.talabia_supervision where link_id = l_new;
    v := (s.status = 'none');
    d := format('الحالة=%s', s.status);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | بلا قاعدة | دور بلا قاعدة تبعية ← none | %',
      case when v then 'PASS' else 'FAIL' end, d;

    -- 11) إيقاف الارتباط: السطر يبقى بتاريخ انتهاء، والإشراف يُخرج
    update private.talabia_person_links set active = false, end_date = current_date where id = l_w2;
    select (select count(*) from private.talabia_supervision where link_id = l_w2),
           (select count(*) from private.talabia_person_links
             where id = l_w2 and not active and end_date is not null)
      into n, n2;
    v := (n = 0 and n2 = 1);
    d := format('سطور الإشراف=%s سطر الارتباط=%s', n, n2);
    if v then ok := ok + 1; else bad := bad + 1; end if;
    raise notice '% | الإيقاف | إيقاف الارتباط يحفظ سطره ويُخرج الإشراف | %',
      case when v then 'PASS' else 'FAIL' end, d;

  exception when others then
    err := sqlerrm;
    raise notice 'FAIL | خطأ | توقّف الفحص عند خطأ SQL | %', err;
  end;

  if err is not null then
    raise notice 'النتيجة: توقّف الفحص عند خطأ SQL (%) — لم يُحفظ شيء.', err;
  elsif bad = 0 then
    raise notice 'النتيجة: % فحصاً ناجحاً، 0 فاشل — المحرك سليم.', ok;
  else
    raise notice 'النتيجة: % ناجح، % فاشل.', ok, bad;
  end if;
end $$;

-- لا شيء يُحفظ: كل ما سبق يُلغى هنا.
rollback;
