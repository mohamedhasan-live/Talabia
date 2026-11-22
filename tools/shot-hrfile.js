'use strict';
// a picture of one employee's file: node tools/shot-hrfile.js <outdir>
// (the throwaway profile has no cloud session, so HR is off there: switch the accounts on for this copy only, inject one
//  employee so the page has a person to draw, and keep the sign-in gate out of the picture)
const { runReal } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '.';
runReal(async (ev, send) => {
  await ev(`(function(){ S.cloud=Object.assign({},S.cloud||{},{enabled:true}); return 1 })()`);
  await ev('__w(700)');
  await ev(`(function(){
    var E={id:"e1",full_name:"محمد حسن إبراهيم",full_name_en:"Mohamed Hasan",status:"active",employee_no:"E-0012",
      job_title:"مدير فرع",department:"الفروع",branch:"فرع الملز",phone:"0501234567",email:"m@example.com",
      gender:"m",nationality:"مصر",marital_status:"married",birth_date:"1998-01-01",id_type:"iqama",id_number:"2535069013",
      id_issue:"2024-07-21",id_expiry:"2027-07-18",passport_no:"A31367575",passport_expiry:"2029-08-28",
      work_permit_no:"1234567",work_permit_expiry:"2027-07-09",insurance_no:"460116299634",insurance_expiry:"2027-07-18",
      start_date:"2023-03-01",hire_date:"2023-03-01",address:"الرياض",emergency:{name:"سارة",relation:"زوجة",phone:"055"}};
    HRM.emps=[E];
    HRM.file.e1={employee:E,pay:{basic:2500,housing:500,transport:300,pay_method:"bank"},contracts:[],documents:[],status_log:[],assignments:[],reports:[]};
    HRM.emp="e1"; S.tab="hremps"; render(); return 1 })()`);
  await ev('__w(900)');
  await ev(`(function(){ var st=document.createElement("style"); st.id="_noGate"; st.textContent="#gate{display:none !important}"; document.head.appendChild(st); return 1 })()`);
  await ev('__w(300)');
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  const buf = Buffer.from(s.result.data, 'base64');
  const fp = path.join(OUT, 'shot-hrfile.png');
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, buf);
  console.log('  saved', fp, `(${Math.round(buf.length / 1024)} KB)`);
});
