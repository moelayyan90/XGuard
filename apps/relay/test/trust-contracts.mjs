import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { AgentCard } from '@a2a-js/sdk';
import { ListToolsResultSchema } from '@modelcontextprotocol/sdk/types.js';
import Swagger from '@apidevtools/swagger-parser';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { parseHTML } from 'linkedom';
import { openApi, toolsList, card } from '../src/intelligence/discovery.js';
import { intelligenceSurface } from '../src/intelligence/surface.js';
import { previewRequest } from '../src/trust/preview.js';
import { sources } from '../src/trust/index.js';
import { targets } from '../../../scripts/trust-targets.mjs';
import { SERVICES } from '../src/intelligence/catalog.js';

const file = (p) => JSON.parse(readFileSync(p));
const manifest = file('server.json');
const source = process.env.MCP_SERVER_SCHEMA
  ? readFileSync(process.env.MCP_SERVER_SCHEMA)
  : Buffer.from(
      await (
        await fetch('https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json', {
          signal: AbortSignal.timeout(20000),
        })
      ).arrayBuffer(),
    );
assert.equal(
  createHash('sha256').update(source).digest('hex'),
  '3fba09590c99f61735d234822279f4223fab9e300c0a81e81c91ab62a4114de0',
  'Review MCP schema update before accepting it',
);
const ajv = new Ajv({ strictSchema: true, strictTypes: false, allErrors: true });
addFormats(ajv);
ajv.addKeyword('example');
const validate = ajv.compile(JSON.parse(source));
assert.ok(validate(manifest), ajv.errorsText(validate.errors));
await Swagger.validate(structuredClone(openApi()), { resolve: { external: false } });
const skills = AgentCard.fromJSON(card()).skills;
const mcp = ListToolsResultSchema.parse(toolsList());
assert.deepEqual(
  mcp.tools.map((t) => t.name),
  skills.map((s) => s.id),
);
assert.equal(mcp.tools.length, 19);
for (const s of SERVICES) {
  const schema = openApi().paths['/' + s.route].post.requestBody.content['application/json'].schema;
  assert.ok(ajv.compile(schema)(s.example));
}
const env = {
  XGUARD_PAYMENT_ENVIRONMENT: 'production',
  XGUARD_PAID_FACILITATOR: 'https://unreachable.invalid',
  XGUARD_TREASURY_USDC_ADDRESS: '0x' + '1'.repeat(40),
  XGUARD_INFRASTRUCTURE_COST_BUDGET_USD_MICROS: '100',
  XGUARD_PAYMENT_COST_BUDGET_USD_MICROS: '0',
};
const get = (url) => intelligenceSurface(new Request(new URL(url, 'https://xguardgate.com')), env, {});
const required = (fields) => ajv.compile({ type: 'object', required: fields });
const specChecks = {
  '/.well-known/x402': ['x402Version', 'trust_gate', 'pricing', 'services', 'resources'],
  '/.well-known/agent.json': ['name', 'skills', 'capabilities', 'supportedInterfaces'],
  '/.well-known/agent-card.json': ['name', 'skills', 'provider'],
  '/api/intelligence/v1/catalog': ['services', 'price', 'prepaid', 'payment', 'trust_gate'],
  '/mcp/server-card': ['name', 'version', 'remotes', 'title'],
  '/server.json': ['name', 'version', 'remotes', 'repository'],
  '/trust-index.json': ['entries', 'jwk', 'methodology'],
};
for (const [path, fields] of Object.entries(specChecks)) {
  const r = await get('https://api.xguardgate.com' + path);
  assert.equal(r.status, 200, path);
  assert.ok(required(fields)(await r.json()), path);
}
for (const p of [
  '.mcp.json',
  '.cursor/mcp.json',
  '.vscode/mcp.json',
  '.github/plugin/marketplace.json',
  '.well-known/glama.json',
])
  file(p);
