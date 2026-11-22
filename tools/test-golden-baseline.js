'use strict';
/**
 * Regression Test: Mathematical Invariance & Golden Baseline Verification
 * 
 * Verifies that the order calculation engine in src/daftar.html produces 100%
 * mathematically identical results to the golden baseline across all fixtures:
 *   - Fixture A: Operational Baseline (2026-10-28)
 *   - Fixture B: Extended History Backtest (2026-09-29)
 *   - Fixture C: Synthetic Strict Deterministic Fixture
 * 
 * Completely self-contained: reads inputs strictly from tools/fixtures/golden-baseline.json,
 * and does NOT depend on any live user data in %APPDATA%.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const baselinePath = path.join(ROOT, 'tools', 'fixtures', 'golden-baseline.json');
const htmlPath = path.join(ROOT, 'src', 'daftar.html');

if (!fs.existsSync(baselinePath)) {
  console.error('FAIL: Golden baseline fixture not found at:', baselinePath);
  process.exit(1);
}
if (!fs.existsSync(htmlPath)) {
  console.error('FAIL: Source file not found at:', htmlPath);
  process.exit(1);
}

const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
const html = fs.readFileSync(htmlPath, 'utf8');

// 1. Reliable Section Marker Extraction
const startMarker = '/* ===================== constants ===================== */';
const endMarker = '/* ===================== demo dataset ===================== */';

const startIdx = html.indexOf(startMarker);
const endIdx = html.indexOf(endMarker);

if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
  console.error('FAIL: Could not locate engine section markers in src/daftar.html');
  console.error('  startMarker (' + (startIdx !== -1 ? 'found' : 'missing') + '): ' + startMarker);
  console.error('  endMarker   (' + (endIdx !== -1 ? 'found' : 'missing') + '): ' + endMarker);
  process.exit(1);
}

const engineCode = html.slice(startIdx, endIdx);

// Validate that the critical engine functions are actually present in the extracted code
const requiredFns = ['function planFor(', 'function relearn(', 'function shelfRisk(', 'function shelfHold(', 'function coverageWindow('];
for (const fn of requiredFns) {
  if (!engineCode.includes(fn)) {
    console.error('FAIL: Extracted engine slice is missing required function: ' + fn);
    process.exit(1);
  }
}

/**
 * Executes the extracted engine code against the provided input snapshot in a clean VM context
 */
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

/**
 * Runs complete assertion suite on a single fixture
 */
