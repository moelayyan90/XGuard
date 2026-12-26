import { refresh } from './refresh.js';
import { prepareIntelligence } from '../intelligence/engine.js';
import { livePaidProofKey, livePaidVerifyReceipt, rateLimit } from '../paid-agent-entry.js';
import { adminIdentity, equalSecret } from '../live/security.ts';
import { entry, directory, observed, current, sources, methodology } from './index.js';
import { verify } from './receipt.js';
import { evaluate, validate } from './decision.js';
import { store } from './state.js';
import { approve, intake, billingWebhook } from './billing.js';
import { gate, site, offers } from './terms.js';
import { tools } from './contracts.js';
import { page, pages, client } from './site.js';
import { brief, escape } from './brief.js';
import { digest } from './evidence.js';
import { fail, sign } from '../compute/common.js';
const json = (v, status = 200) => Response.json(v, { status });
const miss = () => json({ error: 'not_found' }, 404);
async function limit(req, env, scope, n) {
  if (!(await rateLimit(req, env, 'trust-' + scope, n)).allowed) throw fail('rate_limited', 429);
}
async function confirm(req, env, b) {
  await limit(req, env, 'verify', 45);
  if (b?.receipt?.signature && b?.proofrail?.proof) {
    const result = await livePaidVerifyReceipt(env, b.receipt.signature, b.proofrail.proof);
    if (!result.valid || !b.result) return json(result);
    const linked = (await digest(JSON.stringify(b.result))) === result.proof.body_sha256;
    return json(linked ? result : { valid: false });
  }
  if (typeof b?.receipt === 'string' && typeof b.proof === 'string')
    return json(await livePaidVerifyReceipt(env, b.receipt, b.proof));
  const id = b?.id;
  const saved =
    typeof id === 'string' && /^xgc_[a-f0-9]{32}$/.test(id) ? await store(env, 'get', 'receipt:' + id) : null;
  if (id && !saved) return miss();
  if (id && (b.receipt || b.proof || b.payload)) throw fail('choose_one_receipt');
  const receipt = saved?.receipt ?? b?.result?.receipt ?? b?.receipt ?? b;
  const evidence =
    saved?.evidence ??
    b?.evidence ??
    (receipt?.payload?.payment_method === 'prepaid' ? undefined : b?.result?.evidence);
  const isPack = receipt?.payload?.payment_method === 'prepaid';
  const valid =
    (!isPack ||
      b?.result === undefined ||
      (await digest(JSON.stringify(b.result))) === receipt.payload.result_sha256) &&
    (!b?.observation || (await digest(b.observation)) === receipt?.payload?.observation_sha256) &&
    (await verify(receipt, (await livePaidProofKey(env)).jwk)) &&
    (!evidence || (await digest(evidence)) === receipt.payload.evidence_sha256) &&
    (!b?.verdict || b.verdict === receipt.payload.verdict);
  return json(valid ? { valid, receipt, evidence } : { valid: false });
}
async function decide(req, env, q, purchase, ci) {
  const { max_amount_atomic, ...action } = q || {};
  validate(action);
  if (ci && action.action !== 'deploy') throw fail('expected_deploy_action');
  const auth = req.headers.get('authorization');
  if (auth) {
    const key = env.XGUARD_TEAM_KEY;
    if (!key || key.length < 32 || !(await equalSecret(auth, 'Bearer ' + key)))
      throw fail('team_access_required', 403);
    if (
      ['payment-signature', 'x-xguard-prepaid-order', 'x-xguard-checkout-token'].some((h) =>
        req.headers.has(h),
      )
    )
      throw fail('choose_one_payment_method');
    await limit(req, env, 'team', 90);
    return json(await evaluate(action, env, prepareIntelligence, { atomic: false }));
  }
  return purchase(req, env, gate, q, 'intelligence-http');
}
async function publicBrief(target, env, format) {
  const profile = await entry(target, env);
  if (!profile) return miss();
  const { observation, jwk } = observed(profile),
    result = brief(observation, profile.evidence);
  const headers = {
    'content-type': format === 'html' ? 'text/html; charset=utf-8' : 'text/markdown; charset=utf-8',
    'content-security-policy':
      "default-src 'none'; style-src 'sha256-fMNkBq+LIQl3yuzkZQe8d84kmmId4dn2f7s7NH1yVqg='; base-uri 'none'; frame-ancestors 'none'",
  };
  if (format === 'html' || format === 'markdown') return new Response(result[format], { headers });
  return json({ ...result, profile, observation, jwk });
}
export async function rpcTrust(name, args, req, env, purchase) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return null;
  switch (tool._meta.route) {
    case 'clearance':
      return decide(req, env, args, purchase, false);
    case 'verify':
      return confirm(req, env, args);
    case 'audit':
      return publicBrief(args?.target, env);
    default: {
      const s = await entry(args?.target, env);
      return s ? json(s) : miss();
    }
  }
}
export async function routeTrust(req, env, purchase, read) {
  const url = new URL(req.url),
    p = url.pathname,
    readOnly = ['GET', 'HEAD'].includes(req.method);
  if (readOnly) {
    if (pages.includes(p) || p.startsWith('/trust-index/')) return page(url, env);
    if (p === '/assets/trust.js')
      return new Response(client, { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
    if (p === '/trust-index.json' || p === '/v2/trust-index') {
      const view = await current(env);
      return json({
        methodology,
        scope: 'Signed preview observations',
        storage:
          view.storage ??
          (env.XGUARD_READ_ONLY_STAGE === '1' ||
          !env.PAID_GATEWAY ||
          (!env.XGUARD_INDEX_TOKEN && !env.CF_VERSION_METADATA?.id)
            ? 'isolated'
            : 'connected'),
        jwk: view.jwk,
        revision: view.revision,
        previous: view.previous,
        entries: await directory(env, view),
      });
    }
    if (p === '/v2/audit')
      return publicBrief(url.searchParams.get('target'), env, url.searchParams.get('format'));
    if (p.startsWith('/v2/verify/')) return confirm(req, env, { id: p.slice(11) });
    const match = p.match(/^\/v2\/(evidence|trust-index)\/([a-z0-9-]+)$/);
    if (match) {
      const revision = url.searchParams.get('revision');
      if (revision && !/^[a-f0-9]{64}$/.test(revision)) return miss();
      const view = await current(env, revision || undefined);
      if (!view || (revision && revision !== view.revision)) return miss();
      const profile = await entry(match[2], env, revision ? false : undefined, view);
      if (!profile) return miss();
      const { observation, jwk } = observed(profile);
      const body = { profile, observation, jwk, methodology };
      if (match[1] === 'evidence') {
        const payload = {
          typ: 'xguard-observation-v2',
          iss: 'https://api.xguardgate.com',
          target: profile.slug,
          utc: profile.checked,
          observation_sha256: await digest(observation),
        };
        return json({ ...body, receipt: { payload, proof: await sign(env, payload) } });
      }
      return json(body);
    }
    const badge = p.match(/^\/(?:v2\/)?badge\/([a-z0-9-]+)\.(svg|json)$/);
    if (badge || p === '/v2/badge') {
      const s = await entry(badge?.[1] || url.searchParams.get('target'), env);
      if (!s) return miss();
      if (badge?.[2] !== 'svg') return json(s);
      const label = s.status + ' · ' + s.score + '/100';
      return new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" width="310" height="30" role="img" aria-label="' +
          escape(label) +
          '"><title>' +
          escape(s.slug + ' · ' + s.checked) +
          '</title><rect width="310" height="30" rx="15" fill="#25116b"/><g font-family="Arial,sans-serif" font-size="13"><text x="14" y="20" fill="#b4f66f" font-weight="bold">XGUARD</text><text x="90" y="20" fill="#fff">' +
          escape(label) +
          '</text></g></svg>',
        {
          headers: {
            'content-type': 'image/svg+xml',
            'content-security-policy': "default-src 'none'; sandbox",
          },
        },
      );
    }
  }
  if (!p.startsWith('/v2/')) return null;
  if (p === '/v2/admin/index' && req.method === 'POST') return json(await refresh(req, env));
  if (p === '/v2/admin/inbox' || p === '/v2/admin/approve') {
    if ((await adminIdentity(req, env)) !== 'bearer') throw fail('owner_required', 401);
    if (readOnly && p.endsWith('/inbox'))
      return json({
        entries: await store(env, 'inbox', '', null, {
          before: url.searchParams.get('before') || undefined,
          kind: url.searchParams.get('kind'),
        }),
      });
    if (req.method === 'POST' && p.endsWith('/approve')) return json(await approve(env, await read(req)));
    return miss();
  }
  if (req.method !== 'POST') return miss();
  if (p === '/v2/webhooks/billing') return json(await billingWebhook(req, env));
  const b = await read(req);
  if (p === '/v2/verify') return confirm(req, env, b);
  if (p === '/v2/clearance' || p === '/v2/ci-check')
    return decide(req, env, b, purchase, p.endsWith('/ci-check'));
  if (p === '/v2/audit' && b?.target && !b.email) return publicBrief(b.target, env, b.format);
  if (['/v2/claim', '/v2/enterprise-intake', '/v2/audit'].includes(p)) {
    await limit(req, env, 'forms', 6);
    return json(await intake(req, env, p.split('/')[2].replace('-intake', ''), b), 202);
  }
  return miss();
}
export const sitePaths = () =>
  [...pages, ...sources.map((r) => '/trust-index/' + r.slug)].map((p) => site + p);
export const llms = (full) =>
  '# XGuard Pre-Action Trust Gate\nClearance for proposed actions. REVIEW requires human intervention. Verify the signature before use.\n' +
  [
    ...pages.map((p) => site + p),
    site + '/trust-index.json',
    site + '/openapi.json',
    site + '/server.json',
    site + '/.well-known/agent-card.json',
    site + '/.well-known/x402',
  ].join('\n') +
  '\nLegacy USD 0.001 per successful operation. USDC on Base via x402 or prepaid USD 1 for 1,000 operations.\n' +
  offers.map(([, name, price, , path]) => name + ' · ' + price + ' · ' + site + path).join('\n') +
  (full ? '\n' + methodology + '\n' + sitePaths().join('\n') : '') +
  '\n';
