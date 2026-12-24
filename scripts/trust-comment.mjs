// Use only after inspecting the exact draft and only in the repository that invoked the action.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const input = JSON.parse(readFileSync(process.argv[2]));
if (!['ALLOW', 'REVIEW', 'BLOCK'].includes(input.verdict)) throw Error('Missing verdict');
const ids = (input.results || []).map((r) => r.id);
if (ids.some((id) => !/^xgc_[a-f0-9]{32}$/.test(id))) throw Error('Invalid receipt identifier');
const body = [
  '**XGuard · ' + input.verdict + '**',
  ...ids.slice(0, 100).map((id) => '[Verify ' + id + '](https://xguardgate.com/verify?id=' + id + ')'),
  '[Readiness badge](https://xguardgate.com/badge/xguard.svg)',
].join('\n\n');
const repo = process.env.GITHUB_REPOSITORY,
  pr = process.env.XGUARD_PR;
const sha = createHash('sha256').update(JSON.stringify({ repo, pr, body })).digest('hex');
writeFileSync(process.argv[2] + '.comment.json', JSON.stringify({ repo, pr, body, sha }, null, 2));
console.log('Review-only comment ' + sha);
if (process.argv.includes('--post')) {
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repo) ||
    !/^\d+$/.test(pr) ||
    !process.env.GH_TOKEN ||
    sha !== process.env.XGUARD_APPROVED_SHA
  )
    throw Error('Exact approval and authorized PR required');
  const r = await fetch('https://api.github.com/repos/' + repo + '/issues/' + pr + '/comments', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.GH_TOKEN },
    body: JSON.stringify({ body }),
    redirect: 'error',
  });
  if (!r.ok) throw Error('PR comment failed');
}