function verifyFixture(fixtureKey, fixtureData, reporter) {
  const { assert } = reporter;
  const name = fixtureData.name || fixtureKey;
  const expected = fixtureData.expectedOutputs;
  const actual = executeEngineWithInputs(fixtureData.inputs);

  // 1. Coverage & Timing
  assert(name + ': delivery date matches (' + expected.deliveryDate + ')',
    actual.deliveryDate === expected.deliveryDate,
    'expected ' + expected.deliveryDate + ' got ' + actual.deliveryDate);

  assert(name + ': coverage span matches (' + expected.coverageSpan + ' days)',
    actual.coverageSpan === expected.coverageSpan,
    'expected ' + expected.coverageSpan + ' got ' + actual.coverageSpan);

  assert(name + ': coverage days array matches (' + expected.coverageDays.join(',') + ')',
    JSON.stringify(actual.coverageDays) === JSON.stringify(expected.coverageDays),
    'coverage days mismatch');

  // 2. Product Set Completeness (Detect missing, extra, or duplicated)
  const expectedIds = expected.products.map(p => p.id);
  const actualIds = actual.products.map(p => p.id);

  assert(name + ': total active products count matches (' + expected.totals.totalProductsCount + ')',
    actual.totals.totalProductsCount === expected.totals.totalProductsCount,
    'expected ' + expected.totals.totalProductsCount + ' got ' + actual.totals.totalProductsCount);

  const missingIds = expectedIds.filter(id => !actualIds.includes(id));
  const extraIds = actualIds.filter(id => !expectedIds.includes(id));
  assert(name + ': no missing products in calculation',
    missingIds.length === 0,
    'missing IDs: ' + missingIds.join(', '));
  assert(name + ': no extra/unexpected products in calculation',
    extraIds.length === 0,
    'extra IDs: ' + extraIds.join(', '));

  // 3. Totals match
  assert(name + ': total suggested quantity matches exactly (' + expected.totals.totalSuggestedQuantity + ')',
    actual.totals.totalSuggestedQuantity === expected.totals.totalSuggestedQuantity,
    'expected ' + expected.totals.totalSuggestedQuantity + ' got ' + actual.totals.totalSuggestedQuantity);

  assert(name + ': items with order count matches (' + expected.totals.itemsWithOrderCount + ')',
    actual.totals.itemsWithOrderCount === expected.totals.itemsWithOrderCount,
    'expected ' + expected.totals.itemsWithOrderCount + ' got ' + actual.totals.itemsWithOrderCount);

  assert(name + ': capped by shelf life count matches (' + expected.totals.cappedByShelfLifeCount + ')',
    actual.totals.cappedByShelfLifeCount === expected.totals.cappedByShelfLifeCount,
    'expected ' + expected.totals.cappedByShelfLifeCount + ' got ' + actual.totals.cappedByShelfLifeCount);

  // 4. Per-product deep mathematical and logical verification
  expected.products.forEach(expProd => {
    const actProd = actual.products.find(p => p.id === expProd.id);
    if (!actProd) return;

    // Quantity (Exact)
    assert(name + ' [' + expProd.name + ']: suggested qty = ' + expProd.suggestedQty,
      actProd.suggestedQty === expProd.suggestedQty,
      'expected ' + expProd.suggestedQty + ' got ' + actProd.suggestedQty);

    // Day-by-Day Forecast (Every single day individually)
    const fcDaysMatch = expProd.forecastByDay.length === actProd.forecastByDay.length &&
      expProd.forecastByDay.every((fc, idx) => Math.abs(fc - actProd.forecastByDay[idx]) < 1e-3);
    assert(name + ' [' + expProd.name + ']: day-by-day forecast identical (' + expProd.forecastByDay.join(', ') + ')',
      fcDaysMatch,
      'forecastByDay expected ' + JSON.stringify(expProd.forecastByDay) + ' got ' + JSON.stringify(actProd.forecastByDay));

    // Expected Demand (Sum)
    assert(name + ' [' + expProd.name + ']: expected demand = ' + expProd.expectedDemand,
      Math.abs(actProd.expectedDemand - expProd.expectedDemand) < 1e-3,
      'expected ' + expProd.expectedDemand + ' got ' + actProd.expectedDemand);

    // Base Daily Demand
    assert(name + ' [' + expProd.name + ']: base daily demand = ' + expProd.baseDailyDemand,
      Math.abs(actProd.baseDailyDemand - expProd.baseDailyDemand) < 1e-4,
      'expected ' + expProd.baseDailyDemand + ' got ' + actProd.baseDailyDemand);

    // SigmaW and Safety Reserve (Both separately)
    assert(name + ' [' + expProd.name + ']: sigmaW = ' + expProd.sigmaW,
      Math.abs(actProd.sigmaW - expProd.sigmaW) < 1e-3,
      'expected ' + expProd.sigmaW + ' got ' + actProd.sigmaW);

    assert(name + ' [' + expProd.name + ']: safety reserve = ' + expProd.safetyReserve,
      Math.abs(actProd.safetyReserve - expProd.safetyReserve) < 1e-3,
      'expected ' + expProd.safetyReserve + ' got ' + actProd.safetyReserve);

    // Target Needed
    assert(name + ' [' + expProd.name + ']: target needed = ' + expProd.targetNeeded,
      Math.abs(actProd.targetNeeded - expProd.targetNeeded) < 1e-3,
      'expected ' + expProd.targetNeeded + ' got ' + actProd.targetNeeded);

    // Stock
    assert(name + ' [' + expProd.name + ']: usable stock = ' + expProd.usableOnHand,
      actProd.usableOnHand === expProd.usableOnHand,
      'expected ' + expProd.usableOnHand + ' got ' + actProd.usableOnHand);

    // Shelf Cap & capBinds
    assert(name + ' [' + expProd.name + ']: shelf cap = ' + expProd.shelfCap + ' (capBinds: ' + expProd.capBinds + ')',
      Math.abs(actProd.shelfCap - expProd.shelfCap) < 1e-3 && actProd.capBinds === expProd.capBinds,
      'cap: exp ' + expProd.shelfCap + ' got ' + actProd.shelfCap + ' | capBinds: exp ' + expProd.capBinds + ' got ' + actProd.capBinds);

    // Shelf Hold Semantic Status ("cut", "short", "reserve", null)
    assert(name + ' [' + expProd.name + ']: shelfHold status = ' + JSON.stringify(expProd.shelfHoldStatus),
      actProd.shelfHoldStatus === expProd.shelfHoldStatus,
      'expected ' + JSON.stringify(expProd.shelfHoldStatus) + ' got ' + JSON.stringify(actProd.shelfHoldStatus));

    // Waste Risk Level & Ratio
    const expRiskLvl = expProd.wasteRisk ? expProd.wasteRisk.level : null;
    const actRiskLvl = actProd.wasteRisk ? actProd.wasteRisk.level : null;
    assert(name + ' [' + expProd.name + ']: waste risk level = ' + JSON.stringify(expRiskLvl),
      actRiskLvl === expRiskLvl,
      'expected ' + JSON.stringify(expRiskLvl) + ' got ' + JSON.stringify(actRiskLvl));

    if (expProd.wasteRisk && actProd.wasteRisk) {
      assert(name + ' [' + expProd.name + ']: waste risk ratio = ' + expProd.wasteRisk.ratio,
        Math.abs(actProd.wasteRisk.ratio - expProd.wasteRisk.ratio) < 1e-3,
        'expected ' + expProd.wasteRisk.ratio + ' got ' + actProd.wasteRisk.ratio);
    }
  });
}

