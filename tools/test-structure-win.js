'use strict';
/* 1.7.464 (owner): in the management chain, تعديل, حدد من يتبعه, ابدأ بأول قاعدة and + دور وظيفي open a window over the
   page (it fades in), the page does not jump or redraw; the window saves through the same calls. node tools/test-structure-win.js */
const { runReal, check } = require('./real-app');
runReal(async (ev, send) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const r = JSON.parse(await ev(`(async function(){ accountsOn=function(){ return true }; amAdmin=function(){ return true }; S.cloud=Object.assign({},S.cloud||{},{enabled:true});
    var calls=[]; if(!window.desktop) window.desktop={}; var keep=admCall; admCall=function(a,o){ calls.push([a,o]); return Promise.resolve([]) };
    var J=[]; ["المالك","مدير الفرع","العاملون","محاسب","كاشير","مشرف"].forEach(function(n,i){ J.push({id:"j"+i,name:n,rank:100-i*10,rules:[]}) });
    var seed=async function(){ cpLoad=function(){}; CP.loaded=true; CP.busy=false; CP.err=""; CP.users=[{user_id:"u1",email:"owner@x.sa",owner:true}]; CP.roles=[]; CP.activity=[]; CP.meta={job_roles:J,branches:[]}; CP.jobRoles=J; CP.newRule=null;
      CP.people=[{id:"p1",full_name:"owner@x.sa",account_email:"owner@x.sa",user_id:"u1",status:"active",links:[{id:"l1",role_id:"j0",role_name:"المالك",is_primary:true}]}];
      CP.sec="org"; cpToSettings(); render(); await __w(300); render(); await __w(600) };   /* the settings page settles (a late redraw of its notes) before the page is measured */
    var cpLoad0=cpLoad; await seed(); window.scrollTo(0,400); await __w(50);
    var out={}, y=window.scrollY, html0=document.getElementById("view").innerHTML.length, pr=window.prompt, asked=0; window.prompt=function(){ asked++; return null };
    out.owner=/المالك/.test((document.querySelector(".cpRoleT tbody tr td:nth-child(3)")||{}).textContent||"") && !/owner/.test((document.querySelector(".cpRoleT")||{}).textContent||"");
    document.querySelector('.cpRuleFor[data-r="j2"]').click(); await __w(80);
    out.win=!!document.querySelector("#alModal #cpRuleF"); out.pre=(document.querySelector('#cpRuleF select[name="role"]')||{}).value; out.y=window.scrollY===y||document.documentElement.classList.contains("alLock"); out.same=document.getElementById("view").innerHTML.length===html0;
    out.anim=getComputedStyle(document.querySelector("#alModal .alWin")).animationName;
    var f=document.getElementById("cpRuleF"); f.elements.mgr.value="j1"; f.dispatchEvent(new Event("submit",{cancelable:true,bubbles:true})); await __w(150);
    var rs=calls.filter(function(c){ return c[0]==="ruleSave" })[0]; out.sent=rs?rs[1].rule.role_id+">"+rs[1].rule.manager_role_id+"|"+rs[1].rule.scope:""; out.closed=!document.getElementById("alModal");
    await seed(); document.getElementById("cpJobNew").click(); await __w(80); out.job=!!document.querySelector("#alModal #cpJobF"); out.asked=asked; alClose();
    document.querySelector('.cpJobEd[data-r="j3"]').click(); await __w(80); var jf=document.getElementById("cpJobF"); out.edit=jf&&jf.elements.nm.value==="محاسب";
    jf.elements.rk.value="57"; jf.dispatchEvent(new Event("submit",{cancelable:true,bubbles:true})); await __w(150); var js=calls.filter(function(c){ return c[0]==="jobSave" })[0]; out.jsent=js?js[1].role.id+"|"+js[1].role.rank:"";
    window.prompt=pr; admCall=keep; alClose(); cpLoad=cpLoad0; CP.loaded=false; S.tab="home"; render(); return JSON.stringify(out) })()`));
  check('the person saved under the owner\'s e-mail reads as المالك, no e-mail in the table', r.owner, JSON.stringify(r));
  check('حدد من يتبعه opens a window over the page, its role chosen, with no redraw and no jump', r.win && r.pre === 'j2' && r.same && r.y, JSON.stringify(r));
  check('the window fades in (an opening motion)', /alRise/.test(r.anim), JSON.stringify(r));
  check('saving the rule sends it once and closes the window', r.sent === 'j2>j1|branch' && r.closed, JSON.stringify(r));
  check('+ دور وظيفي opens the same kind of window (no browser prompt); تعديل opens it filled and saves the change', r.job && r.asked === 0 && r.edit && r.jsent === 'j3|57', JSON.stringify(r));
});
