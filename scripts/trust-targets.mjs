// Reviewed primary sources only. No input URLs, crawling, credentials or follow-up redirects.
const npm =
  'react vue angular typescript eslint vite webpack rollup esbuild next nuxt svelte express fastify koa hono zod ajv lodash semver axios undici pg redis ws graphql prisma vitest jest prettier tailwindcss stripe openai langchain @anthropic-ai/sdk @modelcontextprotocol/sdk @modelcontextprotocol/server-filesystem @modelcontextprotocol/server-memory @modelcontextprotocol/server-sequential-thinking @playwright/mcp @cloudflare/workers-types'.split(
    ' ',
  );
const pypi =
  'requests urllib3 httpx httpcore fastapi starlette uvicorn django flask sqlalchemy pydantic numpy scipy pandas matplotlib pillow pytest mypy ruff boto3 google-cloud-storage azure-core torch tensorflow transformers openai anthropic langchain langgraph crewai autogen-agentchat mcp fastmcp stripe cryptography jinja2 packaging click rich pip'.split(
    ' ',
  );
const statuses = {
  github: 'www.githubstatus.com',
  cloudflare: 'www.cloudflarestatus.com',
  npm: 'status.npmjs.org',
  pypi: 'status.python.org',
  openai: 'status.openai.com',
  anthropic: 'status.claude.com',
  vercel: 'www.vercel-status.com',
  atlassian: 'status.atlassian.com',
  discord: 'discordstatus.com',
};
const documents = {
  xguard: ['agent', 'https://api.xguardgate.com/.well-known/agent-card.json'],
  'xguard-api': ['openapi', 'https://api.xguardgate.com/openapi.json'],
  'xguard-pricing': ['pricing', 'https://api.xguardgate.com/api/intelligence/v1/catalog'],
  'xguard-mcp': ['mcp', 'https://api.xguardgate.com/mcp/server-card'],
  'stripe-api': ['openapi', 'https://raw.githubusercontent.com/stripe/openapi/master/openapi/spec3.json'],
  petstore: ['openapi', 'https://petstore3.swagger.io/api/v3/openapi.json'],
  'stripe-docs': ['docs', 'https://docs.stripe.com/llms.txt'],
  'mcp-docs': ['docs', 'https://modelcontextprotocol.io/llms.txt'],
  'cloudflare-docs': ['docs', 'https://developers.cloudflare.com/llms.txt'],
  'vercel-docs': ['docs', 'https://vercel.com/llms.txt'],
};
export const targets = [
  ...npm.map((name) => [
    'npm-' + name.replace('@', '').replace('/', '-'),
    'npm',
    'https://registry.npmjs.org/' + encodeURIComponent(name) + '/latest',
    name,
  ]),
  ...pypi.map((name) => ['pypi-' + name, 'PyPI', 'https://pypi.org/pypi/' + name + '/json', name]),
  ...Object.entries(statuses).map(([name, domain]) => [
    name + '-status',
    'status',
    'https://' + domain + '/api/v2/status.json',
    name,
  ]),
  ...Object.entries(documents).map(([name, v]) => [name, ...v, name]),
].map(([slug, kind, url, name]) => ({ slug, kind, url, name }));
