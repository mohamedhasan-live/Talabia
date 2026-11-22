// 1.7.267: the Pulse KPIs, the trend card and the smart summary follow the chosen period.
const {chromium}=require('playwright');
let fails=0; const ok=(c,m)=>{ console.log((c?'PASS ':'FAIL ')+m); if(!c) fails++ };
(async()=>{
 const b=await chromium.launch(); const p=await b.newPage({viewport:{width:1600,height:1000}});
 const errs=[]; p.on('pageerror',e=>errs.push(e.message));
 await p.goto('file://'+process.argv[2]); await p.waitForTimeout(2000);
 await p.evaluate(()=>{ S.tab="stats"; render() }); await p.waitForTimeout(500);
 const read=async(k)=>{ await p.click('.statPreset[data-k="'+k+'"]'); await p.waitForTimeout(500);
   return p.evaluate(()=>{ var rng=statRange(), D=chartData(rng,null), R=insightRange(rng), pl=chProducts(null), t=0;
     R.dates.forEach(function(k){ var d=chDay(pl,k); if(d.any) t+=d.q });
     var T=periodTrend(rng);
     return {from:R.from,to:R.to, kpi:D.empty?null:Math.round(D.kpis[0].v), label:D.empty?'':D.kpis[0].label, total:Math.round(t), all:D.pp&&D.pp.all,
       trendHint:T.P.all?'all':'period', smart:(smartSummary(rng).match(/مبيعات الفرع[^<]*/)||[''])[0]} }) };
 const m1=await read('m1'), m0=await read('m0'), w0=await read('w0');
 await p.click('.statPeriod[data-p="0"]').catch(()=>{}); await p.waitForTimeout(500);
 const all=await p.evaluate(()=>{ var D=chartData(statRange(),null); return {label:D.kpis[0].label, all:D.pp.all} });
 console.log(JSON.stringify({m1,m0,w0,all}));
 ok(m1.kpi===m1.total,'last month: Pulse sales = the period total ('+m1.kpi+' / '+m1.total+')');
 ok(m0.kpi===m0.total,'this month: Pulse sales = the period total ('+m0.kpi+' / '+m0.total+')');
 ok(m1.kpi!==m0.kpi,'Pulse sales change between last month and this month');
 ok(/في الفترة/.test(m1.label),'label says in the period, not last 7 days');
 ok(m1.trendHint==='period','trend card compares the period with the days before it');
 ok(!m1.smart||/في الفترة/.test(m1.smart),'smart summary speaks of the period: '+m1.smart);
 ok(all.all&&/آخر 7 أيام/.test(all.label),'whole record keeps the last 7 days with a label saying so');
 ok(!errs.length,'no page errors '+errs.slice(0,2).join(' | '));
 await b.close(); console.log(fails?fails+' failed':'all passed'); process.exit(fails?1:0);
})();
