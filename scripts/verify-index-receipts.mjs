// Public reads only. Use the key from the same deployment, never a submitted key.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { digest, verifyObservation } from '../apps/relay/src/trust/evidence.js';
import { verify } from '../apps/relay/src/trust/receipt.js';
const base = process.env.XGUARD_PREVIEW_URL || 'https://xguardgate.com';
assert.ok(
  base === 'https://xguardgate.com' ||
    /^https:\/\/xguard-trust-staging-v2\.[a-z0-9-]+\.workers\.dev$/.test(base),
);
const folder = process.env.XGUARD_EVIDENCE_DIR;
const tag = process.env.EXPECTED_TAG;
let pinned;
async function read(path) {
  for (let retry = 0; retry < 3; retry++) {
    const r = await fetch(base + path, {
      headers: { 'x-xguard-traffic-class': 'synthetic', 'cache-control': 'no-cache' },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    if ([502, 503, 504].includes(r.status) && retry < 2) {
      await wait(2000 * (1 + retry));
      continue;
    }
    assert.equal(r.status, 200, path);
    const id = r.headers.get('x-xguard-worker-version-id');
    assert.ok(id);
    pinned ??= id;
    assert.equal(id, pinned, 'Worker version changed during verification');
    if (tag) assert.equal(r.headers.get('x-xguard-worker-version-tag'), tag, path);
    return r.json();
  }
}
const { jwk } = await read('/api/intelligence/v1/proof-key');
assert.ok(jwk && jwk.x && !jwk.d);
const index = await read('/trust-index.json');
assert.match(index.revision, /^[a-f0-9]{64}$/);
assert.ok(index.entries.length >= 100);
assert.equal(new Set(index.entries.map((r) => r.slug)).size, index.entries.length);
if (folder) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(folder + '/key.json', JSON.stringify({ jwk }));
  writeFileSync(folder + '/index.json', JSON.stringify(index));
}
for (const row of index.entries) {
  assert.match(row.slug, /^[a-z0-9-]+$/);
  const path = '/v2/evidence/' + row.slug + '?revision=' + index.revision;
  assert.equal(row.evidence, 'https://xguardgate.com' + path);
  const { observation, receipt } = await read(path);
  assert.equal(row.slug, observation.slug);
  assert.equal(row.slug, receipt.payload.target);
  assert.equal(row.checked, receipt.payload.utc);
  assert.equal(row.score, observation.score);
  assert.equal(receipt.payload.observation_sha256, await digest(observation));
  assert.ok(await verifyObservation(observation, index.jwk), row.slug);
  assert.ok(await verify(receipt, jwk), row.slug);
  if (folder) writeFileSync(folder + '/' + row.slug + '.json', JSON.stringify({ observation, receipt }));
  await wait(220);
}
console.log(
  'Matched every score and UTC to signed source records',
  JSON.stringify({ base, count: index.entries.length, version: pinned, revision: index.revision }),
);
