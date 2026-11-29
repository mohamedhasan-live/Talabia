'use strict';
// End-to-end functional + visual verification for HR Compliance Board, Org Licenses, and Admin Hub
// node tools/test-compliance.js <outdir>
const { runReal, check } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '';

runReal(async (ev, send) => {
  const shot = async (name) => {
    if (!OUT) return;
    const s = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(s.result.data, 'base64'));
    console.log('  saved', path.join(OUT, name));
  };

  // Enable HR & OrgDocs permissions in this throwaway test session so we can test & visually inspect the real UI
  await ev(`(function(){
    var td = ymd(today()), add = function(n){ return ymd(addDays(today(), n)) };
    hrmCan = function(){ return true };
    orgDocsCan = function(){ return true };
    hrmP = function(){ return true };
    HRV.alerts = [
      { id:"doc:1", source:"document", kind:"paper", doc_id:"d1", type_name:"الإقامة", employee:"أحمد العتيبي", employee_id:"e1", est_id:"est-main", brand_key:"caneles", branch:"كانوليه النرجس", department:"العمليات", what:"الإقامة", ref_no:"2458910234", issuer:"الجوازات", start_date:add(-360), date:add(-4), days_left:-4, alert_window:90, status:"expired", version:2, has_file:true },
      { id:"ctr:1", source:"contract", kind:"contract", contract_id:"c1", contract_no:"C-2025-0012", employee:"سارة القحطاني", employee_id:"e2", est_id:"est-main", brand_key:"caneles", branch:"كانوليه الملقا", department:"المبيعات", what:"نهاية العقد (C-2025-0012)", ref_no:"C-2025-0012", start_date:add(-355), date:add(10), days_left:10, alert_window:60, status:"active", version:1, has_file:true },
      { id:"doc:2", source:"document", kind:"paper", doc_id:"d2", type_name:"الشهادة الصحية", employee:"خالد الحربي", employee_id:"e3", est_id:"est-main", brand_key:"chezzz", branch:"تشيززز الياسمين", department:"المطبخ المركزي", what:"الشهادة الصحية", ref_no:"HC-9921", issuer:"الأمانة", start_date:add(-340), date:add(22), days_left:22, alert_window:30, status:"active", version:1, has_file:false },
      { id:"ctr:2", source:"contract", kind:"contract", contract_id:"c2", contract_no:"C-2025-0044", employee:"محمد الدوسري", employee_id:"e4", est_id:"est-main", brand_key:"chezzz", branch:"تشيززز الياسمين", department:"العمليات", what:"عقد قيد التجديد (C-2025-0044)", ref_no:"C-2025-0044", start_date:add(-320), date:add(45), days_left:45, alert_window:60, status:"renewing", version:2, has_file:true },
      { id:"prob:1", source:"probation", kind:"probation", employee:"فيصل الشمري", employee_id:"e5", est_id:"est-main", brand_key:"caneles", branch:"كانوليه النرجس", department:"العمليات", what:"نهاية فترة التجربة: قرار التثبيت", start_date:add(-75), date:add(15), days_left:15, alert_window:30, status:"active" }
    ];
    HRM.emps = []; HRM.org = {departments:[], positions:[]}; HRD.docs = []; HRC.list = [];
    ORG_DOCS.list = [
      { id:"od1", owner_kind:"branch", est_id:"est-main", brand_key:"caneles", branch:"كانوليه النرجس", type_id:"t1", type_name:"رخصة البلدية", title:"رخصة نشاط تجاري", ref_no:"BLD-88321", issuer:"أمانة الرياض", issue_date:add(-360), expiry_date:add(-2), status:"active", responsible:"أبو فهد (المعقب)", version:2, files:[{id:"f1",file_name:"baladia-narjis.pdf",mime:"application/pdf",size_bytes:512000,sha256:"a".repeat(64),status:"synced",version:2}] },
      { id:"od2", owner_kind:"branch", est_id:"est-main", brand_key:"chezzz", branch:"تشيززز الياسمين", type_id:"t2", type_name:"عقد إيجار", title:"عقد إيجار المعرض", ref_no:"EJAR-55190", issuer:"إيجار", issue_date:add(-350), expiry_date:add(11), status:"active", responsible:"مدير التشغيل", version:1, files:[{id:"f2",file_name:"ejar-yasmin.png",mime:"image/png",size_bytes:245000,sha256:"b".repeat(64),status:"synced",version:1}] },
      { id:"od3", owner_kind:"establishment", est_id:"est-main", brand_key:null, branch:null, type_id:"t3", type_name:"السجل التجاري", title:"السجل الرئيسي للشركة", ref_no:"1010456789", issuer:"وزارة التجارة", issue_date:add(-340), expiry_date:add(26), status:"active", responsible:"المالك", version:3, files:[] }
    ];
    ORG_DOCS.types = [
      {id:"t1",scope:"establishment",name:"رخصة البلدية",has_expiry:true,file_required:true,alert_days:[90,60,30,7],levels:["branch"]},
      {id:"t2",scope:"establishment",name:"عقد إيجار",has_expiry:true,file_required:true,alert_days:[90,60,30,7],levels:["branch"]},
      {id:"t3",scope:"establishment",name:"السجل التجاري",has_expiry:true,file_required:true,alert_days:[90,60,30,7],levels:["establishment"]},
      {id:"t4",scope:"establishment",name:"مخطط الفرع",has_expiry:false,file_required:true,alert_days:[],levels:["branch"]}
    ];
    ORG_DOCS.typesAll = ORG_DOCS.types.concat([{id:"t5",scope:"employee",name:"الهوية الوطنية",has_expiry:true,file_required:true,alert_days:[60,30,7]}]);
    ORG_DOCS.reqs = [
      {id:"rq1",est_id:"est-main",target_kind:"establishment",brand_key:null,branch:null,apply_to:"self",type_id:"t3",mode:"required",file_required:true},
      {id:"rq2",est_id:"est-main",target_kind:"brand",brand_key:"caneles",branch:null,apply_to:"branches",type_id:"t1",mode:"required",file_required:true},
      {id:"rq3",est_id:"est-main",target_kind:"brand",brand_key:"caneles",branch:null,apply_to:"branches",type_id:"t4",mode:"required",file_required:true}
    ];
    orgDocsTypesCan = function(){ return true };
    hrUpCan = function(){ return true };
    return 1;
  })()`);

  // 1) Admin Hub shows 4 cards including orgdocs with live urgent badge
  await ev(`(function(){ S.tab="adminhome"; render(); return 1 })()`);
  await ev('__w(350)');
  const admCards = JSON.parse(await ev(`JSON.stringify(Array.prototype.map.call(document.querySelectorAll("#view .admCard"), function(c){ return c.dataset.adm }))`));
  check('adminhome includes branches, orgdocs, setup, finance', admCards.includes('branches') && admCards.includes('orgdocs') && admCards.includes('setup') && admCards.includes('finance'), JSON.stringify(admCards));
  await shot('shot-adminhome.png');

  // 2) HR Alerts Compliance Board (3 tabs: الكل | الموظفين | المنشآت والفروع)
  await ev(`(function(){ HRAL.scope="all"; HRAL.tile=""; HRAL.brand=""; HRAL.br=""; HRAL.dept=""; HRAL.kind=""; HRAL.q=""; S.tab="hralerts"; render(); return 1 })()`);
  await ev('__w(400)');
  const scTabs = JSON.parse(await ev(`JSON.stringify(Array.prototype.map.call(document.querySelectorAll("#view [data-hralsc]"), function(b){ return b.textContent.trim() }))`));
  check('hralerts has exact 3 tabs: الكل, الموظفين, المنشآت والفروع', scTabs.length === 3 && scTabs[0] === 'الكل' && scTabs[1] === 'الموظفين' && scTabs[2] === 'المنشآت والفروع', JSON.stringify(scTabs));
  const hrRowsAll = await ev('document.querySelectorAll("#view .hralRow").length');
  check('hralerts الكل merges employees (5) + org licenses (3) = 8 rows', hrRowsAll === 8, 'got ' + hrRowsAll);
  const hasSumAndTiles = await ev('!!document.querySelector("#view .alSum.bad") && document.querySelectorAll("#view .alTile").length === 6');
  check('hralerts renders executive summary banner & 6 KPI tiles', hasSumAndTiles);
  await shot('shot-hralerts.png');

  // Switch to الموظفين tab
  await ev('(function(){ document.querySelector(\'[data-hralsc="employees"]\').click(); return 1 })()');
  await ev('__w(200)');
  const hrRowsEmp = await ev('document.querySelectorAll("#view .hralRow").length');
  check('hralerts الموظفين tab filters to 5 employee rows', hrRowsEmp === 5, 'got ' + hrRowsEmp);

  // Brand cascading filter
  await ev('(function(){ var s=document.getElementById("hralB"); s.value="chezzz"; s.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()');
  await ev('__w(200)');
  const hrRowsChezzz = await ev('document.querySelectorAll("#view .hralRow").length');
  check('hralerts brand filter (chezzz) filters to 2 rows', hrRowsChezzz === 2, 'got ' + hrRowsChezzz);

  // Department filter
  await ev('(function(){ document.getElementById("hralReset").click(); return 1 })()');
  await ev('__w(150)');
  await ev('(function(){ var s=document.getElementById("hralDept"); s.value="العمليات"; s.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()');
  await ev('__w(150)');
  const hrRowsOps = await ev('document.querySelectorAll("#view .hralRow").length');
  check('hralerts department filter (العمليات) filters to 3 rows', hrRowsOps === 3, 'got ' + hrRowsOps);

  // Tile filter (expired)
  await ev('(function(){ document.getElementById("hralReset").click(); return 1 })()');
  await ev('__w(150)');
  await ev('(function(){ document.querySelector(\'[data-hralt="expired"]\').click(); return 1 })()');
  await ev('__w(150)');
  const hrRowsExp = await ev('document.querySelectorAll("#view .hralRow").length');
  check('hralerts expired tile filters to 1 row', hrRowsExp === 1, 'got ' + hrRowsExp);

  // Clear tile & open detail modal + navigate next
  await ev('(function(){ document.querySelector(\'[data-hralt="expired"]\').click(); return 1 })()');
  await ev('__w(150)');
  await ev('(function(){ document.querySelector("#view .hralRow").click(); return 1 })()');
  await ev('__w(250)');
  const modal1 = await ev('document.querySelector("#alModal .adWin") && document.querySelector("#alModal .adWin").dataset.hralid');
  await ev('(function(){ document.querySelector("#alModal .hralGo[data-go=\'1\']").click(); return 1 })()');
  await ev('__w(200)');
  const modal2 = await ev('document.querySelector("#alModal .adWin") && document.querySelector("#alModal .adWin").dataset.hralid');
  check('hralerts detail modal opens & navigates next item cleanly', !!modal1 && !!modal2 && modal1 !== modal2, modal1 + ' -> ' + modal2);
  await shot('shot-hralerts-detail.png');
  await ev('alClose(); 1');

  // 3) Org Licenses screen (orgdocs) — inline attachments, completeness, modal datepicker, files archive & customization
  await ev(`(function(){ ORG_DOCS.sub="list"; ORG_DOCS.tile=""; ORG_DOCS.brand=""; ORG_DOCS.br=""; ORG_DOCS.level=""; ORG_DOCS.type=""; ORG_DOCS.q=""; S.tab="orgdocs"; render(); return 1 })()`);
  await ev('__w(400)');
  const orgRows = await ev('document.querySelectorAll("#view .orgdRow").length');
  check('orgdocs renders all 3 establishment/branch licenses', orgRows === 3, 'got ' + orgRows);
  const hasInlineFiles = await ev('document.querySelectorAll("#view .hrFileB").length >= 2 && document.querySelectorAll("#view .hrFileAdd").length >= 3');
  check('orgdocs table renders inline attachment chips and + إرفاق controls', hasInlineFiles);
  const hasCompCards = await ev('document.querySelectorAll("#view .orgCompCard").length >= 1');
  check('orgdocs renders branch/brand completeness cards', hasCompCards);
  await shot('shot-orgdocs.png');

  // Test modal datepicker (#dpBox) opens & picks a date inside #orgdF (#alModal)
  await ev('(function(){ document.getElementById("orgdAdd").click(); return 1 })()');
  await ev('__w(200)');
  await ev('(function(){ var i=document.querySelector(\'#orgdF input[data-f="expiry_date"]\'); i.click(); return 1 })()');
  await ev('__w(200)');
  const dpOpenInModal = await ev('!!document.getElementById("dpBox")');
  check('datepicker (#dpBox) opens for date fields inside #alModal', dpOpenInModal);
  await ev('(function(){ var b=document.querySelector(\'#dpBox [data-dp="today"]\'); if(b) b.click(); return 1 })()');
  await ev('__w(150)');
  const pickedDate = await ev('document.querySelector(\'#orgdF input[data-f="expiry_date"]\').value');
  check('datepicker writes selected date back into #orgdF input', /^\d{4}-\d{2}-\d{2}$/.test(pickedDate), pickedDate);
  const hasFileInForm = await ev('!!document.getElementById("orgdFFile")');
  check('#orgdF includes inline multi-file upload control', hasFileInForm);
  await ev('alClose(); 1');

  // Test orgdocs Files Archive sub-tab
  await ev('(function(){ document.querySelector(\'[data-orgdsub="files"]\').click(); return 1 })()');
  await ev('__w(250)');
  const archiveFiles = await ev('document.querySelectorAll("#view [data-hrfile]").length');
  check('orgdocs files archive sub-tab lists synced attachments', archiveFiles === 2, 'got ' + archiveFiles);
  await shot('shot-orgdocs-files.png');

  // Test orgdocs Customization & Types sub-tab
  await ev('(function(){ document.querySelector(\'[data-orgdsub="custom"]\').click(); return 1 })()');
  await ev('__w(250)');
  const custTargets = await ev('document.querySelectorAll("#view .orgTargetBtn").length');
  const custTypes = await ev('document.querySelectorAll("#view .orgTypeEd").length');
  check('orgdocs customization sub-tab renders targets & types catalogue', custTargets >= 3 && custTypes >= 4, custTargets + '/' + custTypes);
  await shot('shot-orgdocs-custom.png');

  // Test orgdocs level filter (establishment)
  await ev('(function(){ document.querySelector(\'[data-orgdsub="list"]\').click(); return 1 })()');
  await ev('__w(200)');
  await ev('(function(){ var s=document.getElementById("orgdLvl"); s.value="establishment"; s.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()');
  await ev('__w(150)');
  const orgEstRows = await ev('document.querySelectorAll("#view .orgdRow").length');
  check('orgdocs level filter (establishment) filters to 1 row', orgEstRows === 1, 'got ' + orgEstRows);

  // Test hralerts error state (no infinite skeleton loop when RPC fails!)
  await ev('(function(){ HRV.alerts=null; HRM.err.alerts="خطأ تجريبي"; S.tab="hralerts"; render(); return 1 })()');
  await ev('__w(150)');
  const errShown = await ev('!!document.querySelector("#view .hrRetry") && !document.querySelector("#view .hrSkel")');
  check('hralerts shows error & retry button instead of infinite skeleton loop', errShown);

  // Test hralerts with 0 alerts still displays Est, Brand, Branch, Kind, Status & Search filters!
  await ev('(function(){ delete HRM.err.alerts; HRV.alerts=[]; ORG_DOCS.list=[]; HRAL.scope="all"; S.tab="hralerts"; render(); return 1 })()');
  await ev('__w(200)');
  const emptyFiltersOk = await ev('!!document.getElementById("hralEst") && !!document.getElementById("hralB") && !!document.getElementById("hralBr") && !!document.getElementById("hralKind") && !!document.getElementById("hralSt") && !!document.getElementById("hralQ")');
  check('hralerts keeps Est/Brand/Branch/Kind/Status/Search filters visible even with 0 alerts', emptyFiltersOk);
  await shot('shot-hralerts-empty-filters.png');

  // 4) Check cascading Est/Brand/Branch filters on hremps, hrcontracts, hrdocs
  await ev(`(function(){
    HRM.emps = [
      {id:"e1",est_id:"est-main",brand_key:"caneles",branch:"كانوليه النرجس",full_name:"أحمد العتيبي",status:"active",job_title:"باريستا"},
      {id:"e2",est_id:"est-main",brand_key:"chezzz",branch:"تشيززز الياسمين",full_name:"خالد الحربي",status:"active",job_title:"شيف"}
    ];
    HRB.data = [{id:"e1",today:"in",month:{}},{id:"e2",today:"absent",month:{}}];
    HRM.emp = null; HRM.est = ""; HRM.brand = ""; HRM.br = ""; HRM.st = ""; HRM.q = "";
    S.tab = "hremps"; render(); return 1;
  })()`);
  await ev('__w(200)');
  const empFiltersOk = await ev('!!document.getElementById("hrEst") && !!document.getElementById("hrBrand") && !!document.getElementById("hrBr") && !!document.getElementById("hrSt") && !!document.getElementById("hrQ")');
  check('hremps renders Est/Brand/Branch/Status/Search cascading filters', empFiltersOk);
  await ev('(function(){ var s=document.getElementById("hrBrand"); s.value="chezzz"; s.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()');
  await ev('__w(150)');
  const empChezzz = await ev('document.querySelectorAll("#view .hrRow, #view .hrbCard").length');
  check('hremps brand filter (chezzz) narrows list to 1 employee', empChezzz === 1, 'got ' + empChezzz);
  await shot('shot-hremps-filters.png');

  await ev('(function(){ HRC.list=[{id:"c1",employee_id:"e1",employee:"أحمد العتيبي",est_id:"est-main",branch:"كانوليه النرجس",state:"active",start_date:ymd(today())},{id:"c2",employee_id:"e2",employee:"خالد الحربي",est_id:"est-main",branch:"تشيززز الياسمين",state:"active",start_date:ymd(today())}]; HRC.tpl=[]; HRC.tab="list"; S.tab="hrcontracts"; render(); return 1 })()');
  await ev('__w(200)');
  const ctrFiltersOk = await ev('!!document.getElementById("hrcEst") && !!document.getElementById("hrcBrand") && !!document.getElementById("hrcBr") && !!document.getElementById("hrcStSel") && !!document.getElementById("hrcQ")');
  check('hrcontracts renders Est/Brand/Branch/Status/Search filters', ctrFiltersOk);

  await ev('(function(){ HRD.docs=[{id:"d1",employee_id:"e1",est_id:"est-main",branch:"كانوليه النرجس",type_id:"t5",type_name:"الهوية الوطنية",status:"active",files:[]}]; HRD.types=[{id:"t5",scope:"employee",name:"الهوية الوطنية"}]; S.tab="hrdocs"; render(); return 1 })()');
  await ev('__w(200)');
  const docFiltersOk = await ev('!!document.getElementById("hrdEst") && !!document.getElementById("hrdBrand") && !!document.getElementById("hrdBr") && !!document.getElementById("hrdType") && !!document.getElementById("hrdEmp") && !!document.getElementById("hrdQ")');
  check('hrdocs renders Est/Brand/Branch/Type/Emp/Search filters', docFiltersOk);

  // 5) Check HR Home KPI reflects urgent alerts count
  await ev('(function(){ delete HRM.err.alerts; HRV.alerts=[{id:"a1",kind:"paper",date:ymd(addDays(today(),-1)),days_left:-1,status:"expired"},{id:"a2",kind:"contract",date:ymd(addDays(today(),5)),days_left:5,status:"active"},{id:"a3",kind:"paper",date:ymd(addDays(today(),20)),days_left:20,status:"active"},{id:"a4",kind:"probation",date:ymd(addDays(today(),10)),days_left:10,status:"active"}]; S.tab="hrhome"; render(); return 1 })()');
  await ev('__w(300)');
  const kpiAlerts = await ev('hrmAlertsCount()');
  check('hrmAlertsCount computes urgent/soon count accurately', kpiAlerts === 4, 'got ' + kpiAlerts);
});
