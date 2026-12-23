# xguard-mcp-guard

From this directory use Python 3.11+ and `python -m pip install .`. The distribution is staged.

```python
from xguard_mcp_guard import Guard
import os
guard = Guard(api_key=os.environ["XGUARD_TEAM_KEY"])
result = guard.run({"action": "read", "target": "xguard"}, lambda: "executed")
```

Wrap synchronous tools with `guard.wrap(describe, function)`. For async tools check in an executor before awaiting the tool. A trusted policy must bind each target, amount, and limit to the real action. The caller supplies the policy. Avoid secrets in action inputs.

`Guard().quote(action)` never authorizes payment. Use exactly one of api_key, prepaid=(order,token) or pay=callback. Inspect the exact offer and enforce spending limits before returning a signature. Pin an authenticated public JWK with key= or load the key via HTTPS. Receipt verification rejects mismatched payloads and stale decisions. TTL is zero by default, capped at 15 seconds for reads only. fail_mode="open" permits explicit read operations during transport errors only. Mutations, HTTP errors, bad signatures, BLOCK and REVIEW always stop execution.
