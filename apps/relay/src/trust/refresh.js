import { fail, boundedJson } from '../compute/common.js';
import { equalSecret } from '../live/security.ts';
import { digest, verifyObservation } from './evidence.js';
import { store } from './state.js';
import { rowFor, sources } from './index.js';

// The import credential is isolated from billing and owner access. A scan can
// update known public fields only. An import never writes an owner approval.
export async function refresh(req, env) {
  const secret = env.XGUARD_INDEX_TOKEN;
  if (
    !secret ||
    secret.length < 32 ||
    !(await equalSecret(req.headers.get('authorization'), 'Bearer ' + secret))
  )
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
