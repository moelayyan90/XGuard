import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';

const initial = '6aeaf0d6-a9a7-479d-bfc0-ffb4de65a086';
const reviewed = '6851599a-034d-4378-9878-d6bbbbc4b9bd';
const names = ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET'];
const fields = (version) => version.resources.bindings;
const enabled = (version) => names.every((name, i) =>
  fields(version).some(b => b.name === name && b.type === (i ? 'secret_text' : 'plain_text')));

export function requireBindings(previous, next) {
  assert.ok(enabled(next), 'Missing or incorrectly typed form protection');
  assert.ok(fields(previous).every(b => fields(next).some(n => b.name === n.name && b.type === n.type)),
    'Existing binding removed or changed type');
  const publicKey = version => fields(version).find(b => b.name === names[0])?.text;
  if (enabled(previous)) assert.ok(publicKey(previous) === publicKey(next), 'Unexpected site key change');
}

// A dashboard-only settings version has no source tag. Inherit just its two bindings
// into the normal tagged build. Never route traffic to the dashboard version.
export function verifySettings(control, current, latest) {
  if (enabled(current)) return false;
  assert.ok(control === initial && latest?.id === reviewed, 'Require the reviewed settings version');
  requireBindings(current, latest);
  assert.ok(fields(latest).length === fields(current).length + 2 &&
    fields(current).every(b => fields(latest).some(n => same(n,b))), 'Unreviewed provider settings');
  return true;
}

export async function uploadWithForms({ control, view, config, upload, env }) {
  const current = view(control);
  if (enabled(current)) return { output: upload(config), baseline: current };
  const url = 'https://api.cloudflare.com/client/v4/accounts/' + env.CLOUDFLARE_ACCOUNT_ID +
    '/workers/scripts/xguard-mainnet/versions';
  const r = await fetch(url, {redirect:'error', signal:AbortSignal.timeout(15000),
    headers:{authorization:'Bearer ' + env.CLOUDFLARE_API_TOKEN}});
  assert.ok(r.ok, 'Cannot confirm reviewed settings version');
  const list = await r.json();
  assert.ok(list.success && list.result?.items?.[0]?.id === reviewed, 'Settings changed after review');
  const baseline = view(reviewed);
  verifySettings(control, current, baseline);
  const cfg = JSON.parse(readFileSync(config,'utf8').replace(/^\s*\/\/.*$/gm,''));
  assert.ok(cfg.name === 'xguard-mainnet' && cfg.keep_vars === true && !cfg.unsafe);
  // The script versions API supports "latest" for inherited bindings.
  cfg.unsafe = { bindings: names.map(name => ({ name, type:'inherit', version_id:'latest' })) };
  const temporary = config + '.forms.json';
  writeFileSync(temporary, JSON.stringify(cfg), { flag:'wx', mode:0o600 });
  try {
    return { output: upload(temporary), baseline };
  } finally {
    unlinkSync(temporary);
  }
}
