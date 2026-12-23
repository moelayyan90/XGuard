import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare,convertV4MiniflareOptions } from 'miniflare';
import { decodePaymentRequiredHeader,encodePaymentSignatureHeader } from '@x402/core/http';
import { Client,StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Message } from '@a2a-js/sdk';
import { ClientFactory,ClientFactoryOptions,DefaultAgentCardResolver,JsonRpcTransportFactory } from '@a2a-js/sdk/client';
import { checkProduction } from '../../../scripts/paid-intelligence-production.mjs';
import { SERVICES } from '../src/intelligence/catalog.js';
const relay=fileURLToPath(new URL('../',import.meta.url)), bundle=resolve(relay,'../../.live-build/paid-only/paid-only-entry.js');
execFileSync(process.execPath,[resolve(relay,'node_modules/wrangler/bin/wrangler.js'),'deploy','src/paid-only-entry.js','--config','wrangler.live-local.jsonc','--dry-run','--outdir',dirname(bundle)],{cwd:relay,env:{...process.env,WRANGLER_SEND_METRICS:'false'},stdio:'pipe'});
const origin='https://api.xguardgate.com',root=origin+'/api/intelligence/v1';
const payTo='0x8e526ba9b0b348c1b6935176719d7acf0225aabf';
const ns={LIVE_CONTROL:{className:'LiveControl',useSQLite:true},PAID_GATEWAY:{className:'PaidGatewayState',useSQLite:true},PROOF_AUTHORITY:{className:'ProofAuthority',useSQLite:true}};
let outside=0;
const mf=new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',port:0,workers:[{
  name:'paid-only-runtime',modules:true,modulesRoot:dirname(bundle),scriptPath:bundle,compatibilityDate:'2026-08-25',compatibilityFlags:['nodejs_compat'],
  serviceBindings:{XGUARD_SETTLEMENT: async req=>{
    if(req.headers.has('authorization')) return Response.json({error:'lemon_license_not_authorized'},{status:402});
    return Response.json({error:'payment_required'},{status:402,headers:{'payment-required':btoa(JSON.stringify({accepts:[{amount:'1000'}]}))}});
  }},
  bindings:{CF_VERSION_METADATA:{id:'a1234567-bcde-4567-abcd-123456789abc',tag:'git-123456789abc'},LIVE_ADMIN_KEY:'isolated-contract-check-credential',XGUARD_PAYMENT_ENVIRONMENT:'production',XGUARD_PAID_FACILITATOR:'https://unreachable.invalid',XGUARD_TREASURY_USDC_ADDRESS:payTo,XGUARD_INFRASTRUCTURE_COST_BUDGET_USD_MICROS:'100',XGUARD_PAYMENT_COST_BUDGET_USD_MICROS:'0'},durableObjects:ns,
  outboundService:async()=>{outside++;throw new Error('All external requests disabled during these contract checks');},
}]}));
const fetcher=async(url,init)=>mf.dispatchFetch(url instanceof Request?url.url:String(url),init);
const headers={'content-type':'application/json','x-xguard-traffic-class':'synthetic'};
try {
  await mf.ready;
  const bound=await mf.getWorker('paid-only-runtime');
  assert.equal((await bound.readSettlementFact('all-records')).status,400);
  assert.equal((await fetcher(origin+'/readSettlementFact')).status,404);
  assert.equal((await fetcher('https://xguard-origin.internal/fact/npm/react/latest-version')).status,421);
  const docs={openapi:'3.1.0',paths:{}};
  for(const d of SERVICES) {
    const q=d.route==='breaking-changes'?{before:docs,after:docs}:d.route==='evidence'?{entity:'npm/react',observation:'immutable-record'}:d.example;
    const r=await fetcher(root+'/'+d.route,{method:'POST',headers,body:JSON.stringify(q)});
    assert.equal(r.status,402,d.route+' '+(r.status!==402?await r.text():''));
    const offer=decodePaymentRequiredHeader(r.headers.get('payment-required')); assert.equal(offer.accepts[0].amount,'1000');assert.equal(offer.accepts[0].payTo.toLowerCase(),payTo);
    assert.ok(r.headers.get('x-xguard-quote'));assert.equal(offer.resource.url,root+'/'+d.route);assert.ok(!('result' in offer));
  }
  const first=await fetcher(root+'/batch',{method:'POST',headers,body:JSON.stringify({facts:Array(100).fill('npm/react/latest-version')})});
  assert.equal(first.status,402);assert.equal(decodePaymentRequiredHeader(first.headers.get('payment-required')).accepts[0].amount,'100000');
  const head=await fetcher(origin+'/fact/npm/react/latest-version',{method:'HEAD',headers});
  assert.equal(head.status,402);assert.equal(await head.text(),'');assert.ok(head.headers.get('payment-required'));
  for (const path of ['/live/npm/react','/history/npm/react','/changes/npm/react','/evidence/npm/react/a1']) {
    const response=await fetcher(origin+path,{method:'HEAD',headers});
    assert.equal(response.status,402,path);
    assert.equal(decodePaymentRequiredHeader(response.headers.get('payment-required')).accepts[0].amount,'1000');
    assert.equal(await response.text(),'');
  }
  const catalog=await (await fetcher(root+'/catalog',{headers})).json();
  if(catalog.new_payments_enabled) {
    const invalid=await fetcher(root+'/facts',{method:'POST',headers:{...headers,'idempotency-key':'invalid-payment-check','payment-signature':'bad'},body:JSON.stringify({fact:'npm/react/latest-version'})});
    assert.equal(invalid.status,402);
    assert.equal((await invalid.json()).result,undefined);
  }
  if (catalog.new_payments_enabled) {
    const endpoint=root+'/facts', input={fact:'npm/react/latest-version'};
    // Keep extra contract checks in their own Workerd fixture rate bucket.
    const call=(body,extra={})=>fetcher(endpoint,{method:'POST',headers:{...headers,'cf-connecting-ip':'192.0.2.44',...extra},body:JSON.stringify(body)});
    const r=await call(input);
    const offer=decodePaymentRequiredHeader(r.headers.get('payment-required'));
    const validQuote=offer.extensions.xguard.quote;
    assert.ok(validQuote);
    const placeholder=encodePaymentSignatureHeader({x402Version:2,accepted:offer.accepts[0],resource:offer.resource,payload:{},extensions:offer.extensions});
    // A structurally incomplete payment intentionally cannot settle. Reaching
    // the existing payment payload gate proves the signed request key was restored.
    const compatible=await call(input,{'payment-signature':placeholder});
    assert.equal(compatible.status,402);
    assert.equal((await compatible.json()).error_code,'payment_payload_invalid');
    assert.equal(compatible.headers.get('payment-response'),null);
    const rebound=await call({fact:'npm/vite/latest-version'},{'payment-signature':placeholder});
    assert.equal(rebound.status,402);
    assert.equal((await rebound.json()).error_code,'quote_invalid');
    const explicit=await call(input,{'idempotency-key':'caller-chosen-key'});
    const custom=decodePaymentRequiredHeader(explicit.headers.get('payment-required'));
    const withoutKey=await call(input,{'payment-signature':encodePaymentSignatureHeader({x402Version:2,accepted:custom.accepts[0],resource:custom.resource,payload:{},extensions:custom.extensions})});
    assert.equal((await withoutKey.json()).error_code,'quote_invalid');
    const missingQuote=await call(input,{'payment-signature':encodePaymentSignatureHeader({x402Version:2,accepted:offer.accepts[0],resource:offer.resource,payload:{}})});
    assert.equal((await missingQuote.json()).error_code,'quote_required');
    const prepaid=await call(input,{'x-xguard-prepaid-order':'fixture'});
    assert.equal(prepaid.status,400);
    assert.equal((await prepaid.json()).error,'idempotency_key_required');
  }
  const mcp=new Client({name:'intelligence-sdk-check',version:'1.0.0'},{versionNegotiation:{mode:'auto'}});
  await mcp.connect(new StreamableHTTPClientTransport(new URL(origin+'/mcp'),{fetch:fetcher}));
  try { const list=await mcp.listTools();assert.equal(list.tools.length,SERVICES.length+4); } finally {await mcp.close();}
  const factory=new ClientFactory(ClientFactoryOptions.createFrom(ClientFactoryOptions.default,{cardResolver:new DefaultAgentCardResolver({fetchImpl:fetcher}),transports:[new JsonRpcTransportFactory({fetchImpl:fetcher})],preferredTransports:['JSONRPC']}));
  const agent=await factory.createFromUrl(origin);
  const message=await agent.sendMessage({message:Message.fromJSON({messageId:crypto.randomUUID(),role:'ROLE_USER',parts:[{data:{action:'xguard.discover'}}]})});
  assert.ok(message);
  await checkProduction({tag:'git-123456789abc',full:true,fetchImpl:fetcher,credential:async()=>'isolated-contract-check-credential'});
  assert.equal(outside,0,'Quoting and discovery must never contact payment, data or other third parties.');
  console.log(JSON.stringify({services_challenged:SERVICES.length,batch_units:100,batch_atomic:'100000',mcp_sdk:true,a2a_sdk:true,external_calls:outside}));
} finally {await mf.dispose();}
