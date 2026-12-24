# Contributing to XGuard

Work on a dedicated branch. Identify the public contract a change affects and provide a test that fails on the previous behavior. Use Node 24, a Python 3.12 virtual environment and the build commands in [README](README.md). Run `node apps/relay/test/paid-only-workerd.mjs` and `node apps/relay/test/prepaid-workerd.mjs` for any financial path.

Preserve all existing routes, tool names, signed formats, service prices and storage migrations. Check the actual base with `node scripts/durable-object-deploy-guard.mjs origin/main HEAD`. Include mobile and desktop evidence for UI work. Keep the original component styles.

Use only authorized public sources or local fixtures. Respect provider rate limits, exclude customer records and keep all real credentials out of commits, logs, screenshots and test data. Record unavailable measurements explicitly. Review every new seed and do not import URLs from outreach input.

Open a draft in this repository with the scope, tests, remaining risks and rollback. Wait for CI, CodeQL and isolated preview verification. Publication, outbound messages and live financial tests each require separate owner approval. Follow the [conduct policy](CODE_OF_CONDUCT.md) and [security reporting process](SECURITY.md).
