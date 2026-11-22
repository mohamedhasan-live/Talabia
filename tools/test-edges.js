'use strict';
/*
 * Every screen lines up with the header (owner, 1.7.292: «why is there no evenness», then «apply it to the whole app»):
 * the screen's content starts and ends where the header's does (the app's mark on one side, its last button on the other),
 * on Talabia's own screens and inside the module pages (quality, HR), at the computer's, tablet's and phone's width.
 *   node tools/test-edges.js
 */
const { runReal, check } = require('./real-app');
const SIZES = [['desktop', 1600, 1000, false], ['tablet', 820, 1180, true], ['phone', 390, 844, true]];
runReal(async (ev, send) => {
  for (const [nm, w, h, mob] of SIZES) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: mob }); await ev('__w(600)');
    const r = JSON.parse(await ev(`(async function(){ var out=[], tabs=Array.prototype.filter.call(document.querySelectorAll("#tabs button[data-tab]"),function(b){ return !b.hidden }).map(function(b){ return b.dataset.tab });
      var hdr=function(){ var hd=document.querySelector("header.top"), cs=getComputedStyle(hd), r=hd.getBoundingClientRect(); return {l:r.left+parseFloat(cs.paddingLeft), r:r.right-parseFloat(cs.paddingRight)} };
      for(var t of tabs){ S.tab=t; render(); await __w(t==="expiry"||t==="hr"||t==="tasks"?1500:300); var H=hdr(), L=1e9, R=-1e9;
        var host=t==="expiry"?document.getElementById("expiryHost"):t==="hr"?document.getElementById("hrHost"):t==="tasks"?document.getElementById("tasksHost"):null;
        var roots=[document.getElementById("view")].concat(host&&!host.hidden?[host]:[]);
        roots.forEach(function(root){ Array.prototype.forEach.call(root.children,function(c){ if(!c.getClientRects().length) return; var b=c.getBoundingClientRect(); if(b.width<40) return; L=Math.min(L,b.left); R=Math.max(R,b.right) }) });
        /* inside a module page: its own content's edges */
        var f=host&&!host.hidden&&host.querySelector("iframe"), inner=null;
        try{ var d=f&&f.contentDocument; if(d&&d.body){ var fr=f.getBoundingClientRect(), z=1, il=1e9, ir=-1e9;
          Array.prototype.forEach.call(d.querySelectorAll("main > *, .content > *, .page-content-wrapper > *"),function(c){ if(!c.getClientRects().length) return; var b=c.getBoundingClientRect(); if(b.width<40) return; il=Math.min(il,b.left*z); ir=Math.max(ir,b.right*z) });
          if(il<1e9) inner={l:Math.round(fr.left+il), r:Math.round(fr.left+ir)} } }catch(x){}
        out.push({t:t, hl:Math.round(H.l), hr:Math.round(H.r), l:Math.round(L), r:Math.round(R), inner:inner}) }
      S.tab="order"; render(); return JSON.stringify(out) })()`));
    const bad = r.filter(x => x.l < 1e8 && (Math.abs(x.l - x.hl) > 3 || Math.abs(x.r - x.hr) > 3 || (x.inner && (Math.abs(x.inner.l - x.hl) > 3 || Math.abs(x.inner.r - x.hr) > 3))));
    check(nm + ': every screen starts and ends where the header does (' + r.length + ' screens)', !bad.length, JSON.stringify(bad.slice(0, 6)));
  }
  await send('Emulation.clearDeviceMetricsOverride');
});
