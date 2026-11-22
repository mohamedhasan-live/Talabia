'use strict';
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'src', 'daftar.html');
let content = fs.readFileSync(file, 'utf8');

// 1. MODULES: ensure hrhome is at the start of hrm screens
const origHrm = 'screens:["hrme","hrteam","hralerts","hrdash","hremps","hrfill","hrcontracts","hrdocs","hrorg","hrchart","hratt","hrsched","hrleave","hrreq","hrpay","hrassets","hrcases","hroff","hrrecruit","hrperf","hrtrain","hrreports","hraudit","hr","hrset"]';
const newHrm = 'screens:["hrhome","hrme","hrteam","hralerts","hrdash","hremps","hrfill","hrcontracts","hrdocs","hrorg","hrchart","hratt","hrsched","hrleave","hrreq","hrpay","hrassets","hrcases","hroff","hrrecruit","hrperf","hrtrain","hrreports","hraudit","hr","hrset"]';

if (!content.includes(origHrm)) {
  console.error('Error: origHrm not found!');
  process.exit(1);
}
content = content.replace(origHrm, newHrm);

// 2. SCREEN_DESC: add hrhome
const descTarget = 'adminhome:"الهيكل والإعدادات والمنظومة"}';
const descRepl = 'adminhome:"الهيكل والإعدادات والمنظومة",hrhome:"شؤون الموظفين والعمليات والرواتب والتقارير في مكان واحد"}';
if (!content.includes(descTarget)) {
  console.error('Error: descTarget not found!');
  process.exit(1);
}
content = content.replace(descTarget, descRepl);

// 3. secNav dropdown panel: exclude hrhome
const snTarget = 'vis[s]&&s!=="adminhome"&&s!=="opshome"';
const snRepl = 'vis[s]&&s!=="adminhome"&&s!=="opshome"&&s!=="hrhome"';
if (!content.includes(snTarget)) {
  console.error('Error: snTarget not found!');
  process.exit(1);
}
content = content.replace(snTarget, snRepl);

// 4. hrmLoad regex: include home
const hrmRegexTarget = 'if(/^hr(dash|emps|org|att|sched|leave|req|set|pay|assets|cases|off|recruit|perf|train|me|team|alerts|reports|audit|fill|contracts|docs|chart)$/.test(S.tab)) render()';
const hrmRegexRepl = 'if(/^hr(home|dash|emps|org|att|sched|leave|req|set|pay|assets|cases|off|recruit|perf|train|me|team|alerts|reports|audit|fill|contracts|docs|chart)$/.test(S.tab)) render()';
if (!content.includes(hrmRegexTarget)) {
  console.error('Error: hrmRegexTarget not found!');
  process.exit(1);
}
content = content.replace(hrmRegexTarget, hrmRegexRepl);

