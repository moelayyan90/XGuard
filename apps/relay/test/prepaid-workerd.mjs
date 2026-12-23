import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { parseHTML } from 'linkedom';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response as MockResponse } from 'miniflare';
import { PAYPAL_RECEIVER } from '../src/action/paypal.js';

const dir = await mkdtemp(join(tmpdir(), 'xguard-prepaid-test-'));
const src = fileURLToPath(new URL('../src/', import.meta.url));
const file = join(dir, 'worker.mjs');
const source = `
import { intelligenceSurface } from './intelligence/surface.js';
import { PaidGatewayState } from './paid-agent-entry.js';
export { ProofAuthority } from './paid-agent-entry.js';
export class TestGateway extends PaidGatewayState {
  async fetch(req) {
    if (new URL(req.url).pathname === '/fixture/alarm') { await this.alarm(); return new Response('ok'); }
    return super.fetch(req);
  }
}
export class TestShard {
  async fetch(req) {
    const q = await req.json(), id = 'npm/react/latest-version';
    const fact = { id, verification:'VERIFIED', verified_at:new Date().toISOString(), max_age_seconds:60,
      current_value:'fixture-version', source_url:'https://example.test/react', source_hash:'a'.repeat(64) };
    if (q.op === 'paid-read') return Response.json(q.facts.map(k=>k===id?{id,fact}:{id:k}));
    return Response.json(q.id===id?{fact,history:[]}:{});
  }
}
export default { fetch: (req,env,ctx) => intelligenceSurface(req,env,ctx) };
`;
await build({ stdin:{resolveDir:src,contents:source},bundle:true,minify:true,format:'esm',platform:'node',external:['node:*','cloudflare:*'],target:'es2023',outfile:file,
  plugins:[{name:'isolated-prepaid-writer',setup(builder){builder.onLoad({filter:/deployment-state.json$/},async({path})=>{
    const state=JSON.parse(await readFile(path,'utf8'));
    return {loader:'json',contents:JSON.stringify({...state,payment_state_version:8,payment_state_write_version:8})};
  });}}] });
