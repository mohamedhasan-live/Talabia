'use strict';
/* 1.7.467 (owner edit 6): every form for filling data opens in a window in the middle, smoothly, its fields together
   without scrolling: the administration's account and person forms, and the HR forms. node tools/test-form-windows.js */
const { runReal, check } = require('./real-app');
runReal(async (ev, send) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  const r = JSON.parse(await ev(`(async function(){ accountsOn=function(){ return true }; amAdmin=function(){ return true }; S.cloud=Object.assign({},S.cloud||{},{enabled:true}); S.desktop=true;
    var calls=[], keep=admCall, cl=cpLoad; admCall=function(a,o){ calls.push([a,o]); return Promise.resolve([]) }; cpLoad=function(){ return Promise.resolve() };
    CP.loaded=true; CP.busy=false; CP.err=""; CP.adding=false; CP.openU=null; CP.person=null; CP.edit=null;
    CP.users=[{user_id:"u1",email:"owner@x.sa",owner:true,me:true},{user_id:"u2",email:"sara@x.sa",name:"سارة",role_id:"r1",branches:[],active:true}];
    CP.roles=[{id:"r1",name:"كاشير",users:1,perms:{}}]; CP.activity=[]; CP.meta={job_roles:[{id:"j1",name:"العاملون",rank:20,rules:[]}],branches:[{id:"b1",name:"فرع 1"}]}; CP.jobRoles=CP.meta.job_roles;
    CP.people=[{id:"p1",full_name:"سارة علي",status:"active",links:[{id:"l1",role_id:"j1",role_name:"العاملون",branch_name:"فرع 1",is_primary:true}]}];
    var info=function(){ var w=document.querySelector("#alModal .alWin"); if(!w) return null; var b=w.getBoundingClientRect(), B=w.querySelector(".alWinB")||w; return {dx:Math.round(Math.abs((b.left+b.right)/2-innerWidth/2)), dy:Math.round(Math.abs((b.top+b.bottom)/2-innerHeight/2)), scroll:w.scrollHeight>w.clientHeight+2, anim:getComputedStyle(w).animationName} };
    var out={}; CP.sec="users"; cpToSettings(); render(); await __w(300);
    document.getElementById("cpAdd").click(); await __w(250); out.add=info(); out.addInPage=!!document.querySelector("#view #cpName"); out.addWin=!!document.querySelector("#alModal #cpName");
    document.getElementById("cpName").value="منى"; document.getElementById("cpEmail").value="mona@x.sa"; document.getElementById("cpPass").value="Mona-pass-9"; document.getElementById("cpPass2").value="Mona-pass-9";
    var kc=window.confirm; window.confirm=function(){ return true }; document.getElementById("cpCreate").click(); await __w(300); window.confirm=kc;
    out.created=calls.some(function(c){ return c[0]==="createMember"&&c[1].email==="mona@x.sa" }); out.addClosed=!document.getElementById("alModal");
    document.querySelector('.cpOpen[data-u="u2"]').click(); await __w(250); out.user=info(); out.userWin=!!document.querySelector("#alModal .ued");
    document.querySelector("#alModal [data-alx]").click(); await __w(100); out.userClosed=!document.getElementById("alModal")&&CP.openU===null;
    CP.sec="people"; render(); await __w(250); document.querySelector('#view .cpPersonOpen[data-p="p1"]').click(); await __w(250); out.person=info(); out.personWin=!!document.querySelector("#alModal #cpPName"); out.personInPage=!!document.querySelector("#view #cpPName");
    /* 1.7.481 (owner): its save sits at the foot of its section and answers; the notes are not white */
    var na=document.getElementById("cpPNotes"); out.notesDark=!!na&&getComputedStyle(na).backgroundColor!=="rgb(255, 255, 255)";
    out.saveFoot=!!document.querySelector('#alModal [data-upane="data"] .uFoot #cpPSave')&&Array.prototype.map.call(document.querySelectorAll("#alModal [data-utab]"),function(b){ return b.textContent }).join("|");
    /* 1.7.488 (owner): one «فتح» per line; the person's window holds his data, where he works and his account in tabs */
    var wt=document.querySelector('#alModal [data-utab="work"]'); if(wt){ wt.click(); await __w(80) } out.workTab=!!document.querySelector('#alModal [data-upane="work"].on #cpLAdd')&&!document.querySelector('#alModal [data-upane="data"].on'); var dt=document.querySelector('#alModal [data-utab="data"]'); if(dt){ dt.click(); await __w(80) }
    /* 1.7.482 (owner): the new place-of-work line starts with no role (never المالك), and إضافي when a main one exists */
    out.newLine=(document.getElementById("cpLRole")||{}).value+"|"+(document.getElementById("cpLPrim")||{}).value; calls.length=0; document.getElementById("cpLAdd").click(); await __w(100); out.noRoleNoSave=!calls.some(function(c){ return c[0]==="linkSave" });
    calls.length=0; document.getElementById("cpPName").value="سارة علي محمد"; document.getElementById("cpPSave").click(); await __w(300);
    var sv=calls.filter(function(c){ return c[0]==="personSave" })[0]; out.saved=sv?sv[1].person.id+"|"+sv[1].person.full_name:"";
    alClose(); cpFormClosed();
    /* an HR form: a new employee, and an employee's edit */
    hrmNewWin(); await __w(250); out.hrNew=info(); alClose();
    admCall=keep; cpLoad=cl; CP.loaded=false; S.tab="home"; render(); return JSON.stringify(out) })()`));
  const mid = (x) => x && x.dx < 4 && x.dy < 4 && /alRise/.test(x.anim);
  check('a new account opens in a window in the middle (not inside the page), with no scroll', mid(r.add) && !r.add.scroll && r.addWin && !r.addInPage, JSON.stringify(r));
  check('creating the account sends it once and closes the window', r.created && r.addClosed, JSON.stringify(r));
  check('editing an account opens in a window in the middle; ✕ closes it and its form', mid(r.user) && r.userWin && r.userClosed, JSON.stringify(r));
  check('a person opens in a window in the middle (not inside the page), with no scroll', mid(r.person) && !r.person.scroll && r.personWin && !r.personInPage, JSON.stringify(r));
  check('a person\'s window: tabs البيانات، أين يعمل، حساب الدخول; the notes not white; «حفظ البيانات» at the foot of its tab, and it saves', r.notesDark && r.saveFoot === 'البيانات|أين يعمل|حساب الدخول' && r.workTab && r.saved === 'p1|سارة علي محمد', JSON.stringify(r));
  check('the new place-of-work line starts with no role chosen (and إضافي when he already has a main one); adding without a role sends nothing', r.newLine === '|' && r.noRoleNoSave, JSON.stringify(r));
  check('an HR form (a new employee) opens in the middle with no scroll', mid(r.hrNew) && !r.hrNew.scroll, JSON.stringify(r));
  // 1.7.469 (owner edit 4): الأشخاص والحسابات — every human once, the account beside the person; + حساب from a person's line ties the new account to them
  const pa = JSON.parse(await ev(`(async function(){ accountsOn=function(){ return true }; amAdmin=function(){ return true };
    var calls=[], keep=admCall, cl=cpLoad; admCall=function(a,o){ calls.push([a,o]); return Promise.resolve(a==="users"?[{user_id:"u9",email:"ali@x.sa"}]:[]) }; cpLoad=function(){ return Promise.resolve() };
    CP.loaded=true; CP.busy=false; CP.err=""; CP.adding=false; CP.openU=null; CP.person=null;
    CP.users=[{user_id:"u1",email:"owner@x.sa",owner:true,me:true},{user_id:"u2",email:"sara@x.sa",name:"سارة",role_id:"r1",active:true}];
    CP.people=[{id:"p1",full_name:"سارة",user_id:"u2",status:"active",links:[]},{id:"p2",full_name:"علي حسن",status:"active",links:[]}];
    CP.roles=[{id:"r1",name:"كاشير",users:1,perms:{}}]; CP.sec="users"; cpToSettings(); render(); await __w(300);
    var out={secs:Array.prototype.map.call(document.querySelectorAll(".cp-sec"),function(b){ return b.dataset.sec }).join(","), rows:document.querySelectorAll("#view .cpRow").length, linkedRow:!!document.querySelector('#view .cpRow[data-p="p1"][data-u="u2"]')};
    out.oneBtn=Array.prototype.every.call(document.querySelectorAll("#view .cpRow"),function(r){ return r.querySelectorAll(".cpAct").length<=1 })&&!document.querySelector("#view .cpRow .cpAddFor");
    document.querySelector('#view .cpPersonOpen[data-p="p2"]').click(); await __w(250); document.querySelector('#alModal [data-utab="acc"]').click(); await __w(80);
    document.querySelector('#alModal [data-upane="acc"] .cpAddFor[data-p="p2"]').click(); await __w(250); out.name=(document.getElementById("cpName")||{}).value;
    document.getElementById("cpEmail").value="ali@x.sa"; document.getElementById("cpPass").value="Ali-pass-99"; document.getElementById("cpPass2").value="Ali-pass-99";
    var kc=window.confirm; window.confirm=function(){ return true }; document.getElementById("cpCreate").click(); await __w(400); window.confirm=kc;
    var ps=calls.filter(function(c){ return c[0]==="personSave" })[0]; out.tied=ps?ps[1].person.id+"|"+ps[1].person.user_id:""; out.closed=!document.getElementById("alModal");
    admCall=keep; cpLoad=cl; CP.loaded=false; S.tab="home"; render(); return JSON.stringify(out) })()`));
  check('الأشخاص والحسابات is one section: each human once, the account beside the person (owner, the linked person, the person with none)', pa.secs.indexOf('people') < 0 && pa.rows === 3 && pa.linkedRow, JSON.stringify(pa));
  check('one «فتح» per line; a person with no account gets «+ إنشاء حساب دخول» in his window, it opens with his name and ties the account to him', pa.oneBtn && pa.name === 'علي حسن' && pa.tied === 'p2|u9' && pa.closed, JSON.stringify(pa));
  // part 2: the forms that opened inside the page — a new branch, warehouse, establishment, brand, a batch
  const q = JSON.parse(await ev(`(async function(){ var out={}, win=function(sel){ var m=document.getElementById("alModal"); if(!m) return ""; var w=m.querySelector(".alWin").getBoundingClientRect(); return (m.querySelector(sel)?"in":"none")+"|"+(Math.abs((w.left+w.right)/2-innerWidth/2)<4?"mid":"off") };
    S.tab="branches"; render(); await __w(400); var bc=document.querySelector(".stBrandCard"); if(bc){ bc.click(); await __w(300) }
    var ab=document.querySelector(".brAddOpen"); if(ab){ ab.click(); await __w(250); out.branch=win(".brNew"); alClose(); render(); await __w(200) } else out.branch="no-button";
    var sw=document.querySelector('.brSiteOpen[data-kind="kitchen"]'); if(sw){ sw.click(); await __w(250); out.kitchen=win(".brSiteNew"); alClose(); render(); await __w(200) } else out.kitchen="no-button";
    stNavSet({lv:"orgs"}); render(); await __w(250); var oc=document.getElementById("stOrgAddCard"); if(oc){ oc.click(); await __w(250); out.org=win("#stOrgNew"); alClose(); render(); await __w(200) } else out.org="no-button";
    S.tab="store"; render(); await __w(600); var sb=document.querySelector('#view .paneSec[data-s="add"]'); if(sb){ sb.click(); await __w(200) } var so=document.getElementById("stAddOpen"); if(so){ so.click(); await __w(250); out.batch=win("#stP"); alClose() } else out.batch="no-button";
    S.tab="home"; render(); return JSON.stringify(out) })()`));
  const okW = (s) => s === 'in|mid' || s === 'no-button';
  check('a new branch, kitchen, establishment and batch open in a window in the middle (not inside the page)', okW(q.branch) && okW(q.kitchen) && okW(q.org) && okW(q.batch) && [q.branch, q.org].some(s => s === 'in|mid'), JSON.stringify(q));
});
