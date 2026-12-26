# XGuard distribution pack

The official [MCP listing](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.moelayyan90%2Fxguard/versions/7.0.0) and [GitHub 2.0.0 release](https://github.com/moelayyan90/XGuard/releases/tag/v2.0.0) are live. The GitHub release includes the CLI, guards, Action and SHA256SUMS. The other submissions and social copy below remain drafts. Use the released domain only after validating the live version. Record the exact payload hash, destination, owner approval, UTC, submission URL and result. If an existing listing is found, update it in place. Never send a sales pitch as a bug report.

## Canonical listing

| Field | Copy |
|---|---|
| Name | XGuard Pre-Action Trust Gate |
| Tagline | Check an agent action before it runs. Verify the decision afterward. |
| Description | Check proposed software releases, supplier purchases, API calls and model changes against public evidence and application limits. Verify the signed verdict and inspect the UTC record. |
| Site | https://xguardgate.com |
| Source | https://github.com/moelayyan90/XGuard |
| Connect | https://xguardgate.com/install |
| Remote MCP | https://xguardgate.com/mcp · Streamable HTTP |
| A2A | https://api.xguardgate.com/.well-known/agent-card.json |
| MCP manifest | https://xguardgate.com/server.json · io.github.moelayyan90/xguard · 7.0.0 |
| OpenAPI | https://api.xguardgate.com/openapi.json |
| Catalog | https://api.xguardgate.com/api/intelligence/v1/catalog |
| Pricing | https://xguardgate.com/#pricing |
| Index and proof | https://xguardgate.com/trust-index · https://xguardgate.com/verify |
| Categories | Developer tools, agent infrastructure, API management, CI/CD |
| Tags | ai-agents, mcp, x402, a2a, agent-security, openapi, osv, trust-index, usdc, base, cloudflare-workers, devops |

After separate owner approval, this [GitHub CLI command](https://cli.github.com/manual/gh_repo_edit) preserves unrelated topics.

```sh
gh repo edit moelayyan90/XGuard --description 'Pre-action checks and signed decision receipts for AI agents, software releases and autonomous commerce.' --homepage https://xguardgate.com --add-topic ai-agents,mcp,x402,a2a,agent-security,openapi,osv,trust-index,usdc,base,cloudflare-workers,devops
```

## Client manifests

Keep credentials outside shared configuration. Connect without payment and inspect `tools/list`. The 15 legacy names and four additional names must match the README. Enforce decisions separately at the tool runner.

VS Code · `.vscode/mcp.json`

```json
{"servers":{"xguard":{"type":"http","url":"https://api.xguardgate.com/api/intelligence/v1/mcp"}}}
```

Cursor · `.cursor/mcp.json`

```json
{"mcpServers":{"xguard":{"url":"https://api.xguardgate.com/api/intelligence/v1/mcp"}}}
```

Windsurf clients with remote MCP · merge into the client's MCP settings without replacing other servers.

```json
{"mcpServers":{"xguard":{"serverUrl":"https://api.xguardgate.com/api/intelligence/v1/mcp"}}}
```

Claude Desktop · add `https://xguardgate.com/mcp` in the remote custom connector settings where available. For an organization that already has an approved local `mcp-remote` executable on PATH, the desktop stdio alternative is

```json
{"mcpServers":{"xguard":{"command":"mcp-remote","args":["https://xguardgate.com/mcp"]}}}
```

Claude Code and Codex CLI

```sh
claude mcp add --transport http xguard https://xguardgate.com/mcp
codex mcp add xguard --url https://xguardgate.com/mcp
```

The existing WordPress, Go, Python, Cloudflare, intelligence and payment integrations retain their APIs. No independent Chrome extension or packaged VS Code extension was located. Do not advertise an extension download.

## Package and directory review

Build with `release.yml` using the exact reviewed SHA as `reviewed_commit`. This workflow builds an archive only. Verify the checksums and inspect the actual files before separate approval for each public registry. Confirm account ownership, name availability and license. A namespace conflict stops that submission.

| Destination | Exact material and human action |
|---|---|
| [npm](https://www.npmjs.com/) | Review `xguard-mcp-guard-2.0.0.tgz` and `xguard-gate-2.0.0.tgz` with `npm publish --dry-run ./xguard-mcp-guard-2.0.0.tgz` and the corresponding CLI archive. After approval publish each inspected tarball with public access. Verify named imports, executable and integrity in a clean directory. |
| [PyPI](https://pypi.org/) | Project `xguard-mcp-guard`, version 2.0.0, import `xguard_mcp_guard`. Check the wheel and sdist with `python -m twine check xguard_mcp_guard-2.0.0*`. Publish the reviewed build through the owner's trusted publisher only. |
| [Official MCP Registry](https://modelcontextprotocol.io/registry/quickstart) | Use the root `server.json` unchanged. Run `node apps/relay/test/trust-contracts.mjs`. Compare the live JSON and check the existing namespace/version. After approval run the manual publish workflow on main with `sha256sum server.json` as `approved_manifest_sha256`. Confirm the exact registry record. |
| [Smithery](https://smithery.ai/) | Look for XGuard in the public directory. Submit or request correction of the direct remote URL only if the directory accepts the listing. [Service changes](https://www.smithery.ai/future) affect old proxy URLs. |
| [Glama](https://glama.ai/mcp/servers) | Use Add Server or claim the existing GitHub source. Retain the existing ownership document. Confirm the public proof matches it and attach the remote URL and 19-tool inventory. |
| [PulseMCP](https://www.pulsemcp.com/submit) | Select server, paste the canonical name, source, description and remote URL. Disclose free discovery, paid operations and invoice options. |
| [Awesome MCP Servers](https://github.com/punkpeye/awesome-mcp-servers/blob/main/CONTRIBUTING.md) | Check eligibility and duplicate listings first. Suggested PR title “Add XGuard under developer tools”. Proposed entry “ [XGuard](https://github.com/moelayyan90/XGuard) · Remote MCP service for evidence checks and signed pre-action decisions. Free discovery and paid checks.” Adapt ordering and required markers after maintainer review. |
| [GitHub Marketplace](https://docs.github.com/en/actions/how-tos/create-and-publish-actions/publish-in-github-marketplace) | Review root `action.yml`, nested Gatekeeper and action sources. Use the reviewed SHA. The release tag `v2.0.0` points to `588b4067ae610dd13a38f941f6a8b17d6921923d`. Review the root ATS-100 default and explicit clearance mode. If repository eligibility prevents listing, keep SHA-pinned use and request approval for a dedicated Action repository. |
| [APIs.guru](https://apis.guru/add-api) | Submit the public OpenAPI URL and source after validating 3.1 path-level servers. Use provider `xguardgate.com`, category developer tools. Resolve any requested license or provenance fields before submission. |
| [RapidAPI](https://rapidapi.com/) | Draft “XGuard Pre-Action Trust Gate” under developer tools. Import the OpenAPI document with HTTPS host `api.xguardgate.com`. Test forwarding of 402 and all quote, payment and idempotency headers privately. Disable paid listings until the provider confirms forwarding and a single billing model. |

Use the current name and tagline, canonical site and the untouched desktop and mobile captures. No invented install counts, endorsements, performance numbers or external seals.

## Launch drafts

### Product Hunt

**XGuard · Verify agent decisions before a purchase or deployment**

An autonomous workflow can approve the wrong recipient or break a client even if every tool call succeeds. XGuard checks the proposed operation, returns ALLOW, BLOCK or REVIEW and signs the evidence. Try the free price check, inspect a public record and verify a receipt. The guard must be installed in your executor to enforce the result.

Maker comment · Which part of a decision would your finance or release team want to replay first? I'd like feedback on the minimum useful evidence.

### Show HN

**Show HN: XGuard – a signed pre-action check for AI tool calls**

I built a gate around the code that actually invokes a tool. The caller supplies the target, policy and checks. The runner validates the response against its request and evidence. A missing source can stop settlement, while a review decision stops execution. The repo includes tests for a removed OpenAPI operation, a changed receipt and a retried prepaid call. I would value criticism of the boundary between a provider observation and an execution policy. https://github.com/moelayyan90/XGuard

### Indie Hackers

I am testing whether a dated decision receipt is useful to teams shipping agents. XGuard offers a per-operation service, a paid release review and an optional monitoring plan. What would make a release review worth paying for? I am collecting feedback on the evidence itself. https://xguardgate.com/audit

### Dev.to · Where to put an agent's spending limit

A tool description can tell a model about a budget, but the code holding the payment credential has the final say. In XGuard the caller constructs a proposed purchase with an amount in cents and a maximum supplied by the application. A USD 150 proposal against a USD 100 limit blocks. Missing counterparty evidence can still require review under the limit.

The runner creates a nonce, sends the proposed action and validates a signed decision. It checks the public key, exact request digest, response age and evidence before opening the execution path. A deployment check can include two bounded OpenAPI documents. Removing a route gives the reviewer a specific change to investigate. The verified decision can later be exported by UTC cutoff.

To reproduce the failure path, run the root tests, build the CLI and use `node packages/xguard-gate/dist/cli.js audit . --plan` in an approved project. Inspect the plan before submitting anything. Repeat with a removed path and compare the signed evidence. Keep a separate execution log. A valid decision alone cannot prove that payment settled.

### Reddit drafts

**Developer tools** · I maintain XGuard and would like feedback on its receipt format. The tests compare a tool request to the signed verdict and reject a modified evidence array. Which fields would you need to investigate an incorrect deploy decision?

**Agent engineering** · How do you keep an agent from reusing an approval for a different purchase? I built a wrapper that binds the decision to the request and checks freshness before it invokes the tool. I would welcome review of the read-only cache policy.

Use only communities that permit the post and disclose affiliation. Avoid repetitions or unsolicited DMs.

### X and LinkedIn

- X bio · Pre-action checks for AI agents. Verify the signed evidence behind a purchase, API call or deployment. https://xguardgate.com
- LinkedIn bio · XGuard helps engineering and operations teams enforce action limits and replay signed decisions. Explore public metadata, request a correction, or scope a pre-release review.
- Banner copy · Check before execution. Keep the signed decision.
- Pinned post 1 · Before an agent spends or deploys, give the executor the exact action and an independent policy. XGuard returns ALLOW, BLOCK or REVIEW.
- Pinned post 2 · A public profile shows what was actually observed and when. Review your listing or request a correction for free. https://xguardgate.com/trust-index
- Pinned post 3 · Inspect evidence, verify a signature and try the free price check. https://xguardgate.com/verify · https://xguardgate.com/#pricing

## Operations checklist

1. Compare apex and API host TLS, canonical URL, www redirect and existing Worker routes. Read current authoritative A, AAAA, CNAME, CAA, TXT and MX records before any change. Keep the badge on `/badge/`. Do not create a badge subdomain or change existing DNS.
2. Inventory existing SPF, active DKIM selectors from the approved mail provider and `_dmarc` TXT policy. Check alignment and the reporting mailbox. Confirm any verification TXT records with the owner. Avoid conflicting SPF records or unauthorised sending domains. No new sending service is implied.
3. Monitor 200 responses for the website, catalog, public key, OpenAPI, A2A, index, SVG, JSON badge, claim, audit and verifier pages. Confirm `GET /v1/prepaid/config` has 100 cents, 1,000 units and the expected merchant readiness. Test an empty legacy POST for a 402 price advertisement, never a wallet signature.
4. Alert the operator to unexpected status, missing keys, signature failures, stale records, anomalous 429 rates, new checkout errors or two missed scan windows. Run `node scripts/trust-smoke.mjs` after every rollout. Keep failures separate from paid traffic. Use draft alerts and approved channels only.
