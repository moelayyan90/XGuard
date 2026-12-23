import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
assert.equal(process.env.GITHUB_SHA, sha);
assert.equal(process.env.GITHUB_REF, 'refs/heads/feat/xguard-global-trust-gate-v2');
const tag = 'git-' + sha.slice(0, 12),
  alias = 'trust-' + sha.slice(0, 12);
const wr = (...args) =>
  execFileSync('apps/relay/node_modules/.bin/wrangler', [...args, '--config', 'apps/relay/wrangler.jsonc'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const current = () => JSON.parse(wr('deployments', 'list', '--json')).at(-1).versions;
try {
  const before = current();
  assert.equal(before.length, 1);
  assert.equal(Number(before[0].percentage), 100);
  const output = wr(
    'versions',
    'upload',
    '--tag',
    tag,
    '--preview-alias',
    alias,
    '--message',
    'Read-only preview ' + sha,
  );
  const id = output.match(/Worker Version ID:\s*([a-f0-9-]{36})/)?.[1];
  assert.ok(id && id !== before[0].version_id);
  console.log('Inactive version', id, 'Production unchanged', before[0].version_id);
  const url = output.match(/https:\/\/[a-z0-9-]+-xguard-mainnet\.([a-z0-9-]+)\.workers\.dev/)?.[1];
  assert.ok(url, 'No version URL returned');
  const origin = 'https://' + alias + '-xguard-mainnet.' + url + '.workers.dev';
  console.log('Read-only preview', origin);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      'Preview ' + origin + ' · inactive ' + id + ' · control ' + before[0].version_id + '\n',
    );
  for (let n = 0; n < 4; n++) {
    try {
      execFileSync(process.execPath, ['scripts/trust-smoke.mjs'], {
        env: { PATH: process.env.PATH, EXPECTED_TAG: tag, XGUARD_PREVIEW_URL: origin },
        stdio: 'inherit',
      });
      break;
    } catch {
      if (n === 3) throw Error('Preview smoke failed');
      await delay(10000);
    }
  }
  assert.deepEqual(current(), before);
} catch (e) {
  if (e.status)
    console.error(
      'Wrangler failed. Check account scope, encrypted settings and version URL support in Cloudflare.',
    );
  else console.error(e.message);
  process.exitCode = 1;
}
