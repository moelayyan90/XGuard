import {routeTrust,rpcTrust,llms,sitePaths} from '../trust/routes.js';
import {manifest} from '../trust/contracts.js';
import { frontPageIllustration } from './front-page-illustrations.js';
import { registryManifest, mcpServerCard } from '../live/integrations.ts';
import { releaseHealth } from './release-health.js';
import { existingObligation } from './obligations.js';
import { prepaidCheckout, prepaidPurchase } from './prepaid.js';
import { checkoutPage, checkoutScript } from './prepaid-site.js';
import { sourceSpec } from '../live/adapters.ts';
import { canonicalFact } from '../live/paid-data.ts';
import { BASE, SERVICES, routeFor, fits, amountFor, price } from './catalog.js';
import { ROOT, TITLE, MCP, A2A, LIVE_FACTS_GUIDE, catalog, card, connections, openApi, toolsList, landing, liveFactsGuide } from './discovery.js';
import { gatewayConfig, handlePaidWebFetch, livePaidProofKey, paymentRailRequirements, recoverOutcome } from '../paid-agent-entry.js';
import { encodePaymentRequiredHeader } from '@x402/core/http';
import { declareDiscoveryExtension } from '@x402/extensions/bazaar';
import { readPublicJson } from '../core/public-contract.js';
import { ownerRevenue } from './revenue.js';
import { adminIdentity } from '../live/security.ts';
import { glamaOwnershipFetch } from '../glama-ownership.js';
import deployment from '../../deployment-state.json' with { type:'json' };

