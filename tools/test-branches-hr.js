'use strict';
/* PLAN.md stage 6: every branch on this computer opens the HR screens with no page error (slow, run on its own:
   a change of branch redraws that branch's forecasts). node tools/test-branches-hr.js */
const { runReal, check } = require('./real-app');
runReal(async (ev) => {
  const r = JSON.parse(await ev(`(async function(){ var errs=[], onErr=function(e){ errs.push(String(e.message||e)) }; window.addEventListener("error",onErr);
    var br0=S.branchId, B=branchList(), done=[]; accountsOn=function(){ return true }; S.desktop=true;
    if(!window.desktop) window.desktop={}; var keep=hrmRpc; hrmRpc=function(){ return Promise.resolve({ok:true,data:[]}) };
    for(var i=0;i<B.length;i++){ S.branchId=B[i].id; S.tab="hrhome"; render(); await __w(40); S.tab="hremps"; render(); await __w(40); done.push(B[i].name) }
    S.branchId=br0; render(); hrmRpc=keep; window.removeEventListener("error",onErr); return JSON.stringify({branches:done.length,errs:errs}) })()`));
  check('every branch draws the HR front page and the employees list with no page error (' + r.branches + ' branches)', r.branches >= 1 && r.errs.length === 0, JSON.stringify(r));
});
