'use strict';
/**
 * Robustness and Mutation Test Suite for Golden Baseline
 * 
 * Proves that:
 * 1. Golden Baseline is completely independent of live user data files in %APPDATA%.
 * 2. Deliberate mutations in expected values, individual day forecasts, risk levels,
 *    sigmaW, or product sets cause the test to FAIL loudly and clearly.
 * 3. Total-level balancing errors (compensating changes) are caught by per-product checks.
 */

const path = require('path');
const { verifyFixture, executeEngineWithInputs, baseline } = require('./test-golden-baseline');

let passes = 0, fails = 0;
function testAssert(name, condition, details = '') {
  if (condition) {
    passes++;
    console.log('  PASS  [Robustness] ' + name);
  } else {
    fails++;
    console.error('  FAIL  [Robustness] ' + name + (details ? ' (' + details + ')' : ''));
  }
}

function runSilentVerification(fixtureKey, fixtureData) {
  let failedChecks = 0;
  const mockReporter = {
    assert: function(name, condition, details) {
      if (!condition) failedChecks++;
    }
  };
  verifyFixture(fixtureKey, fixtureData, mockReporter);
  return { ok: failedChecks === 0, failedChecks: failedChecks };
}

console.log('Starting Golden Baseline Robustness & Mutation Test Suite...\n');

// -------------------------------------------------------------
// Test 1: Complete Independence from Live %APPDATA%
// -------------------------------------------------------------
console.log('Test 1: Verifying independence from external %APPDATA% files...');
const origAppData = process.env.APPDATA;
try {
  // Set APPDATA to an invalid directory that definitely has no branch files
  process.env.APPDATA = path.join(__dirname, 'non-existent-appdata-dir');
  const result = runSilentVerification('fixtureA_currentOperational', baseline.fixtures.fixtureA_currentOperational);
  testAssert('Suite runs successfully without access to live %APPDATA% directory', result.ok && result.failedChecks === 0);
} finally {
  process.env.APPDATA = origAppData;
}

// -------------------------------------------------------------
// Test 2: Mutation of Suggested Quantity Fails
// -------------------------------------------------------------
console.log('\nTest 2: Verifying mutation of suggested quantity is caught...');
{
  const mutated = JSON.parse(JSON.stringify(baseline.fixtures.fixtureA_currentOperational));
  mutated.expectedOutputs.products[0].suggestedQty += 1; // alter 1 quantity
  const result = runSilentVerification('fixtureA_currentOperational', mutated);
  testAssert('Altering a single product suggestedQty causes verification to FAIL', !result.ok && result.failedChecks > 0);
}

// -------------------------------------------------------------
// Test 3: Mutation of a Single Day Forecast (with Equal Sum) Fails
// -------------------------------------------------------------
console.log('\nTest 3: Verifying day-by-day forecast mutation with compensating sum is caught...');
{
  const mutated = JSON.parse(JSON.stringify(baseline.fixtures.fixtureA_currentOperational));
  const p = mutated.expectedOutputs.products[3]; // e.g. شوكليت بايتس
  if (p.forecastByDay.length >= 2) {
    // Add 0.5 to day 0 and subtract 0.5 from day 1: Total expectedDemand remains EXACTLY identical!
    p.forecastByDay[0] = Math.round((p.forecastByDay[0] + 0.5) * 1000) / 1000;
    p.forecastByDay[1] = Math.round((p.forecastByDay[1] - 0.5) * 1000) / 1000;
    const result = runSilentVerification('fixtureA_currentOperational', mutated);
    testAssert('Day-by-day forecast change with compensating sum causes verification to FAIL', !result.ok && result.failedChecks > 0);
  }
}

// -------------------------------------------------------------
// Test 4: Mutation of Waste Risk Level Fails
// -------------------------------------------------------------
console.log('\nTest 4: Verifying waste risk classification mutation is caught...');
{
  const mutated = JSON.parse(JSON.stringify(baseline.fixtures.fixtureA_currentOperational));
  const p = mutated.expectedOutputs.products.find(x => x.wasteRisk && x.wasteRisk.level === 'mid');
  if (p) {
    p.wasteRisk.level = 'low'; // Mutate semantic classification from mid to low
    const result = runSilentVerification('fixtureA_currentOperational', mutated);
    testAssert('Altering wasteRisk.level from mid to low causes verification to FAIL', !result.ok && result.failedChecks > 0);
  }
}