const isRead = r => ['GET','HEAD'].includes(r.method);
const json = (v,s=200) => Response.json(v,{status:s});
const error = (e,s,more={}) => json({error:e,...more},s);
const prefix = ROOT + '/';
const discoveryPaths = new Set(['/api/paid/v1','/api/paid/v1/catalog','/v1/checkout/catalog','/v1/commerce/catalog','/.well-known/xguard-live.json','/identity','/.well-known/xguard-action-cloud.json']);
const isHost = h => ['xguardgate.com','www.xguardgate.com','api.xguardgate.com'].includes(h);
const id = () => 'xgr_' + crypto.randomUUID().replaceAll('-','');
function paymentDiscovery(env, origin) {
  const result = {trust_gate:manifest,x402Version:2,service_role:'resource_server',pricing:price(),services:BASE+'/catalog'};
  // Index only the same-origin, fixed-price canonical routes. In particular,
  // a batch is not a fixed-price SKU and must not be listed as one.
  if (origin !== new URL(BASE).origin || deployment.payment_state_write_version < 7) return result;
  const resources = SERVICES.filter(d => d.route !== 'batch').flatMap(d => {
    const config = gatewayConfig(env,false,{capability:d.id,query:d.example});
    if (!config.configured) return [];
    return [{resource:config.resource,method:'POST',description:d.description,input_example:d.example,
      accepts:[{scheme:config.rail.scheme,network:config.network,asset:config.asset,amount:config.amount,payTo:config.payTo}]}];
  });
  return {...result,resources};
}
// Public price discovery is not a quote. It cannot produce an offer token,
// touch the ledger, fetch a source, or authorize any execution.
function acceptsPriceProbe(request, url, def) {
  return url.origin === new URL(BASE).origin && url.pathname === prefix + def.route &&
    !url.search && def.route !== 'batch' && deployment.payment_state_write_version >= 7 &&
    !['payment-signature','x-payment','authorization','x-xguard-quote','idempotency-key',
      'x-xguard-prepaid-order','x-xguard-checkout-token','x-xguard-credit'].some(h => request.headers.has(h));
}
function discoveryPrice(env, def) {
  const config = gatewayConfig(env,false,{capability:def.id,query:def.example});
  if (!config.configured) return error('payment_not_configured',503,{new_charge:false});
  const challenge = {
    x402Version:2, error:'input_required_for_quote',
    resource:{url:config.resource,description:def.description,mimeType:'application/json'},
    accepts:[paymentRailRequirements(config)],
    // Publish the same public POST fixture as a payable quote, without issuing a quote.
    extensions:declareDiscoveryExtension({method:'POST',bodyType:'json',input:def.example,inputSchema:def.schema}),
  };
  return Response.json({...challenge, status:'price_discovery_only', new_charge:false,
    input_schema:def.schema, input_example:def.example,
    next:'Submit valid input without a payment signature to get a payable quote. Do not sign this price advertisement.',
  },{status:402,headers:{'payment-required':encodePaymentRequiredHeader(challenge)}});
}
function final(request,res,env) {
  const h = new Headers(res.headers);
  if(env.XGUARD_READ_ONLY_STAGE==='1')h.set('x-robots-tag','noindex, nofollow');
  h.set('cache-control','private, no-store'); h.set('cdn-cache-control','no-store'); h.set('cloudflare-cdn-cache-control','no-store');
  h.set('strict-transport-security','max-age=31536000');
  h.set('permissions-policy','camera=(), microphone=(), geolocation=(), payment=(self)');
  const pathname=new URL(request.url).pathname;
  const cacheable=/^\/(trust-index(\.json|\/[a-z0-9-]+)?|badge\/[a-z0-9-]+\.(svg|json)|llms(-full)?\.txt|(api\/intelligence\/v1\/)?proof-key|\.well-known\/xguard-proof-key\.json)$/;
  if(res.ok && isRead(request) && cacheable.test(pathname)&& !['authorization','cookie','x-xguard-checkout-token','x-xguard-prepaid-order','x-xguard-quote','payment-signature'].some(k=>request.headers.has(k))){
    h.set('cache-control','public, max-age=60');h.set('cdn-cache-control','public, max-age=120');h.set('cloudflare-cdn-cache-control','public, max-age=120');
  }
  // Keep the edge from appending a Web Analytics script that our CSP rejects.
  // In particular, checkout and private forms must not run third-party analytics.
  if (h.get('content-type')?.toLowerCase().startsWith('text/html')) {
    for (const name of ['cache-control','cdn-cache-control','cloudflare-cdn-cache-control'])
      h.append(name,'no-transform');
  }
  h.set('access-control-allow-origin','*'); h.set('access-control-allow-methods','GET, HEAD, POST, OPTIONS');
  h.set('access-control-allow-headers','Content-Type, Accept, X-Guard-Client, Idempotency-Key, Payment-Signature, Authorization, X-XGuard-Credit, X-XGuard-Checkout-Token, X-XGuard-Prepaid-Order, X-XGuard-Quote, MCP-Protocol-Version, A2A-Version');
  h.set('access-control-expose-headers','Payment-Required, Payment-Response, X-XGuard-Quote, X-XGuard-Payment-Identifier, Idempotency-Key, X-XGuard-Worker-Version-Tag, X-XGuard-Intelligence-Writer');
  h.set('x-content-type-options','nosniff'); h.set('referrer-policy','no-referrer');
  if (env.CF_VERSION_METADATA?.tag) h.set('x-xguard-worker-version-tag',env.CF_VERSION_METADATA.tag);
  if (env.CF_VERSION_METADATA?.id) h.set('x-xguard-worker-version-id',env.CF_VERSION_METADATA.id);
  return new Response(request.method === 'HEAD' ? null : res.body,{status:res.status,headers:h});
}
async function read(request) {
  if (!/^application\/(?:json|a2a\+json)(?:;|$)/i.test(request.headers.get('content-type') || '')) throw Object.assign(new Error('json_required'),{status:415});
  const r = await readPublicJson(request,24000);
  if (!('value' in r)) throw Object.assign(new Error(r.error),{status:r.error === 'payload_too_large' ? 413 : 400});
  return r.value;
}
async function purchase(req,env,def,query,transport,providedKey) {
  const { max_amount_atomic: cap, ...body } = query && typeof query === 'object' && !Array.isArray(query) ? query : {};
  if (!fits(def.schema,body)) return error('invalid_operation_input',400,{input_schema:def.schema});
  const sig = req.headers.has('payment-signature');
  const prepaid = req.headers.has('x-xguard-prepaid-order') || req.headers.has('x-xguard-checkout-token');
  if (prepaid && (sig || req.headers.has('x-xguard-credit'))) return error('choose_one_payment_method',400);
  const supplied = req.headers.get('idempotency-key') ?? providedKey;
  // Only the exact canonical Live Facts endpoint supports restoring a server key.
  const useQuoteKey = !prepaid && supplied === undefined && req.method === 'POST' &&
    req.url === BASE+'/facts' && transport === 'intelligence-http' && def.route === 'facts';
  if ((supplied !== undefined && !/^[A-Za-z0-9_-]{8,128}$/.test(supplied)) ||
      ((prepaid || sig && !useQuoteKey) && !supplied)) return error('idempotency_key_required',400);
  const key = supplied || (sig ? undefined : crypto.randomUUID());
  const input = {capability:def.id,query:body,idempotency_key:key};
  if (cap !== undefined && (typeof cap !== 'string' || !/^\d{1,12}$/.test(cap) || BigInt(cap) < BigInt(amountFor(input)))) return error('buyer_budget_too_small',400);
  if (req.method === 'HEAD' && (sig || prepaid)) return error('use_get_or_post_to_receive_result',405);
  if (prepaid) return prepaidPurchase(req,env,input);
  if (sig && deployment.payment_state_write_version < 7) return error('new_payments_pending_reader_rollout',503,{new_charge:false});
  if (req.headers.has('x-xguard-credit')) return error('use_original_receipt_recovery',400);
  const headers = new Headers(req.headers);
  if (key) headers.set('idempotency-key',key);
  const financialRequest = new Request(def.resource || BASE+'/'+def.route,{method:'POST',headers});
  const result = await handlePaidWebFetch(financialRequest,env,id(),{},false,transport,input,{useQuoteKey});
  const responseHeaders = new Headers(result.headers);
  if (key) responseHeaders.set('idempotency-key',key);
  responseHeaders.set('x-xguard-intelligence-writer',deployment.payment_state_write_version >= 7 ? 'enabled' : 'pending');
  const invalidAuthorization = sig && result.status === 400 && ['payment_payload_invalid','quote_invalid','quote_required','quote_expired'].includes((await result.clone().json()).error_code);
  return new Response(result.body,{status:invalidAuthorization ? 402 : result.status,headers:responseHeaders});
}
const rpcError = (id,code,message,status=400,data) => json({jsonrpc:'2.0',id:id??null,error:{code,message,...(data?{data}:{})}},status);
async function protocol(req,env,kind) {
  if (req.method !== 'POST') return error('json_rpc_post_required',405);
  const msg = await read(req);
  if (!msg || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(null,-32600,'Invalid JSON-RPC request');
  const rid = msg.id;
  const modern = kind === 'mcp' && (msg.method === 'server/discover' || req.headers.get('mcp-protocol-version') === '2026-07-28' || msg.params?._meta?.['io.modelcontextprotocol/protocolVersion'] === '2026-07-28');
  const wire = result => modern ? {...result, resultType:'complete', ttlMs:0, cacheScope:'private'} : result;
  const ok = result => json({jsonrpc:'2.0',id:rid,result:wire(result)});
  if (kind === 'mcp' && msg.method === 'notifications/initialized' && rid === undefined) return new Response(null,{status:202});
  if (typeof rid !== 'string' && !Number.isSafeInteger(rid)) return rpcError(null,-32600,'Request ID required');
  let name, args, key;
  if (kind === 'mcp') {
    const versions = ['2025-11-25','2025-06-18','2025-03-26','2026-07-28'];
    const info = {name:'xguard-paid-intelligence',version:'1.0.0'};
    if (msg.method === 'initialize') return ok({protocolVersion:versions.includes(msg.params?.protocolVersion) ? msg.params.protocolVersion : versions[0],capabilities:{tools:{}},serverInfo:info});
    if (msg.method === 'server/discover') return ok({serverInfo:info,supportedVersions:versions,ttlMs:0,cacheScope:'private',capabilities:{tools:{}}});
    if (msg.method === 'ping') return ok({});
    if (msg.method === 'tools/list') return ok(toolsList());
    if (msg.method !== 'tools/call') return rpcError(rid,-32601,'Unsupported method');
    name = msg.params?.name; args = msg.params?.arguments;
  } else {
    if (msg.method !== 'SendMessage') return rpcError(rid,-32601,'Unsupported method');
    const m = msg.params?.message;
    if (m?.role !== 'ROLE_USER' || typeof m.messageId !== 'string' || !Array.isArray(m.parts) || m.parts.length !== 1) return rpcError(rid,-32602,'Expected one user message');
    const data = m.parts[0]?.data;
    if (data?.action === 'xguard.discover') return ok({message:{messageId:crypto.randomUUID(),role:'ROLE_AGENT',parts:[{data:catalog()}]}});
    name = data?.action; key = data?.idempotency_key; args = data?.input ?? (name === 'xguard.fact.get' ? {fact:data.factId} : undefined);
  }
  if (name === 'xguard.fact.get') { name='xguard.facts'; args = {fact:args?.factId || args?.fact}; }
  const d = typeof name === 'string' && name.startsWith('xguard.') && routeFor(name.slice(7).replaceAll('_','-'));
  let extra;
  if(!d) {
    try { extra=await rpcTrust(name,args,req,env,purchase); }
    catch(e){return rpcError(rid,e.status===400?-32602:-32000,e.status===400?'Invalid trust tool input':'Trust tool unavailable',e.status||503);}
  }
  if (!d && !extra) return rpcError(rid,-32602,'Unsupported paid tool');
  const r = extra || await purchase(req,env,d,args,kind === 'mcp' ? 'intelligence-mcp':'intelligence-a2a',key);
  const payload = await r.json(), h = new Headers(r.headers);
  const result = kind === 'mcp' ? {content:[{type:'text',text:JSON.stringify(payload)}],structuredContent:payload} : {message:{messageId:crypto.randomUUID(),role:'ROLE_AGENT',parts:[{data:payload}]}};
  const envelope = r.ok ? {jsonrpc:'2.0',id:rid,result:wire(result)} : {jsonrpc:'2.0',id:rid,error:{code:r.status===402?-32042:-32000,message:r.status===402?'Payment required':'Operation unavailable',data:payload}};
  return new Response(JSON.stringify(envelope),{status:r.status,headers:h});
}
async function dispatch(req,env,ctx,legacy) {
  const url = new URL(req.url), path=url.pathname;
  if (!isHost(url.hostname)) return error('unknown_host',421);
  if (url.protocol !== 'https:' || url.hostname === 'www.xguardgate.com') {
    url.protocol='https:'; if (url.hostname==='www.xguardgate.com') url.hostname='xguardgate.com';
    return Response.redirect(url.href,308);
  }
  if (req.method === 'OPTIONS') return new Response(null,{status:204});
  const trust=await routeTrust(req,env,purchase,read);
  if(trust)return trust;
  if (isRead(req) && (path === '/open-verifier' || path.startsWith('/open-verifier/'))) return Response.redirect('https://xguardgate.com/',308);
  if (isRead(req) && path === '/checkout') {
    if (url.hostname !== 'xguardgate.com') return Response.redirect('https://xguardgate.com/checkout' + url.search,308);
    return checkoutPage();
  }
  if (isRead(req) && path === '/assets/intelligence-checkout.js') return checkoutScript();
  if (isRead(req) && path.startsWith('/assets/xguard-')) {
    const image = frontPageIllustration(path,req.method);
    if (image) return image;
  }
  if (path.startsWith('/v1/prepaid/')) {
    try { return await prepaidCheckout(req,env); }
    catch (e) { return error(e.code || 'prepaid_checkout_unavailable',e.status || 503); }
  }
  const at = path.startsWith(prefix) ? path.slice(ROOT.length) : path;
  if (legacy && path === '/internal/release-health' && isRead(req)) return releaseHealth(req,env,ctx,legacy);
  if (at === '/admin/revenue') return ownerRevenue(req,env,read);
  if (isRead(req)) {
    if (at === '/catalog' || path === ROOT || discoveryPaths.has(path)) return json({...catalog(),new_payments_enabled:deployment.payment_state_write_version >= 7});
    if (path === LIVE_FACTS_GUIDE) {
      if (url.hostname !== 'xguardgate.com') return Response.redirect('https://xguardgate.com' + LIVE_FACTS_GUIDE,308);
      return liveFactsGuide();
    }
    if (url.hostname === 'xguardgate.com') {
      const destination = ({'/network':'/#services','/network/docs':LIVE_FACTS_GUIDE,'/action/pricing':'/#pricing'});
      if (Object.hasOwn(destination,path)) return Response.redirect('https://xguardgate.com' + destination[path],308);
    }
    if (at === '/install' || path === '/connect') return json(connections());
    if (at === '/openapi.json') return json(openApi());
    if (['/.well-known/agent-card.json','/.well-known/agent.json','/a2a/.well-known/agent-card.json'].includes(at)) return json(card());
    if (['/','/pricing','/marketplace','/developers','/install','/connect','/products'].includes(path)) return landing();
    if (at === '/server.json') return json(registryManifest);
    if (path === '/mcp/server-card') return json(mcpServerCard);
    if (at === '/.well-known/x402') return json(paymentDiscovery(env,url.origin));
    if (at === '/supported') return json({trust_gate:manifest,x402Version:2,service_role:'resource_server',pricing:price(),services:BASE+'/catalog'});
    if (at === '/proof-key' || path === '/api/paid/v1/proof-key' || path === '/.well-known/xguard-proof-key.json') return json(await livePaidProofKey(env));
    if (path === '/llms.txt' || path === '/llms-full.txt' || path === '/robots.txt') return new Response(path === '/robots.txt' ? 'User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: https://xguardgate.com/sitemap.xml\n' : llms(path==='/llms-full.txt')+TITLE+'\n'+BASE+'/catalog\n'+MCP+'\n'+A2A+'\n', {headers:{'content-type':'text/plain; charset=utf-8'}});
    if (path === '/sitemap.xml') return new Response('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['https://xguardgate.com/','https://xguardgate.com'+LIVE_FACTS_GUIDE,'https://xguardgate.com/checkout',BASE+'/catalog',BASE+'/openapi.json',...sitePaths()].map(s=>'<url><loc>'+s+'</loc></url>').join('')+'</urlset>',{headers:{'content-type':'application/xml'}});
    const ownership=glamaOwnershipFetch(req,env); if (ownership) return ownership;
    const paidResult=path.match(/^\/(?:api\/(?:intelligence|paid)\/v1|v1(?:\/marketplace)?)\/results\/(pay_[a-zA-Z0-9_-]{1,120})$/);
    if (paidResult) return recoverOutcome(env,paidResult[1],req.headers.get('x-xguard-quote') || '',id());
  }
  if (at === '/mcp' || at === '/a2a') return protocol(req,env,at.slice(1));
  if (path.startsWith(prefix)) {
    const service=routeFor(at.slice(1));
    if (service && req.method === 'POST') {
      const discover = acceptsPriceProbe(req,url,service);
      if (discover && req.body === null && Number(req.headers.get('content-length') || 0) === 0)
        return discoveryPrice(env,service);
      let input;
      try { input = await read(req); }
      catch (e) { if (discover && e.message === 'empty_body') return discoveryPrice(env,service); throw e; }
      if (discover && input && Object.getPrototypeOf(input) === Object.prototype && !Object.keys(input).length)
        return discoveryPrice(env,service);
      return purchase(req,env,service,input,'intelligence-http');
    }
    if (service) return error('post_required',405,{method:'POST',input_schema:service.schema});
    return error('route_not_found',404);
  }
  if (legacy && (/^\/admin(?:\/|$)/.test(path) || ['/healthz','/readyz','/api/paid/v1/readiness'].includes(path))) {
    if (path !== '/admin/login' && !await adminIdentity(req,env)) return error('owner_authentication_required',401);
    return legacy(req,env,ctx);
  }
  const obligation = await existingObligation(req,env,ctx);
  if (obligation) return obligation;
  if (isRead(req)) {
    const alias = path.match(/^\/(live|fact|history|changes|evidence)\/(.+)$/);
    if (alias) {
      const [adapter,...parts] = alias[2].split('/');
      let entity;
      try { entity = sourceSpec(adapter,parts.join('/')).id; } catch { /* A final segment may identify a fact or observation. */ }
      const last = parts.at(-1);
      if (!entity && parts.length > 1) {
        try { entity = sourceSpec(adapter,parts.slice(0,-1).join('/')).id; } catch { /* Unknown resource. */ }
      }
      if (!entity) return error('unknown_source',404);
      const hasField = entity !== alias[2], route = alias[1];
      const page = Number(url.searchParams.get('page') || 1);
      if (route === 'evidence' && hasField) return purchase(req,env,routeFor('evidence'),{entity,observation:last},'intelligence-http');
      if (route === 'changes') return purchase(req,env,routeFor('changes'),{entity,...(hasField ? {change:last} : {}),page},'intelligence-http');
      const defaultField = {npm:'latest-version',pypi:'latest-version',github:'latest-release',nodejs:'latest-version',python:'latest-listed-version',status:'service-status'};
      const field = hasField ? last : (url.searchParams.get('field') || defaultField[adapter]);
      const fact = field && canonicalFact(entity+'/'+field);
      if (!fact) return error('one_fact_field_required',400,{catalog:BASE+'/catalog'});
      if (route === 'history') return purchase(req,env,routeFor('history'),{fact,page},'intelligence-http');
      if (route === 'fact' || route === 'live') return purchase(req,env,routeFor('facts'),{fact},'intelligence-http');
      return error('observation_required',400);
    }
  }
  const gatewayPrefix = '/api/gateway/v1';
  if (path === gatewayPrefix || path.startsWith(gatewayPrefix + '/')) {
    const suffix = path.slice(gatewayPrefix.length);
    if (isRead(req) && ['', '/catalog', '/checkout', '/test-base'].includes(suffix)) {
      let connected = {};
      if (suffix === '/catalog') {
        if (!env.XGUARD_SETTLEMENT) return error('gateway_unavailable',503);
        const response = await env.XGUARD_SETTLEMENT.fetch(new Request('https://xguardgate.com/api/gateway/v1/catalog',{headers:{accept:'application/json'}}));
        if (!response.ok) return error('gateway_unavailable',503);
        const gateway = await response.json();
        if (gateway.fact_origin !== 'private-worker-rpc-v1' || !['https://facilitator.xpay.sh','https://facilitator.payai.network'].includes(gateway.base_facilitator))
          return error('gateway_unavailable',503);
        connected = {base_facilitator:gateway.base_facilitator,fact_origin:gateway.fact_origin};
      }
      return json({ ...catalog(), ...connected, existing_prepaid_access: {
        method: 'GET', resource: 'https://xguardgate.com/api/gateway/v1/fact/{fact_id}',
        credentials: 'Use the original prepaid credential and Idempotency-Key. A completed order can be recovered with the original request.'
      } });
    }
    const atomicFact = suffix.startsWith('/fact/') && canonicalFact(suffix.slice(6));
    const priorCredential = req.headers.has('authorization') || req.headers.has('payment-signature');
    const historicalRead = /^\/(?:live|history|changes|evidence|topics|healthz|status)(?:\/|$)/.test(suffix);
    if (req.method === 'GET' && (atomicFact || historicalRead && priorCredential)) {
      if (url.hostname !== 'xguardgate.com') return Response.redirect('https://xguardgate.com'+path+url.search,308);
      if (env.XGUARD_SETTLEMENT) return env.XGUARD_SETTLEMENT.fetch(req);
    }
    return error('legacy_operation_unavailable',503,{new_charge:false});
  }
  const oldPaid = path.match(/^\/api\/paid\/v1\/(batch|history|compare)$/);
  if (oldPaid && req.method === 'POST') return purchase(req,env,routeFor(oldPaid[1]),await read(req),'intelligence-http');
  // Retained legacy addresses cannot dispatch data, old prices, streams, or financial side effects.
  // Only registered and cost-bounded operations above can authorize settlement.
  if (/^\/(?:live|changes|corrections|status|search|topics|evidence|witness|verify|settle|v1|api|hooks|webhooks|routes|compute|network)(?:[./]|$)/.test(path))
    return error('service_temporarily_unavailable',503,{new_charge:false,catalog:BASE+'/catalog'});
  return error('route_not_found',404);
}
export async function intelligenceSurface(req,env,ctx,legacy) {
  const url=new URL(req.url);
  const useCache=typeof caches!=='undefined' && ctx?.waitUntil && env.CF_VERSION_METADATA?.id && !url.search &&
    req.method==='GET' && isHost(url.hostname) && url.protocol==='https:' && !url.hostname.startsWith('www.') &&
    /^\/(trust-index(\.json|\/[a-z0-9-]+)?|badge\/[a-z0-9-]+\.(svg|json)|llms(-full)?\.txt|(api\/intelligence\/v1\/)?proof-key|\.well-known\/xguard-proof-key\.json)$/.test(url.pathname) &&
    !['authorization','cookie','x-xguard-checkout-token','x-xguard-prepaid-order','x-xguard-quote','payment-signature','cloudflare-workers-version-overrides'].some(k=>req.headers.has(k)) &&
    !req.headers.get('cache-control')?.includes('no-cache');
  const cacheKey=useCache?new Request(req.url+'?xg_release='+env.CF_VERSION_METADATA.id):null;
  if(cacheKey){
    const cached=await caches.default.match(cacheKey).catch(()=>null);
    if(cached)return cached;
  }
  let response;
  try { response = await dispatch(req,env,ctx,legacy); }
  catch (e) { response = error(e.status === 413 || e.status === 415 || e.status === 400 ? e.message : 'intelligence_unavailable',e.status || 503); }
  const result=final(req,response,env);
  if(cacheKey&&result.ok&&result.headers.get('cache-control')?.startsWith('public'))ctx.waitUntil(caches.default.put(cacheKey,result.clone()).catch(()=>{}));
  return result;
}
