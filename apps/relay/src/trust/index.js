import snapshot from './observations.json' with { type: 'json' };
import { site } from './terms.js';
import { verifyObservation } from './evidence.js';
import { store } from './state.js';
export const sources = snapshot.rows;
const bySlug = new Map(sources.map((r) => [r.slug, r]));
export const indexKey = snapshot.jwk;
export const rowFor = (slug) => bySlug.get(slug);
const validated = new Map();
export async function entry(slug, env, approved) {
  const row = rowFor(slug);
  if (!row) return null;
  if (!validated.has(slug)) validated.set(slug, await verifyObservation(row, indexKey));
  if (!validated.get(slug)) throw Error('observation_invalid');
  const checked = row.citations[0].utc,
    age = Date.now() - Date.parse(checked);
  const stale = age < 0 || age > (row.kind === 'status' ? 3600000 : 7 * 86400000);
  const approval = approved ?? (env?.PAID_GATEWAY ? await store(env, 'get', 'approval:' + slug) : null);
  const verified =
    !stale &&
    row.score === 100 &&
    Date.parse(approval?.until) > Date.now() &&
    approval?.source_hash === row.citations[0].hash;
  return {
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
    evidence: site + '/v2/evidence/' + slug,
    profile: site + '/trust-index/' + slug,
  };
}
export async function directory(env) {
  const approvals = env?.PAID_GATEWAY ? await store(env, 'inbox', '', null, { kind: 'approval' }) : [];
  const map = new Map(approvals.map((a) => [a.slug, a]));
  const entries = [];
  for (const s of sources) entries.push(await entry(s.slug, null, map.get(s.slug) || false));
  return entries.sort(
    (a, b) => Number(b.verified) - Number(a.verified) || b.score - a.score || a.slug.localeCompare(b.slug),
  );
}
export const methodology =
  'Readiness is the rounded percentage of true checks among measured checks. Null checks are excluded. Compare like source types. Status snapshots expire after one hour, other snapshots after seven days. An owner seal requires separately confirmed control, current evidence and all measured checks. Scores describe metadata and do not guarantee safety, solvency or legal compliance.';
