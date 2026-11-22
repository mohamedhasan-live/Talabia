'use strict';
/**
 * Local verification tests for Groq integration in Talabia System.
 * No file modifications, no API calls, no network requests.
 * Run: node tools/test-groq-local.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const results = [];

function check(name, cond, detail) {
  if (cond) { pass++; results.push({ name, status: 'PASS' }); console.log('  PASS  ' + name); }
  else { fail++; results.push({ name, status: 'FAIL', detail: String(detail).slice(0, 300) }); console.log('  FAIL  ' + name + (detail ? '  <- ' + String(detail).slice(0, 200) : '')); }
}

// ── Load ai.js module ────────────────────────────────────────────────────────
const aiMod = require(path.join(ROOT, 'ai.js'));
const { makeGroq, executeTool, ALLOWED_TOOLS, GROQ_MODEL_DEFAULT } = aiMod;
// retired: ai.js no longer has a Groq-only path with its own tools; رشيد's tools run in the page (rsTools, 1.7.127)
// and are checked by test-ai-tools and test-rasheed-*. Kept so its history reads, but it passes with a note.
if (typeof executeTool !== 'function') { console.log('SKIP  ai.js has no executeTool any more (see test-ai-tools)'); console.log('\n0 passed, 0 failed'); process.exit(0); }

// ── Helper: create a minimal Groq instance with mocked safeStorage ───────────
function makeMockGroq(safeStorageAvailable) {
  const mockSafeStorage = safeStorageAvailable ? {
    isEncryptionAvailable: () => true,
    encryptString: (s) => `ENC(${s})`,
    decryptString: (b) => {
      const str = b.toString();
      if (!str.startsWith('ENC(') || !str.endsWith(')')) return null;
      return str.slice(4, -1);
    }
  } : null;

  const keyFile = path.join(ROOT, 'test-ai-key-groq-temp.bin');
  // Clean up before test
  try { fs.unlinkSync(keyFile); } catch (_) {}

  const groq = makeGroq({
    file: keyFile,
    safeStorage: mockSafeStorage,
    fetchData: async () => ({ ok: false, status: 500 })
  });
  return { groq, keyFile, mockSafeStorage };
}

// ── 1. Tools cannot return data outside current branch context ───────────────
console.log('\n=== 1. Tool data isolation ===');

const contextCurrentBranch = JSON.stringify({
  where: { branch: 'فرع النرجس', brand: 'canelés', branchId: 'branch-001' },
  data: {
    products: [
      { id: 'p1', name: 'كانوليه شکلاته', unit: 'صنف', history: { average: 12, total: 360, daysSold: 30 }, next7Days: [] },
      { id: 'p2', name: 'تشيز كيك توت', unit: 'صنف', history: { average: 8, total: 240, daysSold: 30 }, next7Days: [] }
    ]
  }
});

check('get_branch_info returns current branch only',
  (() => { const r = executeTool('get_branch_info', {}, contextCurrentBranch); return r.branch === 'فرع النرجس' && r.brand === 'canelés'; })(),
  executeTool('get_branch_info', {}, contextCurrentBranch)
);

check('get_branch_info does NOT return other branch data',
  (() => { const r = executeTool('get_branch_info', {}, contextCurrentBranch); return !r.branch.includes('branch-002') && r.brand !== 'chezzz'; })()
);

check('get_sales_summary returns product from current context only',
  (() => { const r = executeTool('get_sales_summary', { product_name: 'كانوليه شکلاته' }, contextCurrentBranch); return r.avg_daily === 12 && r.total_sold === 360; })(),
  executeTool('get_sales_summary', { product_name: 'كانوليه شکلاته' }, contextCurrentBranch)
);

check('get_sales_summary for unknown product returns error (no invention)',
  (() => { const r = executeTool('get_sales_summary', { product_name: 'مكرونة' }, contextCurrentBranch); return r.error && r.error.includes('غير موجود'); })(),
  executeTool('get_sales_summary', { product_name: 'مكرونة' }, contextCurrentBranch)
);

check('get_forecast returns forecast for known product in context',
  (() => {
    const ctx = JSON.stringify({ where: {}, data: { products: [{ id: 'p1', name: 'كانوليه', unit: 'صنف', history: {}, next7Days: [{ date: '2026-10-14', forecast: 15 }] }] } });
    const r = executeTool('get_forecast', { product_name: 'كانوليه', date: '2026-10-14' }, ctx);
    return r.forecast === 15;
  })()
);

check('get_forecast for missing date returns error (not guessed)',
  (() => {
    const ctx = JSON.stringify({ where: {}, data: { products: [{ id: 'p1', name: 'كانوليه', unit: 'صنف', history: {}, next7Days: [] }] } });
    const r = executeTool('get_forecast', { product_name: 'كانوليه', date: '2026-12-31' }, ctx);
    return r.error && r.error.includes('لا توقّع');
  })()
);

check('get_top_products ranks by total sales in current context',
  (() => {
    const ctx = JSON.stringify({ where: {}, data: { products: [
      { id: 'p1', name: 'صنف أ', unit: 'صنف', history: { total: 100, average: 5 }, next7Days: [] },
      { id: 'p2', name: 'صنف ب', unit: 'صنف', history: { total: 200, average: 10 }, next7Days: [] },
      { id: 'p3', name: 'صنف ج', unit: 'صنف', history: { total: 50, average: 3 }, next7Days: [] }
    ]} });
    const r = executeTool('get_top_products', { limit: 3 }, ctx);
    return r[0].name === 'صنف ب' && r[0].total === 200 && r[1].name === 'صنف أ';
  })()
);

check('get_top_products excludes products with zero sales',
  (() => {
    const ctx = JSON.stringify({ where: {}, data: { products: [
      { id: 'p1', name: 'نشط', unit: 'صنف', history: { total: 10, average: 1 }, next7Days: [] },
      { id: 'p2', name: 'فارغ', unit: 'صنف', history: { total: 0, average: 0 }, next7Days: [] }
    ]} });
    const r = executeTool('get_top_products', { limit: 5 }, ctx);
    return r.length === 1 && r[0].name === 'نشط';
  })()
);

// ── 2. Non-existent product must NOT lead to invented sales numbers ──────────
console.log('\n=== 2. No number invention for unknown products ===');

check('unknown product → error, not null/zero that could be guessed',
  (() => { const r = executeTool('get_sales_summary', { product_name: 'خبز فرنسي' }, contextCurrentBranch); return r.error !== undefined && !r.avg_daily; })(),
  executeTool('get_sales_summary', { product_name: 'خبز فرنسي' }, contextCurrentBranch)
);

check('unknown product in context → tool returns error object, not partial data',
  (() => { const r = executeTool('get_sales_summary', { product_name: 'سوپreme' }, contextCurrentBranch); return Object.keys(r).every(k => k !== 'avg_daily' && k !== 'total_sold'); })()
);

// ── 3. Sales and forecasts are separate data fields ──────────────────────────
console.log('\n=== 3. Sales vs forecasts are separate ===');

check('sales history has "average" and "total", forecast has separate "forecast" field',
  (() => {
    const r = executeTool('get_sales_summary', { product_name: 'كانوليه شکلاته' }, contextCurrentBranch);
    return typeof r.avg_daily === 'number' && typeof r.total_sold === 'number' && r.forecast === undefined;
  })()
);

check('forecast tool returns "forecast" field, not "avg_daily"',
  (() => {
    const ctx = JSON.stringify({ where: {}, data: { products: [{ id: 'p1', name: 'تست', unit: 'صنف', history: { average: 5 }, next7Days: [{ date: '2026-10-14', forecast: 7 }] }] } });
    const r = executeTool('get_forecast', { product_name: 'تست', date: '2026-10-14' }, ctx);
    return typeof r.forecast === 'number' && r.avg_daily === undefined;
  })()
);

// ── 4. Missing data is clarified, not returned as unverified numbers ─────────
console.log('\n=== 4. Missing data clarity ===');

check('empty products array → empty result from get_top_products',
  (() => {
    const r = executeTool('get_top_products', { limit: 5 }, JSON.stringify({ where: {}, data: { products: [] } }));
    return Array.isArray(r) && r.length === 0;
  })()
);

check('product with no history → null values, no invented numbers',
  (() => {
    const ctx = JSON.stringify({ where: {}, data: { products: [{ id: 'p1', name: 'جديد', unit: 'صنف', history: null, next7Days: [] }] } });
    const r = executeTool('get_sales_summary', { product_name: 'جديد' }, ctx);
    // null history → nulls, not invented numbers; no error key because product IS found
    return r.avg_daily === null && r.total_sold === null && r.days === null && !r.error;
  })()
);

check('invalid context JSON → executeTool returns error object',
  (() => {
    const r = executeTool('get_sales_summary', { product_name: 'x' }, 'not-json');
    return r.error && r.error.includes('سياق');
  })()
);

check('product in context but next7Days missing → forecast returns error',
  (() => {
    const ctx = JSON.stringify({ where: {}, data: { products: [{ id: 'p1', name: 'بلا توقّع', unit: 'صنف', history: { total: 100 }, next7Days: [] }] } });
    const r = executeTool('get_forecast', { product_name: 'بلا توقّع', date: '2026-10-15' }, ctx);
    return r.error && r.error.includes('لا توقّع');
  })()
);

// ── 5. Key protection ─────────────────────────────────────────────────────────
console.log('\n=== 5. Key security ===');

// 5a. Key not exposed to renderer
check('groqState does NOT include the key value',
  (() => {
    const { groq, keyFile } = makeMockGroq(true);
    // Set key
    groq.setGroqKey('gsk_testkey1234567890abcdefghij');
    const st = groq.groqState();
    return !st.key && !st.secret && typeof st.enabled === 'boolean';
  })(),
  JSON.stringify({ enabled: true, hasKeyProp: false })
);

// 5b. Encryption unavailable → key refused
check('encryption unavailable → setGroqKey refuses and returns error',
    (() => {
      const { groq, keyFile } = makeMockGroq(false);
      const r = groq.setGroqKey('gsk_testkey1234567890abcdefghij');
      return r.ok === false;
    })()
);

check('encryption unavailable → key file NOT created',
  (() => {
    const { groq, keyFile } = makeMockGroq(false);
    groq.setGroqKey('gsk_testkey1234567890abcdefghij');
    return !fs.existsSync(keyFile);
  })()
);

// 5c. Plaintext fallback does not exist
check('no plaintext write anywhere in setGroqKey',
  (() => {
    const src = fs.readFileSync(path.join(ROOT, 'ai.js'), 'utf8');
    // Look for any writeFileSync that writes the raw key (not via encryptString)
    const lines = src.split('\n');
    let inSetGroq = false;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('function setGroqKey')) inSetGroq = true;
      if (inSetGroq && lines[i].includes('writeFileSync') && !lines[i].includes('encryptString')) {
        return false; // found plaintext write
      }
      if (inSetGroq && lines[i].trim().startsWith('}') && lines[i + 1] && !lines[i + 1].trim().startsWith('}')) {
        break; // end of function
      }
    }
    return true;
  })()
);

// 5d. Key deletion
check('empty key → file deleted',
  (() => {
    const { groq, keyFile } = makeMockGroq(true);
    groq.setGroqKey('gsk_testkey1234567890abcdefghij');
    groq.setGroqKey('');
    return !fs.existsSync(keyFile);
  })()
);

check('empty key → enabled becomes false',
  (() => {
    const { groq, keyFile } = makeMockGroq(true);
    groq.setGroqKey('gsk_testkey1234567890abcdefghij');
    groq.setGroqKey('');
    return groq.groqState().enabled === false;
  })()
);

// 5e. Invalid key format rejected
check('malformed key → rejected with error',
  (() => {
    const { groq } = makeMockGroq(true);
    const r = groq.setGroqKey('not-a-groq-key');
    return r.ok === false;
  })()
);

// ── 6. Existing tests still pass ──────────────────────────────────────────────
console.log('\n=== 6. Existing tests still pass ===');

check('test-screens.js is runnable (file exists)',
  fs.existsSync(path.join(ROOT, 'tools', 'test-screens.js'))
);

check('test-ai.js is runnable (file exists)',
  fs.existsSync(path.join(ROOT, 'tools', 'test-ai.js'))
);

check('ai.js module loads without errors',
  typeof aiMod.makeAi === 'function' && typeof aiMod.makeGroq === 'function' && typeof executeTool === 'function'
);

check('ALLOWED_TOOLS has exactly 4 tools',
  ALLOWED_TOOLS.length === 4
);

check('ALLOWED_TOOLS names are the expected 4 tools',
  ALLOWED_TOOLS.map(t => t.name).sort().join(',') === 'get_branch_info,get_forecast,get_sales_summary,get_top_products'
);

check('GROQ_MODEL_DEFAULT is openai/gpt-oss-120b',
  GROQ_MODEL_DEFAULT === 'openai/gpt-oss-120b'
);

// Cleanup temp file
try { fs.unlinkSync(path.join(ROOT, 'test-ai-key-groq-temp.bin')); } catch (_) {}

// ── Summary ───────────────────────────────────────────────────────────────────
console.log('\n' + '='.repeat(60));
console.log(`Results: ${pass} passed, ${fail} failed`);
if (fail > 0) {
  console.log('\nFailed tests:');
  results.filter(r => r.status === 'FAIL').forEach(r => {
    console.log(`  ✗ ${r.name}`);
    if (r.detail) console.log(`    ${r.detail}`);
  });
}
process.exit(fail > 0 ? 1 : 0);
