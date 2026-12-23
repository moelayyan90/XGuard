import { vaultExport } from '../../../scripts/export-vault.mjs';
import assert from 'node:assert/strict';
import { randomBytes, createHmac } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { createServer } from 'node:http';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { verify } from '../src/trust/receipt.js';
import { encode, stable, verifyObservation } from '../src/trust/evidence.js';
import { fee } from '../src/trust/terms.js';
import { rowFor, indexKey, sources } from '../src/trust/index.js';
import { billingLink } from '../src/trust/billing.js';
const team = randomBytes(32).toString('hex'),
  owner = randomBytes(32).toString('hex'),
  webhook = randomBytes(32).toString('hex');
const path = resolve('apps/relay/.production-build/paid-only-entry.js');
const env = {
  XGUARD_TEAM_KEY: team,
  XGUARD_INDEX_TOKEN: randomBytes(32).toString('hex'),
  LIVE_ADMIN_KEY: owner,
  STRIPE_WEBHOOK_SECRET: webhook,
  XGUARD_PAYMENT_ENVIRONMENT: 'production',
  XGUARD_PAID_FACILITATOR: 'https://unreachable.invalid',
  XGUARD_TREASURY_USDC_ADDRESS: '0x' + '1'.repeat(40),
  XGUARD_INFRASTRUCTURE_COST_BUDGET_USD_MICROS: '100',
  XGUARD_PAYMENT_COST_BUDGET_USD_MICROS: '0',
};
const ns = {
  PAID_GATEWAY: { className: 'PaidGatewayState', useSQLite: true },
  PROOF_AUTHORITY: { className: 'ProofAuthority', useSQLite: true },
};
let external = 0;
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: '127.0.0.1',
    port: 0,
    workers: [
      {
        name: 'trust',
        modules: true,
        modulesRoot: dirname(path),
        scriptPath: path,
        compatibilityDate: '2026-08-25',
        compatibilityFlags: ['nodejs_compat'],
        bindings: env,
        durableObjects: ns,
        outboundService: async () => {
          external++;
          throw Error('No external calls');
        },
      },
    ],
  }),
);
const fetcher = (path, init) => mf.dispatchFetch('https://api.xguardgate.com' + path, init);
async function send(path, body, expected = 200, headers = {}) {
  const r = await fetcher(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  assert.equal(r.status, expected, path + ' ' + r.status + ' ' + text.slice(0, 120));
  return JSON.parse(text);
}
const auth = { authorization: 'Bearer ' + team };
async function run() {
  assert.ok(sources.length >= 100);
  assert.equal(new Set(sources.map((r) => r.slug)).size, sources.length);
  for (const r of sources) assert.ok(await verifyObservation(r, indexKey), r.slug);
  assert.equal(await verifyObservation({ ...rowFor('xguard'), score: 42 }, indexKey), false);
  const q = {
    action: 'deploy',
    target: 'local-project',
    checks: [
      {
        service: 'breaking-changes',
        input: {
          before: { openapi: '3.0.0', paths: { '/api': { get: {} } } },
          after: { openapi: '3.0.0', paths: { '/api': { get: {} } } },
        },
      },
    ],
  };
  const v = await send('/v2/ci-check', q, 200, auth);
  assert.equal(v.verdict, 'ALLOW');
  const key = await send('/api/intelligence/v1/proof-key');
  assert.ok(await verify(v.receipt, key.jwk));
  assert.ok((await send('/v2/verify', v)).valid);
  const saved = await send('/v2/verify', { id: v.receipt.payload.id });
  assert.ok(saved.valid);
  const archive = await vaultExport([saved], key.jwk, saved.receipt.payload.utc);
  assert.equal(archive.count, 1);
  assert.equal((await vaultExport([v], key.jwk, '2000-01-01T00:00:00.000Z')).count, 0);
  await assert.rejects(vaultExport([saved, saved], key.jwk, saved.receipt.payload.utc));
  assert.deepEqual(saved.evidence, v.evidence);
  assert.ok((await send('/v2/verify/' + v.receipt.payload.id)).valid);
  const altered = structuredClone(v);
  altered.receipt.payload.target = 'other';
  assert.equal((await send('/v2/verify', altered)).valid, false);
  altered.receipt = v.receipt;
  altered.evidence[0].value.sha256 = 'wrong';
  assert.equal((await send('/v2/verify', altered)).valid, false);
  await assert.rejects(vaultExport([altered], key.jwk, saved.receipt.payload.utc));
  q.checks[0].input.after.paths = {};
  assert.equal((await send('/v2/ci-check', q, 200, auth)).verdict, 'BLOCK');
  const spend = { action: 'pay', target: 'merchant', amount_cents: 15000, limit_cents: 10000 };
  assert.equal((await send('/v2/clearance', spend, 200, auth)).verdict, 'BLOCK');
  assert.equal((await send('/v2/clearance', { ...spend, limit_cents: 20000 }, 200, auth)).verdict, 'REVIEW');
  assert.equal(fee(spend), '750000');
  assert.equal(fee({ ...spend, amount_cents: 500000 }), '15000000');
  assert.equal(fee({ ...spend, amount_cents: 1000000 }), '27500000');
  await send('/v2/clearance', { ...spend, amount_cents: -1 }, 400, auth);
  await send('/v2/clearance', spend, 403, { authorization: 'Bearer invalid' });
  const pay = await fetcher('/v2/clearance', {
    method: 'POST',
    body: JSON.stringify(spend),
    headers: { 'content-type': 'application/json' },
  });
  assert.equal(pay.status, 402);
  const terms = JSON.parse(Buffer.from(pay.headers.get('payment-required'), 'base64'));
  assert.equal(terms.accepts[0].amount, '750000');
  assert.equal(terms.resource.url, 'https://api.xguardgate.com/v2/clearance');
  assert.ok(pay.headers.has('x-xguard-quote'));
  assert.ok(pay.headers.has('idempotency-key'));
  assert.equal(pay.headers.get('cache-control'), 'private, no-store');
  for (const row of sources) {
    const snapshot = await send('/v2/evidence/' + row.slug);
    assert.ok(await verify(snapshot.receipt, key.jwk), row.slug);
  }
  const observed = await send('/v2/evidence/xguard');
  assert.ok((await send('/v2/verify', observed)).valid);
  observed.observation.name = 'altered';
  assert.equal((await send('/v2/verify', observed)).valid, false);
  const rows = await send('/trust-index.json');
  assert.equal(rows.entries.length, sources.length);
  assert.ok(rows.entries.every((s) => !s.verified && s.claim.includes(s.slug)));
  assert.equal((await send('/badge/xguard.json')).verified, false);
  const svg = await fetcher('/badge/xguard.svg');
  assert.match(await svg.text(), /^<svg/);
  assert.match(svg.headers.get('cache-control'), /public/);
  const cors = await fetcher('/v2/clearance', { method: 'OPTIONS' });
  assert.equal(cors.status, 204);
  assert.match(cors.headers.get('access-control-allow-headers'), /X-Guard-Client/);
  const contact = { company: 'Test fixture', email: 'test@example.invalid' };
  for (const [route, fields] of [
    ['claim', { target: 'xguard', purpose: 'dispute' }],
    ['audit', { engagement: 'pilot' }],
    ['enterprise-intake', { volume: 123, compliance: 'review', timeline: 'Q2' }],
  ]) {
    await send('/v2/' + route, {}, 400);
    const lead = await send('/v2/' + route, { ...contact, ...fields }, 202);
    assert.equal(lead.checkout, null);
    assert.equal(lead.charged, false);
  }
  await send('/v2/claim', { ...contact, target: 'xguard' }, 429);
  await send('/v2/admin/inbox', null, 401);
  const ownerAuth = { authorization: 'Bearer ' + owner };
  assert.equal((await send('/v2/admin/inbox', null, 200, ownerAuth)).entries.length, 3);
  assert.equal(billingLink({ XGUARD_BILLING_TEAM: 'https://not-stripe.invalid/' }, 'team', 'lead'), null);
  assert.equal(
    new URL(
      billingLink({ XGUARD_BILLING_TEAM: 'https://buy.stripe.com/fixture' }, 'team', 'lead'),
    ).searchParams.get('client_reference_id'),
    'lead',
  );
  const event = { id: 'evt_test123', type: 'invoice.paid', data: { object: { id: 'in_test' } } };
  const t = Math.floor(Date.now() / 1000),
    sig = createHmac('sha256', webhook)
      .update(t + '.' + JSON.stringify(event))
      .digest('hex');
  await send('/v2/webhooks/billing', event, 400);
  for (const replay of [false, true])
    assert.equal(
      (await send('/v2/webhooks/billing', event, 200, { 'stripe-signature': 't=' + t + ',v1=' + sig }))
        .replay,
      replay,
    );
  assert.equal((await send('/v2/admin/inbox?kind=event', null, 200, ownerAuth)).entries.length, 1);
  for (const [name, args] of [
    ['check_trust_index', { target: 'xguard' }],
    ['generate_audit_brief', { target: 'xguard' }],
    ['verify_receipt', { id: v.receipt.payload.id }],
    ['pre_action_clearance', q],
  ]) {
    const r = await send(
      '/mcp',
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      200,
      auth,
    );
    assert.ok(r.result.structuredContent);
  }
  const refresh = '/v2/admin/index',
    scanner = { authorization: 'Bearer ' + env.XGUARD_INDEX_TOKEN };
  await send(refresh, {}, 403);
  await send(refresh, { jwk: indexKey, rows: sources.slice(1) }, 400, scanner);
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
    'verify',
  ]);
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  // Tests use the isolated local namespace only. Fixture signatures never leave the process.
  async function fixture(offset) {
    const rows = structuredClone(sources);
    for (const row of rows) {
      delete row.signature;
      row.citations.forEach((link) => {
        link.utc = new Date(Date.now() + offset).toISOString();
      });
      row.signature = encode(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          keys.privateKey,
          new TextEncoder().encode(stable(row)),
        ),
      );
    }
    return { rows, jwk };
  }
  const first = await fixture(-60000);
  const edit = structuredClone(first);
  edit.rows[0].facts.indicator = 'edited';
  await send(refresh, edit, 400, scanner);
  const savedIndex = await send(refresh, first, 200, scanner);
  assert.equal(savedIndex.count, sources.length);
  assert.ok((await send(refresh, first, 200, scanner)).replayed);
  const second = await send(refresh, await fixture(-30000), 200, scanner);
  assert.notEqual(second.revision, savedIndex.revision);
  await send(refresh, first, 409, scanner);
  assert.equal((await send('/trust-index.json')).revision, second.revision);
  const archived = await send('/v2/evidence/xguard?revision=' + savedIndex.revision);
  assert.deepEqual(
    archived.observation,
    first.rows.find((x) => x.slug === 'xguard'),
  );
  assert.ok(await verify(archived.receipt, key.jwk));
  assert.equal(external, 0);
  console.log(
    'PASS: 100 observations, signed decisions, replay, tampering, x402, forms, inbox, billing, badges, CORS, MCP. No external calls.',
  );
}
await mf.ready;
if (process.argv.includes('--serve')) {
  createServer(async (req, res) => {
    try {
      const bytes = [];
      for await (const b of req) bytes.push(b);
      const headers = { ...req.headers };
      delete headers.host;
      const origin =
        req.headers['x-test-domain'] === 'api' ? 'https://api.xguardgate.com' : 'https://xguardgate.com';
      const r = await mf.dispatchFetch(origin + req.url, {
        method: req.method,
        headers,
        body: bytes.length ? Buffer.concat(bytes) : undefined,
        redirect: 'manual',
      });
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch {
      res.writeHead(500);
      res.end();
    }
  }).listen(8189, '127.0.0.1', () => console.log('Local worker ready'));
} else
  try {
    await run();
  } finally {
    await mf.dispose();
  }
