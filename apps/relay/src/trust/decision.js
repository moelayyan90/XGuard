import { routeFor, fits } from '../intelligence/catalog.js';
import { entry, observed } from './index.js';
import { digest, stable } from './evidence.js';
import { issue } from './receipt.js';
import { gate, validGate, fee, money } from './terms.js';
import { fail } from '../compute/common.js';
const disallowed = new Set([
  'published_advisories_found',
  'outside_declared_range',
  'breaking_changes_found',
]);
const pass = new Set([
  'no_matching_advisory_reported',
  'matches_declared_range',
  'no_change_found_in_checked_rules',
  'no_reported_incident',
]);
export function validate(q) {
  if (!fits(gate.schema, q) || !validGate(q)) throw fail('invalid_action');
  for (const check of q.checks || []) {
    const def = routeFor(check.service);
    if (!def || !fits(def.schema, check.input)) throw fail('invalid_check');
  }
}
function finding(key, d) {
  if (key === 'models' && d.comparison) {
    const [current, proposed] = d.comparison;
    if (!current || !proposed || !proposed.status) return 'REVIEW';
    if (/deprecated|retired|shutdown/i.test(proposed.status)) return 'BLOCK';
    if (
      [current, proposed].some(
        (card) =>
          card.estimated_text_cost_usd == null || !Number.isFinite(Number(card.estimated_text_cost_usd)),
      )
    )
      return 'REVIEW';
    return Number(proposed.estimated_text_cost_usd) <= Number(current.estimated_text_cost_usd)
      ? 'ALLOW'
      : 'REVIEW';
  }
  if (key === 'dependencies') {
    if (
      d.advisory.advisories.length ||
      d.publisher?.exact?.deprecated ||
      d.publisher?.exact?.yanked ||
      d.publisher?.repository?.archived
    )
      return 'BLOCK';
    return d.publisher?.exact && !d.advisory.partial ? 'ALLOW' : 'REVIEW';
  }
  const v = d.decision || d.verdict;
  if (disallowed.has(v)) return 'BLOCK';
  if (pass.has(v)) return 'ALLOW';
  if ((key === 'batch' && d.facts.length === d.units) || (key === 'facts' && d.verification === 'VERIFIED'))
    return 'ALLOW';
  return 'REVIEW';
}
export async function evaluate(q, env, prepare, { atomic = true } = {}) {
  validate(q);
  const evidence = [],
    checks = [];
  const note = async (service, verdict, value) => {
    const id = await digest(value);
    checks.push({ service, verdict, id });
    evidence.push({ id, value });
  };
  if (q.action === 'model' && !q.checks?.some((c) => c.service === 'models' && c.input.models))
    await note('model_prices', 'REVIEW', { reason: 'comparison_required' });
  if (q.action === 'install' && !q.checks?.some((c) => c.service === 'dependencies'))
    await note('package_health', 'REVIEW', { reason: 'exact_release_required' });
  if (money.includes(q.action))
    await note('spending_limit', q.amount_cents > q.limit_cents ? 'BLOCK' : 'ALLOW', {
      amount_cents: q.amount_cents,
      limit_cents: q.limit_cents,
      currency: 'USD',
    });
  const profile = await entry(q.target, env);
  if (profile || !q.checks?.length || !['install', 'deploy', 'model'].includes(q.action)) {
    const eligible =
      profile && !profile.stale && profile.score === 100 && (q.action === 'read' || profile.verified);
    await note(
      'registry',
      eligible ? 'ALLOW' : 'REVIEW',
      profile ? { profile, ...observed(profile) } : { target: q.target, status: 'Unverified' },
    );
  }
  for (const { service, input } of q.checks || []) {
    let result;
    try {
      result = await prepare({ capability: routeFor(service).id, query: input }, env);
    } catch {
      if (atomic) throw fail('atomic_evidence_unavailable', 503);
      await note(service, 'REVIEW', { reason: 'source_unavailable' });
      continue;
    }
    const data = result.data;
    await note(service, finding(service, data), {
      sha256: result.body_sha256,
      source: data.source || data.evidence || data.advisory?.evidence || null,
      verdict: data.verdict || data.decision || null,
      action: data.action,
      derived_from:
        service === 'facts'
          ? { id: data.id, utc: data.verified_at, hash: data.source_hash, value: data.value }
          : undefined,
      history: data.observations?.slice(0, 5),
      changes: data.changes?.slice(0, 5),
      record: ['compare', 'evidence'].includes(service) ? data : undefined,
      advisories: data.advisory?.advisories.map((a) => a.id) ?? data.advisories?.map((a) => a.id),
      findings: data.findings?.slice(0, 8),
      coverage: data.coverage_limits?.slice(0, 6),
      publisher: data.publisher?.exact?.source,
      archived: data.publisher?.repository?.archived,
      deprecated: !!data.publisher?.exact?.deprecated,
      yanked: data.publisher?.exact?.yanked,
      comparison: data.comparison,
      facts: data.facts?.map((f) => ({
        id: f.id,
        source: f.source,
        hash: f.source_hash,
        value: f.value,
        utc: f.verified_at,
      })),
    });
  }
  if (new TextEncoder().encode(stable(evidence)).length > 14000) throw fail('reduce_evidence_batch', 413);
  const verdict = checks.some((c) => c.verdict === 'BLOCK')
    ? 'BLOCK'
    : checks.every((c) => c.verdict === 'ALLOW')
      ? 'ALLOW'
      : 'REVIEW';
  const claims = {
    action: q.action,
    target: q.target,
    request_sha256: await digest(q),
    policy_version: 1,
    fee_atomic: fee(q),
    verdict,
    checks,
    failed: checks.filter((c) => c.verdict !== 'ALLOW').map((c) => c.id),
    confidence: Math.round((100 * checks.filter((c) => c.verdict !== 'REVIEW').length) / checks.length),
  };
  const receipt = await issue(env, claims, evidence);
  return { verdict, receipt, evidence };
}