// -------------------------------------------------------------
// Test 5: Mutation of Shelf Hold Semantic Status Fails
// -------------------------------------------------------------
console.log('\nTest 5: Verifying shelfHold status mutation is caught...');
{
  const mutated = JSON.parse(JSON.stringify(baseline.fixtures.fixtureA_currentOperational));
  const p = mutated.expectedOutputs.products.find(x => x.shelfHoldStatus === 'cut');
  if (p) {
    p.shelfHoldStatus = 'short'; // Mutate semantic status from cut to short
    const result = runSilentVerification('fixtureA_currentOperational', mutated);
    testAssert('Altering shelfHoldStatus from cut to short causes verification to FAIL', !result.ok && result.failedChecks > 0);
  }
}

// -------------------------------------------------------------
// Test 6: Mutation of SigmaW (Separately from Safety Reserve) Fails
// -------------------------------------------------------------
console.log('\nTest 6: Verifying sigmaW mutation is caught...');
{
  const mutated = JSON.parse(JSON.stringify(baseline.fixtures.fixtureA_currentOperational));
  mutated.expectedOutputs.products[0].sigmaW += 0.5; // Mutate sigmaW
  const result = runSilentVerification('fixtureA_currentOperational', mutated);
  testAssert('Altering sigmaW causes verification to FAIL', !result.ok && result.failedChecks > 0);
}

// -------------------------------------------------------------
// Test 7: Compensating Product Quantities (Equal Total) Fails
// -------------------------------------------------------------
console.log('\nTest 7: Verifying compensating product quantities with identical grand total is caught...');
{
  const mutated = JSON.parse(JSON.stringify(baseline.fixtures.fixtureA_currentOperational));
  // Mutate product 3 by +1 and product 4 by -1 -> totalSuggestedQuantity is UNCHANGED!
  mutated.expectedOutputs.products[3].suggestedQty += 1;
  mutated.expectedOutputs.products[4].suggestedQty -= 1;
  const result = runSilentVerification('fixtureA_currentOperational', mutated);
  testAssert('Compensating product quantities with identical total quantity causes verification to FAIL', !result.ok && result.failedChecks > 0);
}

// -------------------------------------------------------------
// Test 8: Missing Product Fails
// -------------------------------------------------------------
console.log('\nTest 8: Verifying missing product is caught...');
{
  const mutated = JSON.parse(JSON.stringify(baseline.fixtures.fixtureA_currentOperational));
  mutated.expectedOutputs.products.pop(); // Remove 1 product
  mutated.expectedOutputs.totals.totalProductsCount -= 1;
  const result = runSilentVerification('fixtureA_currentOperational', mutated);
  testAssert('Removing a product from calculation causes verification to FAIL', !result.ok && result.failedChecks > 0);
}

// -------------------------------------------------------------
// Test 9: Extra Unexpected Product Fails
// -------------------------------------------------------------
console.log('\nTest 9: Verifying extra unexpected product is caught...');
{
  const mutated = JSON.parse(JSON.stringify(baseline.fixtures.fixtureA_currentOperational));
  const dummy = JSON.parse(JSON.stringify(mutated.expectedOutputs.products[0]));
  dummy.id = 'extra-dummy-product';
  dummy.name = 'منتج زائد';
  mutated.expectedOutputs.products.push(dummy);
  mutated.expectedOutputs.totals.totalProductsCount += 1;
  const result = runSilentVerification('fixtureA_currentOperational', mutated);
  testAssert('Adding an unexpected product causes verification to FAIL', !result.ok && result.failedChecks > 0);
}

// -------------------------------------------------------------
// Test 10: Delivery Date Mutation Fails
// -------------------------------------------------------------
console.log('\nTest 10: Verifying delivery date mutation is caught...');
{
  const mutated = JSON.parse(JSON.stringify(baseline.fixtures.fixtureA_currentOperational));
  mutated.expectedOutputs.deliveryDate = '2026-10-30'; // shifted by 1 day
  const result = runSilentVerification('fixtureA_currentOperational', mutated);
  testAssert('Shifting delivery date causes verification to FAIL', !result.ok && result.failedChecks > 0);
}

console.log('\n========================================');
console.log('Robustness Suite Result: ' + passes + ' passed, ' + fails + ' failed');
if (fails > 0) {
  process.exit(1);
} else {
  console.log('✓ All Golden Baseline robustness & mutation tests passed.');
}
