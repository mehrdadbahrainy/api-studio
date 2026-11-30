import type { ScenarioRunResult } from './scenario-runner';

/** Export only aggregate counts, ordinal step numbers, timings and assertion outcomes.
 * Never export IDs, names, expected values, messages, URLs, response data or captures.
 */
export function redactedScenarioReport(result: ScenarioRunResult) {
  return {
    version: 1,
    passed: result.passed,
    failed: result.failed,
    skipped: result.skipped,
    cancelled: result.cancelled,
    steps: result.steps.map((step, index) => ({
      step: index + 1,
      state: step.state,
      durationMs: step.durationMs,
      checks: step.checks.map(check => ({kind: check.kind, passed: check.passed}))
    }))
  };
}
