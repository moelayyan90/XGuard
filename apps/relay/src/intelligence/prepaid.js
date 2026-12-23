import { actionFetch, checkoutReadiness } from '../action/gateway.js';
import { actionCall } from '../action/state.js';
import { boundedJson, digest, sign } from '../compute/common.js';
import { amountFor, UNIT_ATOMIC } from './catalog.js';
import { prepareIntelligence } from './engine.js';
import { prepaidMerchant, prepaidPack, prepaidWriter } from './prepaid-pack.js';

const prefix = '/v1/prepaid';
const orderPattern = /^xgo_[a-f0-9]{40}$/;
const tokenPattern = /^[A-Za-z0-9_-]{40,128}$/;
const problem = (error, status) => Response.json({ error }, { status });

export async function prepaidCheckout(req, env) {
  const url = new URL(req.url);
  const suffix = url.pathname.slice(prefix.length);
  const read = req.method === 'HEAD' || req.method === 'GET';
  if (suffix === '/config' && read) {
    const merchant = await prepaidMerchant(env);
    const ledger = merchant.ready ? await checkoutReadiness(env) : null;
    return Response.json({ amount_cents: prepaidPack.card_amount_cents, currency: 'USD',
      units: prepaidPack.units, merchant_authenticated: merchant.authenticated, webhook_verified: merchant.webhook_verified === true,
      ready: Boolean(prepaidWriter && merchant.ready && ledger?.ready),
      reason: merchant.reason ?? ledger?.blockers[0] ?? (prepaidWriter ? null : 'prepaid_reader_rollout') });
  }
  // The public pack endpoint always supplies its own product, amount and input.
  if (suffix === '/orders' && req.method === 'POST') {
    const body = await boundedJson(req, 256);
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) return problem('expected_empty_object', 400);
    url.pathname = '/v1/checkout/orders';
    return actionFetch(new Request(url, { method: 'POST', headers: req.headers,
      body: JSON.stringify({ service: prepaidPack.id, input: {} }) }), env);
  }
  const match = /^\/orders\/(xgo_[a-f0-9]{40})(?:\/(balance|capture|operations\/([A-Za-z0-9_-]{8,128})))?$/.exec(suffix);
  if (!match || (match[2] === 'capture' ? req.method !== 'POST' : !read)) return problem('prepaid_route_not_found', 404);
  const token = req.headers.get('x-xguard-checkout-token') || '';
  if (!tokenPattern.test(token)) return problem('checkout_recovery_token_required', 401);
  const scope = { token_hash: await digest(token) };
  if (match[3]) return Response.json(await actionCall(env, match[1], 'prepaid-recover', { ...scope, key: match[3] }));
  const balance = await actionCall(env, match[1], 'prepaid-balance', scope);
  if (match[2] === 'balance') return Response.json(balance);
  url.pathname = '/v1/checkout' + suffix;
  return actionFetch(new Request(url, { method: req.method, headers: req.headers }), env);
}

export async function prepaidPurchase(req, env, input) {
  const orderId = req.headers.get('x-xguard-prepaid-order') || '';
  const token = req.headers.get('x-xguard-checkout-token') || '';
  if (!orderPattern.test(orderId) || !tokenPattern.test(token)) return problem('prepaid_credentials_required', 401);
  try {
    const operation = { ...(input.capability==='trust-clearance-v2'?{clearance:true}:{}),token_hash: await digest(token), key: input.idempotency_key,
      fingerprint: await digest({ capability: input.capability, query: input.query }),
      units: Number(BigInt(amountFor(input)) / UNIT_ATOMIC) };
    let output = await actionCall(env, orderId, 'prepaid-check', operation);
    if (!output.replayed) {
      if (!prepaidWriter) return problem('prepaid_reader_rollout', 503);
      const prepared = await prepareIntelligence(input, env);
      const payload = { version: 1, payment_method: 'prepaid', order_id: orderId,
        service: input.capability, idempotency_key: operation.key, units: operation.units,
        input_sha256: operation.fingerprint, result_sha256: prepared.body_sha256,
        completed_at: new Date().toISOString() };
      const receipt = { payload, proof: await sign(env, payload) };
      output = await actionCall(env, orderId, 'prepaid-deliver', { ...operation, result: prepared.data, receipt });
    }
    return Response.json(output, { headers: { 'idempotency-key': operation.key } });
  } catch (error) {
    return problem(error.code || 'prepaid_operation_unavailable', error.status || 503);
  }
}
