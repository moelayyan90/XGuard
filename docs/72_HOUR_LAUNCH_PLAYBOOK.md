# XGuard launch · 72 hours

Set hour 0 to the start of the launch window. The owner controls access, approval and outreach. The release operator verifies builds and rollback. The reviewer owns evidence, disputes and invoices. One person can perform all three roles. A time target never bypasses a failed check.

## Hours 0–24 · Verify the service and the first 100 records

| Hours | Work | Required evidence |
|---|---|---|
| 0–3 | Save the Git SHA, Cloudflare control ID and public verification key. Check the live catalog, price probe and prepaid readiness. | Baseline smoke result, no charge |
| 3–8 | Run the root README build and tests. Inspect the 15 service routes, original cards, new fees and all four new tools. | Green CI, CodeQL, schemas and production bundle |
| 8–14 | Review the source allowlist. Run the capture and drafts below. Inspect unavailable fields and compare any changed document against its prior snapshot. | At least 100 unique, signed, attributable observations, no partial replacement |
| 14–18 | Check each two-page brief, exact source/time, claim route and privacy. Exclude internal records, opt-outs, stale status pages and unconfirmed owners from outreach. | Review queue only, no send |
| 18–24 | Check isolated Cloudflare staging, mobile and desktop, gradients, clipping, links, unsigned quotes, tamper rejection and invoice fallback locally. | Matching build tag and expected staging restrictions |

```sh
git rev-parse HEAD
node scripts/trust-smoke.mjs --legacy
XGUARD_REPO_METADATA=1 node scripts/scan-trust-index.mjs
XGUARD_SNAPSHOT=outreach-queue/observations.json node scripts/generate-outreach-pack.mjs
node scripts/trust-alerts.mjs
XGUARD_PREVIEW_URL=https://xguard-trust-staging-v2.maqamapp.workers.dev EXPECTED_TAG=git-$(git rev-parse --short=12 HEAD) node scripts/trust-smoke.mjs
```

Use the deployed build tag when only documentation changed. For pre-import releases, validate every observation signature before copying the full snapshot into the reviewed source. Regenerate briefs after a refresh. A status record older than one hour needs a fresh check before use.

## Hours 24–48 · Release and enable billing

1. At hours 24–28 compare the final head to CI and staging. Confirm the production control is still the recorded version. Use the [operations runbook](TRUST_OPERATIONS.md) for a guarded rollout. Do not proceed on a failed check.
2. At hours 28–34 run `node scripts/trust-smoke.mjs` against the promoted version. Open the original checkout, verify `ready` and check the USD 0.001 probe. Keep real cards and wallets out of the automated test. Confirm the production proof key matches the baseline.
3. At hours 34–40 validate the inquiry queue privately. Confirm merchant eligibility, plan prices, Stripe event signatures and Turnstile hostnames before enabling credentials. Keep invoice requests available if links are absent. Agree on retention and service scope before accepting any enterprise order.
4. At hours 40–48 compare the live OpenAPI, A2A, MCP, x402, sitemap, robots, llms, profiles and both badge formats. Inspect the CLI, npm tarballs, Python wheel, release action and checksums. Stage each external payload according to [Ecosystem sync](ECOSYSTEM_SYNC.md).

## Hours 48–72 · Review distribution and demand

- **48–54** Review all 100 records. Use a public owner-provided contact route only where appropriate. Approval must cover the exact text, destination and attachment. A public package record alone is insufficient permission to contact a person. Hold duplicates, unsupported channels, disputes and opt-outs.
- **54–60** An authorized human may send eligible, individually approved correction notices. Avoid cross-posting. Keep support issues separate from marketing. Log UTC, consent or other verified contact basis, owner, message digest and outcome. No sending task runs in this repository.
- **60–66** Qualify up to 15–20 teams with independent evidence of purchasing intent and permission to engage. Offer a scoped 48–72h sprint or success-aligned pilot at USD 1,500–4,000. If none qualify, record that result. Separate requested invoices from payments.
- **66–72** Submit only signed-off registry and launch drafts. Review verified receipts, provider-settled net payments, actual external sessions, owner requests, unresolved disputes, paid renewals and refunds separately. Exclude synthetic traffic and 402 responses from sales. Compare any confirmed revenue with documented costs.

### Scale from 100 to 500

Review discovered candidates in `outreach-queue/changes.json`. Verify canonical sources, ownership, robots restrictions and terms before adding explicit entries to `scripts/trust-targets.mjs`. Expand in batches of 25–50, retaining host spacing and the repository metadata budget. Regenerate the full release allowlist and signed bundle together. Recheck import size, Worker CPU, SQLite transaction sizes, schema checks, duplicate slugs, mobile rendering, signature validity and stale handling at each step. The public count must always equal validated observations. Stop on throttling, a changed source policy or evidentiary gaps.

A target count and an outreach plan are operational goals. Neither predicts paid demand, adoption, market rank or revenue.
