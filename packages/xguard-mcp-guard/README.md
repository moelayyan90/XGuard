# xguard-mcp-guard

Staged Node 22+ ESM middleware with no runtime dependencies. From this directory run `npm ci && npm run build`.

```js
import { Guard } from './dist/index.js'
const gate = new Guard({apiKey: process.env.XGUARD_TEAM_KEY})
await gate.run({action:'read',target:'xguard'}, async () => 'executed')
```

Wrap calls with `gate.wrap(describe, invoke)` where describe maps the actual arguments to a trusted action. Call this around MCP callTool, an OpenAI or Anthropic tool function, or a LangChain tool. A remote MCP connection alone does not intercept actions.

Use `new Guard().quote(action)` for a free price check. Supply only one of apiKey, prepaid ({order,token}) or pay (a callback receiving the 402 Response and returning a Payment-Signature after independent approval and budget checks). The service key is fetched over HTTPS or pinned with key. Local verification uses verifyReceipt(receipt,jwk). Pin policy limits outside the model. Only read results may be cached with ttlMs (default zero, max 15000). failMode "open" permits read-only network outages only. Never classify a mutation as read. A denial, review, bad signature or HTTP error always stops execution.
