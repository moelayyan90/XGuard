import { BASE, BATCH_LIMIT, SERVICES, price } from './catalog.js';
export const ROOT = '/api/intelligence/v1';
export const TITLE = 'XGuard Paid Intelligence';
const NETWORK_TITLE = 'XGuard Intelligence Execution Network';
const SITE = 'https://xguardgate.com';
export const LIVE_FACTS_GUIDE = '/guides/live-facts-x402';
const liveFactsGuideURL = SITE + LIVE_FACTS_GUIDE;
const SERVICE_VERSION = '1.0.0';
export const MCP = BASE + '/mcp', A2A = BASE + '/a2a';
export const toolName = d => 'xguard.' + d.route.replaceAll('-','_');
const resultEnvelope = {
  type:'object', required:['result','receipt'],
  properties:{result:{description:'Operation-specific structured result and available evidence.'},receipt:{type:'object',description:'Signed receipt. Format depends on the payment method.'}},
};
const evidence = {
  receipt:'signed', verification_key:BASE+'/proof-key',
  scope:'Integrity verification does not independently prove every source claim.',
};
const servicePricing = d => ({
  ...price(),
  billing_unit:d.route === 'batch' ? 'fact' : 'operation',
  unit_amount_atomic:d.amount,
  total_formula:d.route === 'batch' ? 'unit_amount_atomic * facts.length' : 'unit_amount_atomic',
  min_units:1,
  max_units:d.route === 'batch' ? BATCH_LIMIT : 1,
});
const paymentMetadata = {
  quote_status:402,
  requirements_header:'Payment-Required',
  authorization_header:'Payment-Signature',
  quote_header:'X-XGuard-Quote',
  idempotency_header:'Idempotency-Key',
  settlement_header:'Payment-Response',
  buyer_budget:{ optional:true, input_field:'max_amount_atomic', schema:{type:'string',pattern:'^[0-9]{1,12}$'} },
};
const serviceMetadata = d => ({
  stable_id:d.id, version:SERVICE_VERSION, pricing:servicePricing(d), payment:paymentMetadata,
  limits:{request_body_max_bytes:24000, units_per_request:servicePricing(d).max_units},
  evidence, transports:['https','mcp','a2a'],
});
export function catalog() {
  return { name:TITLE, product_name:NETWORK_TITLE, version:SERVICE_VERSION, premium_services:[], price:price(),
    services:SERVICES.map(d => ({ id:d.route, name:d.name, description:d.description, method:'POST', endpoint:BASE+'/'+d.route,
      input_schema:d.schema, example:d.example, output_schema:resultEnvelope, ...serviceMetadata(d) })),
    payment:{ protocol:'x402 v2 exact', network:'eip155:8453', asset:'USDC', first_request:'POST the input. Preserve Idempotency-Key and X-XGuard-Quote from HTTP 402.', retry:'Sign the exact requirements and retry the identical operation with Payment-Signature. Recover a pending result with the original quote.', recovery:BASE+'/results/{payment_identifier}', public_key:BASE+'/proof-key' },
    prepaid:{checkout:'https://xguardgate.com/checkout',readiness:'https://xguardgate.com/v1/prepaid/config',amount_usd:'1.00',successful_units:1000,
      operation_headers:['X-XGuard-Prepaid-Order','X-XGuard-Checkout-Token','Idempotency-Key'],result_recovery:'Repeat the same operation with the same credentials and key within 30 days.'},
    existing_witness_agreement:{origin:'gblin.digital/receipts-log',scope:'Previously agreed C2SP witnessing. A new paid rate requires the partner’s acceptance.',discussion:'https://github.com/moelayyan90/XGuard/issues/211'},
    transports:{ mcp:MCP, a2a:A2A, openapi:BASE+'/openapi.json', setup:BASE+'/install' } };
}
export function connections() {
  const name = 'xguard-intelligence';
  return { mcp:MCP, a2a_agent_card:BASE+'/.well-known/agent-card.json', openapi:BASE+'/openapi.json',
    codex:'codex mcp add '+name+' --url '+MCP,
    claude_code:'claude mcp add --transport http '+name+' '+MCP,
    gemini_cli:'gemini mcp add --transport http '+name+' '+MCP,
    vscode:{ servers:{[name]:{type:'http',url:MCP}} }, cursor:{ mcpServers:{[name]:{url:MCP}} },
    chatgpt:{transport:'remote MCP',url:MCP,setup:'Add the URL through the custom app settings available in your workspace.'},
    github_action:'moelayyan90/XGuard/integrations/intelligence',
    buyer:'https://github.com/moelayyan90/XGuard/tree/main/integrations/intelligence',
    prepaid_checkout:'https://xguardgate.com/checkout',
    payment:'Discovery needs no signature. Paid calls require an x402-capable buyer and an explicit spending policy. Client setup alone does not authorize spending.' };
}
export function openApi() {
  const header = {schema:{type:'string'}};
  const responses = {
    '200':{description:'Result with signed receipt. An x402 purchase includes Payment-Response; a prepaid purchase includes remaining_units.',
      headers:{'Payment-Response':header},content:{'application/json':{schema:resultEnvelope}}},
    '400':{description:'Invalid input, budget, or idempotency key.'},
    '402':{description:'Payment required or rejected',headers:{'Payment-Required':header,'X-XGuard-Quote':header,'Idempotency-Key':header}},
    '413':{description:'Request exceeds the body size limit.'},
    '415':{description:'Expected JSON content.'},
    '503':{description:'Unavailable or settlement pending. Use the original recovery credentials.'},
  };
  return { openapi:'3.1.0', info:{title:TITLE,version:SERVICE_VERSION}, servers:[{url:BASE}], paths:Object.fromEntries(SERVICES.map(d => ['/'+d.route,{post:{operationId:d.id.replaceAll('-','_'),summary:d.name,description:d.description,parameters:[
    {in:'header',name:'Idempotency-Key',schema:{type:'string',minLength:8,maxLength:128}},{in:'header',name:'Payment-Signature',schema:{type:'string'}},{in:'header',name:'X-XGuard-Quote',schema:{type:'string'}},
    {in:'header',name:'X-XGuard-Prepaid-Order',description:'Funded pack order ID, used with its private checkout token and Idempotency-Key.',schema:{type:'string'}},
    {in:'header',name:'X-XGuard-Checkout-Token',description:'Private prepaid credential. Keep it out of URLs and logs.',schema:{type:'string'}}],
    requestBody:{required:true,content:{'application/json':{schema:d.schema,example:d.example}}},responses,'x-x402':price(),'x-xguard-service':serviceMetadata(d)}}])) };
}
export function card() {
  return { name:TITLE, description:'Evidence-backed technical decisions, priced per successful operation.', version:'1.0.0',
    provider:{organization:'XGuard',url:'https://xguardgate.com'}, documentationUrl:BASE+'/catalog', supportedInterfaces:[{url:A2A,protocolBinding:'JSONRPC',protocolVersion:'1.0'}],
    capabilities:{streaming:false,pushNotifications:false,extendedAgentCard:false}, defaultInputModes:['application/json'],defaultOutputModes:['application/json'],
    skills:SERVICES.map(d => ({id:toolName(d),name:d.name,description:d.description,tags:['paid','x402'],inputModes:['application/json'],outputModes:['application/json']})) };
}
export function toolsList() {
  return {tools:SERVICES.map(d => ({ name:toolName(d),title:d.name,description:d.description + ' USD 0.001 per atomic result.',inputSchema:{type:'object',...d.schema},
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true},_meta:{'xguard/payment':price(),'xguard/service':serviceMetadata(d)} }))};
}
const styles = `
:root{font:16px/1.55 system-ui,sans-serif;color:#172522;background:#f6f8f6}
*{box-sizing:border-box}body{margin:0}a{color:#12504b;text-underline-offset:.24em}
a:focus-visible{outline:3px solid #12504b;outline-offset:4px}header,main,footer{max-width:68rem;margin:auto;padding:1.5rem clamp(1rem,5vw,4rem)}
header{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap}nav,.actions{display:flex;flex-wrap:wrap;gap:.6rem 1rem}
.brand{font-size:1.2rem;font-weight:760;color:inherit}.hero{padding:clamp(2rem,7vw,5rem) 0}
.level{font-size:.9rem;font-weight:700;letter-spacing:.04em;color:#12504b}h1{font-size:clamp(2.15rem,6vw,4.4rem);line-height:1.05;letter-spacing:-.04em;max-width:14ch;margin:.5rem 0 1rem}
.lead{max-width:42ch;font-size:1.15rem}.actions a{font-weight:700;padding:.65rem .8rem;border:1px solid #12504b;border-radius:.35rem}.actions .primary{color:#fff;background:#12504b}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.75rem;margin-bottom:1.5rem}.cards article{background:#fff;border:1px solid #d0ddd5;padding:1rem;border-radius:.5rem}
h2,h3{margin:0 0 .4rem}.cards p{margin:0}footer{border-top:1px solid #d0ddd5}pre{white-space:pre-wrap;overflow-wrap:anywhere}
`;
const publicPageHeaders = {'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; style-src 'sha256-bADjAC9w4Jz3ijnQfdn0sX5ytGjPh+7EUSlodAkdT/I='; base-uri 'none'; frame-ancestors 'none'"};
const escape = value => String(value).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
export function landing() {
  const cards = SERVICES.map(d => `<article><h3>${escape(d.name)}</h3><p>${escape(d.description)}</p></article>`).join('');
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${NETWORK_TITLE} | Live Facts API, MCP &amp; x402</title><meta name="description" content="Find software facts with primary sources and verification times. Connect an AI agent via MCP, A2A or HTTP with pay-per-use pricing."><link rel="canonical" href="${SITE}/"><style>${styles}</style></head>
<body><header><a class="brand" href="https://xguardgate.com/">XGuard</a><nav aria-label="Primary"><a href="#services">Services</a><a href="#pricing">Pricing</a><a href="${liveFactsGuideURL}">Live Facts quickstart</a><a href="${BASE}/install">Agent setup</a></nav></header>
<main><section class="hero"><p class="level">Intelligence Execution Network</p><h1>Intelligence Infrastructure for Autonomous AI Agents.</h1>
<p class="lead">Discover, purchase, and execute evidence-backed intelligence through one machine-native network.</p>
<div class="actions"><a class="primary" href="#services">Explore Intelligence Services</a><a href="${BASE}/install">Connect Your Agent</a><a href="${BASE}/openapi.json">View API Documentation</a></div></section>
<section aria-labelledby="services"><h2 id="services">Intelligence services</h2><p><a href="${BASE}/catalog">Machine-readable service catalog and payment instructions</a></p><div class="cards">${cards}</div></section>
<section aria-labelledby="pricing"><h2 id="pricing">Pricing</h2><p>USD 0.001 per successful atomic operation. A batch of 100 costs USD 0.100. Agents can pay in USDC on Base. Discovery is free. No subscription.</p>
<p><a href="https://xguardgate.com/checkout">Prepaid checkout · USD 1 for 1,000 operations</a> · <a href="https://xguardgate.com/v1/prepaid/config">Check prepaid availability</a></p></section></main>
<footer><nav aria-label="Developer resources"><a href="${MCP}">MCP</a><a href="${BASE}/.well-known/agent-card.json">A2A Agent Card</a><a href="${BASE}/openapi.json">OpenAPI</a><a href="${BASE}/proof-key">Receipt verification key</a></nav></footer></body></html>`,
  {headers:publicPageHeaders});
}

export function liveFactsGuide() {
  const endpoint = BASE + '/facts';
  const title = 'Check the latest React version with Live Facts and x402';
  const preview = [
    "curl -i '" + endpoint + "'",
    "  -H 'Content-Type: application/json'",
    "  --data '{\"fact\":\"npm/react/latest-version\"}'"
  ].join(' ');
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | XGuard</title>
<meta name="description" content="A working HTTP 402 price-check example for npm package facts, with an MCP setup and payment instructions. No payment is made in the example."><link rel="canonical" href="${liveFactsGuideURL}"><style>${styles}</style></head>
<body><header><a class="brand" href="${SITE}/">XGuard</a><nav aria-label="Primary"><a href="${SITE}/#services">Services</a><a href="${BASE}/install">Agent setup</a></nav></header>
<main><article><h1>${title}</h1><p>Live Facts gives an agent a recorded primary-source observation, with its verification time, age and confidence. It is not a promise of a new registry fetch on every call.</p>
<h2>1. Check the price without paying</h2><p>Run the unsigned command below. It requests payment terms only and neither settles a payment nor returns the paid result.</p>
<pre>${escape(preview)}</pre>
<h2>2. Authorize a result only if you want it</h2><p>Live Facts costs $0.001 per successful operation. Use an x402 v2 buyer for USDC on Base. Keep the returned Idempotency-Key and X-XGuard-Quote and send the same request body on retry with the supported payment headers. Configure a budget first. For the complete contract, read the <a href="${BASE}/openapi.json">OpenAPI document</a>.</p>
<h2>3. Connect from an agent</h2><p>The <a href="${BASE}/install">agent setup</a> lists the supported endpoints and client commands. Connecting an MCP client does not itself authorize purchases.</p>
<p><a href="${BASE}/catalog">View the live service catalog</a></p></article></main></body></html>`, {headers:publicPageHeaders});
}
