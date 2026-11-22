'use strict';
/**
 * Golden Baseline Fixture Generator
 * Version: 1.7.161
 * 
 * Generates an immutable, completely self-contained Golden Baseline fixture
 * containing both the complete inputs (products, sales days, stock, config)
 * and the expected mathematical outputs for:
 * 1. Operational Baseline (2026-10-28)
 * 2. Extended History Backtest (2026-09-29, zero stock, 4-day span)
 * 3. Synthetic Strict Fixture (Deterministic controlled dataset)
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const htmlPath = path.join(ROOT, 'src', 'daftar.html');
const branchPath = path.join(process.env.APPDATA, 'daftar', 'branches', 'caneles-1', 'daftar.json');

const html = fs.readFileSync(htmlPath, 'utf8');
const startMarker = '/* ===================== constants ===================== */';
const endMarker = '/* ===================== demo dataset ===================== */';

const startIdx = html.indexOf(startMarker);
const endIdx = html.indexOf(endMarker);

if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
  console.error('FAIL: Could not locate engine section markers in src/daftar.html');
  process.exit(1);
}

const engineCode = html.slice(startIdx, endIdx);
const liveBranchData = JSON.parse(fs.readFileSync(branchPath, 'utf8'));

function executeEngineWithInputs(inputs) {
  const runnerScript = `
    ${engineCode}

    S.cfg = JSON.parse(${JSON.stringify(JSON.stringify(inputs.cfg))});
    S.products = JSON.parse(${JSON.stringify(JSON.stringify(inputs.products))}).filter(function(x){ return x.active !== false; });
    S.days = JSON.parse(${JSON.stringify(JSON.stringify(inputs.days || {}))});
    S.stock = JSON.parse(${JSON.stringify(JSON.stringify(inputs.stock || {}))});
    S.events = JSON.parse(${JSON.stringify(JSON.stringify(inputs.events || []))});
    S.overrides = JSON.parse(${JSON.stringify(JSON.stringify(inputs.overrides || {}))});
    S.matOv = {};
    S.tab = 'order';

    relearn();

    var d = parseYmd(${JSON.stringify(inputs.orderDate)});
    var w = coverageWindow(d);

    var results = {
      orderDate: ${JSON.stringify(inputs.orderDate)},
      deliveryDate: ymd(w.delivery),
      coverageSpan: w.span,
      coverageDays: w.days.map(function(day){ return ymd(day); }),
      products: [],
      totals: {
        totalProductsCount: S.products.length,
        totalSuggestedQuantity: 0,
        itemsWithOrderCount: 0,
        cappedByShelfLifeCount: 0
      }
    };

    S.products.forEach(function(p) {
      var pl = planFor(p, d);
      var q = orderQty(p, pl);
      var m = S.model[p.id] || {};
      var hold = shelfHold(p, pl);
      var tip = hold ? shelfHoldTip(p, pl) : null;
      var risk = shelfRisk(p, pl, q);

      var prodResult = {
        id: p.id,
        name: p.name,
        unit: unitOf(p),
        isCountable: isCountable(p),
        shelfLifeDays: p.shelfLife != null ? +p.shelfLife : null,
        shortShelfSetting: p.shortShelf === true ? true : p.shortShelf === false ? false : null,
        isShortShelf: shelfIsShort(p),
        baseDailyDemand: m.base != null ? Math.round(m.base * 10000) / 10000 : 0,
        forecastByDay: pl.fc.map(function(v){ return Math.round(v * 1000) / 1000; }),
        expectedDemand: Math.round(pl.expected * 1000) / 1000,
        sigmaW: Math.round(pl.sigmaW * 1000) / 1000,
        serviceLevelZ: Math.round(pl.z * 1000) / 1000,
        safetyReserve: Math.round(pl.z * pl.sigmaW * 1000) / 1000,
        targetNeeded: Math.round(pl.target * 1000) / 1000,
        usableOnHand: pl.usable,
        onHandTotal: pl.onHand,
        shelfCap: Math.round(pl.cap * 1000) / 1000,
        capBinds: pl.capBinds,
        suggestedQty: q,
        shelfHoldStatus: hold,
        shelfHoldTip: tip,
        wasteRisk: risk ? {
          level: risk.lvl,
          ratio: Math.round(risk.ratio * 1000) / 1000,
          sellCeiling: Math.round(risk.sell * 1000) / 1000,
          holdTotal: risk.hold
        } : null
      };

      results.products.push(prodResult);
      results.totals.totalSuggestedQuantity += q;
      if (q > 0) results.totals.itemsWithOrderCount++;
      if (pl.capBinds) results.totals.cappedByShelfLifeCount++;
    });

    results;
  `;

  const ctx = {
    console: console,
    BRAND: inputs.brand || { key: 'caneles', wordmark: 'CANELÉS', branch: 'فرع 1' },
    marketSync: () => {},
    coverageOf: () => ({ complete: true }),
    desktop: null,
    confirm: () => true,
    alert: () => {},
    addEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    document: { documentElement: { setAttribute: () => {}, style: {} }, addEventListener: () => {}, title: '' },
    MutationObserver: class { observe() {} disconnect() {} }
  };
  ctx.window = ctx;

  return vm.runInNewContext(runnerScript, ctx);
}

// 1. Prepare Fixture A (Operational Baseline 2026-10-28)
console.log('Generating Fixture A: Operational Baseline (2026-10-28)...');
const inputsA = {
  orderDate: '2026-10-28',
  branchKey: 'caneles-1',
  brand: { key: 'caneles', wordmark: 'CANELÉS', branch: 'فرع 1' },
  cfg: JSON.parse(JSON.stringify(liveBranchData.cfg)),
  products: JSON.parse(JSON.stringify(liveBranchData.products)),
  days: JSON.parse(JSON.stringify(liveBranchData.days || {})),
  stock: JSON.parse(JSON.stringify(liveBranchData.stock || {})),
  events: JSON.parse(JSON.stringify(liveBranchData.events || [])),
  overrides: {}
};
const outputsA = executeEngineWithInputs(inputsA);

