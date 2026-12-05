import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { BASE, BATCH_LIMIT, SERVICES, price } from '../src/intelligence/catalog.js';
import { card, catalog, landing, openApi, toolName, toolsList } from '../src/intelligence/discovery.js';
import { intelligenceSurface } from '../src/intelligence/surface.js';

test('additive discovery metadata mirrors only executable paid-only service contracts', () => {
  const c = catalog(), spec = openApi(), mcp = toolsList(), a2a = card();
  assert.equal(c.services.length, 15);
  assert.deepEqual(c.price, price());
  assert.equal(c.prepaid.amount_usd, '1.00');
  assert.equal(c.prepaid.successful_units, 1000);
  assert.deepEqual(c.premium_services, []);
  assert.deepEqual(c.services.map(s => s.id), SERVICES.map(d => d.route));
  assert.deepEqual(Object.keys(spec.paths), SERVICES.map(d => '/' + d.route));
  assert.deepEqual(mcp.tools.map(t => t.name), SERVICES.map(toolName));
  assert.deepEqual(a2a.skills.map(s => s.id), SERVICES.map(toolName));
  for (const [i, d] of SERVICES.entries()) {
    const s = c.services[i], op = spec.paths['/' + d.route].post, tool = mcp.tools[i];
    assert.equal(s.endpoint, BASE + '/' + d.route);
    assert.equal(s.stable_id, d.id);
    assert.equal(s.pricing.unit_amount_atomic, '1000');
    assert.equal(s.pricing.max_units, d.route === 'batch' ? BATCH_LIMIT : 1);
    assert.equal(s.pricing.billing_unit, d.route === 'batch' ? 'fact' : 'operation');
    assert.deepEqual(s.input_schema, op.requestBody.content['application/json'].schema);
    assert.deepEqual(s.example, op.requestBody.content['application/json'].example);
    assert.deepEqual(s.output_schema, op.responses['200'].content['application/json'].schema);
    assert.deepEqual(s.output_schema.required, ['result', 'receipt']);
    assert.deepEqual(op['x-x402'], price());
    assert.deepEqual(tool._meta['xguard/payment'], price());
    assert.deepEqual(op['x-xguard-service'], tool._meta['xguard/service']);
    assert.equal(s.payment.quote_status, 402);
    assert.equal(s.payment.requirements_header, 'Payment-Required');
    assert.equal(s.evidence.verification_key, BASE + '/proof-key');
  }
});

test('branded landing links live routes, preserves prepaid checkout and locks its static styles', async () => {
  const response = landing(), page = await response.text();
  assert.equal(response.status, 200);
  assert.match(page, /<h1>Intelligence Infrastructure for Autonomous AI Agents\.<\/h1>/);
  assert.match(page, /Prepaid checkout · USD 1 for 1,000 operations/);
  for (const path of ['/install','/catalog','/openapi.json','/.well-known/agent-card.json','/proof-key'])
    assert.ok(page.includes(BASE + path));
  assert.doesNotMatch(page, /\/api\/paid\/v1\/extract|<script|unsafe-inline/);
  const style = page.match(/<style>([\s\S]*?)<\/style>/)[1];
  const digest = createHash('sha256').update(style).digest('base64');
  const csp = response.headers.get('content-security-policy');
  assert.ok(csp.includes("style-src 'sha256-" + digest + "'"));
  assert.match(csp, /frame-ancestors 'none'/);
});

test('x402 seller manifest advertises fixed-price same-origin services without exposing facilitator settings', async () => {
  const env={XGUARD_PAYMENT_ENVIRONMENT:'production',XGUARD_TREASURY_USDC_ADDRESS:'0x1111111111111111111111111111111111111111',
    XGUARD_PAID_FACILITATOR:'https://facilitator.invalid',XGUARD_INFRASTRUCTURE_COST_BUDGET_USD_MICROS:'100',XGUARD_PAYMENT_COST_BUDGET_USD_MICROS:'0'};
  const get=(host,options)=>intelligenceSurface(new Request(host+'/.well-known/x402'),options,{}).then(r=>r.json());
  const indexed=await get('https://api.xguardgate.com',env);
  assert.equal(indexed.services,BASE+'/catalog');
  assert.deepEqual(indexed.resources.map(r=>r.resource),SERVICES.filter(d=>d.route!=='batch').map(d=>BASE+'/'+d.route));
  for (const r of indexed.resources) {
    assert.equal(r.method,'POST');
    assert.equal(r.accepts[0].payTo,env.XGUARD_TREASURY_USDC_ADDRESS);
    assert.equal(r.accepts[0].amount,'1000');
  }
  assert.doesNotMatch(JSON.stringify(indexed),/facilitator\.invalid/);
  assert.deepEqual((await get('https://api.xguardgate.com',{})).resources,[]);
  assert.equal((await get('https://xguardgate.com',env)).resources,undefined);
});
