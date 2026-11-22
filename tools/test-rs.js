'use strict';
/*
 * 1.7.267 (owner: «رشيد غلط في كل حته»): Rashid and the analysis cards follow the chosen period, by the day's average,
 * and a period with no sales or too short to compare says so. On a copy of this computer's records.
 *
 *   node tools/test-rs.js
 */
const fs = require('fs'), path = require('path');
const { runReal, check, J } = require('./real-app');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'daftar.html'), 'utf8');
check('no «السجلّ نحو شهر» hard-coded in Rashid', !/السجلّ نحو شهر/.test(SRC));
check('the smart card never says «نمو إيجابي»', !/نمو إيجابي/.test(SRC));

runReal(async (ev) => {
  const R = JSON.parse(await ev(`(async function(){
    var out={branches:[]};
    var ids=S.ws.branches.map(function(b){return b.id});
    for(var bi=0;bi<ids.length;bi++){ var id=ids[bi];
      await openBranch(id); await __w(400); if(Object.keys(S.days).length<14) continue;
      S.tab="stats"; AN.lv="branch"; render(); await __w(300);
      var one={id:id};
      var at=async function(k){ var b=document.querySelector('.statPreset[data-k="'+k+'"]'); b.click(); await __w(60); await __idle(); return statRange() };
      // last month, then this month
      var r1=await at("m1"), I1=smartInsight(), sm1=renderSmart();
      var rec1=Object.keys(S.days).sort().filter(function(k){ return !S.days[k].ignore&&dayKind(k)!=="missing"&&k>=r1.from&&k<=r1.to });
      one.m1={first:I1.last[0], want:rec1[0], note:/الفترة المختارة/.test(sm1), rows:I1.rising.concat(I1.falling).map(function(x){ return {c:x.change, a:x.last7, b:x.prev7, da:x.daysLast, db:x.daysPrev} }), lastN:I1.last.length};
      var r0=await at("m0"), I0=smartInsight(); one.m0={first:I0.last[0], lastN:I0.last.length};
      // a day with no sales: no card names a best seller or calls it excellent
      await at("today"); var R0=periodReport(statRange()), cards=["products","smart","lost","waste","days","timeline","branch"].map(function(k){ var c=statCardSmart(k,statRange(),R0)||{}; return k+": "+((c.vis||"")+" "+(c.say||"")).replace(/<[^>]+>/g," ").replace(/\\s+/g," ") });
      one.today={total:R0.totalQty, cards:cards};
      // too short to compare: the smart card and Rashid say so, never 0↑ 0↓
      await at("yday"); var Ry=periodReport(statRange()), cy=statCardSmart("smart",statRange(),Ry)||{}, sy=renderSmart();
      one.yday={card:((cy.vis||"")+" "+(cy.say||"")).replace(/<[^>]+>/g," "), smart:sy.replace(/<[^>]+>/g," ").replace(/\\s+/g," ").slice(0,400)};
      out.branches.push(one);
    }
    // the brand and establishment Rashid: a product is divided by the days of the branches that carry it
    out.movers=[];
    try{
      var lists=[]; anEsts().forEach(function(E){ E.brands.forEach(function(br){ lists.push(anBranchesOf(br.key)) }) });
      for(var t=0;t<60;t++){ var miss=0; lists.forEach(function(l){ l.forEach(function(b){ if(!anRec(b)) miss++ }) }); if(!miss) break; await __w(150) }
      var r1=document.querySelector('.statPreset[data-k="m1"]'); if(r1){ r1.click(); await __w(60); await __idle() }
      lists.forEach(function(list){ if(!list.length) return; var W=anWeek(), mv=anMovers(list,W);
        mv.forEach(function(y){ var da=0, db=0; list.forEach(function(b){ var rec=anRec(b); var carries=(rec.products||[]).some(function(p){ return p&&p.active!==false&&normName(p.name)+"|"+unitOf(p)===normName(y.name)+"|"+y.unit });
          if(carries){ da+=anSum(rec,W.L).days||0; db+=anSum(rec,W.P).days||0 } });
          out.movers.push({name:y.name, da:y.da, db:y.db, wda:da, wdb:db, pa:y.pa, a:y.a}) }) });
      var al=[]; lists.forEach(function(list){ al=al.concat(anAlerts(list,null)) }); out.alerts=al.map(function(a){return a.t+" | "+a.d});
    }catch(e){ out.moverErr=String(e) }
    return JSON.stringify(out);
  })()`));
  check('there are branches with 14 days or more to check', R.branches.length > 0, J(R).slice(0, 300));
  R.branches.forEach(b => {
    check(b.id + ': last month, Rashid reads from its first recorded day (' + b.m1.first + ')', b.m1.first === b.m1.want, J(b.m1).slice(0, 200));
    check(b.id + ': Rashid differs between last month and this month', b.m1.first !== b.m0.first || b.m1.lastN !== b.m0.lastN);
    check(b.id + ': the Rashid note says «الفترة المختارة»', b.m1.note);
    const bad = b.m1.rows.filter(x => x.c != null && x.da && x.db && x.b > 0 && Math.abs(((x.a / x.da - x.b / x.db) / (x.b / x.db)) - x.c) > 0.01);
    check(b.id + ': every rising/falling row\'s % is its per-day change (' + b.m1.rows.length + ' rows)', !bad.length, J(bad));
    if (!(b.today.total > 0)) {
      const named = b.today.cards.filter(c => /الأكثر مبيعاً|ممتاز|0٪/.test(c));
      check(b.id + ': a day with no sales names no best seller and calls nothing excellent', !named.length, named.join(' ‖ '));
    }
    check(b.id + ': yesterday (one day) is too short to compare, not 0↑ 0↓', !/↑ 0|↓ 0/.test(b.yday.card) && /قصيرة|لا مبيعات/.test(b.yday.card), b.yday.card);
    check(b.id + ': Rashid on one day says the period is too short', /قصيرة للمقارنة|يحتاج 14/.test(b.yday.smart), b.yday.smart.slice(0, 200));
  });
  if (R.moverErr) check('movers computed', false, R.moverErr);
  const wrong = (R.movers || []).filter(y => y.da !== y.wda || y.db !== y.wdb);
  check('brand Rashid: each product is divided by the days of the branches that carry it (' + (R.movers || []).length + ' products)', !wrong.length, J(wrong.slice(0, 3)));
  const mixed = (R.alerts || []).filter(a => /(هبط|صعد) \d+٪/.test(a) && !/في اليوم/.test(a));
  check('mover alerts give per-day figures beside the per-day %', !mixed.length, mixed.slice(0, 2).join(' ‖ '));
});
