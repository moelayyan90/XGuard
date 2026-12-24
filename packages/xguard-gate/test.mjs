import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
test('local planning and closed exit for incomplete inputs', () => {
  const folder = mkdtempSync(join(tmpdir(), 'xg-gate-'));
  const run = (...args) =>
    spawnSync(process.execPath, ['dist/cli.js', 'audit', folder, ...args], { encoding: 'utf8', env: {} });
  try {
    assert.equal(run().status, 2);
    for (const [name, text] of Object.entries({
      'xguard.models.json': JSON.stringify({
        models: ['gpt-4o', 'gpt-4o-mini'],
        input_tokens: 15000,
        output_tokens: 600,
      }),
      'package.json': '{"dependencies":{"react":"19.0.0"}}',
      'requirements.txt': 'httpx==0.28.1',
      'pyproject.toml': '[project]\ndependencies=["starlette==0.46.1"]',
      'openapi.yaml': 'openapi: 3.1.0\npaths: {}',
      'openapi.before.yaml': 'openapi: 3.1.0\npaths: {}',
    }))
      writeFileSync(join(folder, name), text);
    const plan = run('--plan');
    assert.equal(plan.status, 0, plan.stderr);
    const p = JSON.parse(plan.stdout);
    assert.deepEqual(p.issues, []);
    assert.deepEqual(
      p.checks.map((c) => c.service),
      ['dependencies', 'dependencies', 'dependencies', 'breaking-changes', 'models'],
    );
    writeFileSync(join(folder, 'requirements.txt'), 'name>=1');
    assert.equal(run().status, 2);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
