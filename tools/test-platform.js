'use strict';
/*
 * The platform's front page and the side menu (1.7.142), hidden, on a COPY of the records:
 *   - the sign-in screen has the platform's pitch beside the card (title, 6 features, 3 steps); the sign-in fields and
 *     buttons are the same elements as before; nothing wider than the screen at 1440 and at 390 (card first on a phone)
 *   - wide screen: the header stays on top (sticky), the screens sit in a side menu with the open screen's sections;
 *     a press on a screen opens it, a press on a section opens it and brings it into view; the menu shrinks to icons
 *     and stays so after a restart of the page
 *   - phone: no side menu on the screen; ☰ holds the screens and the sections; no sideways scroll
 *   - English: left to right, nothing Arabic in the menu or the front page but the shop's names
 *   - nothing of the order changes
 *   node tools/test-platform.js     (build app/ first: node tools/build-unified.js --no-package)
 */
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), ELECTRON = require(path.join(ROOT, 'node_modules', 'electron')), DATA = path.join(process.env.APPDATA || '', 'daftar');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-plt-')), PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise(r => setTimeout(r, ms)), J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d ? '  <- ' + String(d).slice(0, 700) : '')); } };
fs.cpSync(path.join(DATA, 'branches'), path.join(PROFILE, 'branches'), { recursive: true });
for (const f of ['brands', 'catalogs']) if (fs.existsSync(path.join(DATA, f))) fs.cpSync(path.join(DATA, f), path.join(PROFILE, f), { recursive: true });
for (const f of ['workspace.json', 'company.json']) if (fs.existsSync(path.join(DATA, f))) fs.copyFileSync(path.join(DATA, f), path.join(PROFILE, f));
(async () => {
  const proc = spawn(ELECTRON, ['.', '--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT], { cwd: ROOT, stdio: 'ignore', env: Object.assign({}, process.env, { DAFTAR_WEB_STUB: '1' }) });
  let t = null; for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(x => x.type === 'page' && x.webSocketDebuggerUrl); } catch (e) { } if (!t) await sleep(500); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r)); let id = 0; const wait = new Map();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
  const cdp = (method, params) => new Promise(res => { const n = ++id; wait.set(n, res); ws.send(J({ id: n, method, params: params || {} })); });
  const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(J(r.result.exceptionDetails).slice(0, 500)); return r.result.result.value; };
  const ready = async () => { for (let i = 0; i < 80; i++) { if (await ev('!!(window.S&&S.ready&&S.ws&&!S.demo)').catch(() => false)) break; await sleep(500); } await sleep(1500); };
  const size = async (w, h, mob) => { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mob }); await sleep(700); };
  const OVER = `(function(root){ return [].filter.call(root.querySelectorAll("*"),function(e){ var r=e.getBoundingClientRect(); return r.width>0&&r.height>0&&(r.right>innerWidth+1||r.left<-1)&&!e.closest("#drawer,#drawerBack") }).map(function(e){return e.tagName+"."+e.className}).slice(0,5) })`;
  try {
    await ready();
    const SNAP = `(function(){ var d=isOrderDay(today())?today():nextOrderDay(today()), o=[]; orderedProducts(d).forEach(function(p){ var pl=planFor(p,d); o.push([p.id,pl.suggested,pl.target]) }); return JSON.stringify(o) })()`;
    const before = await ev(SNAP);

    // 1.7.148: a hidden sign-in screen is really gone (1.7.147's display:flex!important kept it over the app)
    const gh = JSON.parse(await ev(`(function(){ var g=document.getElementById("gate"); return JSON.stringify({hidden:g.hidden, display:getComputedStyle(g).display, inert:!!(document.querySelector(".app")||{}).inert}) })()`));
    check('the sign-in screen, once hidden, is not on the screen and the app is usable', gh.hidden && gh.display === 'none' && !gh.inert, J(gh));
    const hidAll = await ev(`(function(){ var bad=[]; [].forEach.call(document.querySelectorAll("[hidden]"),function(e){ if(getComputedStyle(e).display!=="none") bad.push(e.tagName+"#"+e.id+"."+e.className) }); return JSON.stringify(bad.slice(0,8)) })()`);
    check('nothing marked hidden shows on the screen', hidAll === '[]', hidAll);

    // 1.7.149: a press opens a card, a second press closes it; leaving a screen closes what was open on it (every screen)
    const cards = JSON.parse(await ev(`(async function(){ var w=function(){ return new Promise(function(r){setTimeout(r,250)}) }, tab=function(t){ document.querySelector('#tabs button[data-tab="'+t+'"]').click() }, o={};
      AN.lv="branch"; tab("stats"); await w(); var b=document.querySelector('.paneSec[data-g="stats"]'); if(b.classList.contains("on")) b.click(); b=document.querySelector('.paneSec[data-g="stats"]'); b.click(); await w();
      o.open=!!document.querySelector('.paneSec[data-g="stats"].on'); document.querySelector('.paneSec[data-g="stats"].on').click(); await w(); o.secondCloses=!document.querySelector('.paneSec[data-g="stats"].on');
      document.querySelector('.paneSec[data-g="stats"]').click(); await w();
      tab("order"); await w(); var fh=document.querySelector('.fold-head'); if(fh){ fh.click(); await w() } o.foldOpen=!!document.querySelector('.fold.open');
      tab("items"); await w(); var rs=document.querySelector('.itemSec[data-isec="items"]'); if(rs){ rs.click(); await w() } o.recOpen=!!document.querySelector('.itemSec[data-isec="items"].on');   /* 1.7.322: the recipes are a part of the items screen */
      tab("items"); await w(); tab("stats"); await w(); o.statsAfter=!!document.querySelector('.paneSec[data-g="stats"].on');
      tab("order"); await w(); o.foldAfter=!!document.querySelector('.fold.open'); tab("items"); await w(); o.recAfter=!!document.querySelector('.itemSec[data-isec="items"].on');
      tab("stats"); await w(); return JSON.stringify(o) })()`));
    check('a press opens a card and a second press closes it', cards.open && cards.secondCloses, J(cards));
    check('leaving a screen closes what was open there (analysis, the order cards, recipes)', !cards.statsAfter && !cards.foldAfter && !cards.recAfter && cards.foldOpen !== undefined, J(cards));

    // the front page, beside the sign-in
    const GATE = `(function(){ var g=document.getElementById("gate"), was=g.hidden; g.hidden=false;
      var p=document.getElementById("gatePitch"), c=g.querySelector(".gatecard"), pr=p.getBoundingClientRect(), cr=c.getBoundingClientRect();
      var o={pitch:!!p, title:(document.getElementById("gpTitle")||{}).textContent, rs:!!g.querySelector(".gpRs"), next:g.querySelectorAll(".gpNextL li").length, feats:g.querySelectorAll(".gpFeats li").length, steps:g.querySelectorAll(".gpSteps li").length,
        ids:["gateEmail","gatePass","gateBtn","gateOut","gateMsg","gateForm","gateTitle"].every(function(i){ return !!document.getElementById(i)&&c.contains(document.getElementById(i)) }),
        side:Math.abs(pr.top-cr.top)<400&&(pr.right<=cr.left+1||cr.right<=pr.left+1), cardFirst:cr.bottom<=pr.top+1, sw:document.documentElement.scrollWidth, w:innerWidth, over:(${OVER})(g)};
      g.hidden=was; return JSON.stringify(o) })()`;
    await size(1440, 900);
    let g = JSON.parse(await ev(GATE));
    check('front page: the platform beside the sign-in card, its title, 6 features, 3 steps', g.pitch && /افهم مبيعاتك/.test(g.title) && g.rs && g.next === 5 && g.feats === 6 && g.steps === 3 && g.side, J(g));
    check('front page: the sign-in fields and buttons are the same elements, in the card', g.ids, J(g));
    check('front page at 1440: nothing wider than the screen', g.sw <= g.w && !g.over.length, J(g));
    await size(390, 844, true);
    g = JSON.parse(await ev(GATE));
    check('front page at 390: the sign-in card first, the pitch under it, no sideways scroll', g.cardFirst && g.sw <= g.w && !g.over.length, J(g));

    // a wide screen (1.7.145, the owner's way): the tab bar on top as it always was, ☰ beside it opens the side menu over
    // the page (the page keeps its size: the same zoom and width as without it)
    await size(1600, 900);
    await ev('AN.lv="branch"; S.tab="stats"; render(); window.scrollTo(0,0); 1'); await sleep(400);
    // 1.7.280 (owner): the side menu is how one goes between screens; open from the start on a wide screen, the bar gone
    check('wide screen: the side menu is open from the start, the tab bar out of sight', await ev('document.body.classList.contains("sb-open") && !document.getElementById("tabs").getClientRects().length'));
    await ev('sbOpen(false); 1'); await sleep(400);
    const base =JSON.parse(await ev(`JSON.stringify({z:document.documentElement.style.zoom, w:document.querySelector(".app").getBoundingClientRect().width})`));
    const sb = JSON.parse(await ev(`(async function(){ var h=document.querySelector("header.top"), tg=document.getElementById("navToggle"), s=document.getElementById("sidebar");
      var closed=getComputedStyle(s).visibility, tgShown=getComputedStyle(tg).display!=="none"; tg.click(); await new Promise(function(r){setTimeout(r,400)}); var r=s.getBoundingClientRect(); var tgGone=getComputedStyle(tg).display==="none";   /* 1.7.309: ☰ shows while the menu is closed and goes while it is open */
      return JSON.stringify({hdrTabs:!!h.querySelector("#tabs"), sticky:getComputedStyle(h).position, tg:tgShown&&tgGone, closed:closed, open:document.body.classList.contains("sb-open")&&getComputedStyle(s).visibility==="visible",
        side:document.documentElement.dir==="rtl"?Math.abs(r.right-innerWidth)<20:r.left<20, tabs:document.querySelectorAll("#sideTabs .sbTab").length, hdr:[].filter.call(document.querySelectorAll("#tabs button[data-tab]"),function(b){return !b.hidden}).length,
        secs:document.querySelectorAll("#sideSecs .sbSec:not(.sub)").length, panes:document.querySelectorAll("#view .paneSec").length, z:document.documentElement.style.zoom, w:document.querySelector(".app").getBoundingClientRect().width}) })()`));
    check('wide screen: the header stays (sticky), ☰ in it', sb.hdrTabs && sb.sticky === 'sticky' && sb.tg, J(sb));
    // the task manager's themes are Talabia's (owner, 1.7.285): all 30, each a full Talabia palette with readable text, in their own group
    const th = JSON.parse(await ev('JSON.stringify((function(){ var L=THEMES.light.filter(function(t){return t.tf}), D=THEMES.dark.filter(function(t){return t.tf}), bad=[]; L.concat(D).forEach(function(t){ var m=L.indexOf(t)>=0?"light":"dark", p=makePalette(m,t.h,t.s,t.t,t.g,t.mid); if(contrast(p.ink,p.surface)<7||contrast(p.accent,p.surface)<4.5) bad.push(t.name) }); S.tab="setup"; var P=panesLoad(); P.setup="look"; render(); var html=typeof renderThemeSection==="function"?renderThemeSection():""; return {n:L.length+D.length, bad:bad, group:html.indexOf("من إدارة المهام")>=0} })())'));
    check('the task manager\'s 30 themes are in Talabia\'s theme picker, each readable', th.n === 30 && th.bad.length === 0 && th.group, J(th));
    // ☰ sits in the header's one row: no row of its own under it (owner, 1.7.284)
    const row = JSON.parse(await ev('JSON.stringify({inBrand:!!document.querySelector("header.top #secNav > #navToggle"), rowShown:!!(document.querySelector("header.top .tabRow")||{}).getClientRects&&document.querySelector("header.top .tabRow").getClientRects().length>0})'));
    check('☰ sits at the start of the sections bar under the app\'s name (1.7.288), no empty row under the header', row.inBrand && !row.rowShown, J(row));
    // the six sections (owner, 1.7.287): each screen under its section, the open screen's section open, the others folded until opened
    const mn = JSON.parse(await ev('JSON.stringify((function(){ localStorage.removeItem("talabia.sbGroups.v1"); try{ navOrderSet([]); if(S.cat&&S.cat.ui) delete S.cat.ui.secnav }catch(e){} /* the default order: no saved or shared order (1.7.414) */ SB_GROUPS={}; S.tab="order"; render(); sideSecsPaint(); var G=Array.prototype.map.call(document.querySelectorAll("#sideTabs .sbGrp, #sideTabs .sbOne"),function(g){ if(g.classList.contains("sbOne")) return {k:g.dataset.g, open:false, shown:false, tabs:[g.dataset.tab]};   /* 1.7.345: a one-screen section is one line */ var body=g.nextElementSibling; return {k:g.dataset.g, open:g.getAttribute("aria-expanded")==="true", shown:!body.hidden, tabs:Array.prototype.map.call(body.querySelectorAll(".sbTab"),function(b){return b.dataset.tab})} }); var all=[]; G.forEach(function(g){ all=all.concat(g.tabs) }); var vis=Array.prototype.filter.call(document.querySelectorAll("#tabs button[data-tab]"),function(b){return !b.hidden}).map(function(b){return b.dataset.tab}); return {G:G, order:G.map(function(g){return g.k}).join(), every:vis.every(function(t){return all.indexOf(t)>=0}), once:all.length===vis.length} })())'));
    const ops = mn.G.filter(g => g.k === 'ops')[0];
    const top = JSON.parse(await ev('JSON.stringify(Array.prototype.map.call(document.querySelectorAll("#secNav .snTab"),function(b){return b.dataset.g}))'));
    // owner (1.7.288): the side menu holds every section, the open screen's open, the others folded until pressed; the top bar has them too
    check('the six sections are in the side menu (open screen\'s section open, others folded) and across the top', /^(home,)?ops,(moves,)?cat,(pulse,)?an,(qa,)?(team,)?admin$/.test(mn.order) && /^(home,)?ops,(moves,)?cat,(pulse,)?an,(qa,)?(team,)?admin$/.test(top.join())   /* 1.7.396: نبض السوق */ && ops && ops.open && ops.shown && mn.G.filter(g => g.k !== 'ops').every(g => !g.open && !g.shown), J({ top, mn }));
    const tg3 = JSON.parse(await ev('JSON.stringify((function(){ var g=document.querySelector(\'#sideTabs .sbGrp[data-g="team"],#sideTabs .sbGrp[data-g="admin"]\'); g.click(); var r={open:g.getAttribute("aria-expanded")==="true", shown:!g.nextElementSibling.hidden, tabs:Array.prototype.map.call(g.nextElementSibling.querySelectorAll(".sbTab"),function(b){return b.dataset.tab})}; localStorage.removeItem("talabia.sbGroups.v1"); SB_GROUPS={}; render(); return r })())'));
    check('a section in the side menu folds open to its screens on a press', tg3.open && tg3.shown && tg3.tabs.length >= 2, J(tg3));    // 1.7.288 (owner): the page keeps its width from screen to screen (the menu's width never shrinks)
    const wd = JSON.parse(await ev('(async function(){ return JSON.stringify(await (async function(){ var w=function(ms){ return new Promise(function(r){setTimeout(r,ms)}) }, W=[]; for(var t of ["order","items","stats","setup","order"]){ S.tab=t; render(); await w(900); W.push(Math.round(document.querySelector(".app").getBoundingClientRect().width)) } return W })()) })()'));
    check('the page keeps one width across sections', new Set(wd).size === 1, J(wd));
    // the sections across the top (1.7.290, owner: pressing a section opens its screen, whole): no list over the screen;
    // the section's screen opens straight away, the one last opened in it (its first the first time)
    const sn = JSON.parse(await ev('(async function(){ return JSON.stringify(await (async function(){ var w=function(ms){ return new Promise(function(r){setTimeout(r,ms)}) }; S.tab="order"; render(); var tabs=document.querySelectorAll("#secNav .snTab").length; delete SN_LAST.cat; document.querySelector(\'#secNav .snTab[data-g="cat"]\').click(); await w(300); var first=S.tab, panel=document.querySelector("#secNav .snPanel.on"); S.tab="recipes"; render(); await w(100); S.tab="order"; render(); await w(100); document.querySelector(\'#secNav .snTab[data-g="cat"]\').click(); await w(300); return {tabs:tabs, first:first, panel:!!panel, again:S.tab} })()) })()'));    const here = JSON.parse(await ev('(function(){ S.tab="items"; render(); var c=document.querySelectorAll("#secNav .snTab.cur"), h=document.querySelector("#secNav .snTab.cur .snHere"); return JSON.stringify({cur:c.length, g:c[0]&&c[0].dataset.g, here:h?h.textContent:""}) })()'));
    check('the bar marks one section, the open screen\'s, by its name only (1.7.292: the screen is in the path)', here.cur === 1 && here.g === 'cat' && !here.here, J(here));
    check('a section on the bar opens its main screen at once (its first, every time: 1.7.315), no list over the screen', sn.tabs >= 5 && sn.first === 'items' && !sn.panel && sn.again === 'items', J(sn));
    // Talabia's own list window for a drop-down: it opens on a press, a choice reaches the field with its own change event
    const tp = JSON.parse(await ev(`(async function(){ return JSON.stringify(await (async function(){ var s=document.createElement("select"); s.id="tpkT"; ["أ","ب","ج"].forEach(function(x,i){ var o=document.createElement("option"); o.value="v"+i; o.textContent=x; s.appendChild(o) }); document.body.appendChild(s); var heard=0; s.addEventListener("change",function(){ heard++ });
      s.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,cancelable:true,button:0})); await new Promise(function(r){setTimeout(r,80)}); var open=!!document.querySelector(".tpk.on, .tpk"), n=document.querySelectorAll(".tpk .tpk-o").length; var b=document.querySelectorAll(".tpk .tpk-o")[2]; if(b) b.click(); var r={open:open, n:n, val:s.value, heard:heard, gone:!document.querySelector(".tpk")}; s.remove(); return r })()) })()`));
    const bp = JSON.parse(await ev('(function(){ var s=document.getElementById("branchPick"); if(!s) return JSON.stringify({none:1}); s.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,cancelable:true,button:0})); var r={tpk:!!document.querySelector(".tpk")}; if(typeof tpkClose==="function") tpkClose(); if(typeof bpClose==="function") bpClose(); return JSON.stringify(r) })()'));
    check('the branch picker keeps its own list, never a second one over it', !bp.tpk, J(bp));
    check('a drop-down opens Talabia\'s list; the choice is written with its change event', tp.open && tp.n === 3 && tp.val === 'v2' && tp.heard === 1 && tp.gone, J(tp));
    check('☰ opens the side menu over the page at the start side: every section and its screens (1.7.288) and the open screen\'s sections', sb.closed === 'hidden' && sb.open && sb.side && sb.tabs === sb.hdr && sb.secs > 5 && sb.secs === sb.panes, J(sb));
    // 1.7.221 (owner): the menu takes its own place and the page narrows beside it by the menu's width, same zoom
    // 1.7.283 (owner): the menu is as wide as its longest line (200 to 340px), and the page narrows by exactly that
    await ev('new Promise(function(r){ setTimeout(r,900) })');   // the menu fits its width when the page is idle (1.7.285)
    const sbw = await ev('Math.round(document.getElementById("sidebar").getBoundingClientRect().width)');
    sb.w = await ev('document.querySelector(".app").getBoundingClientRect().width');   // the page, measured again once the menu has its width
    const cut = JSON.parse(await ev('JSON.stringify(Array.prototype.filter.call(document.querySelectorAll("#sidebar .sbTab span,#sidebar .sbSec span"),function(s){ return s.getClientRects().length&&s.scrollWidth>s.clientWidth+1 }).map(function(s){ return s.textContent }))'));
    check('the page narrows beside the open menu by the menu\'s width (same zoom), the menu fits its text', sb.z === base.z && Math.abs((base.w - sb.w) - sbw) < 2 && sbw >= 200 && sbw <= 340 && cut.length === 0, J({ base, sb, sbw, cut }));
    // 1.7.150: a screen in the side menu opens it, the menu stays, and that screen's sections sit right under its name;
    // a press on the open screen's name folds them, a second press opens them again
    const scr = JSON.parse(await ev(`(async function(){ var w=function(ms){ return new Promise(function(r){setTimeout(r,ms)}) }, box=function(){ return document.getElementById("sideSecsBox") },
        under=function(t){ var on=document.querySelector("#sideTabs .sbTab.on"); return !!on&&on.dataset.tab===t&&on.nextElementSibling===box()&&!box().hidden };
      S.tab="entry"; render(); await w(200); document.querySelector('#sideTabs .sbTab[data-tab="order"]').click(); await w(300); var o={a:S.tab==='order'?'items':S.tab, open1:document.body.classList.contains("sb-open")};
      document.querySelector('#secNav .snTab[data-g="an"]').click(); await w(300);   /* another section: from the top bar (1.7.287) */ o.b=S.tab; o.open2=document.body.classList.contains("sb-open"); o.under=under("stats");
      o.n=box().querySelectorAll(".sbSec").length; o.panes=document.querySelectorAll("#view .paneSec").length;
      document.querySelector("#sideTabs .sbTab.on").click(); await w(200); o.fold=box().hidden&&document.querySelector("#sideTabs .sbTab.on").getAttribute("aria-expanded")==="false";
      document.querySelector("#sideTabs .sbTab.on").click(); await w(200); o.unfold=under("stats"); o.tab=S.tab;
      window.sbOpen(false); await w(250); return JSON.stringify(o) })()`));
    check('a screen in the side menu opens it, the menu stays, its sections right under its name', scr.a === 'items' && scr.b === 'stats' && scr.open1 && scr.open2 && scr.under && (scr.panes ? scr.n === scr.panes : scr.n > 0), J(scr));
    check('a press on the open screen\'s name folds its sections, a second press opens them', scr.fold && scr.unfold && scr.tab === 'stats', J(scr));
    await ev('window.scrollTo(0,0); 1');
    const sec = JSON.parse(await ev(`(async function(){ anGo({lv:"branch"}); await new Promise(function(r){setTimeout(r,900)});   /* 1.7.315: the analysis opens at its start; its sections are a branch's */ document.getElementById("navToggle").click(); await new Promise(function(r){setTimeout(r,300)});
      var b=[].filter.call(document.querySelectorAll("#sideSecs .sbSec"),function(x){return x.dataset.id==="stats|accuracy"})[0]||document.querySelectorAll("#sideSecs .sbSec")[3];
      var id=b.dataset.id.split("|")[1]; b.click(); await new Promise(function(r){setTimeout(r,900)}); var p=document.querySelector('.pane[data-s="'+id+'"]'), r=p.getBoundingClientRect();
      return JSON.stringify({id:id, open:!p.hidden, inView:r.top<innerHeight&&r.bottom>0, scrolled:scrollY>0, closed:!document.body.classList.contains("sb-open")}) })()`));
    check('a section in the side menu opens it and brings it into view, the menu staying beside the page', sec.open && sec.inView && sec.scrolled && !sec.closed, J(sec));
    // 1.7.149: no blur behind the menu; scrolling inside it never moves the page behind
    const scl = JSON.parse(await ev(`(async function(){ window.scrollTo(0,300); document.getElementById("navToggle").click(); await new Promise(function(r){setTimeout(r,300)});
      var s=document.getElementById("sidebar"), y0=scrollY; s.scrollTop=0; s.dispatchEvent(new WheelEvent("wheel",{deltaY:4000,bubbles:true})); s.scrollTop=s.scrollHeight; await new Promise(function(r){setTimeout(r,200)});
      var o={blur:getComputedStyle(document.getElementById("sbBack")).backdropFilter, contain:getComputedStyle(s).overscrollBehaviorY, bodyLock:getComputedStyle(document.body).overflowY, pageMoved:scrollY!==y0};
      document.getElementById("sbClose").click(); await new Promise(function(r){setTimeout(r,250)}); o.unlock=getComputedStyle(document.body).overflowY; return JSON.stringify(o) })()`));
    check('the side menu: no blur behind it, scrolling it stays in it, the page behind does not move', (scl.blur === 'none' || !scl.blur) && scl.contain === 'contain' && scl.bodyLock !== 'hidden' && !scl.pageMoved && scl.unlock !== 'hidden', J(scl));   // 1.7.221: beside the page, the page keeps scrolling
    // 1.7.150: a chart card dragged by its ⠿ lands where it is dropped, and the order is kept (the same as تخصيص الواجهة)
    const dnd = JSON.parse(await ev(`(async function(){ var w=function(ms){ return new Promise(function(r){setTimeout(r,ms)}) };
      AN.lv="branch"; S.tab="stats"; render(); await w(300); var cs=document.querySelector('.paneSec[data-g="stats"][data-s="charts"]'); if(cs&&!cs.classList.contains("on")) cs.click(); await w(900);
      var grp=[].filter.call(document.querySelectorAll("#chDash .chGroup"),function(g){ return !g.hidden })[0], cards=function(){ return [].map.call(grp.ownerDocument.querySelectorAll("#chDash .chGroup:not([hidden]) .chCard[data-dnd]"),function(c){ return c.dataset.id }) };
      var before=cards(); if(before.length<2) return JSON.stringify({before:before});
      var src=document.querySelector('#chDash .chCard[data-id="'+before[0]+'"]'), dst=document.querySelector('#chDash .chCard[data-id="'+before[1]+'"]'), h=src.querySelector(".chDrag"), dt=new DataTransfer();
      h.dispatchEvent(new MouseEvent("mousedown",{bubbles:true})); var dragOn=src.draggable;
      src.dispatchEvent(new DragEvent("dragstart",{bubbles:true, dataTransfer:dt})); var r=dst.getBoundingClientRect(), y=r.bottom-5;
      dst.dispatchEvent(new DragEvent("dragover",{bubbles:true, cancelable:true, clientX:r.left+20, clientY:y, dataTransfer:dt}));
      dst.dispatchEvent(new DragEvent("drop",{bubbles:true, cancelable:true, clientX:r.left+20, clientY:y, dataTransfer:dt})); await w(500);
      var after=cards(), ord=(uiOf("charts").v.order||[]); return JSON.stringify({dragOn:dragOn, before:before.slice(0,3), after:after.slice(0,3), kept:ord.indexOf(before[0])>ord.indexOf(before[1]), handle:!!h, notDraggable:!document.querySelector('#chDash .chCard[draggable="true"]')}) })()`));
    check('a chart card dragged by its ⠿ moves after the card it is dropped on, and the order is kept', dnd.handle && dnd.dragOn && dnd.after && dnd.after[0] === dnd.before[1] && dnd.after[1] === dnd.before[0] && dnd.kept && dnd.notDraggable, J(dnd));
    const esc = JSON.parse(await ev(`(async function(){ document.getElementById("navToggle").click(); await new Promise(function(r){setTimeout(r,200)}); document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"})); await new Promise(function(r){setTimeout(r,200)}); return JSON.stringify({open:document.body.classList.contains("sb-open")}) })()`));
    check('Escape closes the side menu', !esc.open, J(esc));
    const order = JSON.parse(await ev(`(function(){ S.tab="order"; render(); return JSON.stringify({n:document.querySelectorAll("#sideSecs .sbSec").length, over:(${OVER})(document.querySelector(".app")), sw:document.documentElement.scrollWidth, w:innerWidth}) })()`));
    check('the order screen: its sections listed, nothing wider than the screen', order.n >= 1 && order.sw <= order.w && !order.over.length, J(order));

    // the phone
    await size(390, 844, true); await sleep(300);
    const ph = JSON.parse(await ev(`(async function(){ AN.lv="branch"; S.tab="stats"; render(); var s=document.getElementById("sidebar"); document.querySelector('#mNav button[data-go="menu"]').click(); await new Promise(function(r){setTimeout(r,400)});
      var o={sb:s?getComputedStyle(s).display:"none", nav:document.querySelectorAll("#mNav button").length, screens:document.querySelectorAll("#mSheet .msGo").length, open:document.body.classList.contains("ms-open"), sw:document.documentElement.scrollWidth, w:innerWidth};
      mSheet(false); return JSON.stringify(o) })()`));
    check('phone (1.7.280): no side menu; a footer with the main screens, القائمة opens every screen; no sideways scroll', ph.sb === 'none' && ph.nav >= 4 && ph.open && ph.screens > 5 && ph.sw <= ph.w, J(ph));
    await cdp('Emulation.clearDeviceMetricsOverride', {}); await sleep(500);

    check('none of it changes the order', await ev(SNAP) === before, '');

    // English
    await size(1440, 900);
    await ev('document.getElementById("langBtn").click(); 1'); for (let i = 0; i < 60; i++) { await sleep(500); if (await ev('!!(window.S&&S.ready&&LANG==="en")').catch(() => false)) break; } await sleep(1500);
    await size(1440, 900);
    const en = JSON.parse(await ev(`(async function(){ i18nKeepRefresh(); AN.lv="branch"; S.tab="stats"; render(); var g=document.getElementById("gate"); g.hidden=false; await new Promise(function(r){setTimeout(r,600)});
      document.getElementById("navToggle").click(); await new Promise(function(r){setTimeout(r,400)}); var txt=document.getElementById("sidebar").innerText+"\\n"+document.getElementById("gatePitch").innerText; g.hidden=true;
      I18N_KEEP.forEach(function(k){ txt=txt.split(k).join("") }); var left=(txt.match(/[\\u0600-\\u06FF][\\u0600-\\u06FF\\s]*/g)||[]).map(function(s){return s.trim()}).filter(Boolean);
      var r=document.getElementById("sidebar").getBoundingClientRect();
      return JSON.stringify({dir:document.documentElement.dir, left:left.slice(0,10), atLeft:r.left<20}) })()`));
    check('English: left to right, the side menu on the left, nothing Arabic left in it or on the front page', en.dir === 'ltr' && en.atLeft && !en.left.length, J(en));
  } finally { try { ws.close(); } catch (e) { } proc.kill(); await sleep(800); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { } }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR ' + (e && e.stack || e)); process.exit(1); });
