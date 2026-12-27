import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { intake } from '../src/trust/billing.js';
import { page } from '../src/trust/site.js';
import { requireBindings, verifySettings } from '../../../scripts/trust-form-release.mjs';

const mockKey = () => randomBytes(20).toString('hex');
const challenge = { TURNSTILE_SITE_KEY: mockKey(), TURNSTILE_SECRET: mockKey() };
const contact = { company: 'Local test', email: 'owner@example.invalid', target: 'xguard' };
const req = new Request('https://xguardgate.com/v2/claim', {method: 'POST'});

test('form protection loads only on lead forms, with no private material in HTML', async () => {
  for (const path of ['claim','enterprise','audit','verify','clearance']) {
    const form = !['verify','clearance'].includes(path);
    const r = await page(new URL('https://xguardgate.com/' + path), challenge);
    const html = await r.text();
    assert.ok(!html.includes(challenge.TURNSTILE_SECRET));
    assert.equal(html.includes(challenge.TURNSTILE_SITE_KEY), form);
    const scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g), m => m[1]);
    const provider = 'https://challenges.cloudflare.com';
    assert.equal(scripts.some(src => src === provider + '/turnstile/v0/api.js'), form);
    assert.equal(html.includes('data-size="compact"'), form);
    const policies = r.headers.get('content-security-policy').split(';').map(s => s.trim().split(/\s+/));
    for (const rule of ['frame-src', 'connect-src', 'script-src']) {
      assert.deepEqual(policies.filter(([name]) => name === rule),
        [[rule, "'self'", ...(form ? [provider] : [])]]);
    }
  }
});

test('challenge verification checks origin, provider response and host before persisting a lead', async t => {
  const assertion = mockKey();
  const input = {...contact, 'cf-turnstile-response':assertion};
  let calls = 0, writes = 0;
  const env = {...challenge, PAID_GATEWAY: {
    idFromName: x => x,
    get: () => ({fetch: async (_, init) => {
      assert.ok(!init.body.includes(assertion) && !init.body.includes(env.TURNSTILE_SECRET));
      writes++;
      return Response.json({inserted:true});
    }}),
  }};
  let response = {success:false};
  t.mock.method(globalThis, 'fetch', async (url,init) => {
    calls++;
    assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.equal(init.method,'POST');
    assert.equal(init.redirect,'error');
    assert.ok(init.body.get('secret') === env.TURNSTILE_SECRET && init.body.get('response') === assertion);
    return Response.json(response);
  });
  await assert.rejects(intake(req, {TURNSTILE_SITE_KEY:mockKey()}, 'claim', input), {status:503});
  await assert.rejects(intake(req, env, 'claim', contact), {code:'challenge_required'});
  await assert.rejects(intake(new Request(req.url,{headers:{origin:'https://invalid.example'}}), env, 'claim', input), {code:'invalid_origin'});
  assert.equal(calls,0);
  await assert.rejects(intake(req, env, 'claim', input), {code:'challenge_failed'});
  response = {success:true, hostname:'unapproved.example'};
  await assert.rejects(intake(req, env, 'claim', input), {code:'challenge_failed'});
  assert.equal(writes,0);
  for (const hostname of ['xguardgate.com','api.xguardgate.com']) {
    response = {success:true,hostname};
    const result = await intake(req, env, 'claim', input);
    assert.equal(result.status,'invoice_requested');
    assert.equal(result.charged,false);
  }
  assert.equal(writes,2);
});

test('rollout rejects unrelated changes, lost bindings and unencrypted provider secrets', () => {
  const before = '6aeaf0d6-a9a7-479d-bfc0-ffb4de65a086';
  const current = {resources:{bindings:[{name:'PAID_GATEWAY',type:'durable_object_namespace'}]}};
  const next = {id:'6851599a-034d-4378-9878-d6bbbbc4b9bd',resources:{bindings:[
    ...current.resources.bindings,
    {name:'TURNSTILE_SITE_KEY',type:'plain_text',text:mockKey()},
    {name:'TURNSTILE_SECRET',type:'secret_text'},
  ]}};
  assert.equal(verifySettings(before,current,next),true);
  assert.equal(verifySettings('other',next,next),false);
  assert.throws(()=>verifySettings(before,current,{...next,id:'other'}));
  for(const position of [0,1,2]){
    const value = structuredClone(next);
    value.resources.bindings.splice(position,1);
    assert.throws(()=>requireBindings(next,value));
  }
  const plain=structuredClone(next);
  plain.resources.bindings[2].type = 'plain_text';
  assert.throws(()=>verifySettings(before,current,plain));
});
