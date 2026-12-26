#!/usr/bin/env bash
set -euo pipefail
export WRANGLER_SEND_METRICS=false
node apps/relay/test/trust-contracts.mjs
node apps/relay/test/trust-workerd.mjs
node --test apps/relay/test/trust-protection.test.mjs
node apps/relay/test/prepaid-workerd.mjs --with-clearance
for pkg in xguard-gate xguard-mcp-guard; do
  dir="packages/$pkg"
  npm ci --prefix "$dir" --no-fund --no-audit
  npm audit --prefix "$dir" --omit=dev --audit-level=moderate
  npm test --prefix "$dir"
done
(
  cd packages/xguard-mcp-guard-py
  ruff check ./*.py
  mypy --strict ./*.py
  python -m unittest discover
  python -m build
)
node scripts/generate-outreach-pack.mjs
node scripts/trust-action-test.mjs
python scripts/trust-visual.py
