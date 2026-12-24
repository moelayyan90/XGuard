import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { targets } from './trust-targets.mjs';
import { digest, score, stable, encode, verifyObservation } from '../apps/relay/src/trust/evidence.js';
import { compareOpenApi } from '../apps/relay/src/intelligence/openapi.js';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../apps/relay/package.json', import.meta.url));
const Swagger = require('@apidevtools/swagger-parser');
const dest = process.env.XGUARD_SCAN_DIR || 'outreach-queue';
mkdirSync(dest + '/history', { recursive: true });
const current = dest + '/observations.json',
  bundled = 'apps/relay/src/trust/observations.json';
const cached = dest + '/history/last-good.json';
const previous = existsSync(cached) ? cached : existsSync(current) ? current : bundled;
const old = existsSync(previous) ? JSON.parse(readFileSync(previous)) : null;
const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
  'sign',
  'verify',
]);
const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
const rows = [],
  missed = [],
  changes = [],
  candidates = new Set(),
  last = new Map();
const seen = new Set();
let repoBudget = 40;
const sha = async (bytes) => Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
async function load(url, limit = 5000000) {
  const host = new URL(url).host;
  while ((last.get(host) || 0) + 1200 > Date.now())
    await delay(Math.max(1, last.get(host) + 1200 - Date.now()));
  last.set(host, Date.now());
  const r = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(22000),
    headers: { 'user-agent': 'XGuardPublicMetadata/2 (+https://xguardgate.com)' },
  });
  if (!r.ok) {
    if (r.status === 429)
      last.set(host, Date.now() + Math.max(60000, Number(r.headers.get('retry-after')) * 1000 || 0));
    throw Error('HTTP ' + r.status);
  }
  let size = 0;
  const parts = [];
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > limit) throw Error('size_limit');
    parts.push(chunk);
  }
  const raw = Buffer.concat(parts);
  return {
    source: url,
    hash: await sha(raw),
    utc: new Date().toISOString(),
    http: r.status,
    content: raw.toString('utf8'),
  };
}
const norm = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[-_.]+/g, '-');
async function observe(target) {
  const { url, slug, kind, name } = target;
  const { content, ...source } = await load(url, kind === 'openapi' ? 18000000 : 9000000);
  const d = kind === 'docs' ? null : JSON.parse(content);
  const checks = { https_response: true },
    facts = {},
    citations = [source];
  if (kind === 'npm' || kind === 'PyPI') {
    const pkg = kind === 'npm' ? d : d.info;
    if (norm(pkg?.name) !== norm(name) || !pkg?.version) throw Error('registry_identity');
    facts.version = pkg.version;
    checks.registry_identity = true;
    checks.distribution_digest =
      kind === 'npm' ? Boolean(pkg.dist?.integrity) : Boolean(d.urls?.some((f) => f.digests?.sha256));
    checks.release_listed =
      kind === 'npm' ? !pkg.deprecated : typeof pkg.yanked === 'boolean' ? !pkg.yanked : null;
    const repo =
      kind === 'npm'
        ? pkg.repository?.url
        : Object.values(pkg.project_urls || {}).find((u) => /^https:\/\/github.com\//i.test(u));
    const match = String(repo).match(/^(?:git\+)?https:\/\/github\.com\/([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i);
    if (match && !match[1].includes('..')) {
      facts.repository = match[1];
      if (process.env.XGUARD_REPO_METADATA === '1' && repoBudget-- > 0) {
        try {
          const { content: body, ...citation } = await load(
            'https://api.github.com/repos/' + match[1],
            150000,
          );
          const meta = JSON.parse(body);
          if (
            meta.full_name?.toLowerCase() === match[1].toLowerCase() &&
            typeof meta.archived === 'boolean'
          ) {
            checks.repository_active = !meta.archived;
            citations.push(citation);
          }
        } catch {
          checks.repository_active = null;
        }
      }
    }
    if (kind === 'npm')
      for (const dep of Object.keys(pkg.dependencies || {}))
        if (/^[a-z0-9@][a-z0-9_.@/-]{0,120}$/.test(dep)) candidates.add(dep);
  } else if (kind === 'status') {
    if (!d.status?.indicator || !d.page?.name) throw Error('unrecognized_status');
    facts.indicator = d.status.indicator;
    facts.provider = d.page.name;
    checks.provider_status_published = true;
    checks.no_incident_reported = d.status.indicator === 'none';
  } else if (kind === 'docs') {
    if (!/^#|\]\(https:/m.test(content) || /^\s*</.test(content)) throw Error('unrecognized_docs');
    checks.markdown_index = true;
    facts.links = (content.match(/\]\(https:/g) || []).length;
    checks.linked_documentation = facts.links > 0;
  } else if (kind === 'openapi') {
    if (!/^3\./.test(d.openapi) || !d.paths) throw Error('unrecognized_contract');
    facts.version = d.openapi;
    facts.paths = Object.keys(d.paths).length;
    checks.openapi3 = true;
    // Never dereference network or filesystem references from a document.
    try {
      await Swagger.validate(structuredClone(d), { resolve: { external: false, file: false, http: false } });
      checks.schema_validated = true;
    } catch {
      checks.schema_validated = null;
    }
    const path = dest + '/history/' + slug + '.json';
    if (existsSync(path)) {
      try {
        const diff = compareOpenApi(JSON.parse(readFileSync(path)), d);
        facts.contract_comparison = diff.verdict;
        checks.no_break_reported = diff.coverage_limits.length ? null : !diff.findings.length;
      } catch {
        checks.no_break_reported = null;
      }
    }
    writeFileSync(path, content);
  } else if (kind === 'pricing') {
    if (!d.price?.unit_price) throw Error('unrecognized_pricing');
    facts.unit_usd = d.price.unit_price;
    checks.unit_price = true;
    checks.payment_instructions = Boolean(d.payment?.protocol);
  } else {
    const interfaces = d.remotes || d.supportedInterfaces;
    if (!d.name || !Array.isArray(interfaces)) throw Error('unrecognized_manifest');
    checks.named_document = true;
    checks.https_transport = interfaces.some((i) => i.url?.startsWith('https://'));
    facts.transport_count = interfaces.length;
  }
  const record = {
    scope: 'xguard-index-preview-v1',
    slug,
    name,
    kind,
    citations,
    checks,
    facts,
    score: score(checks),
  };
  const signature = encode(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      keys.privateKey,
      new TextEncoder().encode(stable(record)),
    ),
  );
  return { ...record, signature };
}
async function worker(list) {
  for (const t of list) {
    if (seen.has(t.slug)) throw Error('duplicate target');
    seen.add(t.slug);
    try {
      const row = await observe(t);
      if (!(await verifyObservation(row, jwk))) throw Error('signature_validation');
      rows.push(row);
      const before = old?.rows.find((r) => r.slug === t.slug);
      if (
        before &&
        (await verifyObservation(before, old.jwk)) &&
        stable([before.facts, before.checks]) !== stable([row.facts, row.checks])
      )
        changes.push({
          slug: t.slug,
          from: before.citations[0],
          to: row.citations[0],
          prior: before.facts,
          current: row.facts,
          checks: [before.checks, row.checks],
        });
    } catch (e) {
      missed.push({ slug: t.slug, error: e.message.slice(0, 85) });
      console.warn('Unscored', t.slug, e.message.slice(0, 85));
    }
  }
}
await Promise.all(
  ['npm', 'PyPI', 'other'].map((group) =>
    worker(targets.filter((t) => (group === 'other' ? !['npm', 'PyPI'].includes(t.kind) : t.kind === group))),
  ),
);
rows.sort((a, b) => a.slug.localeCompare(b.slug, 'en'));
const snapshot = { jwk, rows };
const json = JSON.stringify(snapshot);
writeFileSync(current, json + '\n');
if (!missed.length && rows.length === targets.length) writeFileSync(cached, json);
writeFileSync(dest + '/history/' + (await digest(json)) + '.json', json);
writeFileSync(
  dest + '/changes.json',
  JSON.stringify(
    { changes, missed, candidates: [...candidates].filter((n) => !targets.some((t) => t.name === n)).sort() },
    null,
    2,
  ),
);
console.log({
  targets: targets.length,
  signed: rows.length,
  missing: missed.length,
  changes: changes.length,
});
if (missed.length || rows.length < 100) process.exitCode = 1;
