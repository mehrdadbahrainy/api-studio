import type { ScenarioRunResult } from './scenario-runner';
import { redactedScenarioReport } from './scenario-report';

/** JUnit contains only fixed labels, ordinal steps and sanitized timings.
 * Cancelled runs are errors, never successful or merely skipped tests.
 */
export function junitScenarioReport(result: ScenarioRunResult): string {
  const report = redactedScenarioReport(result);
  const seconds = (ms: number | null): string =>
    ((typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? ms : 0) / 1000).toFixed(3);
  const steps = report.steps;
  const failures = steps.filter(s => s.state === 'failed').length;
  const errors = steps.filter(s => s.state === 'cancelled').length;
  const skipped = steps.filter(s => s.state === 'skipped').length;
  const elapsed = steps.reduce((sum, s) => sum + (typeof s.durationMs === 'number' &&
    Number.isFinite(s.durationMs) && s.durationMs >= 0 ? s.durationMs : 0), 0);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<testsuites>',
    `  <testsuite name="API Studio scenario" tests="${steps.length}" failures="${failures}" errors="${errors}" skipped="${skipped}" time="${seconds(elapsed)}">`
  ];
  for (const step of steps) {
    lines.push(`    <testcase classname="api-studio.scenario" name="Step ${step.step}" time="${seconds(step.durationMs)}">`);
    if (step.state === 'failed') lines.push('      <failure message="Scenario step failed"/>');
    if (step.state === 'cancelled') lines.push('      <error message="Scenario cancelled"/>');
    if (step.state === 'skipped') lines.push('      <skipped/>');
    lines.push('    </testcase>');
  }
  lines.push('  </testsuite>', '</testsuites>');
  return lines.join('\n') + '\n';
}
