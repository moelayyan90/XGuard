import { fail } from '../compute/common.js';
import { boundedBody } from '../live/security.ts';
import { store } from './state.js';
import { slugPattern, offers } from './terms.js';
import { current } from './index.js';
const clean = (v, max = 160) =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\x00-\x1f<>]/.test(v);
export function billingLink(env, plan, id) {
  const raw = env['XGUARD_BILLING_' + plan.toUpperCase()];
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.origin !== 'https://buy.stripe.com' || url.username || url.password || url.pathname.length < 3)
      return null;
    url.searchParams.set('client_reference_id', id);
    return url.href;
  } catch {
    return null;
  }
}
export async function intake(req, env, kind, b) {
  if (
    !b ||
    typeof b !== 'object' ||
    !clean(b.company) ||
    !clean(b.email, 254) ||
    !/^\S+@[^@\s]+\.[^@\s]+$/.test(b.email) ||
    b.website
  )
    throw fail('invalid_contact');
  if (b.notes && !clean(b.notes, 1000)) throw fail('invalid_notes');
  if (
    kind === 'enterprise' &&
    (!clean(b.compliance, 600) || !clean(b.timeline) || !/^\d{1,12}$/.test(String(b.volume)))
  )
    throw fail('missing_enterprise_details');
  if (kind === 'audit' && !['sprint', 'pilot'].includes(b.engagement)) throw fail('choose_sprint_or_pilot');
  const plan = kind === 'claim' ? b.plan || 'verified' : kind;
  if (
    !offers.some((o) => o[0] === plan) ||
    (kind === 'claim' && !['verified', 'team', 'clearance'].includes(plan))
  )
    throw fail('unknown_plan');
  const purpose = b.purpose || 'invoice';
  if (!['invoice', 'claim', 'update', 'dispute', 'rescan'].includes(purpose)) throw fail('unknown_request');
  if (kind === 'claim' && (!clean(b.target, 100) || !slugPattern.test(b.target)))
    throw fail('target_slug_required');
  const origin = req.headers.get('origin');
  if (origin && !['https://xguardgate.com', 'https://api.xguardgate.com'].includes(origin))
    throw fail('invalid_origin', 403);
  if (env.TURNSTILE_SECRET || env.TURNSTILE_SITE_KEY) {
    if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) throw fail('challenge_configuration', 503);
    if (!clean(b['cf-turnstile-response'], 2048)) throw fail('challenge_required', 403);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: b['cf-turnstile-response'] }),
    });
    const check = await r.json();
    if (!r.ok || !check.success || !['xguardgate.com', 'api.xguardgate.com'].includes(check.hostname))
      throw fail('challenge_failed', 403);
  }
  const id = Date.now() + '_' + crypto.randomUUID().replaceAll('-', '');
  const lead = {
    id,
    utc: new Date().toISOString(),
    kind,
    plan,
    purpose,
    company: b.company.trim(),
    email: b.email.trim(),
    notes: b.notes || '',
    ...(kind === 'claim' ? { target: b.target } : {}),
    ...(kind === 'audit' ? { engagement: b.engagement } : {}),
    ...(kind === 'enterprise'
      ? { volume: String(b.volume), compliance: b.compliance, timeline: b.timeline }
      : {}),
  };
  const checkout = purpose === 'invoice' ? billingLink(env, plan, id) : null;
  const result = await store(env, 'put', 'lead:' + id, lead);
  if (!result.inserted) throw fail('duplicate_intake', 409);
  return {
    id,
    checkout,
    status: checkout
      ? 'checkout_available'
      : purpose === 'invoice'
        ? 'invoice_requested'
        : 'review_requested',
    charged: false,
  };
}
export async function billingWebhook(req, env) {
  if (!env.STRIPE_WEBHOOK_SECRET) throw fail('billing_not_configured', 503);
  const raw = await boundedBody(req, 65536),
    h = req.headers.get('stripe-signature') || '';
  const time = h.match(/(?:^|,)t=(\d{10})(?:,|$)/)?.[1];
  if (!time || Math.abs(Math.floor(Date.now() / 1000) - Number(time)) > 300)
    throw fail('signature_expired', 400);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(env.STRIPE_WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  let valid = false;
  for (const [, sig] of h.matchAll(/(?:^|,)v1=([a-f0-9]{64})(?=,|$)/g)) {
    const bytes = Uint8Array.from(sig.match(/../g), (v) => parseInt(v, 16));
    if (await crypto.subtle.verify('HMAC', key, bytes, enc.encode(time + '.' + raw))) valid = true;
  }
  if (!valid) throw fail('invalid_signature');
  const event = JSON.parse(raw);
  if (!/^evt_[a-zA-Z0-9]{1,96}$/.test(event.id)) throw fail('invalid_event');
  const obj = event.data?.object;
  if (
    !obj ||
    ![
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'customer.subscription.deleted',
      'invoice.paid',
      'invoice.payment_failed',
      'charge.refunded',
    ].includes(event.type)
  )
    return { received: true, ignored: true };
  // Keep the original provider event identifier. Verification status is a separate owner decision.
  const state = await store(env, 'put', 'event:' + event.id, {
    id: event.id,
    kind: event.type,
    utc: new Date().toISOString(),
    reference: obj.client_reference_id ?? null,
    object_id: obj.id,
    subscription: obj.subscription ?? null,
    currency: obj.currency,
    amount: obj.amount_total ?? obj.amount_paid ?? obj.amount,
    status: obj.payment_status ?? obj.status,
    live: event.livemode === true,
  });
  return { received: true, replay: !state.inserted };
}
export async function approve(env, b) {
  const row = (await current(env)).rows.find((row) => row.slug === b?.target);
  if (
    !row ||
    !clean(b.review_reference) ||
    !['activate', 'revoke'].includes(b.operation) ||
    (b.operation === 'activate' &&
      (!b.control_confirmed ||
        b.control_confirmed !== true ||
        !Number.isFinite(Date.parse(b.until)) ||
        Date.parse(b.until) <= Date.now() ||
        Date.parse(b.until) > Date.now() + 32 * 86400000))
  )
    throw fail('invalid_review');
  const value = {
    slug: b.target,
    until: b.operation === 'revoke' ? null : b.until,
    source_hash: row.citations[0].hash,
    reference: b.review_reference,
    utc: new Date().toISOString(),
  };
  return store(env, 'put', 'approval:' + b.target, value);
}
