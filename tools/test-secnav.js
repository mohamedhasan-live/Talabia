'use strict';
// 1.7.290 (owner: pressing a section on the bar opens its screen, whole): every section's tab opens one of its own screens
// straight away, with no list over the screen   node tools/test-secnav.js
const { runReal, check } = require('./real-app');
runReal(async (ev, send) => {
  await ev('(function(){ S.tab="order"; render(); return 1 })()'); await ev('__w(500)');
  const keys = JSON.parse(await ev('JSON.stringify(Array.prototype.map.call(document.querySelectorAll("#secNav .snTab"),function(b){return b.dataset.g}))'));
  for (const k of keys) {
    const r = JSON.parse(await ev(`(async function(){ document.querySelector('#secNav .snTab[data-g="${k}"]').click(); await __w(400); return JSON.stringify({k:"${k}", tab:S.tab, grp:NAV_GROUP[S.tab]||"admin", panel:!!document.querySelector("#secNav .snPanel.on"), cur:(document.querySelector("#secNav .snTab.cur")||{dataset:{}}).dataset.g}) })()`));
    check(k + ': its tab opens its own screen at once, no list over the screen', r.grp === k && r.cur === k && !r.panel, JSON.stringify(r));
    // 1.7.356 (owner): hovering on the section text does not open dropdown; hovering on the arrow button shows its screens
    const hvTab = JSON.parse(await ev(`(async function(){ var t=document.querySelector('#secNav .snItem[data-g="${k}"] .snTab'); if(!t) return JSON.stringify({open:false}); t.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})); await __w(350); var open=!!document.querySelector('#secNav .snPanel.on'); t.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:document.body})); await __w(200); return JSON.stringify({open:open}) })()`));
    check(k + ': hovering on section text does NOT open dropdown', !hvTab.open, JSON.stringify(hvTab));

    const hv = JSON.parse(await ev(`(async function(){ var t=document.querySelector('#secNav .snItem[data-g="${k}"] .snArrBtn')||document.querySelector('#secNav .snTab[data-g="${k}"]'); t.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})); await __w(450); var p=document.querySelector('#secNav .snPanel.on'), n=p?p.querySelectorAll('.snGo').length:0, w=p?Math.round(p.getBoundingClientRect().width):0; t.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:document.body})); await __w(450); return JSON.stringify({open:!!p, items:n, w:w, closed:!document.querySelector('#secNav .snPanel.on')}) })()`));
    check(k + ': resting the mouse on arrow shows its screens in a small list, leaving closes it', (k === 'home' ? !hv.open : hv.open && hv.items >= 1 && hv.w <= 400 && hv.closed), JSON.stringify(hv));
    // 1.7.307 (owner's video): a press opens the screen only; the list does not come up under the mouse after it
    const pr = JSON.parse(await ev(`(async function(){ var t=document.querySelector('#secNav .snTab[data-g="${k}"]'); t.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})); await __w(80); t.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); t.click(); await __w(80); var t2=document.querySelector('#secNav .snTab[data-g="${k}"]'); t2.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})); await __w(600); var open=!!document.querySelector('#secNav .snPanel.on'); t2.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:document.body})); document.body.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})); await __w(300); return JSON.stringify({open:open}) })()`));
    check(k + ': a press opens its screen without the list coming up', !pr.open, JSON.stringify(pr));
    // 1.7.310 (owner: a section sometimes needed a second press): a real mouse rests on it (its list opens), then one press opens it
    await ev('(function(){ S.tab="setup"; render(); return 1 })()'); await ev('__w(300)');
    const pt = JSON.parse(await ev(`(function(){ var b=(document.querySelector('#secNav .snItem[data-g="${k}"] .snArrBtn')||document.querySelector('#secNav .snTab[data-g="${k}"]')).getBoundingClientRect(); return JSON.stringify({x:Math.round(b.left+b.width/2), y:Math.round(b.top+b.height/2)}) })()`));
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y }); await ev('__w(450)');
    const listUp = await ev('!!document.querySelector("#secNav .snPanel.on")');
    const tabPt = JSON.parse(await ev(`(function(){ var b=document.querySelector('#secNav .snTab[data-g="${k}"]').getBoundingClientRect(); return JSON.stringify({x:Math.round(b.left+b.width/2), y:Math.round(b.top+b.height/2)}) })()`));
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: tabPt.x, y: tabPt.y, button: 'left', clickCount: 1 }); await ev('__w(40)');
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: tabPt.x, y: tabPt.y, button: 'left', clickCount: 1 }); await ev('__w(400)');
    const one = JSON.parse(await ev('JSON.stringify({grp:NAV_GROUP[S.tab]||"admin", list:!!document.querySelector("#secNav .snPanel.on")})'));
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 600 }); await ev('__w(300)');
    check(k + ': with its list open under the mouse, one press opens its screen (and the list goes)', (k === 'admin' || k === 'home' || listUp) && one.grp === k && !one.list, JSON.stringify({ listUp, one }));
  }
});