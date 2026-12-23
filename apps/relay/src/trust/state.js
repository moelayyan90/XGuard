// Internal Durable Object methods only. The trust namespace has its own named objects.
// Payment ledgers and signing material are never addressed by public identifiers.
import { fail } from '../compute/common.js';
export async function trustState(storage, op, data) {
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
export async function store(env, op, key, value, extra = {}) {
  if (!env.PAID_GATEWAY) throw fail('storage_unavailable', 503);
  const ns = env.PAID_GATEWAY,
    group = key.startsWith('receipt:') ? key : 'inbox';
  const stub = ns.get(ns.idFromName('trust:v2:' + group));
  const r = await stub.fetch('https://trust.internal/trust-v2/' + op, {
    method: 'POST',
    body: JSON.stringify({ key, value, ...extra }),
  });
  if (!r.ok) throw fail('storage_unavailable', 503);
  return r.json();
}
