import { tiers, api, site, schema } from './terms.js';
const obj = (properties, required = []) => ({ type: 'object', properties, required });
const text = { type: 'string' };
const target = obj({ target: text }, ['target']);
const verify = {
  type: 'object',
  properties: {
    id: text,
    receipt: { oneOf: [text, { type: 'object' }] },
    payload: { type: 'object' },
    proof: text,
  },
  anyOf: [{ required: ['id'] }, { required: ['receipt'] }, { required: ['payload', 'proof'] }],
};
const contact = {
  company: text,
  email: { type: 'string', format: 'email' },
  notes: text,
  'cf-turnstile-response': text,
};
const claim = obj(
  {
    ...contact,
    target: text,
    plan: { enum: ['team', 'verified', 'clearance'] },
    purpose: { enum: ['invoice', 'claim', 'update', 'dispute', 'rescan'] },
  },
  ['company', 'email', 'target'],
);
const audit = {
  oneOf: [
    target,
    obj({ ...contact, engagement: { enum: ['sprint', 'pilot'] } }, ['company', 'email', 'engagement']),
  ],
};
const enterprise = obj(
  { ...contact, volume: { oneOf: [text, { type: 'integer' }] }, compliance: text, timeline: text },
  ['company', 'email', 'volume', 'compliance', 'timeline'],
);
export const manifest = {
  positioning: 'Pre-Action Trust Gate for AI agents',
  trust_index: site + '/trust-index.json',
  clearance: api + '/v2/clearance',
  verify: api + '/v2/verify',
  fee_schedule: tiers,
  policy: 'Only ALLOW authorizes a matching request. REVIEW requires a human decision.',
  authentication: ['x402', 'prepaid', 'team bearer', 'fiat invoice request'],
};
export const tools = [
  [
    'pre_action_clearance',
    'Check a proposed purchase, API call, install, model switch or deployment.',
    schema,
    'clearance',
  ],
  ['check_trust_index', 'Read dated public readiness evidence for a target.', target, 'trust-index'],
  ['verify_receipt', 'Verify a signed receipt by identifier or JSON.', verify, 'verify'],
  ['generate_audit_brief', 'Create a two-page brief from signed public observations.', target, 'audit'],
].map(([name, description, inputSchema, route]) => ({
  name,
  description,
  inputSchema,
  annotations: {
    readOnlyHint: route !== 'clearance',
    destructiveHint: false,
    idempotentHint: route !== 'clearance',
  },
  _meta: { route, endpoint: api + '/v2/' + route },
}));
export const skills = tools.map((t) => ({
  id: t.name,
  name: t.name.replaceAll('_', ' '),
  description: t.description,
  tags: ['trust', 'v2'],
  inputModes: ['application/json'],
  outputModes: ['application/json'],
}));
const response = obj({
  verdict: { enum: ['ALLOW', 'BLOCK', 'REVIEW'] },
  receipt: obj({
    payload: obj({
      id: text,
      utc: { type: 'string', format: 'date-time' },
      confidence: { type: 'integer' },
      checks: { type: 'array', items: { type: 'object' } },
      request_sha256: text,
    }),
    proof: text,
  }),
  evidence: { type: 'array', items: { type: 'object' } },
});
export function extendSpec(spec) {
  const writes = {
    clearance: schema,
    'ci-check': schema,
    verify,
    claim,
    audit,
    'enterprise-intake': enterprise,
    'webhooks/billing': { type: 'object' },
  };
  const reads = [
    'trust-index',
    'trust-index/{slug}',
    'evidence/{slug}',
    'badge/{slug}.svg',
    'badge/{slug}.json',
    'badge',
    'verify/{id}',
  ];
  const header = (name) => ({ type: 'apiKey', in: 'header', name });
  spec.components = {
    ...spec.components,
    securitySchemes: {
      ...spec.components?.securitySchemes,
      Team: { type: 'http', scheme: 'bearer' },
      Payment: header('Payment-Signature'),
      Quote: header('X-XGuard-Quote'),
      Order: header('X-XGuard-Prepaid-Order'),
      Token: header('X-XGuard-Checkout-Token'),
      Stripe: header('Stripe-Signature'),
      Idempotency: header('Idempotency-Key'),
    },
    schemas: { ...spec.components?.schemas, ClearanceResult: response, Action: schema, Contact: claim },
  };
  spec['x-xguard-trust'] = manifest;
  for (const route of [...Object.keys(writes), ...reads]) {
    const input = writes[route],
      paid = input === schema;
    const param = route.match(/{(\w+)}/)?.[1];
    const operation = {
      operationId: 'trust_' + route.replace(/[^a-z\d]+/gi, '_'),
      summary: 'XGuard ' + route,
      parameters: param
        ? [{ name: param, in: 'path', required: true, schema: text }]
        : route === 'badge'
          ? [{ name: 'target', in: 'query', required: true, schema: text }]
          : [],
      ...(paid
        ? {
            security: [
              {},
              { Team: [] },
              { Payment: [], Quote: [], Idempotency: [] },
              { Order: [], Token: [], Idempotency: [] },
            ],
            'x-x402': tiers,
            description:
              'POST without payment for a quote. Use the same body and idempotency key to pay. Team responses are direct. Paid delivery wraps the decision in result.',
          }
        : route === 'webhooks/billing'
          ? { security: [{ Stripe: [] }] }
          : {}),
      ...(input
        ? { requestBody: { required: true, content: { 'application/json': { schema: input } } } }
        : {}),
      responses: {
        200: {
          description: 'Verified response or requested data',
          content: route.endsWith('svg')
            ? { 'image/svg+xml': { schema: text } }
            : {
                'application/json': {
                  schema: paid
                    ? { anyOf: [response, obj({ result: response }, ['result'])] }
                    : { type: 'object' },
                },
              },
        },
        202: { description: 'Intake queued' },
        400: { description: 'Invalid request' },
        402: {
          description: 'Payment required',
          headers: {
            'Payment-Required': { schema: text },
            'X-XGuard-Quote': { schema: text },
            'Idempotency-Key': { schema: text },
          },
        },
        403: { description: 'Not authorized' },
        404: { description: 'Unknown target or receipt' },
        429: { description: 'Rate limited' },
        503: { description: 'Unavailable evidence or configuration' },
      },
    };
    spec.paths['/v2/' + route] = { servers: [{ url: api }], [input ? 'post' : 'get']: operation };
  }
  for (const route of ['trust-index/{slug}', 'evidence/{slug}']) {
    spec.paths['/v2/' + route].get.parameters.push({
      name: 'revision',
      in: 'query',
      schema: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    });
  }
  spec.paths['/v2/audit'].get = {
    operationId: 'trust_audit_preview',
    summary: 'Print a signed observation as an executive brief',
    parameters: [
      { name: 'target', in: 'query', required: true, schema: text },
      { name: 'format', in: 'query', schema: { type: 'string', enum: ['html', 'markdown', 'json'] } },
    ],
    responses: {
      200: {
        description: 'Dated readiness brief',
        content: {
          'application/json': { schema: { type: 'object' } },
          'text/markdown': { schema: text },
          'text/html': { schema: text },
        },
      },
      404: { description: 'Unknown target' },
    },
  };
  return spec;
}
