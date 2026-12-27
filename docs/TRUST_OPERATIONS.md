# Operating the XGuard trust gate

## Execution policy

Enforce the decision in the process that owns the tool, funds or deploy permission. Keep recipients, limits and allowed operations under application control. Use a new nonce per proposed action. Avoid personal records, passwords and payment details. The gate does not move the underlying funds.

Use `POST https://api.xguardgate.com/v2/clearance`. Send JSON of at most 24,000 bytes. Supply a lowercase target slug and up to six named checks. `/v2/ci-check` accepts deployment actions. The service prepares the whole paid request before settlement. Team calls record an unavailable source as REVIEW. An over-limit payment blocks even when the seller needs review. A currently verified registry entry is required for counterparty actions. For a local release, supply the actual release checks. Any omitted check is outside the decision's scope.

```json
{"action":"deploy","target":"local-project","checks":[{"service":"breaking-changes","input":{"before":{"openapi":"3.0.3","paths":{"/orders":{"get":{}}}},"after":{"openapi":"3.0.3","paths":{}}}}]}
```

The example demonstrates a removed operation. Compare the actual reviewed API files for a release. Confidence is the percentage of checks with a resolved verdict. Treat ALLOW as scoped to one matching request. Only reads may explicitly fail open on transport failure. The SDK rejects invalid signatures, mismatched requests, altered evidence and decisions older than 120 seconds. Cache is off by default and read caching is capped at 15 seconds.

## Billing

| Operation | Charge |
|---|---|
| read, api, install, model | USD 0.50 |
| deploy | USD 2.00 |
| critical | USD 10.00 |
| pay, procure, purchase | 0.5% on the first USD 1,000, 0.25% on the next USD 9,000 and 0.1% above that. Round up to USD 0.001, minimum USD 0.50. |
| Existing intelligence | USD 0.001 per successful unit, at most 100 units per batch. |

Use integers for `amount_cents` and `limit_cents`. The limit applies to the contemplated purchase. The optional string `max_amount_atomic` caps the fee independently. For USD 150 the fee is 750000 atomic USDC. A prepaid pack can cover that fee only if it still has at least 750 units. Billing buys the evaluation, including a BLOCK or REVIEW.

1. Ask for a quote without authorization. For x402 check the amount, recipient, network, expiry, request and resource against trusted application policy before any wallet approval. Keep the same body, `Idempotency-Key` and `X-XGuard-Quote`. Provide `Payment-Signature` only on the authorized retry.
2. Prepaid clients instead provide `X-XGuard-Prepaid-Order`, `X-XGuard-Checkout-Token` and an idempotency key. Store them privately and reuse the same key for recovery. Never combine payment rails.
3. For a contracted team, supply the server-managed bearer credential. This deployment supports a shared operator-issued team key. Isolate deployments or introduce tenant-specific credentials and quotas before onboarding unrelated teams.
4. Check the legacy rail using `GET /v1/prepaid/config` and its `ready` flag. Validate capture, concurrency and refund against `node apps/relay/test/prepaid-workerd.mjs` and its `--with-clearance` variant. No real checkout is required.

## Verification and UTC replay

Fetch the ES256 public key independently. Persist a trusted copy for the corresponding issuer and deployment. Do not accept an embedded key as the root of trust. Deployments have separate signing identities. ID links are bearer-like, so keep internal receipts and exported evidence private.

```sh
curl -fsS https://api.xguardgate.com/api/intelligence/v1/proof-key -o public-key.json
curl -fsS -H 'Content-Type: application/json' --data-binary @decision.json https://api.xguardgate.com/v2/verify
curl -fsS "https://api.xguardgate.com/v2/verify/$RECEIPT_ID" -o replay.json
```

Require `valid` and inspect the returned payload. `POST /v2/verify` accepts the signed JSON or an object containing `id`. Only v2 clearance IDs support database replay. Existing signed prepaid receipts and x402 receipt/proof pairs retain their formats. To verify a clearance locally after building the packages in the root README, run the following from the repository root.

