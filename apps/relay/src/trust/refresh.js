import { createRemoteJWKSet, jwtVerify } from 'jose';
import { fail, boundedJson } from '../compute/common.js';
import { equalSecret } from '../live/security.ts';
import { digest, verifyObservation } from './evidence.js';
import { store } from './state.js';
import { rowFor, sources } from './index.js';

// The import credential is isolated from billing and owner access. A scan can
// update known public fields only. An import never writes an owner approval.
const issuer = 'https://token.actions.githubusercontent.com';
const indexKeys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'), { timeoutDuration: 4500 });
export async function trustedScan(token, revision, resolver = indexKeys) {
  if (!token || token.length > 12000 || token.split('.').length !== 3 || !/^[a-f0-9]{64}$/.test(revision))
    return false;
  try {
    const { payload: p } = await jwtVerify(token, resolver, {
      issuer,
      audience: 'https://api.xguardgate.com/v2/admin/index/' + revision,
      algorithms: ['RS256'],
      maxTokenAge: '10 minutes',
      requiredClaims: [
        'iat',
        'exp',
        'sub',
        'repository_id',
        'repository_owner_id',
        'workflow_ref',
        'ref',
        'event_name',
      ],
    });
    return (
      p.repository_id === '1334264385' &&
      p.repository_owner_id === '306228198' &&
      p.repository === 'moelayyan90/XGuard' &&
      p.ref === 'refs/heads/main' &&
      p.workflow_ref === 'moelayyan90/XGuard/.github/workflows/trust-index-refresh.yml@refs/heads/main' &&
      ['workflow_dispatch', 'schedule'].includes(p.event_name)
    );
  } catch {
    return false;
  }
}
export async function refresh(req, env) {
  const auth = req.headers.get('authorization'),
    secret = env.XGUARD_INDEX_TOKEN;
  const token = auth?.match(/^Bearer (.+)$/)?.[1];
  const supplied = req.headers.get('x-xguard-index-revision');
  const manual = secret && secret.length >= 32 && (await equalSecret(auth, 'Bearer ' + secret));
  if (!manual && (!supplied || !(await trustedScan(token, supplied))))
    throw fail('index_credential_required', 403);
  const { jwk, rows } = await boundedJson(req, 1024 * 1024);
  if (
    !jwk ||
    Object.hasOwn(jwk, 'd') ||
    Object.keys(jwk).some((k) => !['kty', 'crv', 'x', 'y', 'ext', 'key_ops', 'alg'].includes(k)) ||
    jwk.kty !== 'EC' ||
    jwk.crv !== 'P-256' ||
    !Array.isArray(rows) ||
    rows.length !== sources.length ||
    new Set(rows.map((r) => r?.slug)).size !== rows.length
  )
    throw fail('incomplete_index');
  const now = Date.now(),
    timestamps = [];
  for (const r of rows) {
    if (
      !r ||
      !Array.isArray(r.citations) ||
      !r.checks ||
      !r.facts ||
      Object.keys(r).some(
        (k) =>
          !['slug', 'kind', 'name', 'facts', 'citations', 'checks', 'scope', 'signature', 'score'].includes(
            k,
          ),
      )
    )
      throw fail('invalid_observation');
    const prev = rowFor(r.slug),
      c = r.citations?.[0],
      time = Date.parse(c?.utc);
    if (
      !prev ||
      r.kind !== prev.kind ||
      r.name !== prev.name ||
      c?.source !== prev.citations[0].source ||
      r.citations.length > 2 ||
      !Number.isFinite(time) ||
      time > now + 60000 ||
      time < now - 3600000 ||
      JSON.stringify(r).length > 3000 ||
      !r.citations.every(
        (link, i) =>
          link?.http === 200 &&
          Number.isFinite(Date.parse(link.utc)) &&
          Date.parse(link.utc) <= now + 60000 &&
          Date.parse(link.utc) >= now - 3600000 &&
          /^[a-f0-9]{64}$/.test(link.hash) &&
          (i === 0 || /^https:\/\/api\.github\.com\/repos\/[\w-]+\/[\w.-]+$/.test(link.source)),
      ) ||
      !Object.values(r.checks).every((v) => v === true || v === false || v === null) ||
      r.checks.https_response !== true ||
      !(await verifyObservation(r, jwk))
    )
      throw fail('invalid_observation');
    timestamps.push(time);
  }
  const revision = await digest({ jwk, rows });
  if (!manual && revision !== supplied) throw fail('snapshot_identity_mismatch', 403);
  const result = await store(env, 'publish', 'index:active', {
    jwk,
    rows,
    revision,
    observed: Math.min(...timestamps),
    published: new Date().toISOString(),
  });
  if (result.conflict) throw fail('older_or_conflicting_snapshot', 409);
  return result;
}
