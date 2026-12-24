export const site = 'https://xguardgate.com',
  api = 'https://api.xguardgate.com';
export const offers = [
  [
    'verified',
    'XGuard-Verified',
    'USD 99–999/month',
    'Claim & Verify Your Endpoint',
    '/claim',
    'Owner review, status changes and embeddable badges. Payment cannot change a score.',
  ],
  [
    'clearance',
    'Critical clearance',
    '0.1%–0.5% or USD 0.50–10',
    'Check clearance fees',
    '/clearance',
    'Set a spending limit before an agent pays, orders or deploys.',
  ],
  [
    'team',
    'CI/CD Gatekeeper',
    'USD 199–2,000/month',
    'Enable CI/CD Gatekeeper',
    '/claim?plan=team',
    'Check releases in GitHub Actions or GitLab CI. Review published advisories and contract changes.',
  ],
  [
    'enterprise',
    'Audit & Liability Vault',
    'USD 10,000–50,000/year',
    'Request Enterprise Vault',
    '/enterprise',
    'Annual invoice or wire. Agree on retention, export, support and SLA requirements before activation.',
  ],
  [
    'audit',
    'Pre-release audit',
    'USD 1,500–4,000',
    'Request a pre-release audit',
    '/audit',
    'Review dependencies, API contracts, AI costs and agent readiness. Choose a 48–72h sprint or a pilot.',
  ],
];
export const tiers = {
  currency: 'USD',
  fiat: 'Approved billing link or invoice request. No automatic activation.',
  crypto: 'x402 v2 exact USDC on Base for operations and clearance',
  tiers: offers.map(([id, name, price, , path]) => ({ id, name, price, url: site + path })),
  clearance: {
    unit: 'USDC atomic (6 decimals)',
    variable:
      'Marginal 0.5% of first $1,000, 0.25% of next $9,000, 0.1% thereafter. $0.50 minimum. Round up to a mill.',
    fixed_usd: {
      read: '0.50',
      install: '0.50',
      model: '0.50',
      api: '0.50',
      deploy: '2.00',
      critical: '10.00',
    },
    checkout: api + '/v2/clearance',
    prepaid: 'Only when a single remaining pack covers the fee.',
  },
};
export const money = ['pay', 'purchase', 'procure'];
export function fee(q) {
  if (!money.includes(q.action))
    return q.action === 'critical' ? '10000000' : q.action === 'deploy' ? '2000000' : '500000';
  const cents = q.amount_cents;
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 1000000000) throw Error('invalid_usd_cents');
  const micros =
    Math.min(cents, 100000) * 50 +
    Math.min(Math.max(0, cents - 100000), 900000) * 25 +
    Math.max(0, cents - 1000000) * 10;
  return String(Math.max(500, Math.ceil(micros / 1000)) * 1000);
}
export const slugPattern = /^[a-z0-9][a-z0-9-]{0,99}$/;
const str = (maxLength) => ({ type: 'string', minLength: 1, maxLength });
const cents = { type: 'integer', minimum: 0, maximum: 1000000000 };
export const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['action', 'target'],
  properties: {
    action: { type: 'string', enum: ['read', 'api', 'install', 'deploy', 'model', 'critical', ...money] },
    target: { ...str(100), pattern: slugPattern.source },
    amount_cents: cents,
    limit_cents: cents,
    nonce: str(128),
    checks: {
      type: 'array',
      minItems: 1,
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['service', 'input'],
        properties: { service: str(40), input: { type: 'object' } },
      },
    },
  },
};
export const gate = {
  id: 'trust-clearance-v2',
  route: 'clearance',
  resource: api + '/v2/clearance',
  name: 'Pre-action clearance',
  description: 'Authorize one bounded action against primary evidence and spending limits.',
  schema,
  example: { action: 'read', target: 'xguard' },
  amount: '500000',
};
export const validGate = (q) =>
  slugPattern.test(q.target) &&
  (money.includes(q.action)
    ? q.amount_cents > 0 && Number.isSafeInteger(q.limit_cents)
    : q.amount_cents === undefined && q.limit_cents === undefined);
