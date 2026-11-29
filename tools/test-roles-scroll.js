'use strict';
/* 1.7.465 (owner: "no scrolling"): the roles are cards on one screen; a card opens one window with every permission of
   the role laid out at once (no scrolling at 1920×1000); ticks and save work in it. node tools/test-roles-scroll.js */
const { runReal, check } = require('./real-app');
runReal(async (ev, send) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1000, deviceScaleFactor: 1, mobile: false });
  const r = JSON.parse(await ev(`(async function(){ accountsOn=function(){ return true }; amAdmin=function(){ return true }; S.cloud=Object.assign({},S.cloud||{},{enabled:true});
    var P=function(o){ var r={}; o.forEach(function(k){ r[k]=true }); return r }, R=[]; for(var i=0;i<12;i++) R.push({id:"r"+i,name:"دور "+(i+1),users:i%3,perms:P(["view.order","hr.view"])});
    var calls=[], keep=admCall, cl=cpLoad; admCall=function(a,o){ calls.push([a,o]); return Promise.resolve([]) }; cpLoad=function(){};
    CP.loaded=true; CP.busy=false; CP.err=""; CP.edit=null; CP.users=[]; CP.people=[]; CP.activity=[]; CP.meta={job_roles:[],branches:[]}; CP.roles=R; CP.sec="roles";
    cpToSettings(); render(); await __w(300); window.scrollTo(0,0); var out={};
    out.cards=document.querySelectorAll(".rlCard[data-rsel]").length; var last=document.querySelectorAll(".rlCard")[11]; out.cardsFit=!!last&&last.getBoundingClientRect().bottom<=window.innerHeight+400;
    document.querySelector('.rlCard[data-rsel="r3"]').click(); await __w(300);
    var G=document.querySelector("#alModal .rlMain"), N=document.querySelectorAll("#alModal .rlNavI"), Pn=document.querySelector("#alModal .rlPane"); out.win=!!G&&N.length===document.querySelectorAll("#alModal .rlG").length&&N.length>5; out.perms=document.querySelectorAll("#alModal .rlP .cpPerm").length; out.tall=[]; for(var ni=0;ni<N.length;ni++){ N[ni].click(); await __w(20); if(!(Pn.scrollHeight<=Pn.clientHeight+2)) out.tall.push(N[ni].dataset.rlnav+":"+Pn.scrollHeight+">"+Pn.clientHeight) } out.noScroll=!!Pn&&!out.tall.length&&document.querySelectorAll("#alModal .rlG.on").length===1; N[0].click(); await __w(20);
    out.name=(document.getElementById("cpRoleName")||{}).value; out.saveOff=document.getElementById("cpRoleSave").disabled;
    var x=document.querySelector('#alModal .cpPerm[value="view.stats"]'); x.click(); await __w(50); out.saveOn=!document.getElementById("cpRoleSave").disabled;
    out.cnt=(document.querySelector("#alModal .rlCnt .num")||{}).textContent;
    document.getElementById("cpRoleSave").click(); await __w(200); var s=calls.filter(function(c){ return c[0]==="saveRole" })[0]; out.sent=s?s[1].id+"|"+Object.keys(s[1].perms).sort().join(","):""; out.closed=!document.getElementById("alModal");
    admCall=keep; cpLoad=cl; CP.loaded=false; S.tab="home"; render(); return JSON.stringify(out) })()`));
  check('the roles are cards on one screen', r.cards === 12 && r.cardsFit, JSON.stringify(r));
  check('a card opens one window: the groups listed on one side, the chosen group\'s permissions on the other, every group without scrolling', r.win && r.perms > 100 && r.noScroll, JSON.stringify(r));
  check('the window shows the role\'s name; save waits for a change, the count follows the ticks', r.name === 'دور 4' && r.saveOff && r.saveOn && r.cnt === '3', JSON.stringify(r));
  check('save sends the role with its ticks and closes the window', r.sent === 'r3|hr.view,view.order,view.stats' && r.closed, JSON.stringify(r));
});
