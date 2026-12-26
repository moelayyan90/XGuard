# XGuard · Pre-Action Trust Gate

**No high-value autonomous agent action executes without XGuard clearance.**

Make this an execution policy in the tool runner, purchasing service or deployment job you control. An agent proposes an action. Your application supplies its limits and required checks. Only a fresh, matching, signed `ALLOW` runs the wrapped operation. `BLOCK` stops it and `REVIEW` sends it to a human. Installing a manifest alone cannot enforce this rule.

[Trust Index](https://xguardgate.com/trust-index) · [Clearance](https://xguardgate.com/clearance) · [Verify](https://xguardgate.com/verify) · [Audit](https://xguardgate.com/audit) · [Enterprise](https://xguardgate.com/enterprise) · [Live catalog](https://api.xguardgate.com/api/intelligence/v1/catalog)

The v2 links and self-observation badges below target the release domain. Check the catalog for `trust_gate` before using v2. The service can only describe evidence it actually observed. A badge does not establish identity, solvency or legal compliance.

[![XGuard agent card](https://xguardgate.com/badge/xguard.svg)](https://xguardgate.com/trust-index/xguard)
[![XGuard API](https://xguardgate.com/badge/xguard-api.svg)](https://xguardgate.com/trust-index/xguard-api)

## Run the gate

Install the [2.0.0 release](https://github.com/moelayyan90/XGuard/releases/tag/v2.0.0) from GitHub. Verify downloaded files against SHA256SUMS. Use Node 24 and a Python 3.11+ virtual environment. The [official MCP listing](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.moelayyan90%2Fxguard/versions/7.0.0) uses a separate service version.

```sh
npm install https://github.com/moelayyan90/XGuard/releases/download/v2.0.0/xguard-mcp-guard-2.0.0.tgz
python -m pip install https://github.com/moelayyan90/XGuard/releases/download/v2.0.0/xguard_mcp_guard-2.0.0-py3-none-any.whl
```

JavaScript and TypeScript callers can put this single call around an MCP, OpenAI, Anthropic, A2A or LangChain function. The example callback has no side effects.

```js
import { guard } from 'xguard-mcp-guard'
await guard({action:'read', target:'xguard'}, () => 'permitted', {apiKey:process.env.XGUARD_TEAM_KEY})
```

Python callers can wrap a synchronous CrewAI, LangGraph, AutoGen or MCP tool at the same boundary.

```python
import os
from xguard_mcp_guard import Guard
Guard(api_key=os.environ["XGUARD_TEAM_KEY"]).run({"action":"read","target":"xguard"}, lambda: "permitted")
```

The team key belongs on a trusted server. Use one payment rail per request. [Node options](packages/xguard-mcp-guard/README.md) and [Python options](packages/xguard-mcp-guard-py/README.md) cover x402 callbacks, prepaid balances, key pinning and opt-in read caching.

### Get a price without paying

```sh
curl -si https://api.xguardgate.com/api/intelligence/v1/facts -H 'Content-Type: application/json' -d '{}'
curl -si https://api.xguardgate.com/v2/clearance -H 'Content-Type: application/json' -d '{"action":"procure","target":"supplier","amount_cents":15000,"limit_cents":20000}'
```

Expect HTTP 402 and `Payment-Required`. The empty first request is a nonpayable price advertisement. The second returns a quote for the clearance service and does not initiate the underlying purchase. [Live Facts quickstart](https://xguardgate.com/guides/live-facts-x402) · [Check prepaid availability](https://xguardgate.com/v1/prepaid/config) · [Checkout and recovery](https://xguardgate.com/checkout)

## How decisions and evidence fit together

1. **Clearance** uses `POST /v2/clearance` or `/v2/ci-check`. Check declared releases, package advisories, model costs, compatibility, OpenAPI changes, provider evidence, current registry status and spending limits. A missing paid source aborts preparation before settlement.
2. **Audit vault** records the policy, request digest, evidence, UTC, verdict and proof. Paste the signed result or its `xgc_` ID in [Verify](https://xguardgate.com/verify). A signature authenticates the recorded decision. Execution and settlement need separate evidence.
3. **Trust Index** exposes [JSON](https://xguardgate.com/trust-index.json), source links, timestamps, badges and a [free correction channel](https://xguardgate.com/claim). A verified seal requires owner review and current evidence. Payment does not raise a score.

### Verify a clearance

Save a complete clearance response to `decision.json`. Use the public key from the service you queried, never a key supplied inside an untrusted receipt.

```sh
curl -fsS https://api.xguardgate.com/api/intelligence/v1/proof-key -o public-key.json
curl -fsS https://api.xguardgate.com/v2/verify -H 'Content-Type: application/json' --data-binary @decision.json
```

Require `valid: true`, match target, request hash, nonce, evidence and age, then enforce the signed verdict. [Offline verification examples and replay](docs/TRUST_OPERATIONS.md) cover Node and Python.

## CI and local audit

After a trusted checkout, add the following step to an authorized job. Keep keys out of untrusted fork workflows. Pin the revision reviewed by your team.

```yaml
- uses: moelayyan90/XGuard/.github/actions/xguard-gate@588b4067ae610dd13a38f941f6a8b17d6921923d
  with:
    team-key: ${{ secrets.XGUARD_TEAM_KEY }}
```

The default blocks failed or incomplete checks. The [root action](action.yml) retains its ATS-100 default. Use `mode: clearance` for the new path. [GitLab template](.gitlab/xguard-ci.yml) · [CLI instructions](packages/xguard-gate/README.md)

```sh
npx --yes --package=https://github.com/moelayyan90/XGuard/releases/download/v2.0.0/xguard-gate-2.0.0.tgz xguard-gate audit . --plan
```

Review the plan before sending any data. Supply only approved, non-secret project documents. After registry publication the command will be `npx xguard-gate audit .`.

## Compatibility

HTTP uses `POST https://api.xguardgate.com/api/intelligence/v1/{route}`. The MCP and A2A identifiers below remain available. One successful legacy operation costs USD 0.001.

| Existing service | Route | Tool |
|---|---|---|
| Live Facts 2.0 | facts | xguard.facts |
| Dependency Intelligence | dependencies | xguard.dependencies |
| API Breaking Changes | breaking-changes | xguard.breaking_changes |
| AI Model Intelligence | models | xguard.models |
| Code Compatibility | compatibility | xguard.compatibility |
| Production Failure Intelligence | failures | xguard.failures |
| Infrastructure Intelligence | infrastructure | xguard.infrastructure |
| AI Agent Tool Intelligence | tools | xguard.tools |
| Software Security Intelligence | security | xguard.security |
| Machine Decision API | decisions | xguard.decisions |
| Fact batch | batch | xguard.batch |
| Fact history | history | xguard.history |
| Historical value comparison | compare | xguard.compare |
| Fact changes | changes | xguard.changes |
| Observation evidence | evidence | xguard.evidence |

The four additions are `pre_action_clearance`, `check_trust_index`, `verify_receipt` and `generate_audit_brief`. Read the [MCP manifest](server.json), [A2A card](https://api.xguardgate.com/.well-known/agent-card.json), [OpenAPI](https://api.xguardgate.com/openapi.json) and [x402 descriptor](https://api.xguardgate.com/.well-known/x402). Connect through `https://xguardgate.com/mcp` with Streamable HTTP.

## Pricing

| Service | Terms in USD | How to start |
|---|---|---|
| Legacy intelligence | Discovery free, 0.001 per successful operation, 0.100 for 100. No subscription. | USDC on Base via x402 or prepaid 1 for 1,000 units. An unavailable batch item aborts the whole batch before settlement. |
| Verified monitoring | 99–999/month | [Claim an endpoint](https://xguardgate.com/claim) |
| Critical clearance | 0.50–10 fixed or marginal 0.1%–0.5%, 0.50 minimum | [Request a quote](https://xguardgate.com/clearance) |
| CI/CD Gatekeeper | 199–2,000/month | [Team inquiry](https://xguardgate.com/claim?plan=team) |
| Enterprise vault | 10,000–50,000 annually, prepaid by agreement | [Retention and invoicing](https://xguardgate.com/enterprise) |
| Pre-release audit | 1,500–4,000 per engagement | [48–72h sprint or pilot](https://xguardgate.com/audit) |

Commercial ranges are proposed terms. Without a configured billing link the form records an invoice inquiry. Agreements, support, retention and owner verification require human review.

## Build and operate

```sh
npm ci --prefix apps/relay
npm run check && npm test && npm run build
apps/relay/node_modules/.bin/wrangler deploy --dry-run --outdir .production-build --config apps/relay/wrangler.jsonc
python -m pip install -r scripts/trust-qa.txt
python -m playwright install chromium --only-shell
bash scripts/verify-trust.sh
```

[Operations and rollback](docs/TRUST_OPERATIONS.md) · [72-hour playbook](docs/72_HOUR_LAUNCH_PLAYBOOK.md) · [Ecosystem submissions](docs/ECOSYSTEM_SYNC.md) · [Payment recovery](docs/operations/paid-intelligence-transition.md) · [Migration history](docs/live/MIGRATION.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

Historical compute, extraction and earlier gateway materials remain in the repository for maintenance. Use the live catalog to determine what can be purchased. Synthetic probes and checkout inquiries are excluded from sales.
