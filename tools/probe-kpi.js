'use strict';
// why the analysis pulse can read 0 while the record has sales (a probe on a copy of the records): node tools/probe-kpi.js
const { runReal } = require('./real-app');
runReal(async (ev) => {
  const r = await ev(`(async function(){ S.tab="stats"; AN.lv="branch"; render(); await __w(1200);
    var b=document.querySelector('.statPreset[data-k="m1"]'); if(b){ b.click(); await __w(800) }
    var rng=statRange(), D=chartData(rng,null), pl=chProducts(null);
    return JSON.stringify({branch:S.branchId, brand:CUR_BRAND, rng:rng, empty:D.empty, kpis:(D.kpis||[]).map(function(k){return {label:k.label,v:k.v}}), pl:pl.length, prods:S.products.length,
      pp:D.pp, sample:pl.slice(0,3).map(function(p){return p.name}) }) })()`);
  console.log(r);
});
