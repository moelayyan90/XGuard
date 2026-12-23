# xguard-gate

Staged CLI. From this directory run `npm ci && npm run build` and `node dist/cli.js audit . --plan`. Once published the executable is `npx xguard-gate audit .`.

Review the local plan first. The command sends direct package names, pinned versions, runtime and peer constraints, and both supplied API documents to XGuard. Use only approved non-secret inputs. It does not run project scripts, install dependencies, or sign payments. It reads package.json with package-lock.json, requirements.txt, project.dependencies or Poetry dependencies, and paired openapi.before.json and openapi.json files (also yaml or yml). Pin Python dependencies with ==. Resolve ranges, private sources, and missing baselines locally. Check transitive dependencies separately.

Use --quote for an unsigned fee check. Without XGUARD_TEAM_KEY the command will not authorize a deployment. The team check groups up to six atomic checks per signed decision. JSON includes evidence and verification links. Exit codes are 0 for ALLOW or intentional preview, 1 for BLOCK, 2 for REVIEW, configuration or transport errors. A plan is never an approval.

To compare documented OpenAI text prices, create `xguard.models.json` with two provider model IDs, current first and proposed second. Supply a workload, for example `{"models":["gpt-4o","gpt-4o-mini"],"input_tokens":15000,"output_tokens":600}`. These are example inputs. A price comparison needs both current model cards. The CLI includes the comparison and source references in the signed evidence. A higher estimate requires review. Inspect scope limitations for non-text charges.
