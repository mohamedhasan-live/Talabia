'use strict';
/*
 * The central people source (1.7.448): the users screen as the one place for a person, their
 * job role, their branch links and their direct manager — shown, edited and handed to the server
 * with the right call. The database side is supabase-people-core.sql (guarded by tp_can), tested in
 * the project's database checks; this checks the screen against a stand-in server.
 *   node tools/test-people.js
 */
const { runReal, check } = require('./real-app');
runReal(async (ev) => {
  const J = (x) => JSON.stringify(x);
  const r = JSON.parse(await ev(`(async function(){
    accountsOn=function(){ return true }; S.desktop=true; amAdmin=function(){ return true }; canAdm=function(){ return true };
    S.tab="setup"; var calls=window.__pcalls=[];
    var people=[
      {id:"p1",full_name:"مدير الفرع",status:"active",employment_type:"full",user_id:"u1",account_active:true,account_email:"mgr@talabia.sa",
       links:[{id:"l1",active:true,is_primary:true,role_id:"job-branch-manager",role_name:"مدير فرع",branch_id:"b1",branch_name:"فرع النرجس",source:"auto",status:"ok",manager_person_id:null,manager_name:""}]},
      {id:"p2",full_name:"عامل النرجس",status:"active",employment_type:"full",
       links:[{id:"l2",active:true,is_primary:true,role_id:"job-worker",role_name:"عامل",branch_id:"b1",branch_name:"فرع النرجس",source:"auto",status:"ok",manager_person_id:"p1",manager_name:"مدير الفرع"}]},
      {id:"p3",full_name:"كاشير الحمراء",status:"active",employment_type:"part",
       links:[{id:"l3",active:true,is_primary:true,role_id:"job-cashier",role_name:"كاشير",branch_id:"b2",branch_name:"فرع الحمراء",source:"auto",status:"needs_review",manager_person_id:null,manager_name:""}]}
    ];
    var meta={job_roles:[{id:"job-worker",name:"عامل",rank:20},{id:"job-cashier",name:"كاشير",rank:40},{id:"job-branch-manager",name:"مدير فرع",rank:60}],
              branches:[{id:"b1",name:"فرع النرجس",brand:"caneles"},{id:"b2",name:"فرع الحمراء",brand:"caneles"}]};
    CP.people=people; CP.meta=meta; CP.roles=[]; CP.activity=[]; CP.users=[]; CP.loaded=true; CP.sec="people"; CP.pQ=""; CP.person=null; CP.linkEdit=null; CP.tree=undefined;
    admCall=function(op,o){ calls.push([op,o]); var R={people:people,peopleMeta:meta,orgTree:people,personSave:{id:"p9"},linkSave:{ok:true},supervise:{ok:true}};
      return Promise.resolve(R[op]!==undefined?R[op]:{ok:true}) };
    var panel=function(){ var v=document.getElementById("view"); v.innerHTML=renderAdminPanel(); };
    var out={}; panel(); await __w(200);
    out.secs=Array.prototype.map.call(document.querySelectorAll("#view .cp-sec"),function(b){return b.dataset.sec});
    out.permKeys=(PERM_GROUPS.filter(function(g){return /الأشخاص/.test(g.title)})[0]||{items:[]}).items.map(function(i){return i[0]});
    /* the people list */
    out.rows=document.querySelectorAll("#view .urow[data-p]").length;
    out.firstManager=(document.querySelector('#view .urow[data-p="p2"]')||{}).textContent||"";
    /* the person editor and its save */
    document.querySelector('#view .cpPersonOpen[data-p="p2"]').click(); await __w(150); panel(); await __w(120);
    var nm=document.getElementById("cpPName"); out.editorOpen=!!nm;
    if(nm){ nm.value="عامل النرجس محمد"; document.getElementById("cpPPhone").value="0500000000" }
    calls.length=0; var sv=document.getElementById("cpPSave"); if(sv) sv.click(); await __w(200);
    out.save=(calls.filter(function(c){return c[0]==="personSave"})[0]||[])[1];
    /* a new branch link for the same person */
    CP.person=people[1]; panel(); await __w(120);
    var br=document.getElementById("cpLBranch"), rl=document.getElementById("cpLRole");
    if(br) br.value="b2"; if(rl) rl.value="job-cashier";
    calls.length=0; var add=document.getElementById("cpLAdd"); if(add) add.click(); await __w(200);
    out.link=(calls.filter(function(c){return c[0]==="linkSave"})[0]||[])[1];
    /* supervision: manual, then back to automatic, then cleared */
    CP.person=people[1]; panel(); await __w(120);
    document.querySelector('#view .cpLinkEdit[data-l="l2"]').click(); await __w(150); panel(); await __w(120);
    out.supOpts=Array.prototype.map.call(document.querySelectorAll("#cpSupPick option"),function(o){return o.value});
    var pick=document.getElementById("cpSupPick"); if(pick) pick.value="p1";
    calls.length=0;
    var press=async function(id,val){ panel(); await __w(80); if(val){ var s=document.getElementById("cpSupPick"); if(s) s.value=val }
      var x=document.getElementById(id); if(x) x.click(); await __w(150) };
    await press("cpSupSave","p1"); await press("cpSupAuto"); await press("cpSupClear");
    out.sup=calls.filter(function(c){return c[0]==="supervise"}).map(function(c){return [c[1].mode,c[1].manager,c[1].link]});
    /* the management tree */
    CP.sec="org"; CP.person=null; panel(); await __w(200);
    out.nodes=document.querySelectorAll("#view .cpTNode").length;
    out.child=(function(){ var n=document.querySelector('#view .cpTNode[data-p="p2"]'); return n?n.getAttribute("style"):"" })();
    out.review=/يحتاج مراجعة/.test((document.querySelector('#view .cpOrgSection, #view')||{}).textContent||"");
    out.toggle=!!document.getElementById("cpTreeToggle");
    /* the chain is independent of the role order: rules are shown */
    out.rules=/قواعد التبعية/.test((document.getElementById("view")||{}).textContent||"");
    return JSON.stringify(out) })()`));
  check('the users screen has the five sections, including الأشخاص and الهيكل الإداري', ['users', 'roles', 'people', 'org', 'log'].every(k => r.secs.indexOf(k) >= 0), J(r.secs));
  check('the people permissions are grantable through the same role editor', ['people.view', 'people.edit', 'people.link', 'people.supervise', 'org.view', 'org.edit'].every(k => r.permKeys.indexOf(k) >= 0), J(r.permKeys));
  check('the people list draws every person, with their direct manager', r.rows === 3 && /مدير الفرع/.test(r.firstManager), J(r));
  check('opening a person shows the editor filled from the same record', r.editorOpen === true, J(r));
  check('saving sends the one person record (name, phone, no duplicate account fields)', r.save && r.save.person && r.save.person.id === 'p2' && r.save.person.full_name === 'عامل النرجس محمد' && r.save.person.phone === '0500000000', J(r.save));
  check('a branch link sends the person, the branch and the job role of that branch', r.link && r.link.link && r.link.link.person_id === 'p2' && r.link.link.branch_id === 'b2' && r.link.link.role_id === 'job-cashier', J(r.link));
  check('supervision offers the other people, and sends manual, auto and clear', r.supOpts.indexOf('p1') >= 0 && J(r.sup) === J([['manual', 'p1', 'l2'], ['auto', null, 'l2'], ['clear', null, 'l2']]), J(r.sup));
  check('the management tree draws everyone, indents a report under its manager, and marks what needs review', r.nodes === 3 && /margin-inline-start:20px/.test(r.child) && r.review === true, J(r));
  check('the tree can be folded, and the dependency rules are on the same screen', r.toggle === true && r.rules === true, J(r));
});
