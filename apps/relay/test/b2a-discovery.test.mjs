import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { BASE, BATCH_LIMIT, SERVICES, price } from '../src/intelligence/catalog.js';
import { card, catalog, landing, LIVE_FACTS_GUIDE, openApi, toolName, toolsList } from '../src/intelligence/discovery.js';
import { intelligenceSurface } from '../src/intelligence/surface.js';

test('additive discovery metadata mirrors only executable paid-only service contracts', () => {
  const c = catalog(), spec = openApi(), mcp = toolsList(), a2a = card();
  assert.equal(c.services.length, 15);
  assert.deepEqual(c.price, price());
  assert.equal(c.prepaid.amount_usd, '1.00');
  assert.equal(c.prepaid.successful_units, 1000);
  assert.deepEqual(c.premium_services, []);
  assert.deepEqual(c.services.map(s => s.id), SERVICES.map(d => d.route));
  assert.deepEqual(Object.keys(spec.paths).filter(path=>!path.startsWith("/v2/")), SERVICES.map(d => '/' + d.route));
  assert.deepEqual(mcp.tools.map(t => t.name), SERVICES.map(toolName).concat('pre_action_clearance','check_trust_index','verify_receipt','generate_audit_brief'));
  assert.deepEqual(a2a.skills.map(s => s.id), SERVICES.map(toolName).concat('pre_action_clearance','check_trust_index','verify_receipt','generate_audit_brief'));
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
  assert.match(page, /<h1 id="brand" class="wordmark">XGUARD<\/h1>/);
  assert.match(page, /Prepaid checkout · USD 1 for 1,000 operations/);
  for (const path of ['/install','/catalog','/openapi.json','/.well-known/agent-card.json','/proof-key'])
    assert.ok(page.includes(BASE + path));
  assert.doesNotMatch(page, /\/api\/paid\/v1\/extract|<script(?! type="application\/ld\+json">)|unsafe-inline/);
  const style = page.match(/<style>([\s\S]*?)<\/style>/)[1];
  const digest = createHash('sha256').update(style).digest('base64');
  const csp = response.headers.get('content-security-policy');
  assert.ok(csp.includes("style-src 'sha256-" + digest + "'"));
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /img-src 'self'/);
  for (const illustration of ['orange-sculpture','violet-backdrop'])
    assert.ok(page.includes('/assets/xguard-' + illustration + '.webp'));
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

test('anonymous fixed-price probes expose prices without generating a payable quote', async () => {
  // No signer, facilitator client, proof authority, or durable storage is bound.
  const env = {XGUARD_PAYMENT_ENVIRONMENT:'production',XGUARD_TREASURY_USDC_ADDRESS:'0x1111111111111111111111111111111111111111',
    XGUARD_PAID_FACILITATOR:'https://facilitator.invalid',XGUARD_INFRASTRUCTURE_COST_BUDGET_USD_MICROS:'100',XGUARD_PAYMENT_COST_BUDGET_USD_MICROS:'0'};
  const send = (url, body, headers={}, vars=env) => intelligenceSurface(new Request(url,{
    method:'POST',...(body === undefined ? {} : {body}),headers,
  }),vars,{});
  const json = {'content-type':'application/json'};
  const endpoint = BASE+'/facts';
  const catalog = await (await intelligenceSurface(new Request(new URL(BASE).origin+'/.well-known/x402'),env,{})).json();
  for (const item of catalog.resources) {
    for (const body of [undefined,'{}']) {
      const r = await send(item.resource,body,body === undefined ? {} : json);
      assert.equal(r.status,402,item.resource);
      assert.equal(r.headers.get('x-xguard-quote'),null);
      assert.equal(r.headers.get('idempotency-key'),null);
      assert.equal(r.headers.get('payment-response'),null);
      assert.equal(r.headers.get('cache-control'),'private, no-store');
      const challenge = JSON.parse(Buffer.from(r.headers.get('payment-required'),'base64'));
      assert.equal(challenge.error,'input_required_for_quote');
      assert.equal(challenge.resource.url,item.resource);
      // Allow only public discovery metadata; signed offers and payment identifiers remain forbidden.
      assert.deepEqual(Object.keys(challenge.extensions),['bazaar']);
      assert.equal(challenge.extensions.bazaar.info.input.method,'POST');
      assert.deepEqual(challenge.extensions.bazaar.info.input.body,item.input_example);
      for (const [key,value] of Object.entries(item.accepts[0])) assert.equal(challenge.accepts[0][key],value);
      const data = await r.json();
      assert.equal(data.status,'price_discovery_only');
      assert.equal(data.new_charge,false);
      assert.equal(data.result,undefined);
    }
  }
  for (const h of ['Payment-Signature','X-Payment','Authorization','X-XGuard-Quote','Idempotency-Key',
    'X-XGuard-Prepaid-Order','X-XGuard-Checkout-Token','X-XGuard-Credit']) {
    const r = await send(endpoint,'{}',{...json,[h]:'not-a-payment'});
    assert.equal(r.status,400,h);
    assert.equal(r.headers.get('payment-required'),null,h);
  }
  for (const body of ['{','[]','null','{"unknown":1}','{"fact":"a","fact":"b"}'])
    assert.equal((await send(endpoint,body,json)).status,400,body);
  assert.equal((await send(endpoint,JSON.stringify({fact:'npm/react/latest-version',max_amount_atomic:'999'}),json)).status,400);
  assert.equal((await send(endpoint,'{}',{'content-type':'text/plain'})).status,415);
  assert.equal((await send(endpoint,' '.repeat(24001),json)).status,413);
  assert.equal((await send(BASE+'/batch','{}',json)).status,400);
  assert.equal((await send(endpoint+'?a=b','{}',json)).status,400);
  assert.equal((await send(endpoint.replace('api.xguardgate.com','xguardgate.com'),'{}',json)).status,400);
  assert.equal((await send(endpoint,'{}',json,{})).status,503);
});

test('organic search routes lead to the canonical guide without changing discovery or API methods', async () => {
  const host = 'https://xguardgate.com';
  const guide = host + LIVE_FACTS_GUIDE;
  const get = url => intelligenceSurface(new Request(url),{},{});
  const response = await get(guide);
  assert.equal(response.status,200);
  const html = await response.text();
  assert.ok(html.includes('<link rel="canonical" href="' + guide + '">'));
  assert.ok(html.includes(BASE+'/facts'));
  assert.match(html,/npm\/react\/latest-version/);
  assert.doesNotMatch(html,/<script|unsafe-inline/);
  const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.ok(response.headers.get('content-security-policy').includes(createHash('sha256').update(style).digest('base64')));
  assert.ok((await (await get(host+'/')).text()).includes(guide));
  assert.ok((await (await get(host+'/sitemap.xml')).text()).includes('<loc>'+guide+'</loc>'));
  for (const [url,target] of [
    [host+'/network/docs',guide],
    [host+'/network',host+'/#services'],
    [host+'/action/pricing',host+'/#pricing'],
    ['https://api.xguardgate.com'+LIVE_FACTS_GUIDE,guide]
  ]) {
    const redirect = await get(url);
    assert.equal(redirect.status,308);
    assert.equal(redirect.headers.get('location'),target);
  }
  const install = await get(host+'/install');
  assert.equal((await install.json()).mcp, BASE+'/mcp');
  const post = await intelligenceSurface(new Request(host+LIVE_FACTS_GUIDE,{method:'POST'}),{},{});
  assert.notEqual(post.status,308);
});

test('front page illustrations are routed as same-origin WebP without enabling API calls', async () => {
  for (const filename of ['orange-sculpture','violet-backdrop']) {
    const url = 'https://xguardgate.com/assets/xguard-' + filename + '.webp';
    const get = await intelligenceSurface(new Request(url),{},{});
    assert.equal(get.status,200);
    assert.equal(get.headers.get('content-type'),'image/webp');
    const bytes = Buffer.from(await get.arrayBuffer());
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.toString('ascii',8,12),'WEBP');
    assert.ok(bytes.length < 30000);
    const head = await intelligenceSurface(new Request(url,{method:'HEAD'}),{},{});
    assert.equal(head.status,200);
    assert.equal(head.body,null);
    const post = await intelligenceSurface(new Request(url,{method:'POST'}),{},{});
    assert.notEqual(post.status,200);
  }
});
