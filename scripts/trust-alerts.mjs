// Explicit dispatch of a previously approved digest only. Default is a local draft.
import { readFileSync, writeFileSync } from 'node:fs';
import { digest, verifyObservation } from '../apps/relay/src/trust/evidence.js';
const dir = process.env.XGUARD_SCAN_DIR || 'outreach-queue';
const { changes } = JSON.parse(readFileSync(dir + '/changes.json'));
const { rows, jwk } = JSON.parse(readFileSync(dir + '/observations.json'));
const list = new Set((process.env.XGUARD_SUBSCRIPTIONS || '').split(',').filter(Boolean));
const text = [];
for (const { slug, to } of changes.filter((c) => list.has(c.slug))) {
  const row = rows.find((r) => r.slug === slug);
  if (!row || !(await verifyObservation(row, jwk)) || row.citations[0].hash !== to.hash)
    throw Error('Unverified change');
  text.push(slug + ' · ' + to.utc + ' · https://xguardgate.com/trust-index/' + slug);
}
const content = text.join('\n');
if (content.length > 1850) throw Error('Review a smaller subscription group');
const channel = process.env.XGUARD_CHANNEL || 'slack';
const payload =
  channel === 'discord'
    ? { content, allowed_mentions: { parse: [] } }
    : { text: content, unfurl_links: false };
const sha = await digest(payload);
writeFileSync(dir + '/alert.json', JSON.stringify({ payload, sha }, null, 2));
console.log({ channel, changes: text.length, sha });
if (text.length && process.argv.includes('--dispatch')) {
  if (process.env.APPROVED_ALERT_SHA256 !== sha) throw Error('Approve the exact draft first');
  const url = new URL(process.env.XGUARD_WEBHOOK_URL);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(channel === 'discord'
      ? url.host === 'discord.com' && url.pathname.startsWith('/api/webhooks/')
      : url.host === 'hooks.slack.com' && url.pathname.startsWith('/services/'))
  )
    throw Error('Unrecognized integration');
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!r?.ok) throw Error('Delivery unavailable');
}
