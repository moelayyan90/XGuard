import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest, verifyObservation } from '../apps/relay/src/trust/evidence.js';
assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
assert.equal(process.env.GITHUB_REPOSITORY, 'moelayyan90/XGuard');
const token = process.env.XGUARD_INDEX_TOKEN;
const snapshot = JSON.parse(readFileSync('outreach-queue/observations.json'));
assert.ok(snapshot.rows.length >= 100);
for (const row of snapshot.rows) assert.ok(await verifyObservation(row, snapshot.jwk), row.slug);
if (!token) console.log('No server import configured. Snapshot held for owner review.');
else {
  assert.ok(token.length >= 32);
  const r = await fetch('https://api.xguardgate.com/v2/admin/index', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(snapshot),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(r.status, 200);
  const applied = await r.json();
  assert.equal(applied.revision, await digest(snapshot));
  console.log('Accepted observation revision', applied.revision);
}
