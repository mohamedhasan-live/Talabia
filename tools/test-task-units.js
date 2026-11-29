'use strict';
/* 1.7.471 (owner edit 7): a task goes to a department or a group of الأقسام والمجموعات. The page answers the task form's
   'org' call with each unit and the accounts of its people; the form shows a button per unit that fills the assignees.
   node tools/test-task-units.js */
const { runReal, check } = require('./real-app');
runReal(async (ev, send) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  const w = (ms) => `new Promise(function(r){ var t=Date.now(); (function k(){ Date.now()-t>=${ms}?r():Promise.resolve().then(function(){ setTimeout(k,0) }) })() })`;
  // 1) the page's answer, from a structure given here
  const a = JSON.parse(await ev(`(async function(){ var keepR=hrmRpc, keepC=orgCan, keepO=ORG.data, keepE=HRM.emps; orgCan=function(){ return true }; ORG.data=null; HRM.emps=null;
    var tree={departments:[{id:"d1",name:"المطبخ"},{id:"d2",name:"الصيانة"}],heads:[],groups:[{id:"g1",name:"الكاشير",active:true,members:[{person_id:"p1",excluded:false},{person_id:"p2",excluded:true}]},{id:"g2",name:"قديمة",active:false,members:[{person_id:"p1"}]}],
      people:[{person_id:"p1",employee_id:"e1",department_id:"d1"},{person_id:"p2",employee_id:"e2",department_id:"d1"},{person_id:"p3",employee_id:"e3",department_id:"d2"}]};
    var emps=[{id:"e1",user_id:"u1",status:"active"},{id:"e2",user_id:"u2",status:"active"},{id:"e3",user_id:null,status:"active"}];
    hrmRpc=function(fn){ return Promise.resolve({ok:true,data:fn==="platform_org_tree"?tree:fn==="platform_hr_list"?emps:null}) };
    var r=await tskOrg(); orgCan=function(){ return false }; var none=tskOrg();
    hrmRpc=keepR; orgCan=keepC; ORG.data=keepO; HRM.emps=keepE; return JSON.stringify({r:r,none:none}) })()`));
  check('the answer has each department and group with the accounts of its people; a taken-out member, an inactive group and a unit with no account are left out',
    JSON.stringify(a.r) === JSON.stringify({ departments: [{ id: 'd1', name: 'المطبخ', userIds: ['u1', 'u2'] }], groups: [{ id: 'g1', name: 'الكاشير', userIds: ['u1'] }] }), JSON.stringify(a));
  check('without the right to see the structure there is no answer', a.none === null, JSON.stringify(a));
  // 2) the built task module carries the field and asks the page for the structure (the form itself needs the cloud sign-in)
  const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..', 'src', 'tasks', 'assets');
  const js = fs.readdirSync(dir).filter((f) => /^index-.*\.js$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
  check('the task form in the built module has إسناد إلى قسم أو مجموعة, a button per unit, and asks the page for "org"', js.includes('إسناد إلى قسم أو مجموعة') && js.includes('data-tal-unit') && /\([`"']org[`"']\)/.test(js), '');
});