'use strict';
// what the tracker's tab counts stand for, on a copy of the records: node tools/probe-exp-counts.js
const { runReal } = require('./real-app');
runReal(async (ev) => {
  const r = await ev(`(async function(){ if(!EXP.has){ await expImport(); await __w(900) } S.tab="expiry"; render(); for(var i=0;i<40&&!(EXP.frame&&EXP.frame.contentDocument&&EXP.frame.contentDocument.querySelector('.tab .count'));i++) await __w(250); await __w(1500);
    var d=EXP.frame.contentDocument, tabs=Array.prototype.map.call(d.querySelectorAll('.tab'),function(t){ var c=t.querySelector('.count'); return (t.textContent||'').replace(/\\s+/g,' ').trim().slice(0,30)+' = '+(c?c.textContent:'') });
    var B=expBrand(curBranch().name), doc=expBuild(await expAll()), prods=doc.products.filter(function(p){ return p.brand===B&&!p.deleted }), kinds={};
    prods.forEach(function(p){ var k=p.kind||p.type||'product'; kinds[k]=(kinds[k]||0)+1 });
    var ents=doc.entries.filter(function(e){ return !e.deleted&&e.branch===curBranch().name }), live=ents.filter(function(e){ return !e.disposed });
    return JSON.stringify({branch:curBranch().name, tabs:tabs, brandProducts:prods.length, kinds:kinds, talabiaItems:S.products.filter(function(p){return p.active!==false}).length, materials:(S.cat&&S.cat.items||[]).filter(function(i){return i.active!==false}).length, entries:ents.length, live:live.length}) })()`);
  console.log(r);
});
