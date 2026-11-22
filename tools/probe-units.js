'use strict';
// which units the analysis items of each branch use (a probe on a copy of the records): node tools/probe-units.js
const { runReal } = require('./real-app');
runReal(async (ev) => {
  const r = await ev(`(async function(){ var out=[]; for(var b of branchList()){ await openBranch(b.id); for(var i=0;i<40&&(S.branchId!==b.id||S.demo);i++) await __w(150); await __w(300);
    var pl=chProducts(null), u={}; pl.forEach(function(p){ var x=unitOf(p); (u[x]=u[x]||[]).push(p.name) }); out.push({b:b.id, common:commonUnit(pl)||null, units:Object.keys(u).map(function(k){ return k+":"+u[k].length+(u[k].length<4?"("+u[k].join("،")+")":"") })}) } return JSON.stringify(out) })()`);
  console.log(r);
});
