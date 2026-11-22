'use strict';
/*
 * Records as cards (owner, 1.7.317): the items screen shows its items as narrow cards (the name only, a stopped one faded); a press
 * opens a light window at the side with the item's fields, which save as the table's do; Esc closes it; the table is one press away.
 * Group cards are narrower (as wide as their words).
 *   node tools/test-cards.js [outdir for pictures]
 */
const { runReal, check } = require('./real-app');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2] || '';
runReal(async (ev, send) => {
  const shot = async (n) => { if (!OUT) return; const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(s.result.data, 'base64')); };
  await ev('window.confirm=function(){ return true }; 1');   // the windows ask before dropping changes (1.7.328)
const r = JSON.parse(await ev(`(async function(){ localStorage.removeItem("talabia.recView.v1"); S.tab="items"; S.itemSec="list"; render(); await __w(400);
    var g=document.querySelector('#view .grpSec[data-gk="p"]'); if(g&&!g.classList.contains("on")) g.click(); await __w(400);
    var g2=document.querySelector('#view .grpSec[data-gk="p"]'), gw=g2?Math.round(g2.getBoundingClientRect().width):0;
    var cards=Array.prototype.filter.call(document.querySelectorAll('#view .recCard[data-rec="p"]'),function(c){ return !c.hidden });
    var c=cards[0], id=c&&c.dataset.id, onlyName=c?c.textContent.trim()===S.products.filter(function(p){return p.id===id})[0].name:false;
    return JSON.stringify({gw:gw, n:cards.length, table:!!document.querySelector("#view #itTableWrap table"), id:id, onlyName:onlyName}) })()`));
  check('the items show as cards, the name only (no table)', r.n > 0 && !r.table && r.onlyName, JSON.stringify(r));
  check('a group card is narrow (as wide as its words, under 240px)', r.gw > 0 && r.gw <= 240, JSON.stringify(r));
  const o = JSON.parse(await ev(`(async function(){ var id=${JSON.stringify(r.id)}; var p=S.products.filter(function(x){return x.id===id})[0], was=p.active!==false, price0=p.price;
    document.querySelector('#view .recCard[data-id="'+CSS.escape(id)+'"]').click(); await __w(400);
    var d=document.getElementById("recDrawer"), open=!d.hidden&&d.classList.contains("on"), title=(d.querySelector(".recNameIn")||{}).value, secs=d.querySelectorAll(".recSec").length;
    var pr=d.querySelector('.itIn[data-f="price"]'); pr.value="12.5"; pr.dispatchEvent(new Event("input",{bubbles:true})); await __w(600); var savedPrice=p.price;
    var act=d.querySelector(".itAct"); act.click(); await __w(500);
    var card=document.querySelector('#view .recCard[data-id="'+CSS.escape(id)+'"]'), off=card&&card.classList.contains("off"), stillOpen=!d.hidden&&!!d.querySelector(".itAct")&&d.querySelector(".itAct").checked===!was;
    return JSON.stringify({open:open, title:title, name:p.name, secs:secs, savedPrice:savedPrice, off:off, was:was, stillOpen:stillOpen, price0:price0==null?null:price0}) })()`));
  check('a press on a card opens its window at the side, named, in parts', o.open && o.title === o.name && o.secs >= 4, JSON.stringify(o));
  check('a field in the window saves as the table does', o.savedPrice === 12.5, JSON.stringify(o));
  check('stopping it there fades its card, and the window stays open with the new state', o.was ? (o.off && o.stillOpen) : (!o.off && o.stillOpen), JSON.stringify(o));
  await shot('cards-window.png');
  const c = JSON.parse(await ev(`(async function(){ var id=${JSON.stringify(r.id)}, p=S.products.filter(function(x){return x.id===id})[0];
    var act=document.querySelector("#recDrawer .itAct"); act.click(); await __w(400); ${o.price0 == null ? 'delete p.price;' : 'p.price=' + JSON.stringify(o.price0) + ';'} saveProduct(p);
    document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); await __w(400); var closed=document.getElementById("recDrawer").hidden;
    var sw=document.querySelector('#view .recSwB[data-v="table"]'); if(sw) sw.click(); await __w(400); var table=!!document.querySelector("#view #itTableWrap table");
    var sw2=document.querySelector('#view .recSwB[data-v="cards"]'); if(sw2) sw2.click(); await __w(300);
    S.tab="order"; render(); return JSON.stringify({closed:closed, table:table, back:!!document.querySelector('#view .recCard')===false}) })()`));
  check('Esc closes the window', c.closed, JSON.stringify(c));
  check('the table is one press away', c.table, JSON.stringify(c));
  await ev(`(async function(){ S.tab="items"; render(); await __w(300); return 1 })()`); await shot('cards-grid.png');
  // 1.7.322/325 (owner): one screen «الأصناف والمكونات»; «المكونات» in an item's window opens its own small window in the middle; closing it brings the item back
  const ing = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); for(var i=0;i<30&&!S.cat;i++) await __w(200); render(); await __w(300);
    var parts=Array.prototype.map.call(document.querySelectorAll("#itemSecs .itemSec"),function(b){ return b.dataset.isec });
    var id=${JSON.stringify(r.id)}; recOpen("p",id); await __w(400);
    var b=document.querySelector("#recDrawer .recIng"); if(b) b.click(); await __w(600);
    var d=document.getElementById("recDrawer"), pn=d.querySelector(".recPanel").getBoundingClientRect();
    var r2={parts:parts, btn:!!b, kind:REC.kind, rows:d.querySelectorAll(".catLine[data-f=qty]").length, add:!!d.querySelector(".catLineAdd"), tab:S.tab, sec:S.itemSec, w:Math.round(pn.width), mid:Math.abs((pn.left+pn.right)/2-innerWidth/2)<40, noCard:!document.querySelector('#itemSecs .itemSec[data-isec="recipes"]')};
    document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); await __w(400); r2.back=REC.kind+"|"+REC.id===("p|"+id);
    recClose(); await __w(300); S.itemSec="list"; S.tab="order"; render(); return JSON.stringify(r2) })()`));
  check('the items screen holds the items, materials, offers and links as its parts (no recipes card)', ['list', 'items', 'bundles', 'links'].every(k => ing.parts.indexOf(k) >= 0) && ing.noCard, JSON.stringify(ing));
  check('«المكونات» opens the ingredients in a small window in the middle (its lines, add), the screen stays', ing.btn && ing.kind === 'ing' && ing.rows >= 1 && ing.add && ing.tab === 'items' && ing.sec === 'list' && ing.mid && ing.w <= 880, JSON.stringify(ing));
  check('closing the ingredients brings the item\'s window back', ing.back, JSON.stringify(ing));
  // 1.7.318: the materials too
  const m = JSON.parse(await ev(`(async function(){ S.tab="recipes"; S.recSec="items"; render(); for(var i=0;i<30&&!S.cat;i++) await __w(200); render(); await __w(400);
    var g=document.querySelector('#view .grpSec[data-gk="m"]'); if(g&&!g.classList.contains("on")) g.click(); await __w(400);
    var c=document.querySelector('#view .recCard[data-rec="m"]'); if(!c) return JSON.stringify({none:1, table:!!document.querySelector("#catItems table")});
    var id=c.dataset.id, it=S.cat.items.filter(function(x){return x.id===id})[0]; c.click(); await __w(400);
    var d=document.getElementById("recDrawer"), open=!d.hidden&&d.querySelector("#recTitle").textContent===it.name, f=d.querySelector('.catItem[data-f="shelfLife"]');
    document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); await __w(300); S.tab="order"; render();
    return JSON.stringify({open:open, field:!!f, table:false}) })()`));
  check('the materials show as cards, and a press opens the window with their fields', !m.none && m.open && m.field, JSON.stringify(m));
  // 1.7.319: the occasions too; a new one opens in its window
  const e = JSON.parse(await ev(`(async function(){ S.tab="calendar"; render(); await __w(300); var n0=S.events.length;
    document.getElementById("addEvent").click(); await __w(500); var ne=S.events[S.events.length-1], d=document.getElementById("recDrawer");
    var open=!d.hidden&&!!d.querySelector('.evIn[data-f="mult"][data-id="'+ne.id+'"]'), card=!!document.querySelector('#view .recCard[data-rec="ev"][data-id="'+ne.id+'"]');
    S.events=S.events.filter(function(x){ return x.id!==ne.id }); saveEvents(); relearn(); render(); await __w(300); var closed=d.hidden||!d.classList.contains("on");
    S.tab="order"; render(); return JSON.stringify({n0:n0, open:open, card:card, closed:closed}) })()`));
  check('the occasions show as cards; a new one opens in its window, which closes once it is gone', e.open && e.card && e.closed, JSON.stringify(e));
  // 1.7.324 (owner): the page behind the window stays still, on opening and on scrolling over it
  const sc = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var g=document.querySelector('#view .grpSec[data-gk="p"]'); if(g&&!g.classList.contains("on")) g.click(); await __w(300);
    window.scrollTo(0,40); await __w(100); var y0=scrollY; var c=document.querySelector('#view .recCard'); c.click(); await __w(400); return JSON.stringify({y0:y0, y1:scrollY}) })()`));
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 60, y: 500, deltaX: 0, deltaY: -600 }); await ev('__w(400)');
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 900, y: 500, deltaX: 0, deltaY: -600 }); await ev('__w(400)');
  const sa = JSON.parse(await ev('JSON.stringify({y:scrollY})')); await ev('recClose(); S.tab="order"; render(); 1');
  check('the page behind the window stays where it was, on opening and on scrolling over it', sc.y1 === sc.y0 && sa.y === sc.y0, JSON.stringify({ sc, sa }));
  // 1.7.326 (owner: the group would not change): a choice from a list in the window lands even if the screen redraws while the list is open
  const gp = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var p=S.products.filter(function(x){ return grpOf("p",x)!=="_" })[0]; if(!p) return JSON.stringify({none:1}); recOpen("p",p.id); await __w(400);
    var s=document.querySelector("#recDrawer .grpPick"), g0=grpOf("p",p), other=Array.prototype.filter.call(s.options,function(o){ return o.value!==s.value&&o.value!=="_" })[0];
    s.focus(); s.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,cancelable:true,button:0})); await __w(200); render(); await __w(200);
    var tp=document.querySelector(".tpk"), hit=tp?Array.prototype.filter.call(tp.querySelectorAll(".tpk-o"),function(o){ return o.textContent.trim()===other.textContent.trim() })[0]:null; if(hit) hit.click(); await __w(500);
    var now=grpOf("p",p); grpPut("p",p.id,g0); recClose(); S.tab="order"; render(); return JSON.stringify({want:other.value, now:now, hit:!!hit}) })()`));
  check('a group chosen in the window is saved, even when the screen redraws while its list is open', gp.none || (gp.hit && gp.now === gp.want), JSON.stringify(gp));
  // 1.7.327 (owner): an item's photo: made small on the device (at most 800px, light), shown on its card, removable
  const ph = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300);
    var c=document.createElement("canvas"); c.width=2400; c.height=1800; var x=c.getContext("2d"); var g=x.createLinearGradient(0,0,2400,1800); g.addColorStop(0,"#c84"); g.addColorStop(1,"#248"); x.fillStyle=g; x.fillRect(0,0,2400,1800); x.fillStyle="#fff"; x.font="bold 220px sans-serif"; x.fillText("TALABIA",300,900);
    var blob=await new Promise(function(r){ c.toBlob(r,"image/png") }), file=new File([blob],"big.png",{type:"image/png"});
    var p=S.products.filter(function(q){ return q.active!==false })[0]; recOpen("p",p.id); await __w(400);
    var inp=document.querySelector("#recDrawer .itImgIn"), dt=new DataTransfer(); dt.items.add(file); inp.files=dt.files; inp.dispatchEvent(new Event("change",{bubbles:true}));
    for(var i=0;i<40&&!p.img;i++) await __w(150); await __w(400);
    var im=new Image(); im.src=p.img||""; await new Promise(function(r){ im.onload=r; im.onerror=r });
    var g2=document.querySelector('#view .grpSec[data-gk="p"][data-g="'+grpOf("p",p)+'"]'); if(g2&&!g2.classList.contains("on")) g2.click(); await __w(300);
    var card=document.querySelector('#view .recCard[data-id="'+p.id+'"] .recImg img'), prev=!!document.querySelector("#recDrawer .recPicF.has img");
    var del=document.querySelector("#recDrawer .itImgDel"); if(del) del.click(); await __w(300); var gone=!p.img;
    recClose(); S.tab="order"; render();
    return JSON.stringify({orig:blob.size, kb:p.img===undefined?null:null, w:im.naturalWidth, h:im.naturalHeight, type:(im.src.slice(0,30).split(";")[0].replace("data:","")), len:im.src.length, card:!!card, prev:prev, gone:gone}) })()`));
  check('a photo is made small on the device (800px long side, under 220KB) and shown on the card and in the window; it can be removed', ph.w === 800 && ph.h === 600 && ph.len < 220000 && /webp|jpeg/.test(ph.type || '') && ph.card && ph.prev && ph.gone, JSON.stringify(ph));
  // 1.7.328 (owner): nothing in a window is kept until «حفظ»; «إلغاء» puts it back
  const sv = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var p=S.products.filter(function(q){ return q.active!==false })[0], c0=p.cost; recOpen("p",p.id); await __w(400);
    var d=document.getElementById("recDrawer"), save=d.querySelector(".recSave"), off0=save.disabled;
    var w0=0, orig=S.db&&S.db.doc; var f=d.querySelector('.itIn[data-f="cost"]'); f.value="7.25"; f.dispatchEvent(new Event("input",{bubbles:true})); await __w(500);
    var dirty=!save.disabled, live=p.cost, held=!!(DRAFT&&DRAFT.q.p[p.id]);
    d.querySelector(".recCancel").click(); await __w(500); var back=p.cost===c0, closed=!REC.kind;
    recOpen("p",p.id); await __w(400); f=d.querySelector('.itIn[data-f="cost"]'); f.value="7.25"; f.dispatchEvent(new Event("input",{bubbles:true})); await __w(500);
    d.querySelector(".recSave").click(); await __w(300); var kept=p.cost===7.25, clean=d.querySelector(".recSave").disabled, open=REC.kind==="p";
    if(c0==null) delete p.cost; else p.cost=c0; saveProduct(p); recClose(); S.tab="order"; render();
    return JSON.stringify({off0:off0, dirty:dirty, live:live, held:held, back:back, closed:closed, kept:kept, clean:clean, open:open}) })()`));
  check('a change in the window shows at once but is held; «حفظ» lights up', sv.off0 && sv.dirty && sv.live === 7.25 && sv.held, JSON.stringify(sv));
  check('«إلغاء» puts it back as it was and closes', sv.back && sv.closed, JSON.stringify(sv));
  check('«حفظ» keeps it and closes the window (1.7.352)', sv.kept && !sv.open, JSON.stringify(sv));
  // 1.7.329 (owner): every screen where data is filled in: the save bar; leaving with changes stays and asks; إلغاء puts back; حفظ keeps
  const pg = JSON.parse(await ev(`(async function(){ window.PG_ON=true; window.REC_VIEW_FORCE="table"; S.tab="items"; S.itemSec="list"; render(); await __w(300);
    var f=document.querySelector('#view .itIn[data-f="cost"]'); if(!f){ var g=document.querySelector('#view .grpSec[data-gk="p"]'); if(g) g.click(); await __w(300); f=document.querySelector('#view .itIn[data-f="cost"]') }
    var id=f.dataset.id, p=S.products.filter(function(x){ return x.id===id })[0], c0=p.cost; f.value="9.5"; f.dispatchEvent(new Event("input",{bubbles:true})); await __w(300);
    var bar=document.getElementById("pgSave"), on=bar&&bar.classList.contains("on"), live=p.cost;
    document.querySelector('#tabs button[data-tab="order"]').click(); await __w(500); var stayed=S.tab==="items", ask=bar.classList.contains("ask");
    bar.querySelector(".pgCancel").click(); await __w(600); var back=p.cost===c0, went=S.tab==="order";
    S.tab="items"; render(); await __w(300); f=document.querySelector('#view .itIn[data-id="'+id+'"][data-f="cost"]'); f.value="9.5"; f.dispatchEvent(new Event("input",{bubbles:true})); await __w(300);
    bar.querySelector(".pgOk").click(); await __w(300); var kept=p.cost===9.5, off=!bar.classList.contains("on");
    S.tab="order"; render(); await __w(200); var free=S.tab==="order";
    if(c0==null) delete p.cost; else p.cost=c0; saveProduct(p); window.PG_ON=false; window.REC_VIEW_FORCE=null; render();
    return JSON.stringify({on:on, live:live, stayed:stayed, ask:ask, back:back, went:went, kept:kept, off:off, free:free}) })()`));
  check('a change on a screen shows at once and brings the save bar', pg.on && pg.live === 9.5, JSON.stringify(pg));
  check('leaving with changes keeps you on the screen, the bar asking; تجاهلها puts it back and goes on', pg.stayed && pg.ask && pg.back && pg.went, JSON.stringify(pg));
  check('حفظ keeps it, the bar goes, and leaving is free', pg.kept && pg.off && pg.free, JSON.stringify(pg));
  // 1.7.331: the sales keep saving by themselves, and say so
  const as = JSON.parse(await ev(`(async function(){ S.tab="entry"; render(); await __w(400); var f=document.querySelector('#view .entIn[data-f="sold"]'); if(!f) return JSON.stringify({none:1});
    var v0=f.value; f.value=String((+v0||0)+1); f.dispatchEvent(new Event("input",{bubbles:true})); await __w(250); var on=!!document.querySelector("#autoSaved.on"), bar=!!document.querySelector("#pgSave.on");
    f.value=v0; f.dispatchEvent(new Event("input",{bubbles:true})); await __w(200); S.tab="order"; render(); return JSON.stringify({on:on, bar:bar}) })()`));
  check('the sales save by themselves with a small «حُفظ تلقائياً» mark, no save bar there', as.none || (as.on && !as.bar), JSON.stringify(as));
  // 1.7.334 (owner): the window fits every screen: wholly inside it, and all of it in view on a desktop screen
  for (const [w, h, n] of [[1920, 1000, '1920'], [1366, 700, '1366'], [390, 800, '390']]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
    const fw = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var p=S.products.filter(function(x){ return x.active!==false&&!x.mto })[0]; recOpen("p",p.id); await __w(500);
      var pn=document.querySelector("#recDrawer .recPanel").getBoundingClientRect(), b=document.querySelector("#recDrawer .recBody"); var r={top:pn.top, bottom:pn.bottom, h:innerHeight, w:innerWidth, left:pn.left, right:pn.right, scroll:b.scrollHeight>b.clientHeight+1}; recClose(); await __w(300); return JSON.stringify(r) })()`));
    check(n + 'px: the window sits wholly inside the screen' + (w > 500 ? ', all of it in view' : ''), fw.top >= 0 && fw.bottom <= fw.h && fw.left >= 0 && fw.right <= fw.w && (w < 500 || !fw.scroll), JSON.stringify(fw));
  }
  await send('Emulation.clearDeviceMetricsOverride', {});
  // 1.7.340 (owner): in the item window, the branches: a switch per branch (kept for حفظ, then written to that branch), and where an edit goes
  const br = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var p=S.products.filter(function(x){ return x.active!==false })[0]; prodCov(); for(var i=0;i<40&&!(PCOV&&PCOV.by);i++) await __w(200);
    recOpen("p",p.id); await __w(500); var d=document.getElementById("recDrawer"), sw=d.querySelectorAll(".itBrOn"), scope=d.querySelectorAll(".itScope").length;
    if(!sw.length) return JSON.stringify({none:1, scope:scope, multi:!!S.multi});
    var s=Array.prototype.filter.call(sw,function(x){ return x.checked })[0]; if(!s) return JSON.stringify({noOn:1}); var bid=s.dataset.br;
    s.click(); await __w(400); var dirty=!d.querySelector(".recSave").disabled;
    var before=await Promise.resolve(BR.load(bid)); var still=(before.data.products||[]).filter(function(x){ return normName(x.name)===normName(p.name) })[0];
    d.querySelector(".recSave").click(); for(var j=0;j<40;j++){ await __w(200); var r=await Promise.resolve(BR.load(bid)); var q=(r.data.products||[]).filter(function(x){ return normName(x.name)===normName(p.name) })[0]; if(q&&q.active===false) break }
    var after=q&&q.active===false; recOpen("p",p.id); await __w(500);   /* 1.7.352: حفظ closes the window; open it again */
    var s2=d.querySelector('.itBrOn[data-br="'+bid+'"]'); if(s2&&!s2.checked){ s2.click(); await __w(300); d.querySelector(".recSave").click() } for(var k=0;k<40;k++){ await __w(200); var r2=await Promise.resolve(BR.load(bid)); var q2=(r2.data.products||[]).filter(function(x){ return normName(x.name)===normName(p.name) })[0]; if(q2&&q2.active!==false) break }
    recClose(); S.tab="order"; render(); return JSON.stringify({rows:sw.length, scope:scope, dirty:dirty, heldUntilSave:!!(still&&still.active!==false), after:after, back:!!(q2&&q2.active!==false)}) })()`));
  check('the item window lists the brand\'s branches with a switch each, and where an edit goes', br.none ? !br.multi : (br.rows >= 1 && br.scope === 2), JSON.stringify(br));
  if (!br.none && !br.noOn) check('turning it off in another branch waits for حفظ, then that branch has it inactive; turned on again the same way', br.dirty && br.heldUntilSave && br.after && br.back, JSON.stringify(br));
  // 1.7.342 (owner): every field in the item window the same size
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1000, deviceScaleFactor: 1, mobile: false });
  const fw2 = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var p=S.products.filter(function(x){ return x.active!==false&&!x.mto })[0]; recOpen("p",p.id); await __w(600);
    var ws=Array.prototype.map.call(document.querySelectorAll('#recDrawer .recV input:not([type=checkbox]), #recDrawer .recV select'),function(e){ return Math.round(e.getBoundingClientRect().width) }); recClose(); S.tab="order"; render(); return JSON.stringify(ws) })()`));
  await send('Emulation.clearDeviceMetricsOverride', {});
  check('every field in the item window has the same width', fw2.length > 3 && new Set(fw2).size === 1, JSON.stringify(fw2));
  // 1.7.347 (owner): the fields follow the longest text: a longer one widens them all, and they come back; the text in the middle
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1000, deviceScaleFactor: 1, mobile: false });
  const gr = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var p=S.products.filter(function(x){ return x.active!==false&&!x.mto })[0]; recOpen("p",p.id); await __w(600);
    var f=document.querySelector('#recDrawer .itIn[data-f="cost"]'), w0=Math.round(f.getBoundingClientRect().width), al=getComputedStyle(f).textAlign; f.value="1234567890123"; f.dispatchEvent(new Event("input",{bubbles:true})); await __w(200);
    var w1=Math.round(f.getBoundingClientRect().width), all=Array.prototype.map.call(document.querySelectorAll('#recDrawer .recV input:not([type=checkbox]), #recDrawer .recV select'),function(e){ return Math.round(e.getBoundingClientRect().width) });
    f.value=""; f.dispatchEvent(new Event("input",{bubbles:true})); await __w(200); var w2=Math.round(f.getBoundingClientRect().width); if(DRAFT&&DRAFT.dirty) draftUndo(); recClose(); S.tab="order"; render(); return JSON.stringify({w0:w0, w1:w1, w2:w2, same:new Set(all).size===1, al:al}) })()`));
  await send('Emulation.clearDeviceMetricsOverride', {});
  check('a longer text widens all the fields together, and they come back; the text sits in the middle', gr.w1 > gr.w0 && gr.same && gr.w2 === gr.w0 && gr.al === 'center', JSON.stringify(gr));
  // 1.7.349 (owner): an ingredient turned off stays in its recipe but is not counted; on again, counted
  const lo = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); for(var i=0;i<30&&!S.cat;i++) await __w(200); var ctx=opCtx(S.cat,S.branchId);
    var p=S.products.filter(function(x){ var r=catFind(catBucket("r"),productKeys(x)); return r&&r.val.active!==false&&(r.val.lines||[]).length>=2 })[0]; if(!p) return JSON.stringify({none:1});
    var use=function(){ var acc={items:{},prods:{},bundled:{},unlinked:{},cycles:{},src:{}}; try{ opExpand(opCtx(S.cat,S.branchId),productKeys(p),10,acc,p.id,0,[]) }catch(e){ return {err:String(e)} } return acc.items };
    var r=catFind(catBucket("r"),productKeys(p)), ln=r.val.lines[0], id=ln.item, before=use()[id]||0;
    recOpen("p",p.id); await __w(400); document.querySelector("#recDrawer .recIng").click(); await __w(600);
    var sw=document.querySelector('#recDrawer .catLine[data-f="on"][data-i="0"]'); sw.click(); await __w(400); var off=!!ln.off, mid=use()[id]||0, faded=!!document.querySelector("#recDrawer tr.lineOff");
    document.querySelector("#recDrawer .recCancel").click(); await __w(400); var r2=catFind(catBucket("r"),productKeys(p)), back=!r2.val.lines[0].off&&(use()[id]||0)===before;
    recClose(); S.tab="order"; render(); return JSON.stringify({before:before, off:off, mid:mid, faded:faded, back:back}) })()`));
  check('an ingredient switched off is kept but not counted (and إلغاء puts it back on)', lo.none || (lo.before > 0 && lo.off && lo.mid < lo.before && lo.faded && lo.back), JSON.stringify(lo));
  // 1.7.350 (owner): the chosen edit scope stands out; an empty field shows nothing (no "-")
  const sc2 = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var p=S.products.filter(function(x){ return x.active!==false })[0]; recOpen("p",p.id); await __w(500);
    var on=document.querySelector("#recDrawer .itScope.on"), off=document.querySelector("#recDrawer .itScope:not(.on)"), c=document.querySelector('#recDrawer .itIn[data-f="cost"]'); var r={onBg:on?getComputedStyle(on).backgroundColor:"", offBg:off?getComputedStyle(off).backgroundColor:"", ph:c?getComputedStyle(c,"::placeholder").color:"", none:!on}; recClose(); S.tab="order"; render(); return JSON.stringify(r) })()`));
  check('the chosen edit scope stands out; an empty field shows nothing', (sc2.none || sc2.onBg !== sc2.offBg) && /rgba\(.*, 0\)|transparent/.test(sc2.ph), JSON.stringify(sc2));
  // 1.7.351 (owner): the boxes' rows one height (fields on one line across the boxes), a note behind ⓘ, no name over its field
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1000, deviceScaleFactor: 1, mobile: false });
  const rw = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var p=S.products.filter(function(x){ return x.active!==false&&!x.mto })[0]; recOpen("p",p.id); await __w(600);
    var R=Array.prototype.filter.call(document.querySelectorAll("#recDrawer .recSec:not(.recBr) .recRow"),function(r){ return !r.querySelector(".recChips") });
    var hs=R.map(function(r){ return Math.round(r.getBoundingClientRect().height) }), over=R.filter(function(r){ var a=r.querySelector(".recL").getBoundingClientRect(), b=r.querySelector(".recV").getBoundingClientRect(); return a.left<b.right-1&&b.left<a.right-1 }).length, tips=document.querySelectorAll("#recDrawer .recTip").length, smalls=document.querySelectorAll("#recDrawer .recSec .recL small").length;
    recClose(); S.tab="order"; render(); return JSON.stringify({hs:hs, over:over, tips:tips, smalls:smalls}) })()`));
  await send('Emulation.clearDeviceMetricsOverride', {});
  check('the boxes\' rows share one height, no name over its field, notes behind ⓘ', new Set(rw.hs).size === 1 && rw.over === 0 && rw.tips > 0 && rw.smalls === 0, JSON.stringify(rw));
  // 1.7.352 (owner): «صنف جديد» opens the new item's window (kept only on حفظ); حفظ closes the window and says so above it
  const ni = JSON.parse(await ev(`(async function(){ S.tab="items"; S.itemSec="list"; render(); await __w(300); var n0=S.products.length;
    document.getElementById("addItem").click(); await __w(500); var open=REC.kind==="p"&&!!document.querySelector("#recDrawer .recNameIn"), n1=S.products.length;
    document.querySelector("#recDrawer .recCancel").click(); await __w(400); var n2=S.products.length;
    document.getElementById("addItem").click(); await __w(500); var nm=document.querySelector("#recDrawer .recNameIn"); nm.value="صنف اختبار"; nm.dispatchEvent(new Event("input",{bubbles:true})); await __w(300);
    document.querySelector("#recDrawer .recSave").click(); await __w(400); var closed=!REC.kind, n3=S.products.length, ts=document.querySelector(".toast"), tz=ts?+getComputedStyle(ts).zIndex:0, dz=+getComputedStyle(document.getElementById("recDrawer")).zIndex;
    var np=S.products.filter(function(x){ return x.name==="صنف اختبار" })[0]; if(np){ S.products.splice(S.products.indexOf(np),1); try{ deleteProduct(np.id) }catch(e){} } S.tab="order"; render();
    return JSON.stringify({open:open, added:n1===n0+1, gone:n2===n0, closed:closed, kept:n3===n0+1, tz:tz, dz:dz}) })()`));
  check('«صنف جديد» opens its window; إلغاء drops it; حفظ keeps it, closes the window, and the message shows above it', ni.open && ni.added && ni.gone && ni.closed && ni.kept && ni.tz > ni.dz, JSON.stringify(ni));
});
