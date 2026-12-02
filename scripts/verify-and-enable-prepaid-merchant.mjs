import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

const expected = process.env.EXPECTED_PREPAID_SHA;
assert.match(expected || '', /^[a-f0-9]{40}$/);
const tag = 'git-' + expected.slice(0,12);
const token = (process.env.CLOUDFLARE_API_TOKEN || '').trim().replace(/^Bearer\s+/i,'').replace(/^"|"$/g,'');
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
assert.ok(token && /^[a-f0-9]{32}$/.test(account));
const vars = {...process.env, CLOUDFLARE_API_TOKEN: token, WRANGLER_SEND_METRICS:'false'};
const wr = (args,input) => execFileSync('apps/relay/node_modules/.bin/wrangler',[...args,'--config','apps/relay/wrangler.jsonc'],{env:vars,input,encoding:'utf8',maxBuffer:8*1024*1024,stdio:['pipe','pipe','pipe']}).trim();
const deployments = () => JSON.parse(wr(['deployments','list','--json'])).at(-1).versions;
async function provider(path) {
  const r = await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+path,{headers:{authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(20000)});
  assert.equal(r.status,200,'Cloudflare version metadata unavailable');
  const v=await r.json(); assert.equal(v.success,true); return v.result;
}
async function readiness(origin, version, override=false) {
  const headers={'cache-control':'no-cache','user-agent':'XGuard-Merchant-Readiness/1.0','x-xguard-traffic-class':'synthetic'};
  if(override)headers['cloudflare-workers-version-overrides']='xguard-mainnet="'+version+'"';
  const r=await fetch(origin+'/v1/prepaid/config',{headers,redirect:'error',signal:AbortSignal.timeout(30000)});
  assert.equal(r.status,200);assert.equal(r.headers.get('x-xguard-worker-version-tag'),tag);
  assert.equal(r.headers.get('x-xguard-worker-version-id'),version);
  const data=await r.json();
  assert.equal(data.amount_cents,100);assert.equal(data.currency,'USD');assert.equal(data.units,1000);
  return data;
}
const origins=['https://xguardgate.com','https://api.xguardgate.com'];
const active=deployments();
assert.equal(active.length,1);assert.equal(Number(active[0].percentage),100);
const old=active[0].version_id;
const before=await Promise.all(origins.map(origin=>readiness(origin,old)));
if(before.every(d=>d.ready===true && d.merchant_authenticated===true && d.webhook_verified===true)){
  console.log('Existing merchant connection verified on both hosts. No configuration change or transaction.');process.exit(0);
}
if(!before.every(d=>d.ready===false && d.merchant_authenticated===true && d.webhook_verified===true && d.reason==='merchant_activation_pending')){
  const codes=before.map(d=>/^[a-z_]{1,70}$/.test(d.reason || '')?d.reason:'provider_unconfirmed');
  console.error('Merchant activation requires attention:',[...new Set(codes)].join(', '));process.exit(3);
}
const workerList=await provider('/workers/workers?per_page=100');
const worker=workerList.find(w=>w.name==='xguard-mainnet');assert.ok(worker?.id,'Production Worker not found');
const versionPath='/workers/workers/'+encodeURIComponent(worker.id)+'/versions/';
const artifacts=async id=>{
  const v=await provider(versionPath+id+'?include=modules');
  assert.equal(v.annotations?.['workers/tag'],tag);assert.ok(v.modules?.length);
  return {date:v.compatibility_date,flags:v.compatibility_flags,modules:v.modules.map(m=>{
    assert.ok(typeof m.content_base64==='string');return [m.name,m.content_type,createHash('sha256').update(Buffer.from(m.content_base64,'base64')).digest('hex')];
  }).sort((a,b)=>a[0].localeCompare(b[0]))};
};
const source=await artifacts(old);
const latest=await provider('/workers/scripts/xguard-mainnet/versions?per_page=1');
assert.equal(latest.items[0].id,old,'Another source version exists; skipping activation');
assert.deepEqual(deployments(),active,'Production changed before activation');
const out=wr(['versions','secret','put','PAYPAL_ENABLED','--tag',tag,'--message','Enable owner-approved USD 1 prepaid checkout for the verified live merchant'],'on\n');
const next=out.match(/Created version ([a-f0-9-]{36}) with secret/)?.[1];assert.ok(next&&next!==old);
assert.deepEqual(await artifacts(next),source,'Activation candidate source differs');
function deploy(parts,message) {
  assert.ok(deployments().every(v=>[old,next].includes(v.version_id)),'Concurrent production rollout');
  wr(['versions','deploy',...parts,'--yes','--message',message]);
}
async function check(candidateOnly) {
  for(let n=1;;n++)try {
    const results=await Promise.all(origins.map(origin=>readiness(origin,next,candidateOnly)));
    assert.ok(results.every(d=>d.ready && d.merchant_authenticated && d.webhook_verified),'Checkout ledger or PayPal not ready');
    return;
  }catch(error){if(n>=5)throw error;await wait(6000);}
}
try {
  deploy([old+'@100',next+'@0'],'Verify merchant activation without a transaction');await check(true);
  deploy([old+'@95',next+'@5'],'Verify prepaid configuration at five percent');await wait(60000);await check(true);
  deploy([next+'@100'],'Activate verified prepaid checkout');await wait(30000);await check(false);
  assert.equal(deployments()[0].version_id,next);
  console.log('Verified live OAuth, registered financial webhook, recoverable ledger and USD 1 price at 100% on both hosts. No order, capture or transfer.');
} catch(error) {
  if(deployments().every(v=>[old,next].includes(v.version_id)))deploy([old+'@100'],'Restore original merchant configuration after failed checks');
  throw error;
}
