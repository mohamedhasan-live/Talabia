/* ExpiryTrack 4.0 — شاشات المنصة: مركز الالتزامات، الموظفون، مستندات المنشآت (+ الإشعارات)
   ─────────────────────────────────────────────────────────────────────────
   الواجهة فقط: كل البيانات من دوال الخادم platform_* (ctx.rpc) التي تفرض الصلاحية والنطاق،
   فإخفاء زر هنا للراحة لا للأمان. صلاحية المنتجات لا تُنسخ: تُقرأ من حالة التطبيق (ctx.compute)
   وتُدمج في عرض الالتزامات فقط. index.html يستدعي ETPlatform.init(ctx) ثم ETPlatform.show(view). */
(function (root) {
  "use strict";
  var C = null;                       // سياق index.html
  var cache = { types: null };
  var ui = { hrEst: "", hrSel: null, hrEdit: null, docEst: "", docEdit: null, oblEst: "", oblSrc: "", oblSt: "", anEst: "", anBrand: "", anBranch: "" };

  var ST = {
    active: ["ساري", "--s-ok"], due_soon: ["قارب على الانتهاء", "--s-soon"], expired: ["منتهي", "--s-expired"],
    overdue: ["متأخر", "--s-expired"], renewing: ["قيد التجديد", "--gold"], completed: ["مكتمل", "--ink-3"],
    needs_review: ["يحتاج مراجعة", "--s-critical"], archived: ["مؤرشف", "--ink-3"]
  };
  var EMP_ST = { active: "على رأس العمل", on_leave: "إجازة", suspended: "موقوف", resigned: "مستقيل", terminated: "منتهي الخدمة", archived: "مؤرشف" };
  var SRC = { employee_doc: "مستندات الموظفين", contract: "عقود الموظفين", org_doc: "مستندات المنشآت" };
  var LEVEL = { establishment: "المنشأة", brand: "البراند", branch: "الفرع" };

  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function e(v) { return C.esc(v == null ? "" : String(v)); }
  function can(p) { return C.can(p); }
  function pill(st) {
    var s = ST[st] || [st || "—", "--ink-3"];
    return '<span class="pill" style="--c:var(' + s[1] + '); --c-bg:var(--sunken); --c-line:var(--line-strong)"><span class="dot"></span>' + e(s[0]) + "</span>";
  }
  function dmy(iso) { if (!iso) return "—"; var d = C.parseDate(iso); return d ? C.fmt(d) : e(iso); }
  function tzOf(estId) { var x = (C.estList().filter(function (q) { return q.id === estId; })[0]) || {}; return x.tz; }
  /** «اليوم» التقويمي بمنطقة المنشأة — لا يتغيّر اليوم بسبب توقيت الجهاز. */
  function todayFor(estId) { return root.ETOrg ? root.ETOrg.todayIn(tzOf(estId) || root.ETOrg.DEFAULT_TZ) : new Date().toISOString().slice(0, 10); }
  function daysLeft(iso, estId) {
    if (!iso) return null;
    var a = new Date(iso + "T00:00:00Z"), b = new Date(todayFor(estId) + "T00:00:00Z");
    return Math.round((a - b) / 86400000);
  }
  function daysTxt(n) { return n == null ? "—" : n < 0 ? "منذ " + (-n) + " يوم" : n === 0 ? "اليوم" : "بعد " + n + " يوم"; }
  function estOpts(cur, withAll) {
    var l = C.estList();
    return (withAll ? '<option value="">كل المنشآت</option>' : "") +
      l.map(function (x) { return '<option value="' + e(x.id) + '"' + (x.id === cur ? " selected" : "") + ">" + e(x.name) + "</option>"; }).join("");
  }
  function brandOpts(estId, cur, allowEmpty) {
    var l = C.brandsList().filter(function (b) { return root.ETOrg.estOfBrand(C.state(), b.key) === estId; });
    return (allowEmpty ? '<option value="">—</option>' : "") +
      l.map(function (b) { return '<option value="' + e(b.key) + '"' + (b.key === cur ? " selected" : "") + ">" + e(b.wordmark) + "</option>"; }).join("");
  }
  function branchOpts(brandKey, cur, allowEmpty) {
    var l = brandKey ? C.branchesOfBrand(brandKey) : [];
    return (allowEmpty ? '<option value="">—</option>' : "") +
      l.map(function (b) { return '<option value="' + e(b) + '"' + (b === cur ? " selected" : "") + ">" + e(b) + "</option>"; }).join("");
  }
  function field(label, html) { return '<label class="field"><span>' + e(label) + "</span>" + html + "</label>"; }
  function inp(name, val, attrs) { return '<input name="' + name + '" value="' + e(val) + '"' + (attrs || "") + ">"; }
  function dateInp(name, val) { return '<input name="' + name + '" type="date" value="' + e(val || "") + '">'; }
  function formData(form) {
    var o = {};
    $$("[name]", form).forEach(function (el) { o[el.name] = el.type === "checkbox" ? el.checked : el.value; });
    return o;
  }
  function loading(host) { host.innerHTML = '<div class="card br-card"><p class="muted">جارٍ التحميل…</p></div>'; }
  function failed(host, err) {
    host.innerHTML = '<div class="card br-card"><div class="lbl">تعذّر التحميل</div><p class="muted">' + e(err && err.message || err) +
      '</p><button class="btn pfRetry" type="button">أعد المحاولة</button></div>';
    var b = $(".pfRetry", host); if (b) b.onclick = function () { show(currentView); };
  }
  async function types() {
    if (!cache.types) cache.types = (await C.rpc("platform_doc_types", {})).data || [];
    return cache.types;
  }
  function typeOpts(scope, cur) {
    return (cache.types || []).filter(function (t) { return t.scope === scope; })
      .map(function (t) { return '<option value="' + e(t.id) + '"' + (t.id === cur ? " selected" : "") + ">" + e(t.name) + "</option>"; }).join("");
  }
  function act(fn) {   // يلفّ الإجراءات: رسالة الخطأ من الخادم كما هي
    return async function () {
      try { await fn.apply(this, arguments); } catch (err) { C.toast(err && err.message || "حدث خطأ"); }
    };
  }

  /* ── البيانات المشتركة للوحة والتنبيهات (طلب واحد لكل مصدر) ───────── */
  async function loadAll(estId) {
    var tday = todayFor(estId || C.activeEst());
    var res = { emps: [], docs: [], obl: [], notes: [], errs: [] };
    var tasks = [];
    if (can("hr.view")) tasks.push(C.rpc("platform_hr_list", { p_est: estId || null, p_include_archived: true }).then(function (r) { res.emps = r.data || []; }, function (x) { res.errs.push(x.message); }));
    tasks.push(C.rpc("platform_doc_list", { p_est: estId || null, p_include_archived: false }).then(function (r) { res.docs = r.data || []; }, function (x) { res.errs.push(x.message); }));
    tasks.push(C.rpc("platform_obligations", { p_est: estId || null, p_today: tday }).then(function (r) { res.obl = r.data || []; }, function (x) { res.errs.push(x.message); }));
    tasks.push(C.rpc("platform_notifications", { p_today: tday }).then(function (r) { res.notes = r.data || []; }, function () {}));
    await Promise.all(tasks);
    return res;
  }
  function estFilterBar(id, cur) {
    return '<div class="hx-filter">' + field("المنشأة", '<select id="' + id + '">' + estOpts(cur, true) + "</select>") + "</div>";
  }

  function anHierarchyBar(estId, brandKey, branchName) {
    var ests = (C.estList && C.estList()) || [];
    var estOptions = ests.map(function (x) {
      return '<option value="' + e(x.id) + '"' + (x.id === estId ? " selected" : "") + ">" + e(x.name) + "</option>";
    }).join("");

    var brands = (C.brandsList && C.brandsList()) || [];
    if (estId) brands = brands.filter(function (b) { return root.ETOrg ? root.ETOrg.estOfBrand(C.state(), b.key) === estId : true; });
    var brandOptions = '<option value="">كل العلامات التجارية</option>' + brands.map(function (b) {
      return '<option value="' + e(b.key) + '"' + (b.key === brandKey ? " selected" : "") + ">" + e(b.wordmark || b.key) + "</option>";
    }).join("");

    var branches = [];
    if (brandKey) {
      branches = (C.branchesOfBrand && C.branchesOfBrand(brandKey)) || [];
    } else if (estId) {
      brands.forEach(function (b) {
        ((C.branchesOfBrand && C.branchesOfBrand(b.key)) || []).forEach(function (br) {
          if (branches.indexOf(br) === -1) branches.push(br);
        });
      });
    }
    var branchOptions = '<option value="">كل الفروع</option>' + branches.map(function (br) {
      return '<option value="' + e(br) + '"' + (br === branchName ? " selected" : "") + ">" + e(br) + "</option>";
    }).join("");

    return '<div class="hx-filter">' +
      field("المنشأة", '<select id="anEst">' + estOptions + '</select>') +
      field("العلامة التجارية", '<select id="anBrand"' + (brands.length ? "" : " disabled") + '>' + brandOptions + '</select>') +
      field("الفرع", '<select id="anBranch"' + (branches.length ? "" : " disabled") + '>' + branchOptions + '</select>') +
      '</div>';
  }

  /* ── لوحة الموظفين (تحليل) ─────────────────────────────────────────── */
  function countBy(list, fn) {
    var m = {};
    list.forEach(function (x) { var k = fn(x) || "غير محدد"; m[k] = (m[k] || 0) + 1; });
    return Object.keys(m).map(function (k) { return [k, m[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
  }
  function barList(title, rows, color, max) {
    var top = rows.slice(0, max || 8), mx = Math.max.apply(null, top.map(function (r) { return r[1]; }).concat([1]));
    return '<div class="hx-card"><div class="hx-title">' + e(title) + "</div>" + (top.length ? top.map(function (r) {
      return '<div class="hx-bar"><span class="hx-bl">' + e(r[0]) + '</span><span class="hx-track"><span class="hx-fill" style="width:' + Math.max(4, Math.round(r[1] / mx * 100)) + "%;background:var(" + color + ')"></span></span><b class="num">' + r[1] + "</b></div>";
    }).join("") : '<p class="muted">لا بيانات بعد.</p>') + "</div>";
  }
  function donut(title, parts) {   // parts: [label, value, cssVar]
    var total = parts.reduce(function (s, p) { return s + p[1]; }, 0), acc = 0;
    var stops = total ? parts.filter(function (p) { return p[1]; }).map(function (p) {
      var a = acc / total * 360; acc += p[1]; var b = acc / total * 360;
      return "var(" + p[2] + ") " + a.toFixed(1) + "deg " + b.toFixed(1) + "deg";
    }).join(",") : "var(--sunken) 0deg 360deg";
    return '<div class="hx-card"><div class="hx-title">' + e(title) + '</div><div class="hx-donut-wrap"><div class="hx-donut" style="background:conic-gradient(' + stops + ')"><span class="num">' + total + "</span></div>" +
      '<div class="hx-legend">' + parts.map(function (p) { return '<div><span class="dot" style="background:var(' + p[2] + ')"></span>' + e(p[0]) + ' <b class="num">' + p[1] + "</b></div>"; }).join("") + "</div></div></div>";
  }
  function months12(list) {   // تعيينات آخر 12 شهرًا
    var now = new Date(), out = [];
    for (var i = 11; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1), key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      out.push([key, list.filter(function (x) { return String(x.hire_date || "").slice(0, 7) === key; }).length]);
    }
    return out;
  }
  async function renderAnalytics(host) {
    loading(host);
    var ests = (C.estList && C.estList()) || [];
    if (!ui.anEst || !ests.some(function (x) { return x.id === ui.anEst; })) {
      ui.anEst = (C.activeEst && C.activeEst()) || (ests[0] && ests[0].id) || "";
    }
    var estId = ui.anEst;

    // تصفية البراند والفرع وضمان توافقهما مع المنشأة
    var brands = (C.brandsList && C.brandsList()) || [];
    if (estId) brands = brands.filter(function (b) { return root.ETOrg ? root.ETOrg.estOfBrand(C.state(), b.key) === estId : true; });
    if (ui.anBrand && !brands.some(function (b) { return b.key === ui.anBrand; })) {
      ui.anBrand = "";
    }

    var branches = [];
    if (ui.anBrand) {
      branches = (C.branchesOfBrand && C.branchesOfBrand(ui.anBrand)) || [];
    } else if (estId) {
      brands.forEach(function (b) {
        ((C.branchesOfBrand && C.branchesOfBrand(b.key)) || []).forEach(function (br) {
          if (branches.indexOf(br) === -1) branches.push(br);
        });
      });
    }
    if (ui.anBranch && branches.indexOf(ui.anBranch) === -1) {
      ui.anBranch = "";
    }

    var D = await loadAll(estId);
    var emps = D.emps || [];
    var docs = D.docs || [];
    var obl = D.obl || [];

    // التصفية بالتسلسل الهرمي: البراند أولاً ثم الفرع
    if (ui.anBrand) {
      emps = emps.filter(function (x) {
        return (x.brand_key || (C.brandForBranch && C.brandForBranch(x.branch))) === ui.anBrand;
      });
      docs = docs.filter(function (d) {
        return d.brand_key === ui.anBrand || (d.branch && C.brandForBranch && C.brandForBranch(d.branch) === ui.anBrand);
      });
      obl = obl.filter(function (o) {
        return o.brand_key === ui.anBrand || (o.branch && C.brandForBranch && C.brandForBranch(o.branch) === ui.anBrand);
      });
    }

    if (ui.anBranch) {
      emps = emps.filter(function (x) { return x.branch === ui.anBranch; });
      docs = docs.filter(function (d) { return d.branch === ui.anBranch; });
      obl = obl.filter(function (o) { return o.branch === ui.anBranch; });
    }

    var live = emps.filter(function (x) { return x.status !== "archived" && x.status !== "terminated" && x.status !== "resigned"; });
    var thisMonth = new Date().toISOString().slice(0, 7);
    var docSt = { valid: 0, soon: 0, expired: 0, none: 0 };
    var empIds = {};
    emps.forEach(function (x) { empIds[x.id] = 1; });

    // مستندات الموظفين فقط
    docs.filter(function (d) { return d.owner_kind === "employee" && (empIds[d.owner_id] || !d.owner_id); }).forEach(function (d) {
      var n = daysLeft(d.expiry_date, d.est_id);
      if (n == null) docSt.none++; else if (n < 0) docSt.expired++; else if (n <= 30) docSt.soon++; else docSt.valid++;
    });
    var contracts60 = obl.filter(function (o) {
      var n = daysLeft(o.due_date, o.est_id);
      return o.source === "contract" && n != null && n >= 0 && n <= 60;
    }).length;

    // خيارات الإعدادات لإظهار/إخفاء مؤشرات الحالة والرسم البياني (مغلقة افتراضيًا)
    var showStatusKpis = C.viewOpt ? C.viewOpt("showEmpStatusKpis") : false;
    var showStatusChart = C.viewOpt ? C.viewOpt("showEmpStatusChart") : false;

    var kpi = function (label, val, sub, c) { return '<div class="hx-kpi" style="--c:var(' + c + ')"><span>' + e(label) + '</span><b class="num">' + val + "</b><small>" + e(sub || "") + "</small></div>"; };
    var h = '<div class="hx-hero"><div><div class="hx-h1">لوحة الموظفين</div><div class="muted">صورة كاملة عن فريقك ومستنداته — بالتسلسل الهرمي للمنشأة والبراند والفرع</div></div>' +
      anHierarchyBar(ui.anEst, ui.anBrand, ui.anBranch) + "</div>";
    if (D.errs && D.errs.length) h += '<div class="card br-card"><p class="muted">بعض البيانات غير متاحة: ' + e(D.errs[0]) + "</p></div>";

    h += '<div class="hx-kpis">' +
      kpi("إجمالي الموظفين", live.length, emps.length - live.length ? (emps.length - live.length) + " خارج الخدمة/مؤرشف" : "على رأس العمل والإجازات", "--plum") +
      (showStatusKpis ? (
        kpi("على رأس العمل", emps.filter(function (x) { return x.status === "active"; }).length, "", "--s-ok") +
        kpi("إجازة / موقوف", emps.filter(function (x) { return x.status === "on_leave" || x.status === "suspended"; }).length, "", "--gold") +
        kpi("تعيينات هذا الشهر", emps.filter(function (x) { return String(x.hire_date || "").slice(0, 7) === thisMonth; }).length, "", "--s-soon")
      ) : "") +
      kpi("مستندات تنتهي خلال 30 يوم", docSt.soon, "", "--s-critical") +
      kpi("مستندات منتهية", docSt.expired, "", "--s-expired") +
      kpi("عقود تنتهي خلال 60 يوم", contracts60, "", "--s-soon") + "</div>";

    var est = function (x) { return C.estName(x.est_id); };
    h += '<div class="hx-grid">' +
      (showStatusChart ? donut("الحالة الوظيفية", [
        ["على رأس العمل", emps.filter(function (x) { return x.status === "active"; }).length, "--s-ok"],
        ["إجازة", emps.filter(function (x) { return x.status === "on_leave"; }).length, "--gold"],
        ["موقوف", emps.filter(function (x) { return x.status === "suspended"; }).length, "--s-critical"],
        ["مستقيل / منتهي", emps.filter(function (x) { return x.status === "resigned" || x.status === "terminated"; }).length, "--s-expired"],
        ["مؤرشف", emps.filter(function (x) { return x.status === "archived"; }).length, "--ink-3"]
      ]) : "") +
      donut("صحة مستندات الموظفين", [["سارية", docSt.valid, "--s-ok"], ["تنتهي خلال 30 يوم", docSt.soon, "--s-soon"], ["منتهية", docSt.expired, "--s-expired"], ["بلا تاريخ انتهاء", docSt.none, "--ink-3"]]) +
      (!ui.anBranch ? barList("الموظفون حسب الفرع", countBy(live, function (x) { return x.branch || (est(x) + " (بلا فرع)"); }), "--plum") : "") +
      barList("حسب القسم", countBy(live, function (x) { return x.department; }), "--s-soon") +
      barList("حسب المسمى الوظيفي", countBy(live, function (x) { return x.job_title; }), "--gold") +
      barList("حسب الجنسية", countBy(live, function (x) { return x.nationality; }), "--s-ok") + "</div>";

    var m = months12(emps), mx = Math.max.apply(null, m.map(function (x) { return x[1]; }).concat([1]));
    h += '<div class="hx-card hx-wide"><div class="hx-title">التعيينات خلال آخر 12 شهرًا</div><div class="hx-cols">' + m.map(function (x) {
      return '<div class="hx-col"><b class="num">' + (x[1] || "") + '</b><span style="height:' + Math.round(x[1] / mx * 100) + '%"></span><small class="num">' + x[0].slice(5) + "/" + x[0].slice(2, 4) + "</small></div>";
    }).join("") + "</div></div>";

    if (!emps.length) h += '<div class="card br-card"><p class="muted">لا موظفين في هذا النطاق بعد — أضفهم من «الموظفون» لتمتلئ اللوحة.</p></div>';
    host.innerHTML = h;

    var estSel = $("#anEst", host);
    if (estSel) estSel.onchange = function () {
      ui.anEst = this.value;
      ui.anBrand = "";
      ui.anBranch = "";
      renderAnalytics(host);
    };
    var brandSel = $("#anBrand", host);
    if (brandSel) brandSel.onchange = function () {
      ui.anBrand = this.value;
      ui.anBranch = "";
      renderAnalytics(host);
    };
    var branchSel = $("#anBranch", host);
    if (branchSel) branchSel.onchange = function () {
      ui.anBranch = this.value;
      renderAnalytics(host);
    };
  }

  /* ── التنبيهات (موظفون ومستندات فقط — لا منتجات) ─────────────────── */
  async function renderAlerts(host, scope) {
    loading(host);
    var D = await loadAll(ui.hrEst);
    // قسم الموظفين: مستنداتهم وعقودهم فقط — قسم الفروع: مستندات الفرع/المنشأة فقط
    var SCOPE = scope === "org" ? ["org_doc"] : ["employee_doc", "contract"];
    var orgIds = {}; D.docs.forEach(function (d) { if (d.owner_kind !== "employee") orgIds[d.id] = 1; });
    var notes = D.notes.filter(function (x) { var org = x.ref_kind === "document" && orgIds[x.ref_id]; return scope === "org" ? org : !org; });
    var items = D.obl.filter(function (o) { return SCOPE.indexOf(o.source) >= 0 && (!ui.alSrc || o.source === ui.alSrc); }).map(function (o) { o._n = daysLeft(o.due_date, o.est_id); return o; });
    var groups = [
      ["متأخر ومنتهي — يحتاج إجراء فوري", "--s-expired", items.filter(function (o) { return o._n != null && o._n < 0; })],
      ["خلال 7 أيام", "--s-critical", items.filter(function (o) { return o._n != null && o._n >= 0 && o._n <= 7; })],
      ["خلال 30 يومًا", "--s-soon", items.filter(function (o) { return o._n != null && o._n > 7 && o._n <= 30; })],
      ["خلال 90 يومًا", "--gold", items.filter(function (o) { return o._n != null && o._n > 30 && o._n <= 90; })],
      ["قيد التجديد", "--gold", items.filter(function (o) { return o.status === "renewing"; })]
    ];
    var unread = notes.filter(function (x) { return !x.read; });
    var h = '<div class="hx-hero"><div><div class="hx-h1">' + (scope === "org" ? "تنبيهات الفروع" : "تنبيهات الموظفين") + '</div><div class="muted">' + (scope === "org" ? "مستندات الفروع والمنشآت التي انتهت أو تقترب" : "مستندات الموظفين وعقودهم التي انتهت أو تقترب") + ' — مرتبة حسب الأولوية</div></div>' +
      '<div class="hx-filter">' + field("المنشأة", '<select id="alEst">' + estOpts(ui.hrEst, true) + "</select>") +
      field("النوع", '<select id="alSrc"><option value="">الكل</option>' + SCOPE.map(function (k) { return '<option value="' + k + '"' + (ui.alSrc === k ? " selected" : "") + ">" + SRC[k] + "</option>"; }).join("") + "</select>") + "</div></div>";
    h += '<div class="hx-kpis">' + groups.slice(0, 4).map(function (g) { return '<div class="hx-kpi" style="--c:var(' + g[1] + ')"><span>' + e(g[0].split(" — ")[0]) + '</span><b class="num">' + g[2].length + "</b></div>"; }).join("") +
      '<div class="hx-kpi" style="--c:var(--plum)"><span>إشعارات غير مقروءة</span><b class="num">' + unread.length + "</b></div></div>";
    var any = false;
    groups.forEach(function (g) {
      if (!g[2].length) return; any = true;
      h += '<div class="hx-group" style="--c:var(' + g[1] + ')"><div class="hx-gh"><span class="dot"></span>' + e(g[0]) + ' <span class="bchip">' + g[2].length + "</span></div>" +
        g[2].sort(function (a, b) { return a._n - b._n; }).map(function (o) {
          return '<div class="hx-alert"><div><b>' + e(o.title) + '</b><div class="muted">' + e(SRC[o.source] || "") + " · " + e(o.type || "") + " · " + e(C.estName(o.est_id)) + (o.branch ? " / " + e(o.branch) : "") + "</div></div>" +
            '<div class="hx-when"><b class="num">' + daysTxt(o._n) + '</b><small class="num">' + dmy(o.due_date) + "</small></div>" +
            '<button class="btn btn-sm pfGo" type="button" data-src="' + e(o.source) + '" data-id="' + e(o.ref_id) + '" data-emp="' + e(o.employee_id || "") + '">افتح</button></div>';
        }).join("") + "</div>";
    });
    if (!any) h += '<div class="hx-empty"><div class="hx-ok">✓</div><b>لا تنبيهات الآن</b><div class="muted">' + (scope === "org" ? "كل مستندات الفروع سارية." : "كل مستندات الموظفين وعقودهم سارية.") + '</div></div>';
    if (notes.length) h += '<div class="hx-card hx-wide"><div class="hx-title">سجل الإشعارات' + (unread.length ? " (" + unread.length + " جديد)" : "") + '</div><div class="pf-notes">' +
      notes.slice(0, 50).map(function (x) {
        return '<div class="pf-note' + (x.read ? "" : " unread") + '"><span>' + e(x.title) + '</span><span class="muted num">' + dmy(x.due_date) + "</span>" +
          (x.read ? "" : '<button class="btn btn-sm btn-ghost pfRead" type="button" data-id="' + e(x.id) + '">تمت القراءة</button>') + "</div>";
      }).join("") + "</div></div>";
    host.innerHTML = h;
    var badge = document.getElementById(scope === "org" ? "cntDocs" : "cntHr");
    if (badge) { var n = groups[0][2].length + groups[1][2].length; badge.textContent = n; badge.hidden = !n; }
    $("#alEst", host).onchange = function () { ui.hrEst = this.value; renderAlerts(host, scope); };
    $("#alSrc", host).onchange = function () { ui.alSrc = this.value; renderAlerts(host, scope); };
    $$(".pfRead", host).forEach(function (b) { b.onclick = act(async function () { await C.rpc("platform_notification_read", { p_id: b.dataset.id }); renderAlerts(host, scope); }); });
    $$(".pfGo", host).forEach(function (b) {
      b.onclick = function () {
        if (b.dataset.src === "org_doc") { ui.docFocus = b.dataset.id; return go("docs", "docs"); }
        ui.hrSel = b.dataset.emp || null; go("hr", "list");
      };
    });
  }



  /* ── الموظفون ───────────────────────────────────────────────────── */
  /* نافذة الموظف (إضافة/تعديل): أقسام واضحة، صورة رمزية بالحرف الأول، أزرار ثابتة */
  var IC = {
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
    id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M14 10h4M14 14h4"/>',
    job: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M3 13h18"/>',
    place: '<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    note: '<path d="M4 4h16v12H8l-4 4z"/>'
  };
  function ic(p) { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + p + "</svg>"; }
  function sec(icon, title, sub, body) {
    return '<section class="ef-sec"><div class="ef-sh"><span class="ef-si">' + ic(icon) + '</span><div><b>' + e(title) + "</b>" + (sub ? "<small>" + e(sub) + "</small>" : "") + '</div></div><div class="ef-grid">' + body + "</div></section>";
  }
  function empForm(emp) {
    var est = emp.est_id || ui.hrEst || C.activeEst();
    var canSens = can("hr.sensitive");
    var initial = (String(emp.full_name || "").trim()[0] || "+");
    return '<form class="ef" id="empForm" autocomplete="off">' +
      '<header class="ef-head"><div class="ef-av" id="efAv">' + e(initial) + '</div><div class="ef-ht"><b>' + (emp.id ? "تعديل بيانات الموظف" : "موظف جديد") + "</b><small>" +
      (emp.id ? "أي تغيير في الفرع أو المسمى يُسجَّل في سجل التنقلات تلقائيًا" : "الحقول المعلَّمة بـ * مطلوبة — والباقي تقدر تكمّله بعدين") + '</small></div>' +
      '<button type="button" class="ef-x pfCancel" aria-label="إغلاق">✕</button></header>' +
      '<input type="hidden" name="id" value="' + e(emp.id || "") + '">' +
      '<div class="ef-body">' +
      sec(IC.user, "البيانات الشخصية", "", field("الاسم الكامل *", inp("full_name", emp.full_name, ' required maxlength="120" placeholder="مثل: أحمد محمد علي" id="efName"')) +
        field("الجوال", inp("phone", emp.phone, ' inputmode="tel" maxlength="30" placeholder="05xxxxxxxx"')) +
        field("البريد الإلكتروني", inp("email", emp.email, ' type="email" maxlength="120" placeholder="name@example.com"')) +
        field("الجنسية", inp("nationality", emp.nationality, ' maxlength="40" placeholder="مثل: سعودي"'))) +
      sec(IC.id, "الهوية", canSens ? "" : "رقم الهوية يحتاج صلاحية «بيانات حساسة»",
        field("نوع الهوية", '<select name="id_type">' + ["", "هوية وطنية", "إقامة", "جواز سفر"].map(function (x) { return '<option value="' + x + '"' + (x === (emp.id_type || "") ? " selected" : "") + ">" + (x || "— اختر —") + "</option>"; }).join("") + "</select>") +
        field("رقم الهوية", inp("id_number", emp.id_number, canSens ? ' maxlength="30" inputmode="numeric"' : " readonly"))) +
      sec(IC.job, "الوظيفة", "",
        field("الرقم الوظيفي", inp("employee_no", emp.employee_no, ' maxlength="40" placeholder="مثل: E-1024"')) +
        field("المسمى الوظيفي", inp("job_title", emp.job_title, ' maxlength="60" placeholder="مثل: باريستا"')) +
        field("القسم", inp("department", emp.department, ' maxlength="60" placeholder="مثل: التشغيل"')) +
        field("تاريخ التعيين", dateInp("hire_date", emp.hire_date)) +
        field("الحالة الوظيفية", '<select name="status">' + Object.keys(EMP_ST).map(function (k) { return '<option value="' + k + '"' + (k === (emp.status || "active") ? " selected" : "") + ">" + EMP_ST[k] + "</option>"; }).join("") + "</select>")) +
      sec(IC.place, "مكان العمل", "المنشأة ← البراند ← الفرع",
        field("المنشأة *", '<select name="est_id" class="pfEst">' + estOpts(est) + "</select>") +
        field("البراند", '<select name="brand_key" class="pfBrand">' + brandOpts(est, emp.brand_key, true) + "</select>") +
        field("الفرع", '<select name="branch" class="pfBranch">' + branchOpts(emp.brand_key, emp.branch, true) + "</select>") +
        (emp.id ? field("سبب النقل أو التغيير", inp("move_reason", "", ' maxlength="120" placeholder="اختياري"')) : "")) +
      sec(IC.note, "ملاحظات", "", '<label class="field ef-full"><textarea name="notes" rows="3" maxlength="500" placeholder="أي معلومة إضافية عن الموظف">' + e(emp.notes) + "</textarea></label>") +
      "</div>" +
      '<footer class="ef-foot"><button class="btn btn-primary ef-save" type="submit">' + (emp.id ? "حفظ التعديلات" : "إضافة الموظف") + '</button><button class="btn pfCancel" type="button">إلغاء</button></footer></form>';
  }

  function wireOrgSelects(form) {
    var est = $(".pfEst", form), br = $(".pfBrand", form), bh = $(".pfBranch", form);
    if (est && br) est.onchange = function () { br.innerHTML = brandOpts(est.value, "", true); if (bh) bh.innerHTML = branchOpts("", "", true); };
    if (br && bh) br.onchange = function () { bh.innerHTML = branchOpts(br.value, "", true); };
  }
  function docRow(d, opts) {
    var n = daysLeft(d.expiry_date, d.est_id);
    var st = d.status !== "active" ? d.status : (n == null ? "active" : n < 0 ? "expired" : n <= ((d.alert_days && d.alert_days[0]) || 30) ? "due_soon" : "active");
    return '<tr data-doc="' + e(d.id) + '"><td><b>' + e(d.type_name) + "</b>" + (d.title ? '<div class="muted">' + e(d.title) + "</div>" : "") + "</td>" +
      (opts && opts.level ? "<td>" + e(LEVEL[d.owner_kind] || "") + '<div class="muted">' + e(C.estName(d.est_id)) + (d.brand_key ? " / " + e(d.brand_key) : "") + (d.branch ? " / " + e(d.branch) : "") + "</div></td>" : "") +
      '<td class="num">' + e(d.ref_no || "—") + '</td><td class="num">' + dmy(d.issue_date) + '</td><td class="num">' + dmy(d.expiry_date) + '</td><td class="num">' + daysTxt(n) + "</td>" +
      "<td>" + pill(st) + '</td><td class="num">v' + e(d.version) + "</td>" + filesCell(d, opts && opts.canEdit) + "<td>" +
      ((opts && opts.canEdit) ? '<button class="btn btn-sm pfDocEdit" type="button" data-id="' + e(d.id) + '">تعديل</button> <button class="btn btn-sm pfDocRenew" type="button" data-id="' + e(d.id) + '">تجديد</button> ' : "") +
      '<button class="btn btn-sm btn-ghost pfDocVer" type="button" data-id="' + e(d.id) + '">الإصدارات</button></td></tr>';
  }
  /* المرفقات: ملفات الخادم (d.files) + ما ينتظر الرفع على هذا الجهاز (تُضاف بعد الرسم) */
  var FST = { synced: "مرفوع", upload_pending: "بانتظار الرفع", failed: "فشل الرفع", local_only: "على الجهاز فقط" };
  function filesCell(d, canEdit) {
    var fs = (d.files || []).filter(function (f) { return f.status === "synced"; });
    return '<td class="pfFiles" data-doc="' + e(d.id) + '">' + fs.map(function (f) {
        return '<button class="btn btn-sm btn-ghost pfFileOpen" type="button" data-file="' + e(f.id) + '" data-doc="' + e(d.id) + '" data-sha="' + e(f.sha256) + '" title="' + e(f.file_name) + '">📎 ' + e(String(f.file_name).slice(0, 18)) + "</button>";
      }).join("") + '<span class="pfPending"></span>' +
      (canEdit && root.ETDocStore ? '<label class="btn btn-sm pfAttach">إرفاق<input type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" data-doc="' + e(d.id) + '"></label>' : "") + "</td>";
  }
  function wireFiles(host) {
    if (!root.ETDocStore) return;
    $$(".pfFileOpen", host).forEach(function (b) { b.onclick = act(async function () {
      b.disabled = true; try { await root.ETDocStore.open({ id: b.dataset.file, document_id: b.dataset.doc, sha256: b.dataset.sha }); } finally { b.disabled = false; }
    }); });
    $$(".pfAttach input", host).forEach(function (inpEl) { inpEl.onchange = act(async function () {
      var f = inpEl.files && inpEl.files[0]; if (!f) return;
      await root.ETDocStore.attach(inpEl.dataset.doc, f);
      C.toast("حُفظ الملف على الجهاز (مشفّرًا) ويُرفع الآن في الخلفية");
      decorate(host);
    }); });
    decorate(host);
  }
  async function decorate(host) {
    var cells = $$(".pfFiles", host);
    for (var i = 0; i < cells.length; i++) {
      var s = await root.ETDocStore.localStatus(cells[i].dataset.doc);
      var box = $(".pfPending", cells[i]); if (!box) continue;
      box.innerHTML = s.pending.map(function (p) {
        return '<span class="bchip ' + (p.status === "failed" ? "c" : "") + '" title="' + e(p.error || "") + '">' + e(String(p.name).slice(0, 14)) + " · " + e(FST[p.status] || p.status) + "</span>" +
          (p.status === "failed" ? ' <button class="btn btn-sm pfRetryUp" type="button" data-q="' + e(p.qid) + '">أعد المحاولة</button>' : "");
      }).join(" ");
      $$(".pfRetryUp", box).forEach(function (b) { b.onclick = act(function () { return root.ETDocStore.retry(b.dataset.q); }); });
    }
  }

  function docForm(d, scope, extra) {
    return '<form class="card br-card pf-form" id="docForm"><div class="lbl">' + (d.id ? "تعديل مستند" : "مستند جديد") + "</div>" +
      '<input type="hidden" name="id" value="' + e(d.id || "") + '">' + (extra || "") +
      '<div class="br-fields pf-grid">' +
      field("نوع المستند *", '<select name="type_id" required>' + typeOpts(scope, d.type_id) + "</select>") +
      field("الاسم/الوصف", inp("title", d.title, ' maxlength="120"')) +
      field("الرقم المرجعي", inp("ref_no", d.ref_no, ' maxlength="60"')) +
      field("جهة الإصدار", inp("issuer", d.issuer, ' maxlength="80"')) +
      field("تاريخ الإصدار", dateInp("issue_date", d.issue_date)) +
      field("تاريخ الانتهاء", dateInp("expiry_date", d.expiry_date)) +
      field("المسؤول", inp("responsible", d.responsible, ' maxlength="80"')) +
      field("التنبيه قبل (أيام، مفصولة بفواصل)", inp("alert_days", (d.alert_days || []).join(","), ' placeholder="60,30,7"')) +
      field("الحالة", '<select name="status">' + ["active", "renewing", "needs_review", "completed", "archived"].map(function (k) {
        return '<option value="' + k + '"' + (k === (d.status || "active") ? " selected" : "") + ">" + (k === "archived" ? "مؤرشف" : ST[k][0]) + "</option>"; }).join("") + "</select>") +
      "</div>" + field("ملاحظات", '<textarea name="notes" rows="2" maxlength="500">' + e(d.notes) + "</textarea>") +
      '<div class="br-inline" style="margin-top:10px"><button class="btn btn-primary" type="submit">احفظ</button><button class="btn pfCancel" type="button">إلغاء</button></div></form>';
  }
  function docPayload(o) {
    o.alert_days = String(o.alert_days || "").split(/[,،\s]+/).map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x > 0 && x < 1000; });
    return o;
  }
  /** نموذج صغير داخل الصفحة (prompt غير مدعوم في تطبيق سطح المكتب). يعيد القيم أو null عند الإلغاء. */
  function inlineAsk(box, title, fields) {
    return new Promise(function (resolve) {
      box.innerHTML = '<form class="card br-card pf-form"><div class="lbl">' + e(title) + '</div><div class="br-fields pf-grid">' +
        fields.map(function (f) { return field(f.label, f.type === "date" ? dateInp(f.name, f.value) : inp(f.name, f.value || "", ' maxlength="60"')); }).join("") +
        '</div><div class="br-inline" style="margin-top:10px"><button class="btn btn-primary" type="submit">تأكيد</button><button class="btn pfCancel" type="button">إلغاء</button></div></form>';
      var f = $("form", box);
      $(".pfCancel", f).onclick = function () { box.innerHTML = ""; resolve(null); };
      f.onsubmit = function (ev) { ev.preventDefault(); var o = formData(f); box.innerHTML = ""; resolve(o); };
      box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }
  async function renewFlow(id, after, box) {
    var o = await inlineAsk(box, "تجديد المستند — النسخة الحالية تُحفظ في سجل الإصدارات",
      [{ name: "expiry_date", label: "تاريخ الانتهاء الجديد *", type: "date" }, { name: "ref_no", label: "الرقم المرجعي الجديد (اختياري)" }]);
    if (!o) return;
    if (!o.expiry_date) { C.toast("حدد تاريخ الانتهاء الجديد"); return; }
    await C.rpc("platform_doc_renew", { p_id: id, p_new: { expiry_date: o.expiry_date, ref_no: o.ref_no } });
    C.toast("تم التجديد — النسخة السابقة محفوظة"); after();
  }
  async function versionsFlow(id, host) {
    var v = (await C.rpc("platform_doc_versions", { p_id: id })).data || [];
    var box = $("#pfVers", host); if (!box) return;
    box.innerHTML = '<div class="card br-card"><div class="lbl">سجل الإصدارات</div>' + (v.length ? '<div class="twrap"><table class="br-trash"><thead><tr><th>الإصدار</th><th>الرقم المرجعي</th><th>الإصدار</th><th>الانتهاء</th><th>حُفظ في</th></tr></thead><tbody>' +
      v.map(function (x) { var s = x.snapshot || {}; return '<tr><td class="num">v' + e(x.version) + '</td><td class="num">' + e(s.ref_no || "—") + '</td><td class="num">' + dmy(s.issue_date) + '</td><td class="num">' + dmy(s.expiry_date) + '</td><td class="num">' + e(String(x.created_at || "").slice(0, 10)) + "</td></tr>"; }).join("") +
      "</tbody></table></div>" : '<p class="muted">لا إصدارات سابقة — يُحفظ إصدار عند كل تجديد.</p>') + "</div>";
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function renderHr(host) {
    loading(host);
    var list, err;
    try { await types(); list = (await C.rpc("platform_hr_list", { p_est: ui.hrEst || null, p_include_archived: true })).data || []; }
    catch (x) { err = x; }
    if (err) return failed(host, err);
    var canEd = can("hr.edit");
    var h = '<div class="card br-card"><div class="br-inline pf-filters">' + field("المنشأة", '<select id="hrEst">' + estOpts(ui.hrEst, true) + "</select>") +
      field("بحث", '<input id="hrQ" placeholder="الاسم أو الرقم الوظيفي" value="' + e(ui.hrQ || "") + '">') +
      (canEd ? '<button class="btn btn-primary" id="hrNew" type="button">موظف جديد</button>' : "") + "</div>";
    var q = (ui.hrQ || "").trim().toLowerCase();
    var rows = list.filter(function (x) { return !q || String(x.full_name).toLowerCase().indexOf(q) >= 0 || String(x.employee_no || "").toLowerCase().indexOf(q) >= 0; });
    h += rows.length ? '<div class="twrap"><table class="br-trash pf-table"><thead><tr><th>الموظف</th><th>الرقم</th><th>المسمى</th><th>المنشأة / الفرع</th><th>الحالة</th><th></th></tr></thead><tbody>' +
      rows.map(function (x) {
        return '<tr' + (x.id === ui.hrSel ? ' class="cur"' : "") + "><td><b>" + e(x.full_name) + '</b><div class="muted">' + e(x.phone || "") + "</div></td><td class=\"num\">" + e(x.employee_no || "—") + "</td>" +
          "<td>" + e(x.job_title || "—") + "</td><td>" + e(C.estName(x.est_id)) + (x.branch ? " / " + e(x.branch) : "") + "</td><td>" + e(EMP_ST[x.status] || x.status) + "</td>" +
          '<td><button class="btn btn-sm hrOpen" type="button" data-id="' + e(x.id) + '">الملف</button></td></tr>';
      }).join("") + "</tbody></table></div>" : '<p class="muted">' + (list.length ? "لا نتائج." : "لا موظفين بعد" + (canEd ? " — أضف أولهم." : ".")) + "</p>";
    h += '</div><div id="hrPane"></div><div id="pfVers"></div>';
    host.innerHTML = h;
    $("#hrEst", host).onchange = function () { ui.hrEst = this.value; renderHr(host); };
    $("#hrQ", host).oninput = function () { ui.hrQ = this.value; clearTimeout(ui.hrT); ui.hrT = setTimeout(function () { renderHr(host); }, 350); };
    if ($("#hrNew", host)) $("#hrNew", host).onclick = function () { openEmpForm(host, {}); };
    $$(".hrOpen", host).forEach(function (b) { b.onclick = act(function () { ui.hrSel = b.dataset.id; return openEmp(host, list); }); });
    if (ui.hrSel) { var sel = list.filter(function (x) { return x.id === ui.hrSel; })[0]; if (sel) openEmp(host, list); }
  }
  function openEmpForm(host, emp) {
    var old = document.getElementById("efDlg"); if (old) old.remove();
    var dlg = document.createElement("dialog");
    dlg.id = "efDlg"; dlg.className = "ef-dlg"; dlg.innerHTML = empForm(emp);
    document.body.appendChild(dlg);
    var form = $("#empForm", dlg); wireOrgSelects(form);
    var close = function () { dlg.close(); dlg.remove(); };
    $$(".pfCancel", form).forEach(function (b) { b.onclick = close; });
    dlg.addEventListener("cancel", function (ev) { ev.preventDefault(); close(); });
    $("#efName", form).oninput = function () { $("#efAv", form).textContent = (this.value.trim()[0] || "+"); };
    form.onsubmit = act(async function (ev) {
      ev.preventDefault();
      var o = formData(form);
      if (!o.full_name.trim()) { $("#efName", form).focus(); return C.toast("اكتب اسم الموظف"); }
      var btn = $(".ef-save", form); btn.disabled = true; btn.textContent = "جارٍ الحفظ…";
      try {
        var r = await C.rpc("platform_hr_upsert", { p_emp: o });
        ui.hrSel = r.data.id; close(); C.toast(emp.id ? "تم حفظ التعديلات" : "أُضيف الموظف"); renderHr(host);
      } finally { if (dlg.isConnected) { btn.disabled = false; btn.textContent = emp.id ? "حفظ التعديلات" : "إضافة الموظف"; } }
    });
    dlg.showModal();
    setTimeout(function () { var n = $("#efName", form); if (n) n.focus(); }, 50);
  }

  async function openEmp(host, list) {
    var emp = list.filter(function (x) { return x.id === ui.hrSel; })[0]; if (!emp) return;
    var pane = $("#hrPane", host);
    var hist = await C.rpc("platform_hr_history", { p_employee: emp.id });
    var docs = (await C.rpc("platform_doc_list", { p_employee: emp.id, p_include_archived: true })).data || [];
    var canEd = can("hr.edit");
    var h = '<div class="card br-card"><div class="bhd"><span class="bmark">' + e(emp.full_name) + '</span><span class="grow"></span>' +
      '<span class="bchip">' + e(EMP_ST[emp.status] || emp.status) + "</span>" + (canEd ? '<button class="btn btn-sm" id="empEdit" type="button">تعديل / نقل</button>' : "") + "</div>" +
      '<div class="pf-kv"><span>الرقم الوظيفي</span><b>' + e(emp.employee_no || "—") + "</b><span>المسمى</span><b>" + e(emp.job_title || "—") + "</b><span>القسم</span><b>" + e(emp.department || "—") +
      "</b><span>المنشأة / الفرع</span><b>" + e(C.estName(emp.est_id)) + (emp.branch ? " / " + e(emp.branch) : "") + "</b><span>الهوية</span><b>" + e(emp.id_type || "") + " " + e(emp.id_number || "—") +
      "</b><span>تاريخ التعيين</span><b>" + dmy(emp.hire_date) + "</b></div></div>";
    // المستندات
    h += '<div class="card br-card"><div class="lbl">مستندات الموظف</div>' + (docs.length ? '<div class="twrap"><table class="br-trash pf-table"><thead><tr><th>النوع</th><th>الرقم</th><th>الإصدار</th><th>الانتهاء</th><th>المتبقي</th><th>الحالة</th><th>النسخة</th><th>المرفقات</th><th></th></tr></thead><tbody>' +
      docs.map(function (d) { return docRow(d, { canEdit: canEd }); }).join("") + "</tbody></table></div>" : '<p class="muted">لا مستندات بعد.</p>') +
      (canEd ? '<button class="btn" id="empDocNew" type="button">أضف مستندًا</button>' : "") + '<div id="empDocPane"></div></div>';
    // العقود
    var cs = hist.contracts || [];
    h += '<div class="card br-card"><div class="lbl">العقود</div>' + (cs.length ? '<div class="twrap"><table class="br-trash"><thead><tr><th>الرقم</th><th>النوع</th><th>من</th><th>إلى</th><th>الحالة</th><th></th></tr></thead><tbody>' +
      cs.map(function (c) {
        return '<tr><td class="num">' + e(c.contract_no || "—") + "</td><td>" + e(c.contract_type || "—") + '</td><td class="num">' + dmy(c.start_date) + '</td><td class="num">' + dmy(c.end_date) + "</td><td>" +
          e({ draft: "مسودة", active: "ساري", renewing: "قيد التجديد", expired: "منتهي", renewed: "مجدَّد", terminated: "منتهي" }[c.status] || c.status) + "</td><td>" +
          (canEd && (c.status === "active" || c.status === "renewing") ? '<button class="btn btn-sm cRenew" type="button" data-id="' + e(c.id) + '" data-end="' + e(c.end_date || "") + '">تجديد</button>' : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>" : '<p class="muted">لا عقود مسجلة.</p>') +
      (canEd ? '<div class="br-inline pf-filters" style="margin-top:8px"><input id="cNo" placeholder="رقم العقد"><input id="cType" placeholder="نوع العقد"><input id="cStart" type="date" aria-label="بداية العقد"><input id="cEnd" type="date" aria-label="نهاية العقد"><button class="btn" id="cAdd" type="button">أضف عقدًا</button></div>' : "") + "</div>";
    // سجل التعيينات
    var as = hist.assignments || [];
    h += '<div class="card br-card"><div class="lbl">سجل التعيينات والتنقلات</div><div class="twrap"><table class="br-trash"><thead><tr><th>من</th><th>إلى</th><th>المنشأة / الفرع</th><th>المسمى</th><th>السبب</th></tr></thead><tbody>' +
      as.map(function (a) { return '<tr><td class="num">' + dmy(a.start_date) + '</td><td class="num">' + (a.end_date ? dmy(a.end_date) : "حتى الآن") + "</td><td>" + e(C.estName(a.est_id)) + (a.branch ? " / " + e(a.branch) : "") + "</td><td>" + e(a.job_title || "—") + "</td><td>" + e(a.reason || "") + "</td></tr>"; }).join("") +
      "</tbody></table></div></div>";
    pane.innerHTML = h;
    var refresh = function () { renderHr(host); };
    if ($("#empEdit", pane)) $("#empEdit", pane).onclick = function () { openEmpForm(host, emp); };
    if ($("#empDocNew", pane)) $("#empDocNew", pane).onclick = function () {
      var box = $("#empDocPane", pane); box.innerHTML = docForm({}, "employee");
      var f = $("#docForm", box); $(".pfCancel", f).onclick = function () { box.innerHTML = ""; };
      f.onsubmit = act(async function (ev) { ev.preventDefault(); var o = docPayload(formData(f)); o.owner_kind = "employee"; o.employee_id = emp.id;
        await C.rpc("platform_doc_upsert", { p_d: o }); C.toast("أُضيف المستند"); refresh(); });
    };
    $$(".pfDocEdit", pane).forEach(function (b) { b.onclick = function () {
      var d = docs.filter(function (x) { return x.id === b.dataset.id; })[0]; var box = $("#empDocPane", pane); box.innerHTML = docForm(d, "employee");
      var f = $("#docForm", box); $(".pfCancel", f).onclick = function () { box.innerHTML = ""; };
      f.onsubmit = act(async function (ev) { ev.preventDefault(); var o = docPayload(formData(f)); o.owner_kind = "employee"; o.employee_id = emp.id;
        await C.rpc("platform_doc_upsert", { p_d: o }); C.toast("تم الحفظ"); refresh(); });
    }; });
    $$(".pfDocRenew", pane).forEach(function (b) { b.onclick = act(function () { return renewFlow(b.dataset.id, refresh, $("#empDocPane", pane)); }); });
    $$(".pfDocVer", pane).forEach(function (b) { b.onclick = act(function () { return versionsFlow(b.dataset.id, host); }); });
    wireFiles(pane);
    if ($("#cAdd", pane)) $("#cAdd", pane).onclick = act(async function () {
      var s = $("#cStart", pane).value; if (!s) return C.toast("حدد تاريخ بداية العقد");
      await C.rpc("platform_contract_upsert", { p_c: { employee_id: emp.id, contract_no: $("#cNo", pane).value, contract_type: $("#cType", pane).value, start_date: s, end_date: $("#cEnd", pane).value } });
      C.toast("أُضيف العقد"); refresh();
    });
    $$(".cRenew", pane).forEach(function (b) { b.onclick = act(async function () {
      var o = await inlineAsk($("#empDocPane", pane), "تجديد العقد — العقد الحالي يبقى محفوظًا بحالة «مجدَّد»",
        [{ name: "end", label: "نهاية العقد الجديد *", type: "date" }]);
      if (!o) return; var end = o.end; if (!end) return C.toast("حدد نهاية العقد الجديد");
      var start = b.dataset.end ? new Date(new Date(b.dataset.end + "T00:00:00Z").getTime() + 86400000).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
      await C.rpc("platform_contract_upsert", { p_c: { employee_id: emp.id, start_date: start, end_date: end, renewed_from: b.dataset.id } });
      C.toast("تم تجديد العقد"); refresh();
    }); });
  }

  /* ── مستندات المنشآت ─────────────────────────────────────────────── */
  async function renderDocs(host) {
    loading(host);
    var list, err;
    try { await types(); list = (await C.rpc("platform_doc_list", { p_est: ui.docEst || null, p_owner_kind: "org", p_include_archived: !!ui.docArch })).data || []; }
    catch (x) { err = x; }
    if (err) return failed(host, err);
    var canEd = can("docs.edit");
    var h = '<div class="hx-hero"><div><div class="hx-h1">مستندات الفروع</div><div class="muted">السجل التجاري والرخص والعقود والتأمين لكل فرع أو منشأة — مع تواريخ انتهائها ومرفقاتها</div></div>' +
      '<div class="hx-filter">' + field("المنشأة", '<select id="docEst">' + estOpts(ui.docEst, true) + "</select>") +
      '<label class="br-opt"><span class="switch"><input type="checkbox" id="docArch"' + (ui.docArch ? " checked" : "") + '><span class="knob"></span></span><span><b>إظهار المؤرشف</b></span></label>' +
      (canEd ? '<button class="btn btn-primary" id="docNew" type="button">+ مستند جديد</button>' : "") + "</div></div>";
    h += list.length ? '<div class="card br-card"><div class="twrap"><table class="br-trash pf-table"><thead><tr><th>المستند</th><th>المستوى</th><th>الرقم</th><th>الإصدار</th><th>الانتهاء</th><th>المتبقي</th><th>الحالة</th><th>النسخة</th><th>المرفقات</th><th></th></tr></thead><tbody>' +
      list.map(function (d) { return docRow(d, { level: true, canEdit: canEd }); }).join("") + "</tbody></table></div></div>"
      : '<div class="hx-empty"><div class="hx-ok">📄</div><b>لا مستندات بعد</b><div class="muted">ابدأ بإضافة مستندات الفرع: السجل التجاري، رخصة البلدية، الدفاع المدني، عقد الإيجار…<br>وسينبّهك التطبيق قبل انتهاء كل مستند.</div>' +
        (canEd ? '<button class="btn btn-primary" id="docFirst" type="button" style="margin-top:14px">أضف أول مستند</button>' : "") + "</div>";
    h += '<div id="docPane"></div><div id="pfVers"></div>';
    host.innerHTML = h;
    $("#docEst", host).onchange = function () { ui.docEst = this.value; renderDocs(host); };
    $("#docArch", host).onchange = function () { ui.docArch = this.checked; renderDocs(host); };
    var refresh = function () { cache.types = null; renderDocs(host); };
    var open = function (d) {
      var est = d.est_id || ui.docEst || C.activeEst();
      var lvl = '<div class="br-fields pf-grid">' + field("المستوى *", '<select name="owner_kind" class="pfLvl"' + (d.id ? " disabled" : "") + ">" + Object.keys(LEVEL).map(function (k) {
          return '<option value="' + k + '"' + (k === (d.owner_kind || "establishment") ? " selected" : "") + ">" + LEVEL[k] + "</option>"; }).join("") + "</select>") +
        field("المنشأة *", '<select name="est_id" class="pfEst">' + estOpts(est) + "</select>") +
        field("البراند", '<select name="brand_key" class="pfBrand">' + brandOpts(est, d.brand_key, true) + "</select>") +
        field("الفرع", '<select name="branch" class="pfBranch">' + branchOpts(d.brand_key, d.branch, true) + "</select>") + "</div>";
      var pane = $("#docPane", host); pane.innerHTML = docForm(d, "establishment", lvl);
      var f = $("#docForm", pane); wireOrgSelects(f);
      $(".pfCancel", f).onclick = function () { pane.innerHTML = ""; };
      f.onsubmit = act(async function (ev) {
        ev.preventDefault(); var o = docPayload(formData(f)); if (d.id) o.owner_kind = d.owner_kind;
        if (o.owner_kind === "brand" && !o.brand_key) return C.toast("اختر البراند");
        if (o.owner_kind === "branch" && !o.branch) return C.toast("اختر الفرع");
        await C.rpc("platform_doc_upsert", { p_d: o }); C.toast("تم الحفظ"); refresh();
      });
      pane.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    if ($("#docNew", host)) $("#docNew", host).onclick = function () { open({}); };
    $$(".pfDocEdit", host).forEach(function (b) { b.onclick = function () { open(list.filter(function (x) { return x.id === b.dataset.id; })[0]); }; });
    $$(".pfDocRenew", host).forEach(function (b) { b.onclick = act(function () { return renewFlow(b.dataset.id, refresh, $("#docPane", host)); }); });
    $$(".pfDocVer", host).forEach(function (b) { b.onclick = act(function () { return versionsFlow(b.dataset.id, host); }); });
    if ($("#docFirst", host)) $("#docFirst", host).onclick = function () { open({}); };
    wireFiles(host);
    if (ui.docFocus) { var row = $('tr[data-doc="' + ui.docFocus + '"]', host); if (row) { row.classList.add("cur"); row.scrollIntoView({ block: "center" }); } ui.docFocus = null; }
  }
  function typesHtml() {
    var t = cache.types || [];
    var grp = function (scope, title) {
      return "<div><b>" + title + '</b><div class="pf-types">' + t.filter(function (x) { return x.scope === scope; }).map(function (x) {
        return '<span class="bchip">' + e(x.name) + ' <small class="muted">(' + e((x.alert_days || []).join("/")) + ")</small></span>"; }).join(" ") + "</div></div>";
    };
    return '<div class="card br-card"><div class="lbl">أنواع المستندات</div>' + grp("establishment", "مستندات المنشآت") + grp("employee", "مستندات الموظفين") +
      '<div class="br-inline pf-filters" style="margin-top:10px"><select id="tScope"><option value="establishment">مستند منشأة</option><option value="employee">مستند موظف</option></select>' +
      '<input id="tName" maxlength="60" placeholder="اسم النوع الجديد"><input id="tAlert" placeholder="التنبيه قبل: 60,30,7"><button class="btn" id="tAdd" type="button">أضف النوع</button></div></div>';
  }
  function wireTypes(host, refresh) {
    var b = $("#tAdd", host); if (!b) return;
    b.onclick = act(async function () {
      var name = $("#tName", host).value.trim(); if (!name) return C.toast("اكتب اسم النوع");
      var days = $("#tAlert", host).value.split(/[,،\s]+/).map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x > 0; });
      await C.rpc("platform_doc_type_upsert", { p_t: { scope: $("#tScope", host).value, name: name, alert_days: days.length ? days : [60, 30, 7] } });
      C.toast("أُضيف النوع"); refresh();
    });
  }

  /** «أنواع المستندات» صارت قسمًا في الإعدادات (لا في شاشة المستندات). */
  async function renderTypesSettings(host) {
    if (!C) return;
    loading(host);
    try { cache.types = null; await types(); } catch (x) { return failed(host, x); }
    host.innerHTML = '<div class="muted" style="margin-bottom:10px">الأنواع التي تظهر عند إضافة مستند، وكم يومًا قبل الانتهاء يصلك التنبيه.</div>' + typesHtml();
    wireTypes(host, function () { renderTypesSettings(host); });
  }

  /* ── قسم «الموظفين»: أربع شاشات منفصلة تمامًا عن المنتجات ─────────── */
  /* ── قسمان منفصلان تمامًا (والمنتجات منفصلة عنهما في شاشاتها الأصلية):
       «الموظفين»: لوحة تحليل + القائمة والملفات + تنبيهات الموظفين (مستنداتهم وعقودهم فقط)
       «الفروع والمستندات»: مستندات الفرع/المنشأة + تنبيهاتها فقط */
  var HUBS = {
    hr: { host: "pfHr", tabs: [
      { k: "analytics", t: "لوحة الموظفين", fn: function (h) { return renderAnalytics(h); } },
      { k: "list", t: "الموظفون", fn: function (h) { return renderHr(h); } },
      { k: "alerts", t: "تنبيهات الموظفين", fn: function (h) { return renderAlerts(h, "emp"); } }] },
    docs: { host: "pfDocs", tabs: [
      { k: "docs", t: "مستندات الفروع", fn: function (h) { return renderDocs(h); } },
      { k: "alerts", t: "تنبيهات الفروع", fn: function (h) { return renderAlerts(h, "org"); } }] }
  };
  var hubTab = { hr: "analytics", docs: "docs" };
  try { var saved = JSON.parse(localStorage.getItem("et.hubTab2") || "null"); if (saved) hubTab = saved; } catch (x) {}
  var currentView = "";
  function go(view, k) { hubTab[view] = k; try { localStorage.setItem("et.hubTab2", JSON.stringify(hubTab)); } catch (x) {} show(view); }
  function show(view) {
    if (!C) return;
    if (view !== "docs") view = "hr";
    currentView = view;
    var hub = HUBS[view], root2 = document.getElementById(hub.host); if (!root2) return;
    if (!hub.tabs.some(function (t) { return t.k === hubTab[view]; })) hubTab[view] = hub.tabs[0].k;
    root2.innerHTML = '<nav class="hx-nav">' + hub.tabs.map(function (t) {
      return '<button type="button" class="hx-tab' + (t.k === hubTab[view] ? " on" : "") + '" data-hub="' + t.k + '">' + e(t.t) + "</button>"; }).join("") +
      '</nav><div class="hx-body"></div>';
    $$("[data-hub]", root2).forEach(function (b) { b.onclick = function () { go(view, b.dataset.hub); }; });
    var body = $(".hx-body", root2), cur = hub.tabs.filter(function (t) { return t.k === hubTab[view]; })[0];
    Promise.resolve().then(function () { return cur.fn(body); }).catch(function (err) { failed(body, err); });
  }
  /** بعد تغيّر حالة رفع ملف: إعادة رسم الشاشة المفتوحة إن كانت فيها مرفقات. */
  function filesChanged() {
    var host = document.getElementById(HUBS[currentView || "hr"].host);
    if (host && !host.closest(".view").hidden && (hubTab[currentView] === "list" || hubTab[currentView] === "docs")) show(currentView);
  }
  root.ETPlatform = { init: function (ctx) { C = ctx; }, show: show, filesChanged: filesChanged, renderTypesSettings: renderTypesSettings, openEmpForm: function (emp) { openEmpForm(document.getElementById("pfHr"), emp || {}); },
    // للاختبار: منطق نقي بلا شبكة
    _daysLeft: daysLeft };
})(typeof window !== "undefined" ? window : globalThis);
