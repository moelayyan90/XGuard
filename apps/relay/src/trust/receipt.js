import { sign, fail, KID } from '../compute/common.js';
import { decode, stable, validSignature, digest } from './evidence.js';
import { store } from './state.js';
export async function issue(env, claims, evidence) {
  const payload = {
    typ: 'xguard-clearance-v2',
    iss: 'https://api.xguardgate.com',
    id: 'xgc_' + crypto.randomUUID().replaceAll('-', ''),
    utc: new Date().toISOString(),
    evidence_sha256: await digest(evidence),
    ...claims,
  };
  const receipt = { payload, proof: await sign(env, payload) };
  if (!(await store(env, 'put', 'receipt:' + payload.id, { receipt, evidence })).inserted)
    throw fail('receipt_conflict', 409);
  return receipt;
}
export async function verify(receipt, jwk) {
  try {
    if (!receipt || typeof receipt.proof !== 'string') return false;
    const parts = receipt.proof.split('.');
    if (parts.length !== 3) return false;
    const [a, b, c] = parts,
      parse = (s) => JSON.parse(new TextDecoder().decode(decode(s)));
    const header = parse(a),
      data = parse(b);
    if (header.alg !== 'ES256' || header.kid !== KID || stable(data) !== stable(receipt.payload))
      return false;
    if (!(
      (['xguard-clearance-v2', 'xguard-observation-v2'].includes(data.typ) &&
        data.iss === 'https://api.xguardgate.com') ||
      (data.payment_method === 'prepaid' && data.version === 1)
    ))
      return false;
    return await validSignature(jwk, new TextEncoder().encode(a + '.' + b), c);
  } catch {
    return false;
  }
}
