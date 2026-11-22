'use strict';
/*
 * 1.7.268 (owner's screenshots, «ينفع كده؟»): منحنى المبيعات draws the chosen period only (it said «آخر 12 شهراً» on a week),
 * its total is the period's own, the dashed line is the same number of days before it (shown only with data), and the
 * heat map leaves no empty box under its legend. On a copy of this computer's records, at branch level.
 *
 *   node tools/test-curve.js
 */
const { runReal, check, J } = require('./real-app');

runReal(async (ev) => {
  const R = JSON.parse(await ev(`(async function(){
    var out=[]; var ids=S.ws.branches.map(function(b){return b.id}).filter(function(id){ return id==="caneles-1"||id==="chezzz-1" });
    for(var bi=0;bi<ids.length;bi++){ await openBranch(ids[bi]); await __w(300);
      var P=panesLoad()||{}; P.stats="charts"; localStorage.setItem("talabia.panes.v1",JSON.stringify(P)); localStorage.setItem("talabia.chGroup.v1","0");
      S.tab="stats"; AN.lv="branch"; render(); await __w(400);
      var ks=["m1","w1","m0","all"];
      for(var i=0;i<ks.length;i++){ var k=ks[i];
        if(k==="all") document.querySelector('.statPeriod[data-p="0"]').click(); else document.querySelector('.statPreset[data-k="'+k+'"]').click();
        await __idle(); await __w(100);
        var rng=statRange(), R=insightRange(rng), pl=chProducts(null), tot=0;
        /* 1.7.290: with pieces and trays the curve is the unit sold most, so its total is that unit's */
        if(!commonUnit(pl)){ var gU={}; pl.forEach(function(p){ var u=unitOf(p); (gU[u]=gU[u]||[]).push(p) }); var vol=function(L){ var s=0; R.dates.forEach(function(d){ var x=chDay(L,d); if(x.any) s+=x.q }); return s }; var best=Object.keys(gU).sort(function(a,b){ return vol(gU[b])-vol(gU[a]) })[0]; if(best) pl=gU[best] }
        R.dates.forEach(function(d){ var x=chDay(pl,d); if(x.any) tot+=x.q });
        var card=document.getElementById("chPerCard"), say=card?(card.querySelector(".chSay")||card).innerText:"", m=say.replace(/,/g,"").match(/بِ?عت\\s*([\\d.]+)/);
        var dr=document.getElementById("chHeatDrill");
        out.push({br:ids[bi], p:k, total:Math.round(tot*100)/100, shown:m?+m[1]:null, say:say.replace(/\\s+/g," ").slice(0,140), year:/12 شهر/.test(card?card.innerText:""),
          dash:!!(card&&card.querySelector('path[stroke-dasharray]')), prevKey:/المدة نفسها قبلها/.test(card?card.innerText:""), dots:card?card.querySelectorAll(".chPDot").length:0,
          drillShown:!!(dr&&!dr.hidden&&dr.getClientRects().length), drillEmpty:!!(dr&&!dr.hidden&&!dr.textContent.trim()), all:periodPair(rng).all});
      }
    }
    return JSON.stringify(out);
  })()`));
  R.forEach(r => {
    const id = r.br + ' ' + r.p;
    if (r.shown == null) { check(id + ': the curve shows its period (or says there is too little)', /لا تكفي|بوحدات مختلفة/.test(r.say) || r.total === 0, r.say); return; }
    check(id + ': the curve\'s total is the period total (' + r.shown + ' / ' + r.total + ')', Math.abs(r.shown - Math.round(r.total)) <= 1, r.say);
    check(id + ': the curve never speaks of the last 12 months', !r.year, r.say);
    check(id + ': the dashed line and its key come together, and never on the whole record', r.dash === r.prevKey && !(r.all && r.dash), J(r));
    check(id + ': no empty box under the heat map', !r.drillEmpty && !r.drillShown, J(r));
  });
});
