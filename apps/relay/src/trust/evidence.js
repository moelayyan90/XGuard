const utf = new TextEncoder();
export function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .filter((k) => value[k] !== undefined)
        .map((k) => JSON.stringify(k) + ':' + stable(value[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
export async function digest(value) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    utf.encode(typeof value === 'string' ? value : stable(value)),
  );
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function score(checks) {
  const applicable = Object.values(checks).filter((v) => typeof v === 'boolean');
  return applicable.length ? Math.round((100 * applicable.filter(Boolean).length) / applicable.length) : null;
}
export function encode(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
export function decode(str) {
  const bytes = Uint8Array.from(atob(str.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  if (encode(bytes) !== str) throw Error('invalid_base64url');
  return bytes;
}
export async function validSignature(key, bytes, sig) {
  try {
    const k = await crypto.subtle.importKey('jwk', key, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'verify',
    ]);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, decode(sig), bytes);
  } catch {
    return false;
  }
}
export async function verifyObservation(row, jwk) {
  const { signature, ...record } = row;
  return (
    record.scope === 'xguard-index-preview-v1' &&
    record.score === score(record.checks) &&
    (await validSignature(jwk, utf.encode(stable(record)), signature))
  );
}
