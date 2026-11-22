'use strict';
/*
 * 1.7.268 (owner: «عايز توازي الأعمدة هنا، عايز محاذاة»): in the الاحتياطي الوقائي menu of an order card, every row's
 * الاحتياطي and المطلوب values sit in the same column as the others and under their header, within 1px —
 * the long rows (50٪ (احتياطي متوازن قياسي), تلقائي) included. Desktop and phone width. On a copy of this computer's records.
 *
 *   node tools/test-res-align.js
 */
const { runReal, check, J } = require('./real-app');

runReal(async (ev, send) => {
  const measure = async (label) => JSON.parse(await ev(`(async function(){
    S.tab="order"; render(); await __w(500);
    var d=document.querySelector("#view details.cardResDrop"); if(!d) return JSON.stringify({none:true});
    d.open=true; d.dispatchEvent(new Event("toggle")); await __w(300);
    var m=d.querySelector(".cardResMenu"), hd=m.querySelectorAll(".resCols span"), rows=Array.prototype.slice.call(m.querySelectorAll(".cardResOpt:not(.resOtherGo)"));
    var box=function(el){ var r=el.getBoundingClientRect(); return {l:Math.round(r.left*10)/10, r:Math.round(r.right*10)/10, w:Math.round(r.width*10)/10} };
    var out={label:${J(label)}, head:{R:box(hd[1]), N:box(hd[2])}, rows:rows.map(function(o){ return {t:(o.firstElementChild.textContent||"").trim(), R:box(o.querySelector(".resR")), N:box(o.querySelector(".resN")), h:Math.round(o.getBoundingClientRect().height)} }),
      menu:box(m), over:m.scrollWidth>m.clientWidth+1};
    d.open=false; return JSON.stringify(out);
  })()`));
  const all = [];
  all.push(await measure('desktop'));
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  all.push(await measure('phone'));
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  all.forEach(M => {
    if (M.none) { check(M.label + ': an order card with the reserve menu', false, 'none'); return; }
    const off = [];
    M.rows.forEach(r => { ['R', 'N'].forEach(c => { if (Math.abs(r[c].l - M.head[c].l) > 1 || Math.abs(r[c].r - M.head[c].r) > 1) off.push(r.t + ' ' + c + ' ' + J(r[c]) + ' vs ' + J(M.head[c])); }); });
    check(M.label + ': every row\'s الاحتياطي and المطلوب sit under their headers within 1px (' + M.rows.length + ' rows)', M.rows.length >= 8 && !off.length, off.slice(0, 4).join(' ‖ '));
    check(M.label + ': nothing spills out of the menu', !M.over, J(M.menu));
  });
});
