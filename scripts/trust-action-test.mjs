import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'trust-dry-'));
try {
  const report = join(dir, 'report.json');
  writeFileSync(report, JSON.stringify({ verdict: 'BLOCK', results: [{ id: 'xgc_' + '1'.repeat(32) }] }));
  execFileSync(process.execPath, ['scripts/trust-comment.mjs', report], {
    env: { GITHUB_REPOSITORY: 'local/fixture', XGUARD_PR: '1' },
  });
  const draft = JSON.parse(readFileSync(report + '.comment.json'));
  assert.match(draft.body, /BLOCK/);
  assert.match(draft.body, /verify\?id=xgc_/);
  assert.match(draft.body, /badge\/xguard.svg/);
  execFileSync('bash', ['-n', 'scripts/run-trust-action.sh']);
  console.log('PASS comment dry run. No write permissions or delivery requested.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