const all = targets.map((t) => t.slug).sort();
assert.deepEqual(all, sources.map((r) => r.slug).sort());
const sitemap = await (await get('/sitemap.xml')).text();
const links = new Set();
for (const path of [
  '/',
  '/checkout',
  '/clearance',
  '/verify',
  '/audit',
  '/claim',
  '/enterprise',
  '/trust-index',
  '/guides/live-facts-x402',
  ...all.map((s) => '/trust-index/' + s),
]) {
  const r = await get(path);
  assert.equal(r.status, 200, path);
  assert.ok(sitemap.includes('https://xguardgate.com' + path + '</loc>'), path);
  for (const name of ['cache-control', 'cdn-cache-control', 'cloudflare-cdn-cache-control']) {
    assert.match(r.headers.get(name), /(?:^|, )no-transform(?:,|$)/, name + ' ' + path);
    assert.match(r.headers.get(name), path.startsWith('/trust-index') ? /public/ : /no-store/, path);
  }
  assert.doesNotMatch(r.headers.get('content-security-policy'), /cloudflareinsights|unsafe-eval/);
  const { document } = parseHTML(await r.text());
  for (const tag of document.querySelectorAll('script[type="application/ld+json"]'))
    JSON.parse(tag.textContent);
  for (const el of document.querySelectorAll('a[href],img[src],script[src]')) {
    const u = new URL(el.getAttribute('href') || el.getAttribute('src'), 'https://xguardgate.com' + path);
    if (u.hash && u.pathname === path) assert.ok(document.getElementById(u.hash.slice(1)), u.href);
    if (['api.xguardgate.com', 'xguardgate.com'].includes(u.host))
      links.add(u.origin + u.pathname + u.search);
  }
}
for (const href of links) {
  const path = new URL(href).pathname;
  // Requires ProofAuthority. The runtime suite checks both routes and all signed observations.
  if (path.endsWith('proof-key') || path.startsWith('/v2/evidence/')) continue;
  const r = await get(href);
  assert.ok(r.ok || r.status === 308, href + ' => ' + r.status);
}
const host = 'https://trust-123456789abc-xguard-mainnet.test.workers.dev';
const cfg = { CF_VERSION_METADATA: { tag: 'git-123456789abc' } };
assert.ok(previewRequest(new Request(host + '/verify'), cfg));
assert.equal(previewRequest(new Request(host + '/admin'), cfg), null);
assert.equal(previewRequest(new Request(host + '/v2/claim', { method: 'POST' }), cfg), null);
const probe = previewRequest(
  new Request(host + '/api/intelligence/v1/facts', {
    method: 'POST',
    headers: { authorization: 'forbidden', 'payment-signature': 'forbidden' },
    body: 'not forwarded',
  }),
  cfg,
);
assert.ok(!probe.headers.has('authorization') && !probe.headers.has('payment-signature'));
assert.equal(await probe.text(), '{}');
for (const f of readdirSync('apps/relay/src/trust').filter((f) => f.endsWith('.js')))
  execFileSync(process.execPath, ['--check', 'apps/relay/src/trust/' + f]);
console.log(
  'Validated MCP manifest, all 19 tools/skills, OpenAPI, JSON, metadata, preview restrictions, ' +
    links.size +
    ' internal links including runtime checks.',
);

const isolated = { XGUARD_READ_ONLY_STAGE: '1' };
const stage = 'https://xguard-trust-staging-v2.test.workers.dev';
assert.equal(previewRequest(new Request('https://api.xguardgate.com/'), isolated), null);
assert.equal(previewRequest(new Request(stage + '/v1/prepaid/orders', { method: 'POST' }), isolated), null);
assert.equal(previewRequest(new Request(stage + '/v2/admin/inbox'), isolated), null);
assert.ok(previewRequest(new Request(stage + '/badge/xguard.svg'), isolated));

// Reproduce an old PaidGatewayState serving requests from the next Worker.
// The old object returns this exact 404 for a missing internal operation.
{
  const { store } = await import('../src/trust/state.js');
  const { current, entry } = await import('../src/trust/index.js');
  const calls = [];
  let status = 404,
    result = { error: 'not_found' };
  const old = {
    ...env,
    CF_VERSION_METADATA: { id: 'mixed' },
    PAID_GATEWAY: {
      idFromName: (n) => n,
      get: () => ({
        fetch: async (u) => {
          calls.push(new URL(u).pathname);
          return Response.json(result, { status });
        },
      }),
    },
  };
  const mixed = (path) =>
    intelligenceSurface(
      new Request('https://xguardgate.com' + path, { headers: { 'cache-control': 'no-cache' } }),
      old,
      {},
    );
  const page = await mixed('/trust-index');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Claim, Update, or Dispute/);
  const index = await (await mixed('/trust-index.json')).json();
  assert.equal(index.storage, 'legacy');
  assert.equal(index.entries.length, sources.length);
  assert.ok(index.entries.every((x) => !x.verified && x.status !== 'XGuard-Verified'));
  assert.equal((await mixed('/badge/xguard.json')).status, 200);
  assert.equal((await mixed('/trust-index/xguard')).status, 200);
  assert.equal(
    (
      await entry('xguard', old, {
        until: '2100-01-01',
        source_hash: sources.find((r) => r.slug === 'xguard').citations[0].hash,
      })
    ).verified,
    false,
  );
  assert.ok(calls.every((p) => p === '/trust-v2/snapshot'));
  await assert.rejects(store(old, 'put', 'receipt:trial', {}), { status: 503 });
  await assert.rejects(store(old, 'inbox', '', null, { kind: 'approval' }), { status: 503 });
  await assert.rejects(current(old, 'f'.repeat(64)), { status: 503 });
  result = { error: 'other' };
  assert.equal((await mixed('/trust-index')).status, 503);
  status = 503;
  result = { error: 'not_found' };
  assert.equal((await mixed('/trust-index')).status, 503);
  status = 200;
  result = null;
  const upgraded = await current(old);
  assert.equal(upgraded.storage, undefined);
  assert.equal(upgraded.revision, index.revision);
  console.log('Passed mixed Worker / Durable Object upgrade, no stale seals, no write or error fallback');
}

for (const path of ['/checkout', '/v2/audit?target=xguard&format=html', '/claim?target=xguard']) {
  const r = await get(path);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control'), /private, no-store, no-transform/);
  assert.doesNotMatch(await r.text(), /static\.cloudflareinsights\.com\/beacon/);
}
assert.equal((await get('/trust-index.json')).headers.get('cache-control'), 'public, max-age=60');