// 2. Prepare Fixture B (Extended History Backtest 2026-09-29)
console.log('Generating Fixture B: Extended History Backtest (2026-09-29)...');
const inputsB = {
  orderDate: '2026-09-29',
  branchKey: 'caneles-1',
  brand: { key: 'caneles', wordmark: 'CANELÉS', branch: 'فرع 1' },
  cfg: JSON.parse(JSON.stringify(liveBranchData.cfg)),
  products: JSON.parse(JSON.stringify(liveBranchData.products)),
  days: JSON.parse(JSON.stringify(liveBranchData.days || {})),
  stock: {},
  events: JSON.parse(JSON.stringify(liveBranchData.events || [])),
  overrides: {}
};
const outputsB = executeEngineWithInputs(inputsB);

// 3. Prepare Fixture C (Synthetic Strict Deterministic Dataset)
console.log('Generating Fixture C: Synthetic Strict Fixture...');
const synProducts = [
  { id: 'syn-fast-short', name: 'سريع وقصير الصلاحية', unit: 'حبة', shelfLife: 4, packSize: 1, moq: 0, active: true },
  { id: 'syn-slow-long', name: 'بطيء وطويل الصلاحية', unit: 'حبة', shelfLife: 30, packSize: 1, moq: 0, active: true },
  { id: 'syn-kilo-decimal', name: 'مادة بالكيلو تقبل الكسور', unit: 'كجم', shelfLife: 10, packSize: 1, moq: 0, active: true },
  { id: 'syn-pack-moq', name: 'صنف بعبوة وحد أدنى', unit: 'علبة', shelfLife: 20, packSize: 6, moq: 12, active: true }
];

// Generate 28 deterministic days
const synDays = {};
const synBaseDate = new Date(2026, 9, 1); // 2026-10-01
for (let i = 0; i < 28; i++) {
  const d = new Date(synBaseDate.getTime() + i * 86400000);
  const ymdStr = d.toISOString().slice(0, 10);
  synDays[ymdStr] = {
    date: ymdStr,
    items: {
      'syn-fast-short': { sold: 10 + (i % 3), waste: 0, stockout: false },
      'syn-slow-long': { sold: (i % 7 === 0 ? 1 : 0), waste: 0, stockout: false },
      'syn-kilo-decimal': { sold: 2.5 + (i % 2 === 0 ? 0.5 : -0.5), waste: 0, stockout: false },
      'syn-pack-moq': { sold: 4 + (i % 4), waste: 0, stockout: false }
    }
  };
}

const inputsC = {
  orderDate: '2026-11-01',
  branchKey: 'synthetic-test',
  brand: { key: 'caneles', wordmark: 'CANELÉS', branch: 'فرع تجريبي' },
  cfg: {
    leadDays: 1,
    deliveryHour: 18,
    horizonBuffer: 0.95,
    shelfShortDays: 10,
    tendency: 50,
    orderDays: [0, 1, 2, 3, 4, 5, 6],
    trackStock: true
  },
  products: synProducts,
  days: synDays,
  stock: {
    'syn-fast-short': [{ qty: 2, expiry: '2026-11-03' }],
    'syn-slow-long': [],
    'syn-kilo-decimal': [{ qty: 1.5, expiry: '2026-11-08' }],
    'syn-pack-moq': []
  },
  events: [],
  overrides: {}
};
const outputsC = executeEngineWithInputs(inputsC);

const completeBaseline = {
  meta: {
    app: 'Talabia',
    version: '1.7.161',
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    generator: 'tools/generate-golden-baseline.js',
    documentation: 'Self-contained golden baseline holding complete input snapshots and expected deterministic outputs'
  },
  fixtures: {
    fixtureA_currentOperational: {
      name: 'Operational Baseline 2026-10-28',
      description: 'Complete operational run for caneles-1 with actual stock lots and full 45-day sales history',
      inputs: inputsA,
      expectedOutputs: outputsA
    },
    fixtureB_extendedHistoryBacktest: {
      name: 'Extended History Backtest 2026-09-29',
      description: 'Backtest for order date 2026-09-29 evaluated against extended sales history through 2026-10-26 with zero stock. Produces exactly 18 products and 235 pieces with 4-day span.',
      inputs: inputsB,
      expectedOutputs: outputsB
    },
    fixtureC_syntheticStrict: {
      name: 'Synthetic Strict Deterministic Fixture',
      description: 'Isolated synthetic fixture with controlled demand, pack sizes, decimals, and shelf lives for independent pure regression testing',
      inputs: inputsC,
      expectedOutputs: outputsC
    }
  }
};

const outDir = path.join(ROOT, 'tools', 'fixtures');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

const outFile = path.join(outDir, 'golden-baseline.json');
fs.writeFileSync(outFile, JSON.stringify(completeBaseline, null, 2), 'utf8');

console.log('✓ Golden baseline fixture generated successfully at: ' + outFile);
console.log('  Fixture A total products: ' + outputsA.totals.totalProductsCount + ' | total qty: ' + outputsA.totals.totalSuggestedQuantity);
console.log('  Fixture B total products: ' + outputsB.totals.totalProductsCount + ' | total qty: ' + outputsB.totals.totalSuggestedQuantity + ' (expected: 235)');
console.log('  Fixture C total products: ' + outputsC.totals.totalProductsCount + ' | total qty: ' + outputsC.totals.totalSuggestedQuantity);
