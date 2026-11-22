'use strict';
/* Which of the service's models answers رشيد's tool questions best (live, on a copy of the records):
 *   node tools/rasheed-models.js                 Groq candidates; each model runs tools/rasheed-live.js with the set below */
const { spawnSync } = require('child_process');
const path = require('path');
const MODELS = (process.env.RS_MODELS || 'openai/gpt-oss-120b:low,openai/gpt-oss-120b:medium,llama-3.3-70b-versatile,meta-llama/llama-4-scout-17b-16e-instruct,moonshotai/kimi-k2-instruct').split(',');
const Q = ['إيه أحسن وأوحش صنف الأسبوع اللي فات في كل فرع؟', 'ليه نجوم الليل قلت الأسبوع ده؟', 'ليه برالين بيكان قلت؟', 'إيه أكتر ساعة فيها بيع؟'];
for (const m of MODELS) {
  const [model, reason] = m.split(':');
  console.log('\n================ ' + m + ' ================');
  const r = spawnSync(process.execPath, [path.join(__dirname, 'rasheed-live.js')].concat(Q), { env: Object.assign({}, process.env, { RS_MODEL: model, RS_REASON: reason || '', RS_GAP: '30000' }), encoding: 'utf8', timeout: 900000 });
  console.log((r.stdout || '') + (r.stderr || ''));
}
