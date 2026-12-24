export interface Action {
  action: 'read' | 'pay' | 'purchase' | 'procure' | 'deploy' | 'critical' | 'install' | 'model' | 'api';
  target: string;
  nonce?: string;
  amount_cents?: number;
  limit_cents?: number;
  checks?: { service: string; input: Record<string, unknown> }[];
}
type Verdict = 'ALLOW' | 'REVIEW' | 'BLOCK';
export type Receipt = {
  payload: {
    id: string;
    typ: string;
    iss: string;
    request_sha256: string;
    verdict: Verdict;
    utc: string;
    action: string;
    target: string;
    evidence_sha256: string;
  };
  proof: string;
};
export type Result = { verdict: Verdict; receipt: Receipt; evidence: unknown[] };
export interface Options {
  failMode?: 'closed' | 'open';
  key?: JsonWebKey;
  apiKey?: string;
  ttlMs?: number;
  fetcher?: typeof fetch;
  prepaid?: { order: string; token: string };
  pay?: (offer: Response) => Promise<string>;
}
const base = 'https://api.xguardgate.com',
  enc = new TextEncoder();
function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object')
    return (
      '{' +
      Object.entries(v)
        .filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, x]) => JSON.stringify(k) + ':' + stable(x))
        .join(',') +
      '}'
    );
  return JSON.stringify(v);
}
async function digest(v: unknown) {
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(stable(v)));
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('');
}
function bytes(s: string) {
  const raw = atob(s.replaceAll('-', '+').replaceAll('_', '/'));
  if (btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') !== s)
    throw Error('Invalid encoding');
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
export async function verifyReceipt(r: Receipt, key: JsonWebKey): Promise<boolean> {
  try {
    const parts = r.proof.split('.'),
      [a, b, s] = parts,
      decode = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part)));
    const h = decode(a),
      p = decode(b);
    if (
      parts.length !== 3 ||
      h.alg !== 'ES256' ||
      h.kid !== 'did:web:api.xguardgate.com#xguard-proofrail' ||
      p.typ !== 'xguard-clearance-v2' ||
      p.iss !== base ||
      stable(p) !== stable(r.payload)
    )
      return false;
    const k = await crypto.subtle.importKey('jwk', key, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'verify',
    ]);
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      k,
      bytes(s),
      enc.encode(a + '.' + b),
    );
  } catch {
    return false;
  }
}
class TransportFailure extends Error {}
export class Guard {
  private readonly cache = new Map<string, { until: number; result: Result }>();
  private readonly opts: Options;
  constructor(options: Options = {}) {
    this.opts = { ...options };
    if ([options.pay, options.apiKey, options.prepaid].filter(Boolean).length > 1)
      throw Error('Select one payment rail');
  }
  private async http(path: string, init: RequestInit) {
    try {
      return await (this.opts.fetcher || fetch)(base + path, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new TransportFailure('XGuard connection failed');
    }
  }
  async quote(q: Action) {
    return this.http('/v2/clearance', {
      method: 'POST',
      body: JSON.stringify(q),
      headers: { 'X-Guard-Client': 'xguard-mcp-guard/2', 'content-type': 'application/json' },
    });
  }
  async check(q: Action): Promise<Result> {
    const opts = this.opts,
      cacheKey = stable(q),
      ttl = Math.max(0, Math.min(opts.ttlMs ?? 0, 15000));
    const cacheable = q.action === 'read' && ttl > 0 && !q.nonce;
    const hit = this.cache.get(cacheKey);
    if (cacheable && hit && hit.until > Date.now()) return structuredClone(hit.result);
    const query: Action = { ...q, nonce: q.nonce || crypto.randomUUID() };
    const body = JSON.stringify(query),
      headers: Record<string, string> = {
        'X-Guard-Client': 'xguard-mcp-guard/2',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      };
    if (opts.apiKey) headers.Authorization = 'Bearer ' + opts.apiKey;
    if (opts.prepaid) {
      headers['X-XGuard-Prepaid-Order'] = opts.prepaid.order;
      headers['X-XGuard-Checkout-Token'] = opts.prepaid.token;
    }
    const send = () => this.http('/v2/clearance', { method: 'POST', headers, body });
    let r = await send();
    if (r.status === 402 && opts.pay) {
      const quote = r.headers.get('X-XGuard-Quote');
      if (!quote || !r.headers.has('payment-required')) throw Error('Not a payable offer');
      headers['X-XGuard-Quote'] = quote;
      headers['Payment-Signature'] = await opts.pay(r);
      r = await send();
    }
    if (!r.ok) throw Error('Clearance HTTP ' + r.status);
    const raw = await r.json(),
      result: Result = raw.result ?? raw,
      receipt = result.receipt;
    const key = opts.key ?? (await (await this.http('/api/intelligence/v1/proof-key', {})).json()).jwk;
    if (!(await verifyReceipt(receipt, key))) throw Error('Invalid XGuard signature');
    const p = receipt.payload,
      age = Date.now() - Date.parse(p.utc);
    if (
      p.request_sha256 !== (await digest(JSON.parse(body))) ||
      p.evidence_sha256 !== (await digest(result.evidence)) ||
      result.verdict !== p.verdict ||
      p.action !== q.action ||
      p.target !== q.target ||
      !Number.isFinite(age) ||
      age < -30000 ||
      age > 120000
    )
      throw Error('Stale or mismatched clearance');
    if (cacheable && result.verdict === 'ALLOW') {
      if (this.cache.size >= 100) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(cacheKey, {
        until: Date.now() + Math.min(ttl, 120000 - age),
        result: structuredClone(result),
      });
    }
    return result;
  }
  async run<T>(query: Action, execute: () => T | Promise<T>): Promise<T> {
    let result: Result;
    try {
      result = await this.check(query);
    } catch (err) {
      if (this.opts.failMode === 'open' && query.action === 'read' && err instanceof TransportFailure)
        return execute();
      throw err;
    }
    if (result.verdict !== 'ALLOW') throw Error(result.verdict + ' ' + result.receipt.payload.id);
    return execute();
  }
  wrap<A extends unknown[], R>(describe: (...args: A) => Action, fn: (...args: A) => R | Promise<R>) {
    return (...args: A) => this.run(describe(...args), () => fn(...args));
  }
}
export const guard = <T>(action: Action, execute: () => T | Promise<T>, options: Options = {}) =>
  new Guard(options).run(action, execute);
