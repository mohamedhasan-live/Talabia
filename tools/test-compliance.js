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
      { id:"od1", owner_kind:"branch", est_id:"est-main", brand_key:"caneles", branch:"كانوليه النرجس", type_id:"t1", type_name:"رخصة البلدية", title:"رخصة نشاط تجاري", ref_no:"BLD-88321", issuer:"أمانة الرياض", issue_date:add(-360), expiry_date:add(-2), status:"active", responsible:"أبو فهد (المعقب)", version:2, files:[{id:"f1"}] },
      { id:"od2", owner_kind:"branch", est_id:"est-main", brand_key:"chezzz", branch:"تشيززز الياسمين", type_id:"t2", type_name:"عقد إيجار", title:"عقد إيجار المعرض", ref_no:"EJAR-55190", issuer:"إيجار", issue_date:add(-350), expiry_date:add(11), status:"active", responsible:"مدير التشغيل", version:1, files:[{id:"f2"}] },
      { id:"od3", owner_kind:"establishment", est_id:"est-main", brand_key:null, branch:null, type_id:"t3", type_name:"السجل التجاري", title:"السجل الرئيسي للشركة", ref_no:"1010456789", issuer:"وزارة التجارة", issue_date:add(-340), expiry_date:add(26), status:"active", responsible:"المالك", version:3, files:[] }
    ];
    ORG_DOCS.types = [{id:"t1",scope:"establishment",name:"رخصة البلدية"},{id:"t2",scope:"establishment",name:"عقد إيجار"},{id:"t3",scope:"establishment",name:"السجل التجاري"}];
    return 1;
  })()`);

  // 1) Admin Hub shows 4 cards including orgdocs with live urgent badge
  await ev(`(function(){ S.tab="adminhome"; render(); return 1 })()`);
  await ev('__w(350)');
  const admCards = JSON.parse(await ev(`JSON.stringify(Array.prototype.map.call(document.querySelectorAll("#view .admCard"), function(c){ return c.dataset.adm }))`));
  check('adminhome includes branches, orgdocs, setup, finance', admCards.includes('branches') && admCards.includes('orgdocs') && admCards.includes('setup') && admCards.includes('finance'), JSON.stringify(admCards));
  await shot('shot-adminhome.png');

  // 2) HR Alerts Compliance Board
  await ev(`(function(){ HRAL.scope="all"; HRAL.tile=""; HRAL.brand=""; HRAL.br=""; HRAL.dept=""; HRAL.kind=""; HRAL.q=""; S.tab="hralerts"; render(); return 1 })()`);
  await ev('__w(400)');
  const hrRowsAll = await ev('document.querySelectorAll("#view .hralRow").length');
  check('hralerts renders all 5 compliance rows', hrRowsAll === 5, 'got ' + hrRowsAll);
  const hasSumAndTiles = await ev('!!document.querySelector("#view .alSum.bad") && document.querySelectorAll("#view .alTile").length === 6');
  check('hralerts renders executive summary banner & 6 KPI tiles', hasSumAndTiles);
  await shot('shot-hralerts.png');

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

  // 3) Org Licenses screen (orgdocs)
  await ev(`(function(){ ORG_DOCS.tile=""; ORG_DOCS.brand=""; ORG_DOCS.br=""; ORG_DOCS.level=""; ORG_DOCS.type=""; ORG_DOCS.q=""; S.tab="orgdocs"; render(); return 1 })()`);
  await ev('__w(400)');
  const orgRows = await ev('document.querySelectorAll("#view .orgdRow").length');
  check('orgdocs renders all 3 establishment/branch licenses', orgRows === 3, 'got ' + orgRows);
  await shot('shot-orgdocs.png');

  // Test orgdocs level filter (establishment)
  await ev('(function(){ var s=document.getElementById("orgdLvl"); s.value="establishment"; s.dispatchEvent(new Event("change",{bubbles:true})); return 1 })()');
  await ev('__w(150)');
  const orgEstRows = await ev('document.querySelectorAll("#view .orgdRow").length');
  check('orgdocs level filter (establishment) filters to 1 row', orgEstRows === 1, 'got ' + orgEstRows);

  // 4) Check HR Home KPI reflects urgent alerts count
  await ev('(function(){ S.tab="hrhome"; render(); return 1 })()');
  await ev('__w(300)');
  const kpiAlerts = await ev('hrmAlertsCount()');
  check('hrmAlertsCount computes urgent/soon count accurately', kpiAlerts === 4, 'got ' + kpiAlerts);
});
