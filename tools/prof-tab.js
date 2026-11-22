'use strict';
// where a screen's drawing time goes (CPU profile of switching to it): node tools/prof-tab.js [tab] [card]
const { runReal } = require('./real-app');
const TAB = process.argv[2] || 'order', CARD = process.argv[3] || '';
runReal(async (ev, send) => {
  await ev('(function(){ S.tab="setup"; render(); return 1 })()'); await ev('__w(800)');
  const times = [];
  for (let i = 0; i < 4; i++) {
    await ev('(function(){ S.tab="setup"; render(); return 1 })()'); await ev('__w(300)');
    times.push(await ev(`(function(){ var t=performance.now(); S.tab=${JSON.stringify(TAB)}; render(); ${CARD ? `var c=document.querySelector('.paneSec[data-s="${CARD}"]'); if(c) c.click();` : ''} return Math.round(performance.now()-t) })()`));
  }
  console.log('render ms', times.join(', '));
  await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 100 });
  await ev('(function(){ S.tab="setup"; render(); return 1 })()'); await ev('__w(300)');
  await send('Profiler.start');
  for (let i = 0; i < 3; i++) { await ev(`(function(){ S.tab=${JSON.stringify(TAB)}; render(); ${CARD ? `var c=document.querySelector('.paneSec[data-s="${CARD}"]'); if(c) c.click();` : ''} S.tab="setup"; render(); return 1 })()`); }
  const prof = (await send('Profiler.stop')).result.profile;
  const self = new Map(), byId = new Map(prof.nodes.map(n => [n.id, n]));
  const dt = prof.timeDeltas, samples = prof.samples; const cnt = new Map();
  samples.forEach((s, i) => cnt.set(s, (cnt.get(s) || 0) + (dt[i] || 0)));
  for (const [id, us] of cnt) { const n = byId.get(id); const k = n.callFrame.functionName + ' @' + n.callFrame.lineNumber; self.set(k, (self.get(k) || 0) + us); }
  // total (inclusive) per function
  const parent = new Map(); prof.nodes.forEach(n => (n.children || []).forEach(c => parent.set(c, n.id)));
  const incl = new Map();
  for (const [id, us] of cnt) { const seen = new Set(); let x = id; while (x) { const n = byId.get(x); const k = n.callFrame.functionName + ' @' + n.callFrame.lineNumber; if (!seen.has(k)) { incl.set(k, (incl.get(k) || 0) + us); seen.add(k); } x = parent.get(x); } }
  const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 28).map(([k, v]) => (v / 1000).toFixed(1).padStart(8) + ' ms  ' + k).join('\n');
  console.log('--- self ---\n' + top(self)); console.log('--- inclusive ---\n' + top(incl));
});
