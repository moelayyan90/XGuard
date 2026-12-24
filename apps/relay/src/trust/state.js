// Internal Durable Object methods only. The trust namespace has its own named objects.
// Payment ledgers and signing material are never addressed by public identifiers.
import { fail } from '../compute/common.js';
export async function trustState(storage, op, data) {
  if (op === 'publish' || op === 'snapshot') return archive(storage, { ...data, op });
  const { key, value } = data;
  if (!/^(receipt|lead|event|approval):[a-zA-Z0-9_-]{1,128}$/.test(key) && op !== 'inbox')
    return Response.json({ error: 'invalid_key' }, { status: 400 });
  if (op === 'get') return Response.json((await storage.get(key)) ?? null);
  if (op === 'inbox') {
    const records = await storage.list({
      prefix: data.kind === 'approval' ? 'approval:' : data.kind === 'event' ? 'event:' : 'lead:',
      reverse: true,
      limit: data.kind === 'approval' ? 1000 : 100,
      ...(data.before ? { end: data.before } : {}),
    });
    return Response.json(Array.from(records.values()));
  }
  if (op === 'put')
    return storage.transaction(async (tx) => {
      const old = await tx.get(key);
      if (old && !key.startsWith('approval:')) return Response.json({ inserted: false });
      await tx.put(key, value);
      return Response.json({ inserted: true });
    });
  return Response.json({ error: 'unknown_action' }, { status: 400 });
}
// During a gradual upgrade the public Worker and its Durable Object can be on
// different releases. Only the initial index read can use the signed bundle.
export const previousReader = Symbol('previousReader');
export async function store(env, op, key, value, extra = {}) {
  if (!env.PAID_GATEWAY) throw fail('storage_unavailable', 503);
  const ns = env.PAID_GATEWAY,
    group = key.startsWith('receipt:') ? key : 'inbox';
  const stub = ns.get(ns.idFromName('trust:v2:' + group));
  const r = await stub.fetch('https://trust.internal/trust-v2/' + op, {
    method: 'POST',
    body: JSON.stringify({ key, value, ...extra }),
  });
  if (op === 'snapshot' && key === 'index:active' && !extra.revision && r.status === 404) {
    const reply = await r.json().catch(() => null);
    if (reply?.error === 'not_found' && Object.keys(reply).length === 1) return previousReader;
  }
  if (!r.ok) throw fail('storage_unavailable', 503);
  return r.json();
}

async function archive(storage, data) {
  return storage.transaction(async (tx) => {
    const active = await tx.get('index:active');
    if (data.op === 'publish') {
      const { revision, observed, jwk, rows, published } = data.value;
      if (active?.revision === revision) return Response.json({ revision, replayed: true });
      if (active?.observed >= observed) return Response.json({ conflict: true });
      const meta = { revision, observed, jwk, published, previous: active?.revision || null };
      const batch = { ['index:version:' + revision]: meta, 'index:active': meta };
      for (let n = 0; n < rows.length; n += 20)
        batch['index:data:' + revision + ':' + n / 20] = rows.slice(n, n + 20);
      await tx.put(batch);
      return Response.json({ revision, count: rows.length });
    }
    const meta = data.revision ? await tx.get('index:version:' + data.revision) : active;
    if (!meta) return Response.json(null);
    const pages = await tx.list({ prefix: 'index:data:' + meta.revision + ':' });
    return Response.json({
      ...meta,
      rows: Array.from(pages.keys())
        .sort((a, b) => Number(a.split(':').at(-1)) - Number(b.split(':').at(-1)))
        .flatMap((k) => pages.get(k)),
    });
  });
}