// 5. renderHrHome function
const hrHomeFn = `
function renderHrHome(){
  if(!HRM.dash && typeof hrmLoad==="function") hrmLoad("dash","platform_hr_dashboard",{p_est:null},function(d){ HRM.dash=d });
  if(!HRM.emps && typeof hrmEmps==="function") hrmEmps();
  if(!HRM.org && typeof hrmOrg==="function") hrmOrg();

  var emps = HRM.emps || [];
  var D = HRM.dash || {};
  var totalEmps = emps.length || D.total || 0;
  var actEmps = emps.length ? emps.filter(function(e){ return e.status==="active" }).length : ((D.by_status && D.by_status.active) || 0);
  var leaveEmps = emps.length ? emps.filter(function(e){ return e.status==="on_leave" }).length : ((D.by_status && D.by_status.on_leave) || 0);
  var alertsCount = 0;
  try {
    if(typeof hrmAlertsCount==="function") alertsCount = hrmAlertsCount();
    else if(D.alerts_count != null) alertsCount = D.alerts_count;
  } catch(e){}

  var h = '<div class="section-head"><h2>الموارد البشرية</h2><div class="note">'+esc(SCREEN_DESC.hrhome || "شؤون الموظفين والعمليات والرواتب والتقارير في مكان واحد")+'.</div></div>';

  h += '<div class="hrHubStats">' +
    '<div class="hrStatCard"><div class="hrStatI"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></div><div class="hrStatD"><b class="num">'+totalEmps+'</b><span>إجمالي الموظفين</span></div></div>' +
    '<div class="hrStatCard"><div class="hrStatI" style="color:var(--calm,#8fae4a)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg></div><div class="hrStatD"><b class="num">'+actEmps+'</b><span>موظفون نشطون</span></div></div>' +
    '<div class="hrStatCard"><div class="hrStatI" style="color:var(--accent,#6aa7e8)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div><div class="hrStatD"><b class="num">'+leaveEmps+'</b><span>في إجازة رسمية</span></div></div>' +
    '<div class="hrStatCard"><div class="hrStatI" style="color:var(--warn,#d2a62c)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div><div class="hrStatD"><b class="num">'+alertsCount+'</b><span>تنبيهات ومتابعات</span></div></div>' +
  '</div>';

  var clusters = [
    {
      title: "العمليات والدوام اليومي",
      desc: "الحضور والانصراف، الجداول الأسبوعية، الإجازات، والطلبات والموافقات",
      ic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
      screens: ["hratt","hrsched","hrleave","hrreq"]
    },
    {
      title: "ملفات الفريق والعقود",
      desc: "بيانات الموظفين، العقود السارية، الوثائق، المخطط الإداري، والخدمة الذاتية",
      ic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
      screens: ["hrme","hrteam","hremps","hrfill","hrcontracts","hrdocs","hrchart"]
    },
    {
      title: "الرواتب والمستحقات والعهد",
      desc: "مسيرات الرواتب والبدلات، السلف المالية، وتسليم واستلام العهد العينية",
      ic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 15h0M2 10h20"/></svg>',
      screens: ["hrpay","hrassets"]
    },
    {
      title: "دورة حياة الموظف والتطوير",
      desc: "التوظيف والتعيين، تقييم الأداء، التدريب والمهارات، والقرارات والمخالصة",
      ic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>',
      screens: ["hrrecruit","hrperf","hrtrain","hrcases","hroff"]
    },
    {
      title: "الهيكل والمؤشرات والتقارير",
      desc: "لوحة القيادة والمؤشرات، التنبيهات الذكية، التقارير الشاملة، والهيكل التنظيمي",
      ic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
      screens: ["hrdash","hralerts","hrreports","hrorg"]
    },
    {
      title: "الحوكمة والإعدادات والسياسات",
      desc: "سياسات العمل، مسارات الاعتماد، وسجل التدقيق والرقابة",
      ic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
      screens: ["hrset","hraudit","hr"]
    }
  ];

  clusters.forEach(function(cl){
    var allowed = cl.screens.filter(function(s){ return tabAllowed(s) });
    if(!allowed.length) return;
    h += '<div class="hrSecBlock">' +
      '<div class="hrSecHeader">' +
        '<div class="hrSecHLeft">' +
          '<span class="hrSecI">'+cl.ic+'</span>' +
          '<div><h3 class="hrSecTitle">'+esc(cl.title)+'</h3><p class="hrSecDesc">'+esc(cl.desc)+'</p></div>' +
        '</div>' +
        '<span class="hrSecBadge">'+allowed.length+' '+(allowed.length===1?'شاشة':'شاشات')+'</span>' +
      '</div>' +
      '<div class="admHub">' +
        allowed.map(function(s){
          var b = document.querySelector('#tabs button[data-tab="'+s+'"]');
          var ic = b && b.querySelector("svg");
          var name = b ? b.textContent.trim() : s;
          var desc = SCREEN_DESC[s] || "";
          return '<button type="button" class="admCard" data-adm="'+s+'"><span class="admIc">'+(ic?ic.outerHTML:'')+'</span><span class="admT"><b>'+esc(name)+'</b><small>'+esc(desc)+'</small></span></button>';
        }).join("") +
      '</div>' +
    '</div>';
  });

  return h;
}
`;

