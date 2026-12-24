import { Guard, verifyReceipt } from './dist/index.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digest } from '../../apps/relay/src/trust/evidence.js';
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
  'sign',
  'verify',
]);
const key = await crypto.subtle.exportKey('jwk', pair.publicKey);
const read = { action: 'read', target: 'xguard' };
const enc = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
async function fake(query, verdict = 'ALLOW') {
  const payload = {
    typ: 'xguard-clearance-v2',
    iss: 'https://api.xguardgate.com',
    id: 'fixture',
    utc: new Date().toISOString(),
    request_sha256: await digest(query),
    evidence_sha256: await digest([]),
    action: query.action,
    target: query.target,
    verdict,
  };
  const s = enc({ alg: 'ES256', kid: 'did:web:api.xguardgate.com#xguard-proofrail' }) + '.' + enc(payload);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, Buffer.from(s));
  return {
    verdict,
    receipt: { payload, proof: s + '.' + Buffer.from(sig).toString('base64url') },
    evidence: [],
  };
}
test('verify before execution, cache reads only, reject forged and mismatched results', async () => {
  let calls = 0;
  const gate = new Guard({
    key,
    ttlMs: 5000,
    fetcher: async (_, init) => {
      calls++;
      return Response.json(await fake(JSON.parse(init.body)));
    },
  });
  const result = await gate.check(read);
  assert.ok(await verifyReceipt(result.receipt, key));
  result.receipt.payload.verdict = 'BLOCK';
  assert.equal(await verifyReceipt(result.receipt, key), false);
  assert.equal(
    await gate.wrap(
      () => read,
      () => 42,
    )(),
    42,
  );
  assert.equal(calls, 1);
  for (let i = 0; i < 2; i++) await gate.check({ action: 'deploy', target: 'local' });
  assert.equal(calls, 3);
  for (const verdict of ['BLOCK', 'REVIEW', 'ALLOW']) {
    const c = new Guard({
      key,
      failMode: 'open',
      fetcher: async (_, init) =>
        Response.json(await fake(verdict === 'ALLOW' ? read : JSON.parse(init.body), verdict)),
    });
    await assert.rejects(c.run(read, () => 42));
  }
});
test('explicit open fallback is read-only, no silent payment', async () => {
  const offline = async () => {
    throw Error('offline');
  };
  await assert.rejects(new Guard({ fetcher: offline }).run(read, () => 1));
  const g = new Guard({ fetcher: offline, failMode: 'open' });
  assert.equal(await g.run(read, () => 1), 1);
  await assert.rejects(g.run({ action: 'pay', target: 'vendor' }, () => 1));
  await assert.rejects(
    new Guard({ fetcher: async () => new Response(null, { status: 402 }), failMode: 'open' }).run(
      read,
      () => 1,
    ),
  );
});
test('price check is unsigned and explicitly authorized retry is identical', async () => {
  const bodies = [];
  const g = new Guard({
    key,
    pay: async () => 'test-only',
    fetcher: async (_, init) => {
      bodies.push(init.body);
      if (!init.headers['Payment-Signature'])
        return new Response(null, {
          status: 402,
          headers: { 'x-xguard-quote': 'q', 'payment-required': 'p' },
        });
      assert.equal(init.headers['X-XGuard-Quote'], 'q');
      return Response.json({ result: await fake(JSON.parse(init.body)) });
    },
  });
  assert.equal((await g.quote(read)).status, 402);
  await g.check(read);
  assert.equal(bodies[1], bodies[2]);
});
