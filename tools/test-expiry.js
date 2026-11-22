'use strict';
/*
 * The expiry module, through the real app on a COPY of this computer's Talabia records and its expiry tracker's file.
 * The first copy loses no record, the expiry tracker stays as it was, order numbers do not move, and the page runs.
 *   node tools/test-expiry.js          (DAFTAR_EXE=… for the packaged app)
 */
const { runReal, check, J } = require('./real-app');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const SRC = path.join(process.env.APPDATA, 'expirytrack', 'expirytrack-data.json');
if (!fs.existsSync(SRC)) { console.log('  SKIP  no expiry tracker on this computer'); process.exit(0); }
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

runReal(async (ev, send) => {
  const before = sha(SRC), src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const frameEval = async (x) => {   // run inside the module's page
    const t = (await send('Target.getTargets')).result.targetInfos; void t;
    return ev(x);
  };
  void frameEval;
  // the owner may already have made the real copy: on this throwaway profile, start from before it
  await ev('(async function(){ for(var b of branchList()){ if(b.id===S.branchId){ S.expiry=null; scheduleLocalSave(); continue } var r=await BR.load(b.id); if(r&&r.ok&&r.data&&r.data.expiry){ delete r.data.expiry; r.data.products=(r.data.products||[]); await BR.save(b.id,r.data,r.rev) } } flushSave(); await __w(500); EXP.has=null; EXP.report=null; return 1 })()');
  check('the tab is there for the owner', await ev('!document.getElementById("tabExpiry").hidden'));
  const orders0 = await ev(`(function(){ var o=[]; S.products.filter(function(p){return p.active!==false}).slice(0,30).forEach(function(p){ try{ o.push(p.id, Math.round(forecast(p,addDays(today(),1))*1000)) }catch(e){} }); return JSON.stringify([S.products.filter(function(p){return p.active!==false}).length,o]) })()`);

  await ev('(function(){ S.tab="expiry"; render(); return 1 })()');
  for (let i = 0; i < 40 && (await ev('EXP.has===null')); i++) await ev('__w(200)');
  check('before the copy: the button, no frame', await ev('EXP.has===false && !!document.getElementById("expImport") && !EXP.frame'));
  await ev('(async function(){ await expImport(); await __w(900); flushSave(); await __w(500); return 1 })()');
  check('the copy finished', await ev('EXP.has===true && !!EXP.report'));
  const R = JSON.parse(await ev('JSON.stringify(EXP.report)'));
  console.log('     matched ' + R.matched + ', similar ' + R.similar.length + ', added ' + R.added.length + ', shelf differs ' + R.shelf.length + ', branches not found ' + R.branches.length);

  const all = JSON.parse(await ev('expAll().then(function(r){ return JSON.stringify(expBuild(r)) })'));
  const ids = (L) => new Set(L.map(x => x.id));
  check('every expiry record arrived', all.entries.length === src.entries.length && [...ids(src.entries)].every(i => ids(all.entries).has(i)), all.entries.length + ' of ' + src.entries.length);
  const orig = new Map(src.entries.map(e => [e.id, e])), diff = all.entries.filter(e => { const o = orig.get(e.id); const a = Object.assign({}, e, { productId: 0 }), b = Object.assign({}, o, { productId: 0 }); return J(a) !== J(b); });
  check('…each exactly as it was (dates, quantities, extensions)', diff.length === 0, J(diff[0]));
  const pids = ids(all.products), lost = all.entries.filter(e => !pids.has(e.productId) && !e.deleted && !(R.branches || []).includes(e.branch));   // a deleted batch, or one of a branch Talabia does not have (the source app's own), is not the copy's to place
  check('…and each still points at a product', lost.length === 0, J(lost.slice(0, 3)));
  const bySrc = new Map(src.products.map(p => [p.id, p]));
  const wrong = all.entries.filter(e => !e.deleted && !(R.branches || []).includes(e.branch)).filter(e => { const o = orig.get(e.id), a = bySrc.get(o.productId), p = all.products.find(x => x.id === e.productId); return !a || !p || p.shelf !== a.shelf; });
  // owner (1.7.282): where the two apps differed, Talabia's shelf life wins; everywhere else nothing moves
  check('…with the shelf life it had (or Talabia\'s, where the two differed), so no other expiry date moves', wrong.every(e => { const p = all.products.find(x => x.id === e.productId); return p && R.shelf.some(s => s.name === p.name); }), J(wrong.slice(0, 2)));
  check('the branches are Talabia\'s', J(all.branches.slice().sort()) === J(JSON.parse(await ev('JSON.stringify(branchList().map(function(b){return b.name}).sort())'))));
  check('the products and prep materials are Talabia\'s names (its products, its materials in المكونات والوصفات)', await ev(`expAll().then(function(r){ var d=expBuild(r); var cn={}; r.forEach(function(x){ (x.data.products||[]).forEach(function(p){ cn[normName(p.name)]=1 }) }); Object.keys(r.cats||{}).forEach(function(B){ ((r.cats[B].data||{}).items||[]).forEach(function(it){ cn[normName(it.name)]=1 }) }); return d.products.filter(function(p){ return !p.deleted&&!cn[normName(p.name)] }).length===0 })`));
  check('the prep materials come from Talabia\'s materials', await ev(`expAll().then(function(r){ var d=expBuild(r), n=0; Object.keys(r.cats||{}).forEach(function(B){ ((r.cats[B].data||{}).items||[]).forEach(function(it){ if(it.active!==false&&d.products.some(function(p){ return p.brand===B&&normName(p.name)===normName(it.name)&&+p.shelf===+it.shelfLife })) n++ }) }); return n>0 })`));
  check('no branch name is left unplaced', R.branches.length === 0, J(R.branches));

  const orders1 = await ev(`(function(){ var o=[]; S.products.filter(function(p){return p.active!==false}).slice(0,30).forEach(function(p){ try{ o.push(p.id, Math.round(forecast(p,addDays(today(),1))*1000)) }catch(e){} }); return JSON.stringify([S.products.filter(function(p){return p.active!==false}).length,o]) })()`);
  check('the active products and their forecasts did not move', orders0 === orders1);
  check('products added from the tracker are stopped, so they never enter an order', await ev(`expAll().then(function(r){ var names=${J(R.added.map(a => a.name))}; var n=0; r.forEach(function(x){ (x.data.products||[]).forEach(function(p){ if(names.indexOf(p.name)>=0&&p.active===false) n++ }) }); return n>=names.length })`));

  console.log('--- the expiry page itself, in Talabia\'s look (1.7.281) ---');
  await ev('(function(){ localStorage.setItem("talabia.expReportSeen","1"); S.tab="expiry"; render(); return 1 })()');
  let fr = null; for (let i = 0; i < 80; i++) { fr = JSON.parse(await ev('(function(){ var f=EXP.frame, d=null; try{ d=f&&f.contentDocument }catch(x){} if(!f||!d||!d.body) return "null"; var st=d.getElementById("talabia-look"), intro=d.getElementById("intro"); return JSON.stringify({shown:!document.getElementById("expiryHost").hidden, look:!!st&&/--plum:/.test(st.textContent), intro:!intro||getComputedStyle(intro).display==="none", text:d.body.innerText.length}) })()')); if (fr && fr.look && fr.text > 50) break; await ev('__w(250)'); }
  check('the expiry page opens inside Talabia, not a rebuilt screen', !!fr && fr.shown, J(fr));
  check('…wearing Talabia\'s colours (its own look replaced)', !!fr && fr.look, J(fr));
  check('…with no intro of another app', !!fr && fr.intro, J(fr));
  check('…and its content drawn', !!fr && fr.text > 50, J(fr))
  const fitE = JSON.parse(await ev('(function(){ var r=EXP.frame.getBoundingClientRect(); return JSON.stringify({top:Math.round(r.top), bottom:Math.round(r.bottom), h:innerHeight, view:document.getElementById("view").getClientRects().length}) })()'));
  check('…right under the header, filling the screen (no empty band above it)', fitE.top < 260 && fitE.bottom >= fitE.h - 20, J(fitE));
  // 1.7.288: something above it changes size (a notice comes and goes): the page still ends at the window's foot
  const fitF = JSON.parse(await ev('(async function(){ var w=function(ms){ return new Promise(function(r){setTimeout(r,ms)}) }, b=document.getElementById("modeBanner"), was=b.innerHTML; b.innerHTML="<div style=\\"height:90px\\">x</div>"; await w(500); var r1=EXP.frame.getBoundingClientRect(); b.innerHTML=was; await w(500); var r2=EXP.frame.getBoundingClientRect(); return JSON.stringify({b1:Math.round(r1.bottom), b2:Math.round(r2.bottom), h:innerHeight}) })()'));
  check('…and keeps ending at the window\'s foot when something above it changes size', Math.abs(fitF.b1 - fitF.h) <= 20 && Math.abs(fitF.b2 - fitF.h) <= 20, J(fitF));
  if (process.env.EXP_SHOT) { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(process.env.EXP_SHOT, Buffer.from(s.result.data, 'base64')); }
  // through the same channel the page uses: a change saved by the page reaches the branch it belongs to
  const moved = JSON.parse(await ev(`(async function(){ var d=expBuild(await expAll()); var e=d.entries.filter(function(x){return !x.deleted})[0]; e.qty=(+e.qty||0)+7; e.updatedAt=new Date().toISOString(); await expSplit(d); await __w(700); flushSave(); await __w(400); var D2=expBuild(await expAll()); var again=D2.entries.filter(function(x){return x.id===e.id})[0]; var b=branchList().filter(function(x){return x.name===e.branch})[0]; var r=b.id===S.branchId?{data:{expiry:S.expiry}}:await BR.load(b.id); return JSON.stringify({q:again.qty,want:e.qty,inBranch:(r.data.expiry.entries||[]).some(function(x){return x.id===e.id&&x.qty===e.qty})}) })()`));
  check('a change saved in the module lands in its own branch', moved.q === moved.want && moved.inBranch, J(moved));
  // one product list (1.7.282): a shelf life changed in the expiry page is Talabia's product's, in every branch of the brand
  const sh = JSON.parse(await ev(`(async function(){ var d=expBuild(await expAll()); var p=d.products.filter(function(x){ return !x.deleted&&x.shelf>0&&S.products.some(function(t){ return t.active!==false&&normName(t.name)===normName(x.name)&&expBrand(curBranch().name)===x.brand }) })[0]; if(!p) return JSON.stringify({none:1}); var want=+p.shelf+3; p.shelf=want; await expSplit(d); await __w(500); var t=S.products.filter(function(t){ return normName(t.name)===normName(p.name) })[0]; var d2=expBuild(await expAll()); var p2=d2.products.filter(function(x){ return x.id===p.id })[0]; return JSON.stringify({name:p.name,want:want,talabia:t&&t.shelfLife,expiry:p2&&p2.shelf}) })()`));
  check('a shelf life changed in the expiry page is the product\'s shelf life in Talabia', sh.talabia === sh.want && sh.expiry === sh.want, J(sh));
  await ev('(function(){ S.tab="setup"; render(); return 1 })()');

  // 1.7.290 (owner): a section pressed on the bar from the tracker page opens that section's screen, whole, and the tracker steps aside
  const snc = JSON.parse(await ev('(async function(){ S.tab="expiry"; render(); var b=document.querySelector(\'#secNav .snTab[data-g="ops"]\'); if(!b) return JSON.stringify({none:1}); b.click(); await __w(300); return JSON.stringify({tab:S.tab, grp:NAV_GROUP[S.tab], hostHidden:document.getElementById("expiryHost").hidden, panel:!!document.querySelector("#secNav .snPanel.on")}) })()'));
  check('pressing a section from the tracker page opens that section\'s screen, nothing left over it', snc.grp === 'ops' && snc.hostHidden && !snc.panel, J(snc));  // 1.7.288 (owner's video): the tracker fills the window and Talabia's own page never scrolls under it (its tabs stay, no blank strip)
  await ev('(function(){ S.tab="expiry"; render(); return 1 })()'); await ev('__w(900)');
  const fit = JSON.parse(await ev('(function(){ modFit(); var se=document.scrollingElement, f=EXP.frame, r=f.getBoundingClientRect(); return JSON.stringify({over:se.scrollHeight-innerHeight, y:scrollY, bottom:Math.round(innerHeight-r.bottom), h:f.offsetHeight}) })()'));
  check('the tracker page fills the window without Talabia\'s page scrolling', fit.over <= 1 && fit.y === 0 && fit.bottom >= 0 && fit.bottom < 40, J(fit));
  // quality beside stock (1.7.287): the count screen lists this branch's live batches, read only
  const cnt = JSON.parse(await ev('(function(){ S.tab="count"; render(); var c=document.getElementById("cntExpiry"), live=expLive().filter(function(r){ return !r.eff||r.eff>=today() }).length; return JSON.stringify({live:live, card:!!c, rows:c?c.querySelectorAll("tbody tr").length:0}) })()'));
  check('the stock count shows the branch\'s live expiry batches beside it', cnt.live === 0 ? !cnt.card : (cnt.card && cnt.rows > 0), J(cnt));
  // 1.7.294 (owner: the tracker's own tab bar): its tabs are in Talabia's side menu and path; its bar is hidden; a press there opens the tab
  const nav = JSON.parse(await ev('(async function(){ S.tab="expiry"; render(); for(var i=0;i<30&&!(EXP.nav&&EXP.nav.tabs&&EXP.nav.tabs.length);i++) await __w(200); await __w(300); var d=EXP.frame.contentDocument, bar=d.querySelector(".topbar"), items=document.querySelectorAll(\'.sbSec[data-k="mod"]\'); var second=items[1]; var want=second&&second.dataset.id; if(second) second.click(); await __w(600); var on=(EXP.nav.tabs.filter(function(x){return x.on})[0]||{}).v; var crumb=(document.querySelector("#view > .appCrumbs")||{}).textContent||""; return JSON.stringify({tabs:EXP.nav.tabs.length, barShown:!!(bar&&bar.getClientRects().length), items:items.length, want:want, on:on, crumb:crumb}) })()'));
  check('the tracker\'s tabs are in the side menu (its own bar hidden), and a press there opens that tab, named in the path', nav.tabs >= 2 && !nav.barShown && nav.items === nav.tabs && nav.want && nav.on === nav.want, J(nav));
  // 1.7.295 (owner): no products or settings tab in the tracker; its settings are a section of Talabia's settings, on the tracker's own settings page
  const st = JSON.parse(await ev('(async function(){ var noTabs=!EXP.nav.tabs.some(function(x){ return x.v==="products"||x.v==="settings" }); S.tab="setup"; var P=panesLoad(); P.setup="expiry"; localStorage.setItem("talabia.panes.v1",JSON.stringify(P)); render(); await __w(300); var f=document.getElementById("expSetFrame"); for(var i=0;i<40&&!(f&&f.contentDocument&&f.contentDocument.querySelector(".tab[data-view=settings][aria-selected=true]"));i++) await __w(250); var d=f&&f.contentDocument, on=d&&d.querySelector(".tab[aria-selected=true]"); var b=document.querySelector(".expSetB[data-v=products]"); if(b) b.click(); await __w(300); for(var j=0;j<40&&!(document.getElementById("expSetFrame").contentDocument.querySelector(".tab[data-view=products][aria-selected=true]"));j++) await __w(250); var on2=document.getElementById("expSetFrame").contentDocument.querySelector(".tab[aria-selected=true]"); S.tab="order"; render(); return JSON.stringify({noTabs:noTabs, frame:!!f, on:on&&on.getAttribute("data-view"), on2:on2&&on2.getAttribute("data-view")}) })()'));
  check('the tracker has no products or settings tab; its settings are in Talabia\'s settings', st.noTabs && st.frame && st.on === 'settings', J(st));
  // 1.7.296 (owner): the per-item extension and alert days are on the items screen, beside the shelf life, and a change there reaches the tracker
  const it = JSON.parse(await ev('(async function(){ window.REC_VIEW_FORCE="table"; S.tab="items"; render(); await __w(400); var b=document.querySelector("[data-isec=list]"); if(b&&!b.classList.contains("on")) b.click(); await __w(400); var heads=Array.prototype.map.call(document.querySelectorAll("#itTableWrap th"),function(h){ return h.textContent }); var inp=document.querySelector(".itExpF[data-k=maxExt]"); if(!inp) return JSON.stringify({heads:heads, none:1}); var nm=inp.dataset.name, was=inp.value; inp.value=String((+was||0)+2); inp.dispatchEvent(new Event("change",{bubbles:true})); await __w(700); EXP.doc=null; var p=expProducts().filter(function(x){ return normName(x.name)===normName(nm) })[0]; return JSON.stringify({heads:heads.filter(function(h){ return /التمديد|التنبيه/.test(h) }), want:(+was||0)+2, got:p&&p.maxExt}) })()'));
  check('the items screen has the tracker\'s extension and alert columns, and a change there reaches the tracker', it.heads && it.heads.length === 2 && it.got === it.want, J(it));
  // 1.7.288 (owner: load every screen ahead; a green tracker in a plum Talabia)
  const pre = JSON.parse(await ev('(async function(){ S.tab="order"; render(); for(var i=0;i<40&&!MOD_WARM;i++) await __w(250); await __w(1500); var f=EXP.frame, hid=document.getElementById("expiryHost").hidden; S.tab="expiry"; render(); await __w(100); return JSON.stringify({warm:MOD_WARM, built:!!f, wasHidden:hid, same:EXP.frame===f}) })()'));
  check('a few seconds after start the tracker page is already built, hidden, and opening it uses that page', pre.warm && pre.built && pre.wasHidden && pre.same, J(pre));
  const lk = JSON.parse(await ev('(async function(){ var f=EXP.frame, root=document.documentElement, was=root.style.getPropertyValue("--bg"); root.style.setProperty("--bg","#123456"); modLook(); await __w(400); var st=f.contentDocument.getElementById("talabia-look"), got=st&&/--ground:#123456/.test(st.textContent), bg=getComputedStyle(f.contentDocument.body).backgroundColor; root.style.setProperty("--bg",was); modLook(); await __w(300); return JSON.stringify({got:got, bg:bg, same:EXP.frame===f}) })()'));
  check('a new colour above reaches the tracker page as it changes, without rebuilding it', lk.got && lk.bg === 'rgb(18, 52, 86)' && lk.same, J(lk));
  check('the expiry tracker\'s own file is untouched', sha(SRC) === before);
  check('the expiry tracker\'s own folder gained nothing from this', !fs.existsSync(path.join(path.dirname(SRC), 'talabia')));
});