```sh
node --input-type=module <<'NODE'
import {readFileSync} from 'node:fs'
import {verifyReceipt} from './packages/xguard-mcp-guard/dist/index.js'
const read = file => JSON.parse(readFileSync(file,'utf8'))
const response = read('decision.json')
const receipt = (response.result ?? response).receipt
if (!await verifyReceipt(receipt,read('public-key.json').jwk)) throw Error('Signature invalid')
console.log(receipt.payload.utc, receipt.payload.verdict)
NODE
python - <<'PY'
import json
from pathlib import Path
from xguard_mcp_guard import verify_receipt
data = json.loads(Path("decision.json").read_text())
receipt = data.get("result", data)["receipt"]
key = json.loads(Path("public-key.json").read_text())["jwk"]
if not verify_receipt(receipt, key):
    raise ValueError("Signature invalid")
print(receipt["payload"]["utc"], receipt["payload"]["verdict"])
PY
node scripts/export-vault.mjs public-key.json "$(date -u +%FT%T.000Z)" archive.json replay.json
```

The export accepts multiple complete decision files or CLI reports, verifies each receipt and evidence digest, rejects duplicate IDs and writes a new private JSON file through the supplied inclusive cutoff. Preserve its checksum separately. It cannot establish whether the caller supplied every receipt. The Worker refuses to replace existing decision IDs. This is application-level append-only storage. Contractual retention, legal hold, independent immutable storage, SLA terms and a compliance assessment must be arranged separately. Match execution logs and bank or provider evidence to decisions before attributing an actual action to an agent.

## Operator settings

Preserve existing Cloudflare secrets. Enter new settings in protected environments. Never commit them, paste them into tickets or log webhook bodies.

| Name | Purpose and behavior if absent |
|---|---|
| `XGUARD_TEAM_KEY` | At least 32 random characters. Team access stays closed when absent. |
| `XGUARD_BILLING_VERIFIED`, `XGUARD_BILLING_TEAM`, `XGUARD_BILLING_CLEARANCE`, `XGUARD_BILLING_ENTERPRISE`, `XGUARD_BILLING_AUDIT` | Optional approved HTTPS buy.stripe.com payment links. Confirm price, currency, interval and legal merchant before enabling. Otherwise invoice inquiries are stored. |
| `STRIPE_WEBHOOK_SECRET` | Endpoint-specific signing secret for `POST /v2/webhooks/billing`. Without it the handler returns 503. It validates the raw bytes, signature and five-minute time window and deduplicates event IDs. |
| `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` | Managed widget for both production hosts. Keep the site key as plain text and the secret encrypted. The release checks both bindings and tests the widget script and frame CSP before promotion. Partial configuration closes the form. Origin checks, input limits, honeypot and throttling still run without Turnstile. |
| `LIVE_ADMIN_KEY` | Existing owner access to `GET /v2/admin/inbox` and `POST /v2/admin/approve`. Use a server-side client. |
| `XGUARD_INDEX_TOKEN` | Optional operator-only fallback for an authenticated manual import, at least 32 random characters. The scheduled main workflow uses a short-lived, revision-bound GitHub OIDC identity without a stored key. |

Owner review uses `GET /v2/admin/inbox` with the existing bearer credential. Use `?kind=event` for payment records, `?kind=approval` for seals and `?before=<last-id>` for the next inquiry page. Distinguish claim, update, dispute, rescan, audit, team and invoice requests. Confirm the owner's authority through the existing provider account or a fresh, privately issued control challenge. Recheck the evidence, match any paid event with the Stripe account and record the internal review reference. No public ownership proof is inferred from a submitted email.

The approval body has `target`, `operation` (activate or revoke), `review_reference`, `control_confirmed` (true to activate) and `until` (a UTC date up to 32 days ahead). Approval is bound to the observed source digest. Revoke promptly after a dispute, refund or loss of control. Billing events record the provider's report and require reconciliation. Test event replay and invalid signatures before using live mode.

## Index and alerts

Each observed check has equal weight. The score is 100 times true checks divided by measured checks, rounded to an integer. Null fields are excluded. Compare like source types. After one hour for provider status or seven days for other entries, a snapshot becomes Unverified. Evidence Indexed and Action Recommended describe metadata. Only separately approved, current, fully matching records show XGuard-Verified.

