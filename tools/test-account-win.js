'use strict';
/* 1.7.479 (owner: "the mess and the crowding"): the account windows — sections, the reach as one choice, branch chips per
   brand with «الكل», the account's actions apart; nothing scrolls on a laptop screen. node tools/test-account-win.js */
const { runReal, check } = require('./real-app');
runReal(async (ev, send) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  const r = JSON.parse(await ev(`(async function(){ accountsOn=function(){ return true }; amAdmin=function(){ return true }; var kc=canAdm; canAdm=function(){ return true };
    CP.roles=[{id:"r1",name:"مدير فروع"}]; CP.draft={}; var B=branchList(); CP.scopes={u1:{scope:"branches",brands:[]}};
    var u={user_id:"u1",name:"محمود",email:"m@x.sa",role_id:"r1",branches:[B[0].id],active:true}, o={};
    alOpen("تعديل محمود",'<div class="cpWinForm">'+cpUserEditor(u)+'</div>'); var m=document.getElementById("alModal"); m.classList.add("cpFormModal"); await __w(300);
    var w=m.querySelector(".alWin"); o.noScroll=w.scrollHeight<=w.clientHeight+2; o.secs=Array.prototype.map.call(m.querySelectorAll(".uSecT"),function(x){ return x.textContent }).join("|");
    o.seg=m.querySelectorAll(".admSeg .admScope").length; o.cards=m.querySelectorAll(".admBrs .bgrp").length; o.chips=m.querySelectorAll(".admChip .admBr").length===B.length;
    var g=m.querySelector(".admBr").closest(".bgrp"), all=g.querySelector(".admBrAll"); all.click(); await __w(50);
    var inG=Array.prototype.map.call(g.querySelectorAll(".admBr"),function(x){ return x.value }); o.allOn=inG.every(function(v){ return (CP.draft.u1&&CP.draft.u1.branches||[]).indexOf(v)>=0 })&&all.textContent==="إلغاء الكل";
    all.click(); await __w(50); o.allOff=inG.every(function(v){ return (CP.draft.u1.branches||[]).indexOf(v)<0 });
    o.foot=!!m.querySelector(".uFoot .cpSave")&&!!m.querySelector(".uSecAct .cpDel")&&!!m.querySelector(".uSecAct .cpPw");
    alClose(); alOpen("مستخدم جديد",cpAddFormHtml()); m=document.getElementById("alModal"); m.classList.add("cpFormModal"); await __w(300); w=m.querySelector(".alWin");
    o.newOk=w.scrollHeight<=w.clientHeight+2&&!!document.getElementById("cpEmail")&&!!document.getElementById("cpPass2")&&m.querySelectorAll(".uSecT").length===3;
    alClose(); canAdm=kc; CP.draft={}; return JSON.stringify(o) })()`));
  check('an account opens in sections (الحساب، الفروع التي يراها، إجراءات الحساب), with the save at its foot, and nothing scrolls on a laptop screen', r.noScroll && r.secs === 'الحساب|الفروع التي يراها|إجراءات الحساب' && r.foot, JSON.stringify(r));
  check('the reach is one choice of three, and every brand is a card of its branches as chips', r.seg === 3 && r.cards > 0 && r.chips, JSON.stringify(r));
  check('a brand\'s «الكل» ticks all its branches into what is saved, and a second press takes them off', r.allOn && r.allOff, JSON.stringify(r));
  check('a new account: الحساب، الدخول، الفروع, with no scrolling', r.newOk, JSON.stringify(r));
});
