'use strict';
/*
 * 1.7.267 (owner: «راجع جميع تحليلات التطبيق والأرقام»): every headline number of the sales analysis, recomputed here from
 * the raw record (each day's entries, sold / lost / stock-out, demandOf) and compared with what the app shows, for every
 * branch with sales and the periods m1 / m0 / w0 / w1 / yday / the whole record; then the brand and establishment totals;
 * then one product switched to كجم, to show no figure adds حبة to كجم. On a copy of this computer's records.
 *
 *   node tools/test-audit.js            (--json prints every figure)
 */
const { runReal, check, J } = require('./real-app');
const SHOW = process.argv.includes('--json');

runReal(async (ev) => {
  const R = JSON.parse(await ev(`(async function(){
    var out={rows:[], brand:[], mixed:null};
    var raw=function(pl,ks){ var t=0, w=0, days=0, per={}; ks.forEach(function(k){ var it=(S.days[k]||{}).items||{}, any=false;
        Object.keys(it).forEach(function(pid){ if(hasSold(it[pid])) any=true });
        pl.forEach(function(p){ var e=it[p.id]; if(!hasSold(e)) return; var q=demandOf(e); t+=q; w+=+e.waste||0; per[p.id]=(per[p.id]||0)+q });
        if(any) days++ }); return {t:t, w:w, days:days, per:per} };
    var inRange=function(r){ return Object.keys(S.days).sort().filter(function(k){ return (!r.from||k>=r.from)&&(!r.to||k<=r.to) }) };
    var ids=S.ws.branches.map(function(b){return b.id});
    for(var bi=0;bi<ids.length;bi++){
      await openBranch(ids[bi]); await __w(300); if(!Object.keys(S.days).some(function(k){ var it=S.days[k].items||{}; return Object.keys(it).some(function(p){return hasSold(it[p])}) })) continue;
      S.tab="stats"; AN.lv="branch"; render(); await __w(300);
      var presets=["m1","m0","w0","w1","yday","all"];
      for(var pi=0;pi<presets.length;pi++){ var k=presets[pi];
        if(k==="all"){ var b0=document.querySelector('.statPeriod[data-p="0"]'); b0.click() } else document.querySelector('.statPreset[data-k="'+k+'"]').click();
        await __idle(); var rng=statRange(), ks=inRange(rng), act=activeProducts(), PR=periodReport(rng), x=raw(act,ks);
        var row={br:ids[bi], p:k, from:rng.from||"", to:rng.to||""};
        // the summary
        row.total=[Math.round(PR.totalQty*100)/100, Math.round(x.t*100)/100];
        row.days=[PR.days, x.days];
        row.wastePct=[PR.totalQty>0?Math.round(PR.totalWaste/PR.totalQty*1000)/10:null, x.t>0?Math.round(x.w/x.t*1000)/10:null];
        // the best seller and its share (in its unit)
        var best=PR.ranked[0], ids2=Object.keys(x.per).sort(function(a,b){return x.per[b]-x.per[a]}), rb=ids2[0];
        row.best=[best&&best.total>0?best.p.id:null, rb||null, best&&rb?Math.abs(best.total-x.per[rb])<1e-6:true];
        // Pulse: sales in the period (the period itself, or the last 7 days on the whole record)
        var D=chartData(rng,null), PP=periodPair(rng), xp=raw(chProducts(null),PP.A);
        row.pulse=D.empty?null:[Math.round((D.kpis[0].v!=null?D.kpis[0].v:(D.kpis[0].byUnit||[]).reduce(function(a,x){return a+x.v},0))*100)/100,   /* 1.7.290: units side by side when they mix; their sum is checked against the raw total */ Math.round(xp.t*100)/100, D.kpis[0].label];
        // the daily average shown on the summary (per recorded day)
        row.avg=[PR.days?Math.round(PR.totalQty/PR.days*100)/100:null, x.days?Math.round(x.t/x.days*100)/100:null];
        // the strongest weekday (by recorded day)
        var wd=[0,0,0,0,0,0,0], wn=[0,0,0,0,0,0,0]; ks.forEach(function(k2){ var it=(S.days[k2]||{}).items||{}, any=false, t=0; Object.keys(it).forEach(function(pid){ if(hasSold(it[pid])){ any=true; t+=demandOf(it[pid]) } }); if(any){ var d=parseYmd(k2).getDay(); wd[d]+=t; wn[d]++ } });
        var bestD=-1, bv=-1; wd.forEach(function(v,i){ if(wn[i]&&v/wn[i]>bv){ bv=v/wn[i]; bestD=i } });
        var card=statCardSmart("branch",rng,PR)||{}, sub=(document.querySelector('#view .paneSec[data-s="branch"] small')||{}).textContent||"";
        row.peak=[bestD>=0?DOW_AR[bestD]:null, ((card.vis||"")+" "+(card.say||"")).replace(/<[^>]+>/g," ").replace(/\\s+/g," ").slice(0,160)];
        // the smart summary's branch line (the period against the days before)
        // on the whole record the summary reads its own window, the last 14 days against the 14 before, and says so
        var IR=insightRange(rng), half=Math.min(14,Math.floor(IR.dates.length/2)), SA=PP.all?IR.dates.slice(-half):PP.A, SB=PP.all?IR.dates.slice(-2*half,-half):PP.B;
        var sm=(smartSummary(rng).match(/مبيعات الفرع[^<]*/)||[""])[0], PA=raw(act.filter(function(p){return !(OFFER_DEMAND.on&&isOffer(p))}),SA), PB=raw(act.filter(function(p){return !(OFFER_DEMAND.on&&isOffer(p))}),SB);
        row.smart=[sm, PA.days&&PB.days&&PB.t>0?Math.round(((PA.t/PA.days)-(PB.t/PB.days))/(PB.t/PB.days)*100):null];
        // materials: per day over the days with sales, not over every day in the record
        try{ if(catHasRules(S.cat)){ var O=opReport(rng); row.mat=O.rows.slice(0,3).map(function(r){ return {name:r.item.name, perDay:Math.round(r.dailyAvg*100)/100, overSold:x.days?Math.round(r.total/x.days*100)/100:null, keys:O.days, sold:x.days} }) } }catch(e){ row.matErr=String(e) }
        out.rows.push(row);
      }
    }
    // brand and establishment: the group's total = the sum of its branches' raw totals
    for(var ei=0;ei<anEsts().length;ei++){ var E=anEsts()[ei];
      for(var bj=0;bj<E.brands.length;bj++){ var br=E.brands[bj], list=anBranchesOf(br.key);
        for(var t=0;t<60;t++){ var miss=0; list.forEach(function(b){ if(!anRec(b)) miss++ }); if(!miss) break; await __w(150) }
        ["m1","all"].forEach(function(k){
          var rng=k==="all"?{from:null,to:null}:anPresetRange(k), G=anGroup(list,rng), want=0;
          list.forEach(function(b){ var rec=anRec(b); if(!rec) return; var byId={}; (rec.products||[]).forEach(function(p){ if(p&&p.active!==false) byId[p.id]=1 });
            Object.keys(rec.days||{}).forEach(function(d){ if((rng.from&&d<rng.from)||(rng.to&&d>rng.to)) return; var it=rec.days[d].items||{}; Object.keys(it).forEach(function(pid){ if(byId[pid]&&hasSold(it[pid])) want+=demandOf(it[pid]) }) }) });
          var got=G.tot.reduce(function(a,x){return a+x.total},0);
          out.brand.push({brand:br.key, p:k, got:Math.round(got*100)/100, want:Math.round(want*100)/100, units:G.tot.map(function(x){return x.unit}).join("+")});
        });
      }
    }
    // one product in كجم: no figure adds حبة to كجم
    await openBranch(ids.filter(function(i){return i==="chezzz-1"})[0]||ids[0]); await __w(300);
    S.tab="stats"; AN.lv="branch"; render(); await __w(300); document.querySelector('.statPreset[data-k="m1"]').click(); await __idle();
    var rng=statRange(), PR0=periodReport(rng), top=PR0.ranked[0]&&PR0.ranked[0].p; if(top){ top.unit="كجم"; STAT_KEEP=null;
      var I=smartInsight(rng), PR1=periodReport(rng), D1=chartData(rng,null), card=statCardSmart("timeline",rng,PR1)||{}, BI=branchInsight(rng);
      render(); await __w(300); paneFillAll(document.getElementById("view"));
      var view=document.getElementById("view").innerText;
      out.mixed={branchUnits:I.branchUnits.length, pulseUnit:D1.empty?null:D1.kpis[0].unit, pulse:D1.empty?null:D1.kpis[0].v, totals:totalsByUnit(PR1.reports.map(function(r){return {p:r.p,v:r.total}})).length,
        timeline:((card.vis||"")+(card.say||"")).replace(/<[^>]+>/g," ").slice(0,200), biAvg:BI.dailyAvg,
        summary:(view.match(/باع الفرع[^\\n]*/)||[""])[0].slice(0,200)};
      top.unit="حبة"; }
    return JSON.stringify(out);
  })()`));
  if (SHOW) console.log(J(R, null, 1));
  const near = (a, b, tol) => a == null && b == null || (a != null && b != null && Math.abs(a - b) <= (tol || 0.01));
  R.rows.forEach(r => {
    const id = r.br + ' ' + r.p;
    check(id + ': summary total = raw demand (' + r.total.join(' / ') + ')', near(r.total[0], r.total[1]));
    check(id + ': recorded days = raw (' + r.days.join(' / ') + ')', r.days[0] === r.days[1]);
    check(id + ': daily average = raw (' + r.avg.join(' / ') + ')', near(r.avg[0], r.avg[1]));
    check(id + ': waste % = raw (' + r.wastePct.join(' / ') + ')', near(r.wastePct[0], r.wastePct[1], 0.11));
    check(id + ': best seller = raw', r.best[2], J(r.best));
    if (r.pulse) check(id + ': Pulse sales = raw over its window (' + r.pulse.join(' / ') + ')', near(r.pulse[0], r.pulse[1]));
    if (r.peak[0] && r.days[1] >= 7) check(id + ': strongest weekday named = raw (' + r.peak[0] + ')', r.peak[1].indexOf(r.peak[0]) >= 0 || /لا مبيعات/.test(r.peak[1]), r.peak[1]);
    if (r.smart[0] && r.smart[1] != null) { const m = r.smart[0].match(/(\d+)٪/), shown = m ? +m[1] : 0, flat = /ثابتة/.test(r.smart[0]);
      check(id + ': smart summary % = raw (' + r.smart[0] + ' / ' + r.smart[1] + '٪)', flat ? Math.abs(r.smart[1]) <= 3 : Math.abs(shown - Math.abs(r.smart[1])) <= 1); }
    (r.mat || []).forEach(m => check(id + ': materials per day «' + m.name + '» over the days with sales (' + m.perDay + ' / ' + m.overSold + ')', near(m.perDay, m.overSold, 0.02), J(m)));
  });
  R.brand.forEach(b => check('brand ' + b.brand + ' ' + b.p + ': total = sum of its branches (' + b.got + ' / ' + b.want + ')', near(b.got, b.want)));
  if (R.mixed) {
    const M = R.mixed; console.log('     mixed units: ' + J(M));
    check('mixed units: the summary total is shown per unit', M.totals >= 2);   // 1.7.290: the shop's own trays (سخان) make a third unit beside the forced كجم
    check('mixed units: Rashid\'s branch line is per unit', M.branchUnits === 2);
    check('mixed units: Pulse does not add حبة to كجم', M.pulse == null || !M.pulseUnit || M.pulseUnit === 'وحدة' ? true : false, J(M));
  }
});
