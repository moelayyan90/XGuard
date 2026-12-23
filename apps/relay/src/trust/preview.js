// A version URL shares bindings with production. Permit only the same public
// reads and a fixed, unsigned empty price probe. Never forward caller credentials.
const paths =
  /^\/(?:|checkout|v1\/prepaid\/config|assets\/[a-zA-Z0-9.-]+|guides\/live-facts-x402|install|openapi\.json|server\.json|llms(?:-full)?\.txt|robots\.txt|sitemap\.xml|\.well-known\/(?:x402|agent(?:-card)?\.json|xguard-proof-key\.json)|api\/intelligence\/v1\/(?:proof-key|openapi\.json|install|catalog|\.well-known\/agent-card\.json)|clearance|claim|audit|verify|enterprise|trust-index(?:\.json|\/[a-z0-9-]+)?|badge\/[a-z0-9-]+\.(?:svg|json)|v2\/(?:trust-index|evidence\/[a-z0-9-]+|audit))$/;
export function previewRequest(req, env) {
  const u = new URL(req.url);
  const stage = env.XGUARD_READ_ONLY_STAGE === '1';
  if (
    stage &&
    (!/^xguard-trust-staging-v2\.[a-z0-9-]+\.workers\.dev$/.test(u.hostname) || u.protocol !== 'https:')
  )
    return null;
  if (!stage && !u.hostname.endsWith('.workers.dev')) return req;
  const prefix = /^trust-([a-f0-9]{12})-xguard-mainnet\.[a-z0-9-]+\.workers\.dev$/.exec(u.hostname)?.[1];
  if (!stage && (!prefix || env.CF_VERSION_METADATA?.tag !== 'git-' + prefix || u.protocol !== 'https:'))
    return null;
  const probe = req.method === 'POST' && u.pathname === '/api/intelligence/v1/facts';
  if (
    !probe &&
    !(req.method === 'OPTIONS' && u.pathname === '/v2/clearance') &&
    (!['GET', 'HEAD'].includes(req.method) || !paths.test(u.pathname))
  )
    return null;
  const headers = {
    'x-xguard-traffic-class': 'synthetic',
    'cache-control': 'no-cache',
    'content-type': 'application/json',
  };
  const host = probe || u.pathname === '/.well-known/x402' ? 'api.xguardgate.com' : 'xguardgate.com';
  return new Request('https://' + host + u.pathname + (probe ? '' : u.search), {
    method: req.method,
    headers,
    ...(probe ? { body: '{}' } : {}),
  });
}
