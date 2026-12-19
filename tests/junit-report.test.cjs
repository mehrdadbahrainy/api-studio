const { test } = require('node:test');
const assert = require('node:assert/strict');
const { junitScenarioReport } = require('../.test-dist/junit-report.js');

const step = (state, durationMs) => ({
  stepId: 'private<&token', state, durationMs,
  checks: [{ kind: 'status-equals', passed: state === 'passed' }],
  message: 'private<&token'
});
const result = steps => ({
  scenarioId: 'private<&token', steps,
  passed: steps.filter(s => s.state === 'passed').length,
  failed: steps.filter(s => s.state === 'failed').length,
  skipped: steps.filter(s => s.state === 'skipped').length,
  cancelled: steps.filter(s => s.state === 'cancelled').length
});

test('JUnit success uses ordinal labels and seconds', () => {
  const xml = junitScenarioReport(result([step('passed', 718), step('passed', 12)]));
  assert.match(xml, /tests="2" failures="0" errors="0" skipped="0" time="0.730"/);
  assert.match(xml, /name="Step 1" time="0.718"/);
  assert.match(xml, /name="Step 2" time="0.012"/);
  assert.doesNotMatch(xml, /private|token|<failure|<error|<skipped/);
});

test('JUnit distinguishes failed, cancelled and skipped outcomes', () => {
  const xml = junitScenarioReport(result([step('failed', 10), step('cancelled', null), step('skipped', null)]));
  assert.match(xml, /tests="3" failures="1" errors="1" skipped="1" time="0.010"/);
  assert.match(xml, /<failure message="Scenario step failed"\/>/);
  assert.match(xml, /<error message="Scenario cancelled"\/>/);
  assert.match(xml, /<skipped\/>/);
  assert.doesNotMatch(xml, /private|token/);
});

test('JUnit is deterministic, read-only and ignores invalid timing', () => {
  const input = result([step('passed', NaN), step('passed', -5)]);
  const before = structuredClone(input);
  const xml = junitScenarioReport(input);
  assert.equal(xml, junitScenarioReport(input));
  assert.deepEqual(input, before);
  assert.match(xml, /time="0.000"/);
  assert.doesNotMatch(xml, /NaN|Infinity|time="-/);
});
