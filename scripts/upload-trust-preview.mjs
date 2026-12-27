import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const dry = process.argv.includes('--dry-run');
if (!dry) {
  assert.equal(process.env.GITHUB_SHA, sha);
  assert.equal(process.env.GITHUB_REF, 'refs/heads/feat/xguard-global-trust-gate-v2');
  assert.equal(process.env.GITHUB_REPOSITORY, 'moelayyan90/XGuard');
}
const tag = 'git-' + sha.slice(0, 12);
const stage = 'xguard-trust-staging-v2';
const cfg = 'apps/relay/.trust-staging.json';
const prod = 'apps/relay/wrangler.jsonc';
const source = JSON.parse(readFileSync(prod, 'utf8').replace(/^\s*\/\/.*$/gm, ''));
const wr = (conf, ...args) =>
  execFileSync('apps/relay/node_modules/.bin/wrangler', [...args, '--config', conf], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const current = () => JSON.parse(wr(prod, 'deployments', 'list', '--json')).at(-1).versions;
const bindings = source.durable_objects.bindings.filter((b) =>
  ['PAID_GATEWAY', 'PROOF_AUTHORITY'].includes(b.name),
);
assert.ok(bindings.length === 2 && bindings.every((b) => !b.script_name));
const vars = { XGUARD_READ_ONLY_STAGE: '1' };
for (const name of [
  'XGUARD_PAYMENT_ENVIRONMENT',
  'XGUARD_PAID_FACILITATOR',
  'XGUARD_TREASURY_USDC_ADDRESS',
  'XGUARD_INFRASTRUCTURE_COST_BUDGET_USD_MICROS',
  'XGUARD_PAYMENT_COST_BUDGET_USD_MICROS',
])
  vars[name] = source.vars[name];
const config = {
  name: stage,
  main: 'src/paid-only-entry.js',
  workers_dev: true,
  preview_urls: false,
  compatibility_date: source.compatibility_date,
  compatibility_flags: source.compatibility_flags,
  minify: true,
  version_metadata: source.version_metadata,
  vars,
  durable_objects: { bindings },
  migrations: [{ tag: 'stage-v1', new_sqlite_classes: bindings.map((b) => b.class_name) }],
};
writeFileSync(cfg, JSON.stringify(config), { flag: 'wx' });
try {
  const before = dry ? null : current();
  if (!dry) assert.ok(before.length === 1 && Number(before[0].percentage) === 100);
  const out = wr(
    cfg,
    'deploy',
    '--tag',
    tag,
    '--message',
    'Read-only trust preview ' + sha,
    ...(dry ? ['--dry-run'] : []),
  );
  if (dry) console.log('Staging bundle OK, isolated namespaces, no service or scheduled bindings.');
  else {
    const origin = out.match(/https:\/\/xguard-trust-staging-v2\.[a-z0-9-]+\.workers\.dev/)?.[0];
    assert.ok(origin, 'No staging URL returned');
    console.log('Read-only preview', origin, tag, 'Production unchanged', before[0].version_id);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        'Isolated preview ' + origin + ' · ' + tag + ' · control ' + before[0].version_id + '\n',
      );
    // Edge locations can briefly return different versions after a workers.dev update.
    // Wait for the public preview pages before re-running the complete version-pinned checks.
    const env = { PATH: process.env.PATH, EXPECTED_TAG: tag, XGUARD_PREVIEW_URL: origin };
    const deadline = Date.now() + 240000;
    for (;;) {
      let visible = true;
      for (const path of ['/', '/checkout', '/claim', '/trust-index.json']) {
        const r = await fetch(origin + path, {
          headers: { 'cache-control': 'no-cache', 'x-xguard-traffic-class': 'synthetic' },
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        });
        await r.body?.cancel();
        assert.equal(r.status, 200, path);
        if (r.headers.get('x-xguard-worker-version-tag') !== tag) {
          visible = false;
          break;
        }
      }
      if (visible) {
        // Preserve all smoke and receipt assertions. A stale response here restarts the entire suite.
        try {
          for (const file of ['scripts/trust-smoke.mjs', 'scripts/verify-index-receipts.mjs']) {
            const report = execFileSync(process.execPath, [file], {
              env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
            });
            console.log(report.trim());
          }
          break;
        } catch (error) {
          const message = String(error.stderr);
          if (!message.includes('Worker version changed during verification') &&
              !(/actual: 'git-[a-f0-9]{12,40}'/.test(message) && message.includes("expected: '" + tag + "'"))) {
            throw error;
          }
        }
      }
      assert.ok(Date.now() < deadline, 'Preview did not converge on the selected commit');
      console.log('Waiting for consistent preview responses for', tag);
      await delay(10000);
    }
    assert.match(before[0].version_id, /^[a-f0-9-]{36}$/);
    wr(prod, 'versions', 'deploy', before[0].version_id + '@100', '--yes', '--dry-run');
    assert.deepEqual(current(), before);
    console.log('Authenticated rollback rehearsal passed without changing production', before[0].version_id);
  }
} catch (e) {
  if (e.status) {
    const log = String(e.stdout) + String(e.stderr);
    const codes = log.match(/(?:code:\s*|error\s+)\d{3,6}/gi) || [];
    const category = [
      'subdomain',
      'migration',
      'permission',
      'authorization',
      'unknown argument',
      'already exists',
      'not found',
      'missing',
      'unbound',
      'syntax',
      'route',
      'Durable Object',
    ].filter((s) => log.toLowerCase().includes(s.toLowerCase()));
    console.error('Staging upload failed', codes, category);
  } else console.error(e.message);
  process.exitCode = 1;
} finally {
  rmSync(cfg, { force: true });
}
