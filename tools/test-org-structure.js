'use strict';
/* 1.7.470 (owner edit 7): الأقسام والمجموعات inside المنشأة والفروع — cards, a window per department and group, the
   heads per branch, the rule and the members, the automatic pass; HR's الهيكل reads the same. node tools/test-org-structure.js */
const { runReal, check } = require('./real-app');
runReal(async (ev, send) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  const r = JSON.parse(await ev(`(async function(){ accountsOn=function(){ return true }; amAdmin=function(){ return true }; S.desktop=true; if(!window.desktop) window.desktop={}; window.desktop.moduleRpc=window.desktop.moduleRpc||function(){ return Promise.resolve({ok:false}) };
    var B=branchList().map(function(b){ return b.name }), calls=[], keep=hrmRpc;
    var tree={departments:[{id:"d1",name:"المطبخ",scope:"all_branches",branches:[],source:"auto",people:2},{id:"d2",name:"الإدارة",scope:"central",branches:[],source:"manual",people:1}],
      heads:[{department_id:"d2",branch:"",person_id:"p3",name:"منى",source:"manual"}],
      groups:[{id:"g1",name:"الشيفات",rule:{titles:["شيف"]},active:true,members:[{person_id:"p1",name:"خالد",source:"rule",excluded:false}]}],
      people:[{person_id:"p1",employee_id:"e1",name:"خالد",branch:B[0],department_id:"d1",title:"شيف"},{person_id:"p2",employee_id:"e2",name:"سعيد",branch:B[0],department_id:"d1",title:"مساعد شيف"},{person_id:"p3",employee_id:"e3",name:"منى",branch:null,department_id:"d2",title:"محاسبة"},{person_id:"p4",employee_id:"e4",name:"علي",branch:B[0],department_id:null,title:"كاشير"}]};
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_org_tree:tree,platform_org_dept_save:{id:"d1"},platform_org_head_save:{managers_updated:1},platform_org_group_save:{id:"g1",added:0},platform_org_group_member:{},platform_org_recompute:{suggested:1,managers:1,members_added:0},
      platform_hr_org:{departments:[{id:"d1",est_id:"est-main",kind:"department",name:"المطبخ"},{id:"d2",est_id:"est-main",kind:"department",name:"الإدارة"}],positions:[]},platform_hr_list:[]}; return Promise.resolve({ok:true,data:fn in R?R[fn]:null}) };
    ORG.data=null; HRM.org=null; HRM.emps=null;
    S.tab="orgunits"; render(); await __w(400); render(); await __w(200);
    var out={cards:document.querySelectorAll("#view .orgCard[data-orgd]").length, groups:document.querySelectorAll("#view .orgCard[data-orgg]").length, hint:!!document.getElementById("orgSuggest")};
    document.querySelector('#view .orgCard[data-orgd="d1"]').click(); await __w(250); var w=document.querySelector("#alModal .alWin"), b=w&&w.getBoundingClientRect();
    out.deptWin=!!document.getElementById("orgDeptF"); out.mid=!!b&&Math.abs((b.left+b.right)/2-innerWidth/2)<4; out.noScroll=!!w&&w.scrollHeight<=w.clientHeight+2; out.headRows=document.querySelectorAll("#orgHeads .orgHead").length;
    var hs=document.querySelector('#orgHeads .orgHead[data-br="'+B[0]+'"]'); if(hs) hs.value="p1"; calls.length=0;
    document.getElementById("orgDeptF").dispatchEvent(new Event("submit",{cancelable:true,bubbles:true})); await __w(400);
    out.deptSent=calls.map(function(c){ return c[0]+(c[0]==="platform_org_head_save"?":"+c[1].p_branch+">"+c[1].p_person:"") }).filter(function(x){ return !/tree/.test(x) }).join(",");
    ORG.data=tree; render(); await __w(200); document.querySelector('#view .orgCard[data-orgg="g1"]').click(); await __w(250);
    out.groupWin=!!document.getElementById("orgGroupF"); out.titles=document.getElementById("orgGroupF").elements.titles.value;
    calls.length=0; document.querySelector('.orgMem[data-p="p1"]').click(); await __w(300); var mm=calls.filter(function(c){ return c[0]==="platform_org_group_member" })[0]; out.memberOut=mm?mm[1].p_person+"|"+mm[1].p_in:""; alClose();
    ORG.data=tree; render(); await __w(150); var kc=window.confirm; window.confirm=function(){ return true }; calls.length=0; document.getElementById("orgSuggest").click(); await __w(300); window.confirm=kc;
    var rc=calls.filter(function(c){ return c[0]==="platform_org_recompute" })[0]; out.suggest=rc?String(rc[1].p_suggest):"";
    ORG.data=tree; S.tab="hrorg"; render(); await __w(400); out.hrHead=/المسميات الوظيفية/.test(document.querySelector("#view .section-head h2").textContent); out.hrGo=Array.prototype.map.call(document.querySelectorAll("#view .hrPTab"),function(b){ return b.textContent }).join("|")==="الأقسام والمجموعات|المسميات الوظيفية|مخطط الفريق|التسلسل الإداري"&&!document.getElementById("hrQS");
    hrmRpc=keep; ORG.data=null; HRM.org=null; S.tab="home"; render(); return JSON.stringify(out) })()`));
  check('الأقسام والمجموعات sits in المنشأة والفروع: a card per department and per group; people without a department are offered a suggestion', r.cards === 2 && r.groups === 1 && r.hint, JSON.stringify(r));
  check('a department opens one window in the middle, with no scroll, a head line for the department and one per branch', r.deptWin && r.mid && r.noScroll && r.headRows >= 2, JSON.stringify(r));
  check('saving a department sends it, then only the head that changed', /^platform_org_dept_save,platform_org_head_save:[^>]+>p1$/.test(r.deptSent), JSON.stringify(r));
  check('a group opens its window with its rule; taking a member out by hand is sent as out', r.groupWin && r.titles === 'شيف' && r.memberOut === 'p1|false', JSON.stringify(r));
  check('the suggestion from the data asks the server with suggest on', r.suggest === 'true', JSON.stringify(r));
  check('الهيكل التنظيمي is one place with four tabs on top: الأقسام والمجموعات، المسميات الوظيفية، مخطط الفريق، التسلسل الإداري (no HR search there)', r.hrHead && r.hrGo, JSON.stringify(r));
  // 1.7.472 (owner edit 8): the structure lives in الإدارة; HR no longer holds it
  const m = JSON.parse(await ev(`(function(){ var inHr=HR_PLACES.some(function(p){ return p[2].some(function(x){ return x[0]==="hrorg"||x[0]==="hrchart" }) });
    var adm=MODULES.filter(function(x){ return x.k==="admin" })[0].screens, hrm=MODULES.filter(function(x){ return x.k==="hrm" })[0].screens;
    return JSON.stringify({g1:NAV_GROUP.hrorg,g2:NAV_GROUP.hrchart,inHr:inHr,adm:adm.join(","),hrm:hrm.indexOf("hrorg")>=0||hrm.indexOf("hrchart")>=0}) })()`));
  // 1.7.478 (owner): the الإدارة page has a card for الهيكل التنظيمي, and it opens it
  const ah = JSON.parse(await ev(`(async function(){ accountsOn=function(){ return true }; amAdmin=function(){ return true }; S.desktop=true; S.tab="adminhome"; render(); await __w(200);
    var c=document.querySelector('#view .admCard[data-adm="orgunits"]'), o={card:!!c&&/الهيكل التنظيمي/.test(c.textContent)}; if(c){ c.click(); await __w(300) } o.tab=S.tab; S.tab="home"; render(); return JSON.stringify(o) })()`));
  check('the الإدارة page shows a card for الهيكل التنظيمي, and a press opens it', ah.card && ah.tab === 'orgunits', JSON.stringify(ah));
  // 1.7.489 (owner edit 30): التحويلات and الأصناف والمكونات are screens of التشغيل, not sections of their own
  const ops = JSON.parse(await ev(`(function(){ var o=MODULES.filter(function(x){ return x.k==="ops" })[0]; return JSON.stringify({s:o.screens.join(","),own:MODULES.some(function(x){ return x.k==="moves"||x.k==="cat" }),g1:NAV_GROUP.transfers,g2:NAV_GROUP.items}) })()`));
  check('التحويلات and الأصناف والمكونات sit inside التشغيل', /store,transfers,schedule,items/.test(ops.s) && !ops.own && ops.g1 === 'ops' && ops.g2 === 'ops', JSON.stringify(ops));
  check('الهيكل التنظيمي and مخطط الفريق sit in الإدارة after المنشأة والفروع, and not in الموارد البشرية', m.g1 === 'admin' && m.g2 === 'admin' && !m.inHr && !m.hrm && /branches,(orgdocs,)?orgunits,hrorg,hrchart,admchain,admpeople,admroles,admlog,setup/.test(m.adm), JSON.stringify(m));
});
