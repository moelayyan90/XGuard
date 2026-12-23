// Offline export. Trusted key comes from a separately authenticated key file.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { verify } from '../apps/relay/src/trust/receipt.js';
import { digest } from '../apps/relay/src/trust/evidence.js';
export async function vaultExport(data, key, through) {
  const point = Date.parse(through);
  if (!Number.isFinite(point) || !through.endsWith('Z') || !data.length || key.d)
    throw Error('Expected a UTC cutoff, a public JWK and at least one record');
  const entries = [],
    seen = new Set();
  for (const response of data) {
    const record = response.result ?? response;
    const { receipt, evidence } = record,
      p = receipt?.payload;
    if (
      !Array.isArray(evidence) ||
      !(await verify(receipt, key)) ||
      p.typ !== 'xguard-clearance-v2' ||
      !/^xgc_[a-f0-9]{32}$/.test(p.id) ||
      !Number.isFinite(Date.parse(p.utc)) ||
      (await digest(evidence)) !== p.evidence_sha256 ||
      (record.verdict !== undefined && record.verdict !== p.verdict) ||
      seen.has(p.id)
    )
      throw Error('Invalid or duplicate signed record');
    seen.add(p.id);
    if (Date.parse(p.utc) <= point) entries.push({ receipt, evidence });
  }
  entries.sort(
    (a, b) =>
      a.receipt.payload.utc.localeCompare(b.receipt.payload.utc) ||
      a.receipt.payload.id.localeCompare(b.receipt.payload.id),
  );
  return {
    through_utc: new Date(point).toISOString(),
    count: entries.length,
    entries,
    entries_sha256: await digest(entries),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , keyfile, through, output, ...files] = process.argv;
  const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const { jwk } = json(keyfile);
  const records = files.flatMap((file) => {
    const doc = json(file);
    return doc.results ?? doc.entries ?? doc;
  });
  const archive = await vaultExport(records, jwk, through);
  writeFileSync(output, JSON.stringify(archive, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log('Verified and exported', archive.count, 'decisions through', archive.through_utc);
}
