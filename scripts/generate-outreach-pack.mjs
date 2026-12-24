// Offline only. Input can only select a signed observation, never provide its own evidence.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { verifyObservation, digest } from '../apps/relay/src/trust/evidence.js';
import { brief, human } from '../apps/relay/src/trust/brief.js';
import { slugPattern } from '../apps/relay/src/trust/terms.js';
const dir = process.env.XGUARD_SCAN_DIR || 'outreach-queue';
const snapshot = process.env.XGUARD_SNAPSHOT || 'apps/relay/src/trust/observations.json';
const { jwk, rows } = JSON.parse(readFileSync(snapshot));
const revision = await digest({ jwk, rows });
const selected = process.argv[2];
const read = selected ? readFileSync(selected, 'utf8').trim() : '';
const slugs = selected
  ? selected.endsWith('.csv')
    ? read
        .split(/\r?\n/)
        .map((l) => l.split(',')[0].trim())
        .filter((x) => x && x !== 'slug')
    : JSON.parse(read).map((x) => (typeof x === 'string' ? x : x.slug))
  : rows.map((r) => r.slug);
const items = [];
for (const slug of new Set(slugs)) {
  const row = rows.find((x) => x.slug === slug);
  if (!row || !slugPattern.test(slug) || !(await verifyObservation(row, jwk)))
    throw Error('Unknown target or invalid observation');
  const { html, markdown, evidence, claim } = brief(
    row,
    'https://xguardgate.com/v2/evidence/' + slug + '?revision=' + revision,
  );
  const { utc, source, hash } = row.citations[0];
  const facts = Object.entries(row.facts)
    .map(([k, v]) => human(k) + ' = ' + v)
    .join(', ');
  const note = slug + ' · ' + facts + ' · ' + utc;
  const product = ['npm', 'PyPI', 'openapi'].includes(row.kind)
    ? 'Optional 48–72h pre-release audit, USD 1,500–4,000. https://xguardgate.com/audit'
    : 'Optional verified monitoring, USD 99–999/month. ' + claim;
  const messages = {
    founder_email: {
      subject: 'Please review the public record for ' + slug,
      body:
        'Hello ' +
        row.name +
        ' team,\n\nWe read ' +
        source +
        ' on ' +
        utc +
        ' and recorded ' +
        facts +
        '. Please check the signed observation at ' +
        evidence +
        '. Claim, correct or request a rescan at no cost here ' +
        claim +
        '.\n\n' +
        product +
        '\nXGuard',
    },
    linkedin:
      'Could the owner of ' +
      row.name +
      ' confirm this dated observation? ' +
      note +
      ' ' +
      evidence +
      ' · ' +
      claim,
    whatsapp:
      'Public listing for ' +
      row.name +
      ' · ' +
      facts +
      '. Review or correct it for free ' +
      claim +
      ' · ' +
      evidence,
    x: note + ' · Public metadata only. ' + evidence + ' · Review or correct ' + claim,
    github:
      'For maintainers reviewing agent discovery, this public source ' +
      source +
      ' returned ' +
      facts +
      ' on ' +
      utc +
      '. Evidence ' +
      evidence +
      '. Corrections ' +
      claim +
      '.',
  };
  const folder = dir + '/briefs/' + slug;
  mkdirSync(folder, { recursive: true });
  writeFileSync(folder + '/brief.html', html);
  writeFileSync(folder + '/brief.md', markdown);
  writeFileSync(
    folder + '/brief.json',
    JSON.stringify({ jwk, observation: row, evidence, claim, markdown }, null, 2),
  );
  items.push({
    slug,
    utc,
    source,
    hash,
    evidence,
    claim,
    finding: note,
    messages,
    approval: 'withheld',
    destination: null,
    requirements: [
      'validate deployed source and receipt',
      'refresh time-sensitive observations',
      'confirm owner and lawful channel',
      'review exact copy and suppress previous opt-outs',
    ],
    draft_sha256: await digest(messages),
  });
}
writeFileSync(dir + '/queue.json', JSON.stringify({ mode: 'review_only', sent: 0, items }, null, 2));
console.log(JSON.stringify({ signed: items.length, formats: ['json', 'html', 'md'], sent: 0 }));
