'use strict';
/*
 * The home page (owner, 1.7.312): the app opens on it; a card per screen the account may open (icon, live number, name);
 * a press opens the screen; every other screen has «الرئيسية» before «رجوع» in its path; the side menu keeps one section open.
 *   node tools/test-home.js [outdir for a picture]
 */
const { runReal, check } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '';
runReal(async (ev, send) => {
  const r = JSON.parse(await ev(`(async function(){ var start=S.tab; S.tab="home"; render(); await __w(400);
    var cards=Array.prototype.map.call(document.querySelectorAll("#view .homeCard"),function(c){ return {t:c.dataset.home, n:(c.querySelector(".homeN")||{}).textContent||"", ic:!!c.querySelector(".homeIc svg"), act:!!SCREEN_ACTION[c.dataset.home], bg:getComputedStyle(c.querySelector(".homeIc")).backgroundImage+"|"+getComputedStyle(c.querySelector(".homeIc")).backgroundColor+"|"+getComputedStyle(c.querySelector(".homeIc")).boxShadow, name:(c.querySelector(".homeT")||{}).textContent} });
    var shown=Array.prototype.filter.call(document.querySelectorAll("#tabs button[data-tab]"),function(b){ return !b.hidden&&b.dataset.tab!=="home" }).map(function(b){ return b.dataset.tab });
    var o=document.querySelector('#view .homeCard[data-home="order"]'); if(o) o.click(); await __w(400); var went=S.tab;
    var home=document.querySelector("#view > .appCrumbs [data-cr=home]"), back=document.querySelector("#view > .appCrumbs [data-cr=back]"), firstIsHome=!!(home&&(!back||home.compareDocumentPosition(back)&Node.DOCUMENT_POSITION_FOLLOWING));
    var anyHome=!!document.querySelector("#view [data-cr=home]"); S.tab="home"; render(); await __w(300);
    return JSON.stringify({start:start, cards:cards, shown:shown, went:went, firstIsHome:firstIsHome, anyHome:anyHome, back:S.tab, crumbOnHome:!!document.querySelector("#view > .appCrumbs")}) })()`));
  check('the app opens on its home page', r.start === 'home', JSON.stringify(r.start));
  // 1.7.333 (owner): a screen opens at its top, nothing under the header
  const top = JSON.parse(await ev('(async function(){ S.tab="items"; render(); await __w(200); window.scrollTo(0,400); await __w(100); var b=document.querySelector("#view [data-cr=home], #view .anHome"); S.tab="home"; render(); await __w(300); var c=document.querySelector("#view .homeCard"), h=document.querySelector("header.top"); return JSON.stringify({y:scrollY, cardTop:Math.round(c.getBoundingClientRect().top), hdr:Math.round(h.getBoundingClientRect().bottom)}) })()'));
  check('a screen opens at its top: the first cards sit below the header, whole', top.y === 0 && top.cardTop >= top.hdr, JSON.stringify(top));
  check('a card for every screen the account may open, each with its icon and name', r.cards.length === r.shown.filter(s => s !== 'adminhome' && s !== 'opshome').length && r.cards.every(c => c.ic && c.name), JSON.stringify({ cards: r.cards.map(c => c.t), shown: r.shown }));
  check('a number only on a screen with something waiting for action (1.7.316), never a zero', r.cards.every(c => !c.n || (c.act && /^[1-9]/.test(c.n.replace(/[^\d]/g, ''))) ) && r.cards.some(c => c.n), JSON.stringify(r.cards.map(c => [c.t, c.n])));
  check('the icon stands alone: no circle, no glow (1.7.316)', r.cards.every(c => /^none\|rgba\(0, 0, 0, 0\)\|none$/.test(c.bg)), JSON.stringify(r.cards[0] && r.cards[0].bg));
  check('a press on a card opens its screen', r.went === 'order', r.went);
  check('no home button in any path (1.7.345: the home page is the first section of the bar); none on the home page', !r.anyHome && !r.crumbOnHome, JSON.stringify(r));
  const sb1 = JSON.parse(await ev(`(async function(){ if(window.sbOpen) sbOpen(true); await __w(300); var names=Array.prototype.map.call(document.querySelectorAll("#sideTabs .sbGrp, #sideTabs .sbTab"),function(x){ return x.textContent.trim() }); var homes=names.filter(function(n){ return n==="الرئيسية" }).length; var dup=Array.prototype.filter.call(document.querySelectorAll("#sideTabs .sbGrp"),function(g){ var b=g.nextElementSibling, t=b?b.querySelectorAll(".sbTab"):[]; return t.length===1&&t[0].textContent.trim()===g.textContent.trim() }).length; sbOpen(false); return JSON.stringify({homes:homes, dup:dup}) })()`));
  check('the side menu names each one-screen section once (no heading with the same line under it)', sb1.homes === 1 && sb1.dup === 0, JSON.stringify(sb1));
  if (OUT) { await ev('(function(){ S.tab="home"; render(); return 1 })()'); await ev('__w(500)'); const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, 'home.png'), Buffer.from(s.result.data, 'base64')); }
  // 1.7.313 (owner): the analysis path starts with its section, then the screen (never the structure's «المنشآت»)
  const an = JSON.parse(await ev(`(async function(){ S.tab="stats"; render(); await __w(600); var ests=anEsts(); if(ests[0]) anGo({lv:"est",est:ests[0].id}); await __w(600);
    var w=Array.prototype.map.call(document.querySelectorAll("#anCrumbs ol li:not(.anSep)"),function(l){ return l.textContent.trim() });
    anGo({lv:"branch"}); await __w(900); var p=document.querySelector("#anView .paneSec:not(.on)"); if(p) p.click(); await __w(500);
    var wb=Array.prototype.map.call(document.querySelectorAll("#anCrumbs ol li:not(.anSep)"),function(l){ return l.textContent.trim() }), pt=p&&p.querySelector("b")?p.querySelector("b").textContent.trim():"";
    if(p&&p.classList.contains("on")) p.click(); await __w(300); anGo({lv:"home"}); return JSON.stringify({w:w, est:ests[0]&&ests[0].name, wb:wb, card:pt}) })()`));
  check('the analysis path reads تحليل المبيعات ← the establishment (no «المنشآت», no section before it)', an.w[0] === 'تحليل المبيعات' && an.w.indexOf('المنشآت') < 0 && an.w.indexOf('التحليل') < 0 && (!an.est || an.w[1] === an.est), JSON.stringify(an));
  check('in a branch the path ends with the card open in it', an.wb[0] === 'تحليل المبيعات' && an.wb.length >= 4 && (!an.card || an.wb[an.wb.length - 1] === an.card), JSON.stringify(an));
  // 1.7.315 (owner): رجوع one step up the path; none on a section's main screen; a section opens on its main screen
  const bk = JSON.parse(await ev(`(async function(){ var q=function(s){ return document.querySelector("#view > .appCrumbs "+s) };
    var tab=function(g){ var b=document.querySelector('#secNav .snTab[data-g="'+g+'"]'); if(b) b.click() };
    tab("admin"); await __w(500); var main=S.tab, backOnMain=!!q("[data-cr=back]");
    var setB=document.querySelector('#tabs button[data-tab="setup"]'); if(setB&&!setB.hidden) setB.click(); await __w(500); var onSet=S.tab, backOnSet=!!q("[data-cr=back]");
    var b=q("[data-cr=back]"); if(b) b.click(); await __w(500); var after=S.tab;
    if(setB&&!setB.hidden) setB.click(); await __w(400); tab("ops"); await __w(400); tab("admin"); await __w(500); var reopen=S.tab;
    return JSON.stringify({main:main, backOnMain:backOnMain, onSet:onSet, backOnSet:backOnSet, after:after, reopen:reopen}) })()`));
  check('a section opens on its main screen, with «الرئيسية» and no «رجوع»', (bk.main === 'adminhome' || bk.main === 'branches') && !bk.backOnMain, JSON.stringify(bk));
  check('another screen of the section has «رجوع», and it goes one step back: to the section\'s main screen', bk.onSet !== 'setup' || (bk.backOnSet && bk.after === bk.main), JSON.stringify(bk));
  check('leaving a section and coming back opens its main screen, not the last one visited', bk.onSet !== 'setup' || bk.reopen === bk.main, JSON.stringify(bk));
  // 1.7.388 (owner: التشغيل did not open on a home of its own): the section opens on its home, a card per screen with a live line; a card opens its screen
  const ops = JSON.parse(await ev(`(async function(){ var t=document.querySelector('#secNav .snTab[data-g="ops"]'); if(t) t.click(); await __w(500); var on=S.tab;
    var cards=Array.prototype.map.call(document.querySelectorAll("#view .admCard"),function(c){ return {s:c.dataset.adm, live:(c.querySelector(".opsLive")||{}).textContent||""} });
    var o=document.querySelector('#view .admCard[data-adm="order"]'); if(o) o.click(); await __w(500); var went=S.tab; t=document.querySelector('#secNav .snTab[data-g="ops"]'); if(t) t.click(); await __w(400);
    return JSON.stringify({on:on, cards:cards, went:went, back:S.tab}) })()`));
  check('التشغيل opens on its own home: a card for each of its screens, each with a live line', ops.on === 'opshome' && ops.cards.length >= 2 && ops.cards.every(c => c.live), JSON.stringify(ops));
  check('a card there opens its screen; the section pressed again comes back to its home', ops.went === 'order' && ops.back === 'opshome', JSON.stringify(ops));
  // 1.7.389 (owner): لوحة المتابعة opens with no tile chosen; a tile chosen there stays while it is open
  const alb = JSON.parse(await ev(`(async function(){ S.tab="expalerts"; render(); await __w(300); var t=document.querySelector("#view .alTile[data-als]"); if(!t) return JSON.stringify({none:1}); t.click(); await __w(200); var kept=AL.s;
    S.tab="order"; render(); await __w(200); S.tab="expalerts"; render(); await __w(200); return JSON.stringify({kept:kept, back:AL.s, on:!!document.querySelector("#view .alTile.on")}) })()`));
  check('لوحة المتابعة opens with no tile chosen; a tile chosen stays while it is open', alb.none || (alb.kept && alb.back === '' && !alb.on), JSON.stringify(alb));
  // 1.7.390 (owner): a batch's number sits centred right under its product's name
  const nth = JSON.parse(await ev(`(async function(){ S.tab="expalerts"; render(); await __w(300); var c=document.querySelector("#view .alNm .alNth"); if(!c) return JSON.stringify({none:1}); var b=c.parentNode.querySelector("b").getBoundingClientRect(), r=c.getBoundingClientRect();
    return JSON.stringify({dx:Math.round(Math.abs((b.left+b.right)/2-(r.left+r.right)/2)), gap:Math.round(r.top-b.bottom)}) })()`));
  check('a batch number sits centred right under the product name', nth.none || (nth.dx <= 2 && nth.gap >= 0 && nth.gap <= 10), JSON.stringify(nth));
  // 1.7.395 (owner: the label button did nothing): the tag prints the batch's expiry label, with its date after any extension
  const lab = JSON.parse(await ev(`(async function(){ S.tab="expalerts"; render(); await __w(300); var keep=window.stPrint, got=null; stPrint=function(x,w){ got={x:x,w:w,html:stLabel(x,w)} };
    try{ var b=document.querySelector("#view .alLabel"); if(!b) return JSON.stringify({none:1}); var r=(alRows()||[]).filter(function(y){ return y.e.id===b.dataset.alid })[0]; b.click(); await __w(100);
      return JSON.stringify({ok:!!got, name:got&&got.x.name, want:r&&r.p&&r.p.name, eff:got&&got.x.eff&&ymd(new Date(got.x.eff)), reff:r&&r.eff&&ymd(r.eff), hasDate:!!(got&&got.html.indexOf(r&&r.eff?ymd(r.eff).split("-").reverse().join("/"):"x")>=0)}) } finally{ stPrint=keep } })()`));
  check('the label button prints that batch\'s label, its date after any extension', lab.ok && lab.name === lab.want && lab.eff === lab.reff && lab.hasDate, JSON.stringify(lab));
  // 1.7.396 (owner): نبض السوق, a section of its own with the calendar moved into it from التشغيل; it changes no number
  const pl = JSON.parse(await ev(`(async function(){ var before=JSON.stringify(S.events)+JSON.stringify(S.cfg); var t=document.querySelector('#secNav .snTab[data-g="pulse"]'); if(t) t.click(); await __w(600);
    var r={tab:S.tab, cards:Array.prototype.map.call(document.querySelectorAll("#view .plCard .plHd b"),function(b){ return b.textContent.trim() }), cd:document.querySelectorAll("#view .plCdI").length, rev:!!document.querySelector("#view .plRev"),
      calIn:NAV_GROUP.calendar, opsHasCal:OPS_SCREENS.indexOf("calendar")>=0, same:before===JSON.stringify(S.events)+JSON.stringify(S.cfg)}; return JSON.stringify(r) })()`));
  check('نبض السوق opens on its overview: occasions, campaigns, paydays, school holidays, weather and the branch\'s events, a countdown and the review', pl.tab === 'pulse' && pl.cards.length === 7 && pl.cd >= 1 && pl.rev, JSON.stringify(pl));
  check('the calendar lives in نبض السوق now, not in التشغيل; opening it changes nothing', pl.calIn === 'pulse' && !pl.opsHasCal && pl.same, JSON.stringify(pl));
  // 1.7.320 (owner): the section «صلاحية المنتجات» lists the tracker's pages; a press opens that page; the path says the name once
  const qa0 = JSON.parse(await ev(`(async function(){ var t=document.querySelector('#secNav .snTab[data-g="qa"]'); if(!t) return JSON.stringify({none:1});
    var name=t.textContent.trim(); S.tab="expiry"; render(); return JSON.stringify({name:name}) })()`));
  for (let i = 0; i < 40 && !(await ev('!!(EXP.nav&&EXP.nav.tabs&&EXP.nav.tabs.length)')); i++) await ev('__w(200)');
  if (!qa0.none) Object.assign(qa0, JSON.parse(await ev(`(async function(){ var name='';
    secNavOpen("qa"); await __w(300); var subs=Array.prototype.map.call(document.querySelectorAll("#secNav .snPanel .snSub"),function(b){ return b.dataset.v });
    var on=document.querySelector("#secNav .snPanel .snGo.on"), bg=on?getComputedStyle(on).backgroundColor:"";
    var want=subs[1]||subs[0], b=document.querySelector('#secNav .snPanel .snSub[data-v="'+want+'"]'); if(b) b.click(); await __w(900);
    var now=(EXP.nav.tabs.filter(function(x){return x.on})[0]||{}).v, crumb=Array.prototype.map.call(document.querySelectorAll("#view > .appCrumbs ol li:not(.anSep)"),function(l){ return l.textContent.trim() });
    secNavOpen(null); S.tab="order"; render(); return JSON.stringify({subs:subs, want:want, now:now, crumb:crumb, bg:bg}) })()`)));
  const qa = qa0;
  check('the section is named «صلاحية المنتجات» and its list holds the tracker\'s pages; a press opens that page', qa.none || (qa.name === 'صلاحية المنتجات' && qa.subs.length >= 1 && qa.now === qa.want), JSON.stringify(qa));
  check('the path names it once, and the page you are on is only a quiet mark in the list (no accent ground)', qa.none || (qa.crumb.filter(x => x === 'صلاحية المنتجات').length === 1 && (!qa.bg || /rgba\(0, 0, 0, 0\)|transparent/.test(qa.bg))), JSON.stringify(qa));
  // the side menu: one section open at a time
  const acc = JSON.parse(await ev(`(async function(){ if(window.sbOpen) sbOpen(true); await __w(300); var G=document.querySelectorAll("#sideTabs .sbGrp"); if(G.length<3) return JSON.stringify({few:G.length}); G[1].click(); await __w(150); G[2].click(); await __w(150);
    var open=Array.prototype.filter.call(document.querySelectorAll("#sideTabs .sbGrp"),function(g){ return g.getAttribute("aria-expanded")==="true" }).map(function(g){ return g.dataset.g }); return JSON.stringify({open:open, want:G[2].dataset.g}) })()`));
  check('the side menu keeps one section open: opening one folds the one before', acc.few || (acc.open.length === 1 && acc.open[0] === acc.want), JSON.stringify(acc));
  // 1.7.354 (owner): after an update, a card "تم التحديث إلى نسخة …" and the changes in two or three lines; once per version
  const up = JSON.parse(await ev(`(async function(){ var a=window.TAL_AUTO; window.TAL_AUTO=false; localStorage.setItem("talabia.seenVersion","1.7.300"); updatedNote("9.9.9","الأول، الثاني، الثالث، الرابع"); await __w(400);
    var d=document.getElementById("updDone"), r={shown:!!d&&d.classList.contains("on"), title:d?d.querySelector("b").textContent:"", lines:d?d.querySelectorAll("li").length:0}; updatedNote("9.9.9","x"); r.once=document.querySelectorAll("#updDone").length===1; if(d) d.remove(); window.TAL_AUTO=a; return JSON.stringify(r) })()`));
  check('after an update: «تم التحديث إلى نسخة …» and up to three lines of changes, once per version', up.shown && /9\.9\.9/.test(up.title) && up.lines === 3 && up.once, JSON.stringify(up));
});