function runAll(options = {}) {
  let passes = 0, fails = 0;
  const quiet = options.quiet === true;
  const reporter = {
    assert: function(name, condition, details = '') {
      if (condition) {
        passes++;
        if (!quiet) console.log('  PASS  ' + name);
      } else {
        fails++;
        console.error('  FAIL  ' + name + (details ? ' (' + details + ')' : ''));
      }
    }
  };

  if (!quiet) console.log('Running Golden Baseline Invariance Suite (Version: ' + baseline.meta.version + ')...');

  for (const fKey of Object.keys(baseline.fixtures)) {
    if (!quiet) {
      console.log('\n--- Verifying ' + fKey + ' ---');
      if (fKey === 'fixtureB_extendedHistoryBacktest') {
        console.log('  [Notice] fixtureB_extendedHistoryBacktest uses extended sales history including data');
        console.log('           subsequent to the order date (2026-09-29). It is a backtest verification of');
        console.log('           calculation invariance, NOT a historical snapshot of what was known on that date.');
      }
    }
    verifyFixture(fKey, baseline.fixtures[fKey], reporter);
  }

  if (!quiet) {
    console.log('\n========================================');
    console.log('Result: ' + passes + ' passed, ' + fails + ' failed');
    if (fails > 0) {
      console.error('❌ Golden Baseline verification FAILED.');
    } else {
      console.log('✓ All Golden Baseline invariance tests passed successfully.');
    }
  }

  return { passes, fails, ok: fails === 0 };
}

// Support CLI execution or module require
if (require.main === module) {
  const result = runAll();
  process.exit(result.ok ? 0 : 1);
}

module.exports = {
  executeEngineWithInputs,
  verifyFixture,
  runAll,
  engineCode,
  baseline
};
