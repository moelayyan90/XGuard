#!/usr/bin/env node
import { readFileSync, existsSync, realpathSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { parse as toml } from 'smol-toml';
import { parse as yaml } from 'yaml';
import { Guard } from '../xguard-mcp-guard/index.ts';

const [cmd = 'help', dir = '.', ...args] = process.argv.slice(2);
const root = realpathSync(dir);
const read = (file, limit = 2e6) => {
  const path = realpathSync(resolve(root, file));
  if (!path.startsWith(root + sep) || !statSync(path).isFile() || statSync(path).size > limit)
    throw Error('Invalid project document');
  return readFileSync(path, 'utf8');
};
const has = (f) => existsSync(resolve(root, f));
const checks = [],
  issues = [];
function dependency(ecosystem, name, version) {
  if (!/^(?:@[a-z\d_.-]+\/)?[a-z\d_.-]+$/i.test(name) || !/^\d+\.\d+(?:\.\d+)?[a-z\d.\-+]*$/i.test(version)) {
    issues.push('Pin a supported version for ' + name.slice(0, 100));
    return;
  }
  const input = { ecosystem, name, version };
  checks.push({ service: 'dependencies', input });
}
function python(entry) {
  if (!entry || entry.startsWith('#')) return;
  const m = entry.match(/^([\w.-]+)(?:\[[^\]]+\])?\s*==\s*([\w.+-]+)\s*(?:#.*)?$/);
  if (m) dependency('PyPI', m[1], m[2]);
  else issues.push('Resolve a Python dependency to an exact == version before checking.');
}
function inventory() {
  if (has('package.json')) {
    const pkg = JSON.parse(read('package.json')),
      lock = has('package-lock.json') ? JSON.parse(read('package-lock.json', 1e7)).packages : {};
    const versions = {};
    for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
      const version = lock?.['node_modules/' + name]?.version || range;
      versions[name] = version;
      dependency('npm', name, version);
    }
    for (const [name, version] of Object.entries(versions)) {
      const item = lock?.['node_modules/' + name];
      if (item?.engines?.node)
        checks.push({
          service: 'compatibility',
          input: { name, version, target: 'node', target_version: process.versions.node },
        });
      for (const target of Object.keys(item?.peerDependencies || {})) {
        if (versions[target])
          checks.push({
            service: 'compatibility',
            input: { name, version, target, target_version: versions[target] },
          });
        else if (!item?.peerDependenciesMeta?.[target]?.optional)
          issues.push('Resolve peer ' + target + ' for ' + name);
      }
    }
  }
  if (has('requirements.txt'))
    read('requirements.txt')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .forEach(python);
  if (has('pyproject.toml')) {
    const data = toml(read('pyproject.toml'));
    (data.project?.dependencies || []).forEach(python);
    for (const [name, spec] of Object.entries(data.tool?.poetry?.dependencies || {}))
      if (name !== 'python') dependency('PyPI', name, spec);
  }
  for (const ext of ['json', 'yml', 'yaml']) {
    const now = 'openapi.' + ext,
      before = 'openapi.before.' + ext;
    if (!has(now)) continue;
    if (!has(before)) {
      issues.push('Add ' + before + ' for a signed contract comparison');
      continue;
    }
    const doc = (f) =>
      ext === 'json' ? JSON.parse(read(f, 22000)) : yaml(read(f, 22000), { maxAliasCount: 0 });
    const input = { before: doc(before), after: doc(now) };
    if (Buffer.byteLength(JSON.stringify(input)) > 21500)
      issues.push('Split the OpenAPI contract into smaller comparisons');
    else checks.push({ service: 'breaking-changes', input });
  }
  if (has('xguard.models.json')) {
    const { models, input_tokens, output_tokens } = JSON.parse(read('xguard.models.json', 2048));
    if (
      !Array.isArray(models) ||
      models.length !== 2 ||
      models.some(
        (m) => typeof m !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,79}$/.test(m) || m.includes('..'),
      ) ||
      !Number.isSafeInteger(input_tokens) ||
      input_tokens < 0 ||
      input_tokens > 10000000 ||
      !Number.isSafeInteger(output_tokens) ||
      output_tokens < 0 ||
      output_tokens > 1000000 ||
      (!input_tokens && !output_tokens)
    )
      issues.push('Provide two supported model IDs and a positive bounded token workload.');
    else checks.push({ service: 'models', input: { models, input_tokens, output_tokens } });
  }
  if (!checks.length) issues.push('No pinned releases, model comparison or paired API contracts detected.');
}
async function main() {
  if (cmd !== 'audit') {
    console.log('xguard-gate audit . [--plan | --quote]');
    return;
  }
  inventory();
  const plan = { checks, issues };
  if (args.includes('--plan')) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  if (issues.length) {
    console.log(JSON.stringify({ verdict: 'REVIEW', issues }));
    process.exitCode = 2;
    return;
  }
  const key = process.env.XGUARD_TEAM_KEY;
  const gate = new Guard({ apiKey: key });
  const results = [];
  const batch = [];
  let bytes = 0;
  for (const check of checks) {
    const n = Buffer.byteLength(JSON.stringify(check));
    if (!batch.length || batch.at(-1).length === 6 || bytes + n > 22500) {
      batch.push([]);
      bytes = 0;
    }
    batch.at(-1).push(check);
    bytes += n;
  }
  if (!key || args.includes('--quote')) {
    const r = await gate.quote({ action: 'deploy', target: 'local-project', checks: batch[0] });
    if (r.status !== 402) throw Error('Price discovery unavailable: ' + r.status);
    const offer = (await r.json()).accepts[0];
    console.log(
      JSON.stringify({
        verdict: 'REVIEW',
        mode: 'quote_only',
        groups: batch.length,
        amount_atomic_per_group: offer.amount,
        network: offer.network,
        charged: false,
      }),
    );
    if (!args.includes('--quote')) process.exitCode = 2;
    return;
  }
  for (const group of batch) {
    const r = await gate.check({ action: 'deploy', target: 'local-project', checks: group });
    const id = r.receipt.payload.id;
    results.push({
      verdict: r.verdict,
      id,
      receipt: r.receipt,
      evidence: r.evidence,
      checks: group.map(({ service, input }) => ({ service, name: input.name, version: input.version })),
      verify: 'https://xguardgate.com/verify?id=' + id,
    });
  }
  const verdict = results.some((r) => r.verdict === 'BLOCK')
    ? 'BLOCK'
    : results.some((r) => r.verdict !== 'ALLOW')
      ? 'REVIEW'
      : 'ALLOW';
  console.log(JSON.stringify({ verdict, results }, null, 2));
  if (verdict !== 'ALLOW') process.exitCode = verdict === 'BLOCK' ? 1 : 2;
}
main().catch((e) => {
  console.error(
    'XGuard check incomplete. ' +
      (/^(Clearance HTTP|Invalid XGuard|Stale or mismatched|XGuard connection|Price discovery)/.test(
        e.message,
      )
        ? e.message
        : 'Check local documents and service availability.'),
  );
  process.exitCode = 2;
});
