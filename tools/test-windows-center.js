'use strict';
/* 1.7.466 (owner edit 5): no window opens from the side; every window (the plain ones and the former side drawers:
   an employee's edit, a request's detail, a payroll line) opens in the middle of the screen, rising in smoothly.
   node tools/test-windows-center.js */
const { runReal, check } = require('./real-app');
runReal(async (ev, send) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  const r = JSON.parse(await ev(`(async function(){ var out={}, pos=function(){ var w=document.querySelector("#alModal .alWin"); if(!w) return null; var b=w.getBoundingClientRect(); return {dx:Math.abs((b.left+b.right)/2-innerWidth/2), dy:Math.abs((b.top+b.bottom)/2-innerHeight/2), full:b.height>=innerHeight-2, anim:getComputedStyle(w).animationName} };
    hrDrawer("نافذة جانبية سابقاً","<p>محتوى</p>"); await __w(300); out.drawer=pos(); alClose();
    alOpen("نافذة عادية","<p>محتوى</p>"); await __w(300); out.plain=pos(); alClose();
    return JSON.stringify(out) })()`));
  const ok = (p) => p && p.dx < 4 && p.dy < 4 && !p.full && /alRise/.test(p.anim);
  check('a former side drawer opens in the middle of the screen, rising in (not full height at the edge)', ok(r.drawer), JSON.stringify(r));
  check('a plain window opens in the middle with the same motion', ok(r.plain), JSON.stringify(r));
});
