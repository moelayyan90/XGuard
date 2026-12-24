import snapshot from './observations.json' with { type: 'json' };
import { site } from './terms.js';
import { verifyObservation, digest } from './evidence.js';
import { previousReader, store } from './state.js';
export const sources = snapshot.rows;
const bySlug = new Map(sources.map((r) => [r.slug, r]));
export const indexKey = snapshot.jwk;
export const rowFor = (slug) => bySlug.get(slug);
const validated = new Map();
const origin = new WeakMap();
export const observed = (s) => origin.get(s);
export async function current(env, revision) {
  if (!snapshot.revision) snapshot.revision = await digest({ jwk: snapshot.jwk, rows: snapshot.rows });
  if (revision === snapshot.revision) return snapshot;
  if (
    !env?.PAID_GATEWAY ||
    (!env.XGUARD_INDEX_TOKEN && !env.CF_VERSION_METADATA?.id) ||
    env.XGUARD_READ_ONLY_STAGE === '1'
  )
    return revision ? null : snapshot;
  const saved = await store(env, 'snapshot', 'index:active', undefined, { revision });
  if (saved === previousReader) return { ...snapshot, storage: 'legacy' };
  if (revision && !saved) return null;
  return saved ?? snapshot;
}
export async function entry(slug, env, approved, view) {
  const data = view ?? (await current(env));
  const row = data === snapshot ? rowFor(slug) : data.rows.find((row) => row.slug === slug);
  if (!row) return null;
  const key = (data.revision || 'seed') + ':' + slug;
  if (validated.size > 2000) validated.clear();
  if (!validated.has(key)) validated.set(key, await verifyObservation(row, data.jwk));
  if (!validated.get(key)) throw Error('observation_invalid');
  const checked = row.citations[0].utc,
    age = Date.now() - Date.parse(checked);
  const stale = age < 0 || age > (row.kind === 'status' ? 3600000 : 7 * 86400000);
  const approval =
    data.storage === 'legacy'
      ? null
      : (approved ?? (env?.PAID_GATEWAY ? await store(env, 'get', 'approval:' + slug) : null));
  const verified =
    !stale &&
    row.score === 100 &&
    Date.parse(approval?.until) > Date.now() &&
    approval?.source_hash === row.citations[0].hash;
  const profile = {
    slug,
    kind: row.kind,
    name: row.name,
    status: stale
      ? 'Unverified'
      : verified
        ? 'XGuard-Verified'
        : row.score === 100
          ? 'Evidence Indexed'
          : 'Action Recommended',
    score: row.score,
    checked,
    stale,
    verified,
    claim: site + '/claim?target=' + slug,
    evidence: site + '/v2/evidence/' + slug + (data.revision ? '?revision=' + data.revision : ''),
    profile: site + '/trust-index/' + slug,
  };
  origin.set(profile, { observation: row, jwk: data.jwk });
  return profile;
}
export async function directory(env, view) {
  const data = view ?? (await current(env));
  const approvals =
    data.storage !== 'legacy' && env?.PAID_GATEWAY
      ? await store(env, 'inbox', '', null, { kind: 'approval' })
      : [];
  const map = new Map(approvals.map((a) => [a.slug, a]));
  const entries = [];
  for (const s of data.rows) entries.push(await entry(s.slug, null, map.get(s.slug) || false, data));
  return entries.sort(
    (a, b) => Number(b.verified) - Number(a.verified) || b.score - a.score || a.slug.localeCompare(b.slug),
  );
}
export const methodology =
  'Readiness is the rounded percentage of true checks among measured checks. Null checks are excluded. Compare like source types. Status snapshots expire after one hour, other snapshots after seven days. An owner seal requires separately confirmed control, current evidence and all measured checks. Scores describe metadata and do not guarantee safety, solvency or legal compliance.';
