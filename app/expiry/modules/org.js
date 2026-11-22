/* ExpiryTrack — الهيكل التنظيمي: المنشآت ← البراندات ← الفروع (EstablishmentService)
   ─────────────────────────────────────────────────────────────────────────
   منطق نقيّ بلا واجهة: كل دالة تأخذ حالة التطبيق S ولا تلمس الـ DOM، فتُختبر وحدها
   (scripts/test-org.js) ويستعملها index.html عبر window.ETOrg.

   النموذج (داخل نفس حالة التطبيق المتزامنة، بلا تغيير لأي بيانات قديمة):
     S.establishments = [{ id, name, tz, archived, updatedAt }]   ← سجلات تُدمج بالمعرّف عند المزامنة
     S.brands[i].est  = معرّف منشأة البراند
     S.branchBrands[فرع] = مفتاح البراند (موجود أصلًا)
   البيانات القديمة بلا S.establishments تُعرض تحت منشأة افتراضية واحدة (DEFAULT_EST)
   اسمها S.company، ولا يُكتب شيء إلا حين يغيّر المالك شيئًا من شاشة المنشآت. */
(function (root) {
  "use strict";

  var DEFAULT_EST = "est-main";
  var DEFAULT_TZ = "Asia/Riyadh";

  function list(S) {
    if (S && Array.isArray(S.establishments) && S.establishments.length) {
      return S.establishments.filter(function (e) { return e && e.id && !e.deleted; });
    }
    return [{ id: DEFAULT_EST, name: (S && S.company) || "Cake Village", tz: DEFAULT_TZ, archived: false }];
  }
  function byId(S, id) {
    var all = list(S);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  /** منشأة البراند: ما سُجّل له، وإلا الأولى (البيانات القديمة كلها تتبع المنشأة الافتراضية). */
  function estOfBrand(S, brandKey) {
    var brands = (S && Array.isArray(S.brands)) ? S.brands : [];
    for (var i = 0; i < brands.length; i++) {
      var b = brands[i];
      if (b && b.key === brandKey && b.est && byId(S, b.est)) return b.est;
    }
    return list(S)[0].id;
  }
  function brandOfBranch(S, branch) {
    return (S && S.branchBrands && S.branchBrands[branch]) || "";
  }
  function estOfBranch(S, branch) {
    return estOfBrand(S, brandOfBranch(S, branch));
  }
  function isArchived(S, estId) {
    var e = byId(S, estId);
    return !!(e && e.archived);
  }
  /** الفروع التابعة لمنشأة (عبر براندها). */
  function branchesOfEst(S, estId) {
    return ((S && S.branches) || []).filter(function (b) { return estOfBranch(S, b) === estId; });
  }
  /** مفاتيح البراندات التابعة لمنشأة. */
  function brandKeysOfEst(S, estId, brandKeys) {
    return (brandKeys || []).filter(function (k) { return estOfBrand(S, k) === estId; });
  }

  /** يكتب S.establishments أول مرة (من شاشة المنشآت فقط) ويربط كل براند بمنشأته الحالية. */
  function ensure(S, stamp, brandKeys) {
    if (!Array.isArray(S.establishments) || !S.establishments.length) {
      S.establishments = [stamp({ id: DEFAULT_EST, name: S.company || "Cake Village", tz: DEFAULT_TZ, archived: false })];
    }
    var first = list(S)[0].id;
    (S.brands || []).forEach(function (b) {
      if (b && (!b.est || !byId(S, b.est))) { b.est = first; stamp(b); }
    });
    return S.establishments;
  }

  /** تحقق قبل ربط براند بمنشأة: يجب أن تكون موجودة وغير مؤرشفة. */
  function validateBrandEst(S, estId) {
    var e = byId(S, estId);
    if (!e) return "منشأة غير موجودة";
    if (e.archived) return "المنشأة مؤرشفة";
    return "";
  }

  /** تحقق اسم منشأة جديدة/معدّلة: غير فارغ وغير مكرر. */
  function validateName(S, name, exceptId) {
    var n = String(name || "").trim();
    if (!n) return "اكتب اسم المنشأة";
    var dup = list(S).some(function (e) { return e.id !== exceptId && String(e.name).trim().toLowerCase() === n.toLowerCase(); });
    return dup ? "توجد منشأة بنفس الاسم" : "";
  }

  /** المناطق الزمنية المقترحة (أي اسم IANA صالح مقبول). */
  var TIMEZONES = ["Asia/Riyadh", "Asia/Dubai", "Asia/Kuwait", "Asia/Qatar", "Asia/Bahrain", "Asia/Muscat", "Africa/Cairo", "Asia/Amman", "Europe/Istanbul", "UTC"];
  function validTz(tz) {
    try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch (e) { return false; }
  }

  /** «اليوم» التقويمي في منطقة المنشأة (YYYY-MM-DD) — لا يغيّر اليوم بسبب فرق التوقيت. */
  function todayIn(tz, now) {
    var d = now || new Date();
    try {
      var parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz || DEFAULT_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
      var o = {};
      parts.forEach(function (p) { o[p.type] = p.value; });
      return o.year + "-" + o.month + "-" + o.day;
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }

  root.ETOrg = {
    DEFAULT_EST: DEFAULT_EST, DEFAULT_TZ: DEFAULT_TZ, TIMEZONES: TIMEZONES,
    list: list, byId: byId, estOfBrand: estOfBrand, estOfBranch: estOfBranch, isArchived: isArchived,
    branchesOfEst: branchesOfEst, brandKeysOfEst: brandKeysOfEst, ensure: ensure,
    validateBrandEst: validateBrandEst, validateName: validateName, validTz: validTz, todayIn: todayIn
  };
})(typeof window !== "undefined" ? window : globalThis);
