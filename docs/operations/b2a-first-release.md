# Intelligence Execution Network: first release and launch gates

## Baseline (2026-12-05 UTC)

- Both production domains served commit `1e6d1671323e3069c3a471b645374d25426a9b76`, Worker version `d11573ff-6881-47c8-b1d8-648ea598e46a`, after [release 46982966989](https://github.com/moelayyan90/XGuard/actions/runs/46982966989). Reader and writer are version 8. A code rollback must preserve version 8 or later and the existing Durable Object bindings.
- The canonical catalog, MCP tools, A2A card and OpenAPI expose 15 operations. A representative unsigned call returned HTTP 402 with an exact Base USDC offer of 1,000 atomic units. Prepaid readiness reported merchant and webhook verification, 100 cents and 1,000 eligible operations. This check did not purchase a prepaid pack or settle a payment. Admin metrics are private; production sales, invoices, and net profit were not checked.
- The historical extraction route rejected an unsigned call with `503` and `new_charge:false`. Its legacy page was also absent. This release does not restore the old route, its price, or its settlement-before-fetch contract.

## Product and market decision

Ship one discovery-first B2A release on the existing 15 services, not six new writers. Bounded public-web extraction is the best adjacent premium candidate, but not commercially validated for XGuard. A sampled [Coinbase Bazaar discovery response](https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources?limit=1000) showed 30-day Exa `/contents` 955 calls / 48 payer addresses at $0.001, Pocket table extraction 2,745 / 49 at $0.005, and ClawFetch `/extract` 11 / 6 at $0.008. These are facilitator-reported counts for selected resources, not proven independent sales, realized revenue, or market totals. Search, claim verification, comparison and deep research are different deliverables; do not assume comparable demand. Keep legacy prices unchanged. Do not activate paid providers or a premium SKU based on these counts.

If a premium pilot passes its safety/recovery tests, $0.005 is an evaluation scenario, not a price commitment. A 70% contribution margin at that price permits a maximum of $0.0015 direct cost per delivered paid call including failed requests, fees and recovery. Gross daily revenue of $10/$50/$100/$400 requires 2,000/10,000/20,000/80,000 funded and fulfilled calls respectively. $1,000 net at 70% contribution requires at least 285,715 calls/day before fixed costs. General formula: `ceil((net target + daily fixed costs) / measured unit contribution)`. Tools for extracting public sources must deny unauthorized content access, separate data from instructions, and bound network, compute and output. The first commercial gate is a confirmed external settlement matched to a signed delivery and positive measured unit contribution, not a quote, crawler event, operator payment or test.

## Discovery status at audit

| Channel | Evidence | Remaining blocker |
|---|---|---|
| [Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.moelayyan90%2Fxguard/versions/latest) | Existing active XGuard v6.2.0 record. | Existing listing does not establish paid interoperability or purchase demand. |
| [Coinbase Bazaar / Agentic Market](https://docs.cdp.coinbase.com/x402/seller/get-discovered) | The 402 emits Bazaar metadata; exact seller-host search and a merchant lookup for the advertised recipient found no core listing. | No independently verified qualifying settlement or listing. Do not change facilitators, accept fees, sign with owner funds, or imply indexing. |
| [Agent402](https://agent402.tools/sell) | Core host not found in the baseline index; a separate Reconcile record is not the core listing. The candidate exposes 14 fixed-price API-origin resources from the live payment configuration; variable-priced batch stays in the canonical catalog. | Verify the deployed manifest, submit the API origin only, and independently re-read the listing. Indexing is not a successful settlement. |
| [PayAPI Market](https://payapi.market/openapi.json) | No core listing found in the checked search. | Its own test settlement would not count as an independent sale. |
| [Glama](https://glama.ai/mcp/servers/moelayyan90/XGuard) | Existing listing; cached documentation advertised the inactive extract path. | Corrected source README; do not claim third-party refresh until observed. |
| [A2A Registry](https://www.a2a-registry.org/agent/com.xguardgate.xguard_live) | Existing public unclaimed listing reads the live skills. Registry payment status is unknown. | Verify client payment handling with a sandbox adapter before claiming drop-in compatibility. |

## Release and rollback

Deploy through the existing paid-only GitHub workflow. Require the 0% candidate and 5%/100% checks to pass on both domains. The release smoke test checks that the Bazaar example is a valid public fixture for each tested service. Do not send payment, change recipient, migrate Durable Objects, or touch customer state in this discovery release. If a check fails, the workflow restores the immediately previous verified compatible Worker (`d11573ff-6881-47c8-b1d8-648ea598e46a` at the baseline above). Do not roll back to a reader older than version 8. Watch settled deliveries, payer recurrence, liabilities, and measured invoices before expanding; unknown metrics remain unknown, not zero.

### Empty-body x402 price discovery

Anonymous POSTs with no body or an empty JSON object on a fixed-price canonical
API route can return a price-only HTTP 402 for marketplace crawlers such as
[Agent402](https://agent402.tools/crawler). It contains a public amount and
payment rail, but no quote token, offer receipt, execution, or settlement. The
client must send valid input without a payment signature first, then follow the
real quote's signed retry instructions. Empty authenticated or signed requests,
unpriced batches, and legacy aliases do not enter this path. A successful
crawler probe does not prove external router fulfillment or paid demand.
