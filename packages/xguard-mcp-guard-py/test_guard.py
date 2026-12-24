import base64
import json
import unittest
from datetime import UTC, datetime

import httpx
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, utils

from xguard_mcp_guard import BASE, Guard, _digest, _stable, verify_receipt


def enc(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


class Tests(unittest.TestCase):
    def setUp(self) -> None:
        self.pair = ec.generate_private_key(ec.SECP256R1())
        numbers = self.pair.public_key().public_numbers()
        self.jwk = {
            "x": enc(numbers.x.to_bytes(32, "big")),
            "y": enc(numbers.y.to_bytes(32, "big")),
            "kty": "EC",
            "crv": "P-256",
        }
        self.calls = 0
        self.verdict = "ALLOW"
        self.q = {"action": "read", "target": "xguard"}

    def send(self, r: httpx.Request) -> httpx.Response:
        self.calls += 1
        q = json.loads(r.content)
        p = {
            "typ": "xguard-clearance-v2",
            "iss": BASE,
            "utc": datetime.now(UTC).isoformat(),
            "action": q["action"],
            "target": q["target"],
            "id": "fixture",
            "request_sha256": _digest(q),
            "evidence_sha256": _digest([]),
            "verdict": self.verdict,
        }
        message = (
            enc(
                _stable(
                    {
                        "alg": "ES256",
                        "kid": "did:web:api.xguardgate.com#xguard-proofrail",
                    }
                ).encode()
            )
            + "."
            + enc(_stable(p).encode())
        )
        a, b = utils.decode_dss_signature(
            self.pair.sign(message.encode(), ec.ECDSA(hashes.SHA256()))
        )
        proof = message + "." + enc(a.to_bytes(32, "big") + b.to_bytes(32, "big"))
        return httpx.Response(
            200,
            json={
                "receipt": {"payload": p, "proof": proof},
                "verdict": self.verdict,
                "evidence": [],
            },
        )

    def test_cache_and_signature(self) -> None:
        with httpx.Client(transport=httpx.MockTransport(self.send)) as c:
            g = Guard(key=self.jwk, client=c, ttl=5)
            rec = g.check(self.q)["receipt"]
            self.assertTrue(verify_receipt(rec, self.jwk))
            rec["payload"]["id"] = "edited"
            self.assertFalse(verify_receipt(rec, self.jwk))
            self.assertEqual(g.run(self.q, lambda: 42), 42)
            self.assertEqual(self.calls, 1)
            for v in ["BLOCK", "REVIEW"]:
                self.verdict = v
                with self.assertRaises(PermissionError):
                    g.run({"action": "deploy", "target": "project"}, lambda: 1)

    def test_fail_closed(self) -> None:
        def offline(r: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("offline")

        with httpx.Client(transport=httpx.MockTransport(offline)) as c:
            with self.assertRaises(httpx.ConnectError):
                Guard(client=c).run(self.q, lambda: 1)
            g = Guard(client=c, fail_mode="open")
            self.assertTrue(g.run(self.q, lambda: True))
            with self.assertRaises(httpx.ConnectError):
                g.run({"action": "pay", "target": "store"}, lambda: True)

    def test_missing_grant(self) -> None:
        with httpx.Client(
            transport=httpx.MockTransport(lambda r: httpx.Response(402))
        ) as c:
            g = Guard(client=c, fail_mode="open")
            self.assertEqual(g.quote(self.q).status_code, 402)
            with self.assertRaises(httpx.HTTPStatusError):
                g.run(self.q, lambda: True)