The production monitor is separate from the index workflow scheduled at minute 19 of each UTC hour. Jobs can be delayed. The existing Worker cron remains unchanged. The scanner uses reviewed public URLs, never follows redirects, limits response size and spaces starts by host. Registry records cover published metadata. OSV and runtime compatibility checks belong to authorized exact-release audits. GitHub metadata has a per-run budget. New dependency candidates await review. OpenAPI comparisons require a retained baseline.

```sh
XGUARD_REPO_METADATA=1 node scripts/scan-trust-index.mjs
XGUARD_SNAPSHOT=outreach-queue/observations.json node scripts/generate-outreach-pack.mjs
XGUARD_CHANNEL=slack XGUARD_SUBSCRIPTIONS=xguard,xguard-api node scripts/trust-alerts.mjs
```

Inspect `changes.json`, `observations.json` and `alert.json` in the private output directory. For Discord set `XGUARD_CHANNEL=discord`. The default produces drafts only. An approved destination requires `XGUARD_WEBHOOK_URL` in a secret store, `APPROVED_ALERT_SHA256` matching the exact draft and a separate `--dispatch` invocation. CI comments have the same review requirement through `scripts/trust-comment.mjs` and `XGUARD_APPROVED_SHA`. Avoid publishing private receipt links. Never export contacts to public workflow artifacts.

Each scan generates an ephemeral ES256 key. Trust the snapshot only through the reviewed release or authenticated import. A complete successful revision can be read via `/v2/evidence/{slug}?revision={sha256}`. The API signs the observation digest using the environment's ProofAuthority. A scan signature alone is a separate provenance layer. A partial import, invalid signature or older revision cannot replace the active index.

## HTML integrity at the edge

The live HTML surface sets `no-transform` alongside the existing private or public cache policy. Cloudflare [documents the effect on automatic beacon injection](https://developers.cloudflare.com/web-analytics/faq/). The monitored pages keep their strict script policy. Do not add third-party analytics to checkout, claims or receipt handling. Use the existing Worker metrics and payment reconciliation for operations. The live smoke test checks for both the directive and the absence of an injected beacon.

## Promotion and rollback

Deploy only after CI, CodeQL, the isolated staging run and independent smoke tests pass on the reviewed source. The staging Worker has its own two SQLite namespaces and has no settlement binding, cron, PayPal credentials or live intake. Staging therefore expects prepaid ready=false and rejects submissions. The live checkout must report ready=true. Use `node scripts/trust-smoke.mjs --legacy` before the first v2 rollout. Run `node scripts/trust-smoke.mjs` on production after promotion. Use `node scripts/verify-index-receipts.mjs` to verify all public observation signatures against a single Worker version and the public key fetched from that deployment.

The existing main workflow uses `scripts/release-paid-intelligence.mjs`. It captures the active Worker ID before deployment, checks migrations, tests the candidate at 0%, moves to 5% and then to 100% with repeat probes. Failure restores the captured control if the active versions still belong to that release. Stop if a concurrent rollout changes the control. [Cloudflare deployment guide](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)

[Cloudflare assigns a version to each Durable Object](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/with-durable-objects/) during a gradual rollout. When a new Worker receives the prior object's exact unknown-route response on the active snapshot read, it displays the signed release records with no owner seals. The candidate smoke checks every bundled score and timestamp. The page does not substitute any data for a storage outage, historical lookup or write. Submissions that cannot be stored fail closed. At full deployment the smoke test requires `storage: connected` in the public index. A legacy reader at full rollout fails the release check.

For this first release only, the verified control is `676c697d-94f2-451d-a073-620a743a3256` on `e166d7965548d7610015b42175ab5df0bf010a1d`. Reconfirm before using. From the root with a trusted operator environment, restore the Worker with one command.

```sh
apps/relay/node_modules/.bin/wrangler versions deploy 676c697d-94f2-451d-a073-620a743a3256@100 --yes --config apps/relay/wrangler.jsonc
```

From a clean incident branch based on the merge, reverse an ordinary merge commit with `git revert --no-edit -m 1 "$MERGE_SHA"`. For a squash merge use `git revert --no-edit "$SQUASH_SHA"`. Review the diff against the old tree and use the normal protected workflow. Reverting code does not undo settlement, delete evidence, revert DNS or restore credentials. Confirm `node scripts/trust-smoke.mjs --legacy`, receipt key continuity and order recovery. Keep the manifest publication gate in force when reviewing any revert.
