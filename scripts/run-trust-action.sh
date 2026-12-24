#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cli="$root/packages/xguard-gate"
out="$(mktemp "${RUNNER_TEMP:-/tmp}/trust-report.XXXXXX")"
(cd "$cli" && env -u XGUARD_TEAM_KEY npm ci --ignore-scripts --no-fund --no-audit && env -u XGUARD_TEAM_KEY npm run build)
code=0
node "$cli/dist/cli.js" audit "${GITHUB_WORKSPACE:-$PWD}" > "$out" || code=$?
test -s "$out" || exit 2
node "$root/scripts/trust-comment.mjs" "$out"
echo "report=$out" >> "$GITHUB_OUTPUT"
cat "$out.comment.json" >> "$GITHUB_STEP_SUMMARY"
if [ "$code" = 1 ] && [ "${XGUARD_BLOCK:-true}" = false ]; then exit 0; fi
exit "$code"
