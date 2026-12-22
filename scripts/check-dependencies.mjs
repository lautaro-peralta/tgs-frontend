import { spawnSync } from 'node:child_process';

// No production exceptions. Keep the development inventory visible and fail
// when a new high-severity advisory, affected version or critical alert appears.
const knownDevelopment = new Map([
  ['GHSA-jmr9-qjv8-65gv', ['extract-zip@2.0.1']],
  ['GHSA-7pqw-9j4j-h8q3', ['extract-zip@2.0.1']],
  ['GHSA-mrhx-c7xc-m3w5', ['zod@3.25.76', 'zod@3.23.8']],
  ['GHSA-xcx6-jx8p-x3h5', ['@azure/msal-node@5.5.0']],
  ['GHSA-wp8c-jm64-5g84', ['parse5@7.3.0']],
  ['GHSA-42h4-gpjh-8xhf', ['domutils@3.2.2', 'domutils@2.8.0']],
]);

for (const production of [true, false]) {
  const args = ['audit', '--json'];
  if (production) args.push('--prod');
  const { stdout, status, error } = spawnSync('pnpm', args, {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  if (error || ![0, 1].includes(status)) throw error ?? new Error('pnpm audit failed');
  const audit = JSON.parse(stdout);
  if (!audit.metadata?.vulnerabilities || !audit.advisories || audit.error) {
    throw new Error('Incomplete audit report');
  }
  const counts = audit.metadata.vulnerabilities;
  console.log(production ? 'Production' : 'All dependencies', counts);
  if (production && Object.values(counts).some(count => count > 0)) {
    throw new Error('Review production advisory details with pnpm audit --prod');
  }
  const alerts = Object.values(audit.advisories).filter(a => ['critical', 'high'].includes(a.severity));
  if (alerts.length !== counts.critical + counts.high) throw new Error('Inconsistent advisory count');
  for (const alert of alerts) {
    const known = knownDevelopment.get(alert.github_advisory_id);
    if (alert.severity !== 'high' || !alert.findings.length || alert.findings.some(
      f => !known?.includes(alert.module_name + '@' + f.version)
    )) throw new Error('Dependency review required for ' + alert.github_advisory_id);
    console.warn('Pending development update', alert.module_name, alert.github_advisory_id);
  }
}
