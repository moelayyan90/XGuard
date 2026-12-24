import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest, verifyObservation } from '../apps/relay/src/trust/evidence.js';
assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
assert.equal(process.env.GITHUB_REPOSITORY, 'moelayyan90/XGuard');
let token = process.env.XGUARD_INDEX_TOKEN;
const snapshot = JSON.parse(readFileSync('outreach-queue/observations.json'));
assert.ok(snapshot.rows.length >= 100);
for (const row of snapshot.rows) assert.ok(await verifyObservation(row, snapshot.jwk), row.slug);
const revision = await digest(snapshot);
if (!token && process.env.ACTIONS_ID_TOKEN_REQUEST_URL) {
  const endpoint = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  endpoint.searchParams.set('audience', 'https://api.xguardgate.com/v2/admin/index/' + revision);
  const response = await fetch(endpoint, {
    headers: { authorization: 'Bearer ' + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response?.ok) throw Error('Unable to request index identity');
  token = (await response.json()).value;
  if (typeof token !== 'string' || !token) throw Error('Missing index identity');
}
if (!token) console.log('No server import configured. Snapshot held for owner review.');
else {
  assert.ok(token.length >= 32);
  const r = await fetch('https://api.xguardgate.com/v2/admin/index', {
    method: 'POST',
    headers: {
      'x-xguard-index-revision': revision,
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
    },
    body: JSON.stringify(snapshot),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(r.status, 200);
  const applied = await r.json();
  assert.equal(applied.revision, await digest(snapshot));
  console.log('Accepted observation revision', applied.revision);
}