const opsTarget = 'function renderOpsHome(){\n  var L=OPS_SCREENS.filter(function(s){ return tabAllowed(s) });\n  return \'<div class="section-head"><h2>التشغيل</h2><div class="note">\'+esc(SCREEN_DESC.opshome)+\'.</div></div><div class="admHub">\'+L.map(function(s){ var b=document.querySelector(\'#tabs button[data-tab="\'+s+\'"]\'), ic=b&&b.querySelector("svg"), live=opsLive(s);\n    return \'<button type="button" class="admCard" data-adm="\'+s+\'"><span class="admIc">\'+(ic?ic.outerHTML:\'\')+\'</span><span class="admT"><b>\'+esc(b?b.textContent.trim():s)+\'</b><small>\'+esc(SCREEN_DESC[s]||\"\")+\'</small>\'+(live?\'<span class="opsLive">\'+esc(live)+\'</span>\':\'\')+\'</span></button>\' }).join(\"\")+\'</div>\' }\ndocument.addEventListener("click",function(e){ var c=e.target&&e.target.closest?e.target.closest(".admCard"):null; if(!c) return; var b=document.querySelector(\'#tabs button[data-tab="\'+c.dataset.adm+\'"]\'); if(b) b.click(); window.scrollTo(0,0) });';

if (!content.includes(opsTarget)) {
  console.error('Error: opsTarget not found!');
  process.exit(1);
}
content = content.replace(opsTarget, opsTarget + hrHomeFn);

// 6. renderHome: exclude individual HR screens
const homeTarget = 'var tabs=Array.prototype.filter.call(document.querySelectorAll("#tabs button[data-tab]"),function(b){ return !b.hidden&&b.dataset.tab!=="home"&&b.dataset.tab!=="adminhome"&&b.dataset.tab!=="opshome"&&rank[b.dataset.tab]!=null }).sort(function(a,b){ return (rank[a.dataset.tab]==null?999:rank[a.dataset.tab])-(rank[b.dataset.tab]==null?999:rank[b.dataset.tab]) });';
const homeRepl = 'var tabs=Array.prototype.filter.call(document.querySelectorAll("#tabs button[data-tab]"),function(b){ var t=b.dataset.tab; if(b.hidden||t==="home"||t==="adminhome"||t==="opshome"||rank[t]==null) return false; if(NAV_GROUP[t]==="hrm"&&t!=="hrhome") return false; return true }).sort(function(a,b){ return (rank[a.dataset.tab]==null?999:rank[a.dataset.tab])-(rank[b.dataset.tab]==null?999:rank[b.dataset.tab]) });';

if (!content.includes(homeTarget)) {
  console.error('Error: homeTarget not found!');
  process.exit(1);
}
content = content.replace(homeTarget, homeRepl);

// 7. render dispatch:
const dispTarget = 'else if(S.tab==="opshome") v.innerHTML=renderOpsHome();';
const dispRepl = 'else if(S.tab==="opshome") v.innerHTML=renderOpsHome();\n  else if(S.tab==="hrhome") v.innerHTML=renderHrHome();';

if (!content.includes(dispTarget)) {
  console.error('Error: dispTarget not found!');
  process.exit(1);
}
content = content.replace(dispTarget, dispRepl);

// 8. tabAllowed:
const tabTarget = 'if(t==="opshome") return OPS_SCREENS.filter(function(s){ return tabAllowed(s) }).length>=2;   // 1.7.388: only when the section has two screens or more';
const tabRepl = 'if(t==="hrhome") return (MODULES.filter(function(m){ return m.k==="hrm" })[0]||{screens:[]}).screens.some(function(s){ return s!=="hrhome"&&tabAllowed(s) });\n  if(t==="opshome") return OPS_SCREENS.filter(function(s){ return tabAllowed(s) }).length>=2;   // 1.7.388: only when the section has two screens or more';

if (!content.includes(tabTarget)) {
  console.error('Error: tabTarget not found!');
  process.exit(1);
}
content = content.replace(tabTarget, tabRepl);

fs.writeFileSync(file, content, 'utf8');
console.log('Successfully updated src/daftar.html with hrhome features!');