let order, creates=0, captures=0, verifications=0;
const mf=new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',port:0,workers:[{
  name:'prepaid-fixture',modules:true,modulesRoot:dirname(file),scriptPath:file,compatibilityDate:'2026-08-25',compatibilityFlags:['nodejs_compat'],
  durableObjects:{PAID_GATEWAY:{className:'TestGateway',useSQLite:true},PROOF_AUTHORITY:{className:'ProofAuthority',useSQLite:true},LIVE_SHARDS:{className:'TestShard',useSQLite:true}},
  bindings:{PAYPAL_ENVIRONMENT:'live',PAYPAL_ENABLED:'on',PAYPAL_VERIFIED_EMAIL:PAYPAL_RECEIVER,PAYPAL_MERCHANT_ID:'TESTMERCHANT1',
    PAYPAL_CLIENT_ID:'fixture',PAYPAL_CLIENT_SECRET:'fixture',PAYPAL_WEBHOOK_ID:'fixture'},
  outboundService:async req=>{
    const u=new URL(req.url);
    assert.equal(u.origin,'https://api-m.paypal.com');
    if(u.pathname==='/v1/oauth2/token')return MockResponse.json({access_token:'fixture'});
    if(u.pathname==='/v1/notifications/webhooks/fixture' && req.method==='GET')return MockResponse.json({
      id:'fixture',url:'https://xguardgate.com/v1/checkout/webhooks/paypal',event_types:[{name:'*'}],
    });
    if(u.pathname==='/v1/notifications/verify-webhook-signature'){
      verifications++;return MockResponse.json({verification_status:(await req.json()).transmission_sig==='fixture-signature'?'SUCCESS':'FAILURE'});
    }
    if(u.pathname==='/v2/checkout/orders' && req.method==='POST'){
      creates++;const body=await req.json();assert.equal(body.purchase_units[0].amount.value,'1.00');
      assert.equal(body.payment_source.paypal.experience_context.return_url,'https://xguardgate.com/checkout?paypal=return');
      order={intent:body.intent,id:'FIXTUREORDER1',status:'PAYER_ACTION_REQUIRED',purchase_units:body.purchase_units,
        links:[{rel:'payer-action',method:'GET',href:'https://www.paypal.com/checkoutnow?token=FIXTUREORDER1'}]};
      return MockResponse.json(order);
    }
    if(u.pathname==='/v2/checkout/orders/FIXTUREORDER1' && req.method==='GET')return MockResponse.json(order);
    assert.equal(u.pathname,'/v2/checkout/orders/FIXTUREORDER1/capture');assert.equal(order.status,'APPROVED');captures++;
    order.status='COMPLETED';order.purchase_units[0].payments={captures:[{id:'FIXTURECAPTURE1',status:'COMPLETED',amount:{currency_code:'USD',value:'1.00'},final_capture:true}]};
    return MockResponse.json(order);
  }
}]}));
const site='https://xguardgate.com', token='a'.repeat(64), good='npm/react/latest-version';
const http=(path,body,headers={})=>mf.dispatchFetch(site+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
async function value(response, status=200) {
  const r=await response;const body=await r.json();assert.equal(r.status,status,JSON.stringify(body).slice(0,300));return body;
}
try {
  const cfg=await value(http('/v1/prepaid/config'));assert.deepEqual([cfg.amount_cents,cfg.units,cfg.ready,cfg.merchant_authenticated,cfg.webhook_verified],[100,1000,true,true,true]);assert.equal(creates,0);
  const html=await (await http('/checkout')).text(),js=await (await http('/assets/intelligence-checkout.js')).text();
  const {document}=parseHTML(html);Object.defineProperty(document.getElementById('service'),'value',{get:()=> 'facts'});
  runInNewContext(js,{document,localStorage:{getItem:()=>null},fetch:async()=>Response.json(cfg),URL,location:new URL(site+'/checkout')});
  await new Promise(resolve=>setTimeout(resolve,20));assert.match(document.getElementById('run').textContent,/Buy a USD 1/);
  const sales='/v1/prepaid/orders',h={'x-xguard-checkout-token':token,'idempotency-key':'fixture-order-unique-abc'};
  await value(http(sales,{amount_cents:1},h),400);
  const {order:pack}=await value(http(sales,{},h));assert.equal(pack.amount_cents,100);assert.equal(pack.status,'AWAITING_PAYMENT');assert.match(pack.approval_url,/FIXTUREORDER1/);
  assert.equal((await value(http(sales,{},h))).order.id,pack.id);assert.equal(creates,1);
  const base=sales+'/'+pack.id, auth={'x-xguard-checkout-token':token,'x-xguard-prepaid-order':pack.id};
  const op=(route,input,key,extra)=>http('/api/intelligence/v1/'+route,input,{...auth,'idempotency-key':key,...extra});
  const job=(key)=>op('tools',{task:'fact'},key);
  const balance=()=>value(http(base+'/balance',undefined,h));
  await value(http(base+'/balance',undefined,{'x-xguard-checkout-token':'b'.repeat(64)}),404);
  await value(job('before-funding'),402);await value(http(base+'/capture',{},h));assert.equal(captures,0);
  order.status='APPROVED';await value(http(base+'/capture',{},h));await value(http(base+'/capture',{},h));assert.equal(captures,1);
  const ns=await mf.getDurableObjectNamespace('PAID_GATEWAY');
  await ns.get(ns.idFromName('action-cloud-v1:'+pack.id)).fetch('https://fixture/fixture/alarm');
  assert.equal((await balance()).remaining_units,1000);
  const duplicate=await Promise.all(Array.from({length:5},()=>value(job('repeat-same-key'))));
  assert.equal(duplicate.filter(x=>!x.replayed).length,1);for(const x of duplicate)assert.deepEqual(x.receipt,duplicate[0].receipt);
  assert.equal(duplicate[0].receipt.payload.units,1);assert.equal((await balance()).remaining_units,999);
  assert.deepEqual((await value(http(base+'/operations/repeat-same-key',undefined,h))).receipt,duplicate[0].receipt);
  await value(http(base+'/operations/never-delivered',undefined,h),404);
  await value(http(base+'/operations/repeat-same-key',undefined,{'x-xguard-checkout-token':'b'.repeat(64)}),404);
  await value(op('tools',{task:'diagnosis'},'repeat-same-key'),409);
  await value(op('facts',{fact:'npm/absent/latest-version'},'missing-source'),503);
  await value(op('tools',{task:'fact'},'rail-conflict',{'payment-signature':'invalid'}),400);
  await value(http('/api/intelligence/v1/tools',{task:'fact'},auth),400);
  assert.equal((await balance()).remaining_units,999);
  assert.ok((await value(http('/v2/verify',duplicate[0]))).valid);
  assert.equal((await value(http('/v2/verify',{...duplicate[0],result:{changed:true}}))).valid,false);
  if(process.argv.includes('--with-clearance')){
    const perform=()=>value(http('/v2/clearance',{action:'read',target:'xguard'},{...auth,'idempotency-key':'prepaid-clearance-test'}));
    const v=await perform();assert.equal(v.receipt.payload.units,500);
    assert.equal(v.remaining_units,499);
    assert.ok((await value(http('/v2/verify',v))).valid);
    assert.ok((await value(http('/v2/verify',v.result))).valid);
    assert.ok((await perform()).replayed);assert.equal((await balance()).remaining_units,499);
  }
  const facts=(n,key)=>value(op('batch',{facts:Array(n).fill(good)},key));
  for(let i=0;i<(process.argv.includes('--with-clearance')?4:9);i++)assert.equal((await facts(100,'hundred-facts-'+i)).receipt.payload.units,100);
  await facts(98,'ninety-eight-facts');
  const final=await Promise.all([job('last-unit-first'),job('last-unit-second')]);assert.deepEqual(final.map(r=>r.status).sort(),[200,402]);
  assert.equal((await balance()).remaining_units,0);assert.equal((await value(job('repeat-same-key'))).replayed,true);
  const event={id:'FIXTURE-REFUND',event_type:'PAYMENT.CAPTURE.REFUNDED',resource:{id:'FIXTUREREFUND1',status:'COMPLETED',
    amount:{currency_code:'USD',value:'1.00'},supplementary_data:{related_ids:{order_id:order.id}}}};
  const webhook={'paypal-auth-algo':'SHA256withRSA','paypal-cert-url':'https://api.paypal.com/v1/notifications/certs/fake',
    'paypal-transmission-id':'fixture','paypal-transmission-sig':'fixture-signature','paypal-transmission-time':new Date().toISOString()};
  await value(http('/v1/checkout/webhooks/paypal',event,webhook));assert.equal(verifications,1);
  assert.equal((await balance()).status,'REFUNDED');await value(job('after-refund'),402);
  console.log('Verified isolated checkout, SDK-free browser, capture, receipt, concurrency, recovery, batch prices, exhausted balance and refund. No external payment request.');
} finally { await mf.dispose(); await rm(dir,{recursive:true,force:true}); }
