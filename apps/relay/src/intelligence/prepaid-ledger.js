import { fail } from '../compute/common.js';
import { prepaidPack } from './prepaid-pack.js';

const day = 86400000;
const expiryPrefix = 'prepaid:expires:';

// Each purchased pack has its own existing checkout Durable Object. A refund
// and the last available unit therefore contend on the same transaction.
export async function prepaidState(storage, action, body) {
  return storage.transaction(async tx => {
    const q = await tx.get('action:v1');
    if (!q || q.service !== prepaidPack.id || q.token_hash !== body.token_hash) throw fail('order_not_found', 404);
    const captured = q.status === 'SUCCEEDED' && q.environment === 'live' && q.amount_cents === prepaidPack.card_amount_cents &&
      q.capture?.status === 'COMPLETED' && q.capture.amount?.currency_code === 'USD' && q.capture.amount.value === '1.00' &&
      Boolean(q.receipt?.proof) && !q.confirmed_refund_cents;
    const spent = (await tx.get('prepaid:spent')) ?? 0;
    const remaining = captured ? prepaidPack.units - spent : 0;
    if (action === 'prepaid-balance') return { order_id: q.id, status: q.status, funded: captured, remaining_units: remaining };
    if (!captured) throw fail('prepaid_order_not_spendable', 402);
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(body.key)) throw fail('invalid_prepaid_operation', 400);
    const recovery = action === 'prepaid-recover';
    if (!recovery && (!/^[a-f0-9]{64}$/.test(body.fingerprint) || !Number.isInteger(body.units) ||
        body.units < 1 || body.units > (body.clearance===true?prepaidPack.units:100))) throw fail('invalid_prepaid_operation', 400);
    const key = 'prepaid:operation:' + body.key;
    const existing = await tx.get(key);
    if (existing) {
      if (!recovery && existing.fingerprint !== body.fingerprint) throw fail('idempotency_conflict', 409);
      if (Date.now() >= existing.expires) throw fail('prepaid_result_expired', 410);
      const data = await tx.get('prepaid:data:' + body.key);
      if (data === undefined) throw fail('prepaid_result_unavailable', 503);
      return { result: data, receipt: existing.receipt, remaining_units: remaining, replayed: true };
    }
    if (recovery) throw fail('prepaid_operation_not_delivered', 404);
    if (body.units > remaining) throw fail('insufficient_prepaid_units', 402);
    if (action === 'prepaid-check') return { remaining_units: remaining };
    if (action !== 'prepaid-deliver' || body.result === undefined || !body.receipt?.proof) throw fail('invalid_prepaid_delivery', 400);
    const expires = Date.now() + 30 * day;
    await tx.put(key, { fingerprint: body.fingerprint, receipt: body.receipt, expires });
    await tx.put('prepaid:data:' + body.key, body.result);
    await tx.put(expiryPrefix + expires + ':' + body.key, body.key);
    await tx.put('prepaid:spent', spent + body.units);
    const alarm = await tx.getAlarm();
    if (alarm === null || alarm > expires) await tx.setAlarm(expires);
    return { result: body.result, receipt: body.receipt, remaining_units: remaining - body.units, replayed: false };
  });
}

export async function prunePrepaid(storage) {
  await storage.transaction(async tx => {
    const due = await tx.list({ prefix: expiryPrefix, end: expiryPrefix + (Date.now() + 1), limit: 64 });
    for (const [index, key] of due) {
      await tx.delete('prepaid:data:' + key);
      await tx.delete(index);
    }
    const next = await tx.list({ prefix: expiryPrefix, limit: 1 });
    if (next.size) await tx.setAlarm(Math.max(Date.now() + 1000, Number([...next.keys()][0].slice(expiryPrefix.length).split(':')[0])));
  });
}
