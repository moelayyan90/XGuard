import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest, verifyObservation } from '../apps/relay/src/trust/evidence.js';
const base = process.env.XGUARD_PREVIEW_URL || 'https://xguardgate.com';
const legacy = process.argv.includes('--legacy');
const production = base === 'https://xguardgate.com';
if (!production)
  assert.match(
    base,
    /^https:\/\/(?:trust-[a-f0-9]{12}-xguard-mainnet|xguard-trust-staging-v2)\.[a-z0-9-]+\.workers\.dev$/,
  );
const isolated = base.startsWith('https://xguard-trust-staging-v2.');
const tag = process.env.EXPECTED_TAG;
let total = 0;
async function get(path, api = false, method = 'GET', status = 200) {
  const origin = production && api ? 'https://api.xguardgate.com' : base;
  const r = await fetch(origin + path, {
    method,
    redirect: 'manual',
    headers: {
      'x-xguard-traffic-class': 'synthetic',
      'cache-control': 'no-cache',
      'content-type': 'application/json',
      ...(process.env.CANDIDATE
        ? { 'cloudflare-workers-version-overrides': 'xguard-mainnet="' + process.env.CANDIDATE + '"' }
        : {}),
    },
    signal: AbortSignal.timeout(20000),
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
  assert.equal(r.status, status, path + ' returned ' + r.status);
  if (isolated) assert.match(r.headers.get('x-robots-tag'), /noindex/);
  if (tag) assert.equal(r.headers.get('x-xguard-worker-version-tag'), tag, path);
  if (process.env.CANDIDATE) assert.equal(r.headers.get('x-xguard-worker-version-id'), process.env.CANDIDATE);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  if (!legacy) assert.ok(r.headers.has('strict-transport-security'));
  if (!legacy && r.headers.get('content-type')?.startsWith('text/html')) {
    assert.match(r.headers.get('cache-control'), /\bno-transform\b/, path);
    assert.doesNotMatch(r.headers.get('content-security-policy'), /static\.cloudflareinsights\.com/, path);
    assert.doesNotMatch(await r.clone().text(), /static\.cloudflareinsights\.com\/beacon\.min\.js/i, path);
  }
  if (path === '/')
    console.log(
      'Worker',
      r.headers.get('x-xguard-worker-version-id'),
      r.headers.get('x-xguard-worker-version-tag'),
    );
  total++;
  return r;
}
const home = await (await get('/')).text();
for (const phrase of [
  'USD 0.001',
  'USD 0.100',
  'Prepaid checkout',
  'Check prepaid availability',
  'USDC on Base',
  'Try the Live Facts price check without sending a payment.',
])
  assert.ok(home.includes(phrase), phrase);
assert.match(await (await get('/checkout')).text(), /USD 1 buys 1,000/);
const pack = await (await get('/v1/prepaid/config')).json();
assert.deepEqual([pack.units, pack.amount_cents, pack.ready], [1000, 100, !isolated]);
const items = await (await get('/api/intelligence/v1/catalog', true)).json();
assert.equal(items.services.length, 15);
const key = await (await get('/api/intelligence/v1/proof-key', true)).json();
assert.equal(key.alg, 'ES256');
assert.ok(key.jwk.x && !key.jwk.d);
const spec = await (await get('/openapi.json', true)).json();
const card = await (await get('/.well-known/agent-card.json', true)).json();
assert.equal(card.skills.length, legacy ? 15 : 19);
const server = await (await get('/server.json', true)).json();
if (!legacy) assert.deepEqual(server, JSON.parse(readFileSync('server.json')));
const x402 = await (await get('/.well-known/x402', true)).json();
assert.equal(x402.resources.length, 14);
const price = await get('/api/intelligence/v1/facts', true, 'POST', 402);
assert.equal(
  JSON.parse(Buffer.from(price.headers.get('payment-required'), 'base64')).accepts[0].amount,
  '1000',
);
assert.ok(!price.headers.has('payment-response') && !price.headers.has('x-xguard-quote'));
if (!legacy) {
  assert.ok(spec.paths['/v2/clearance']);
  for (const p of [
    'clearance',
    'verify',
    'claim',
    'audit',
    'enterprise',
    'trust-index',
    'trust-index/xguard',
  ]) {
    const r = await get('/' + p);
    assert.ok(r.headers.has('content-security-policy'));
    if (process.env.REQUIRE_FORM_PROTECTION === '1' && ['claim', 'enterprise', 'audit'].includes(p)) {
      const html = await r.text();
      assert.ok(/class="cf-turnstile"[^>]+data-sitekey="0x[A-Za-z0-9_-]{18,60}"/.test(html), 'Missing form challenge on ' + p);
      const provider = 'https://challenges.cloudflare.com';
      const scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g), m => m[1]);
      assert.ok(scripts.some(src => src === provider + '/turnstile/v0/api.js'), 'Challenge script mismatch');
      const policies = r.headers.get('content-security-policy').split(';').map(s => s.trim().split(/\s+/));
      for (const rule of ['frame-src', 'connect-src', 'script-src']) {
        assert.deepEqual(policies.filter(([name]) => name === rule), [[rule, "'self'", provider]],
          'Unexpected form policy for ' + rule);
      }
    }
    assert.match(r.headers.get('cache-control'), p.startsWith('trust-index') ? /public/ : /no-store/);
  }
  const index = await (await get('/trust-index.json')).json();
  assert.ok(index.entries.length >= 100);
  if (production && process.env.CANDIDATE && index.storage === 'legacy') {
    assert.ok(index.entries.every((s) => s.verified === false && s.status !== 'XGuard-Verified'));
    const bundle = JSON.parse(readFileSync('apps/relay/src/trust/observations.json'));
    assert.equal(index.revision, await digest(bundle));
    assert.deepEqual(index.jwk, bundle.jwk);
    const entries = new Map(index.entries.map((x) => [x.slug, x]));
    assert.equal(entries.size, bundle.rows.length);
    for (const row of bundle.rows) {
      assert.ok(await verifyObservation(row, bundle.jwk));
      const item = entries.get(row.slug);
      assert.equal(item.score, row.score);
      assert.equal(item.checked, row.citations[0].utc);
    }
    console.log('Signed release data served with no seals during storage transition');
  } else if (production) {
    assert.equal(index.storage, 'connected', 'The full rollout requires the current Durable Object');
  } else if (isolated) {
    assert.equal(index.storage, 'isolated');
  }
  assert.equal((await (await get('/badge/xguard.json')).json()).slug, 'xguard');
  assert.match(await (await get('/badge/xguard.svg')).text(), /<svg/);
  const cors = await get('/v2/clearance', true, 'OPTIONS', 204);
  assert.match(cors.headers.get('access-control-expose-headers'), /Payment-Required/);
  assert.equal(cors.headers.get('access-control-allow-origin'), '*');
  if (isolated) {
    const blocked = await fetch(base + '/v2/claim', { method: 'POST', body: '{}', redirect: 'manual' });
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).error, 'read_only_staging');
    const post = async (path, value) => {
      const response = await fetch(base + path, {
        method: 'POST',
        body: JSON.stringify(value),
        redirect: 'error',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      assert.equal(response.headers.get('x-xguard-worker-version-tag'), tag);
      return response;
    };
    const sample = await (await get('/v2/evidence/xguard')).json();
    assert.ok((await (await post('/v2/verify', sample)).json()).valid);
    sample.observation.score = -1;
    assert.equal((await (await post('/v2/verify', sample)).json()).valid, false);
    const quote = await post('/v2/clearance', { action: 'read', target: 'xguard' });
    assert.equal(quote.status, 402);
    assert.equal(
      JSON.parse(Buffer.from(quote.headers.get('payment-required'), 'base64')).accepts[0].amount,
      '500000',
    );
    assert.ok(quote.headers.has('x-xguard-quote') && !quote.headers.has('payment-response'));
    total += 4;
  }
  await get('/llms-full.txt');
  await get('/sitemap.xml');
}
console.log(
  JSON.stringify({ base, total, services: items.services.length, prepaid: pack.ready, charges: 0 }),
);
