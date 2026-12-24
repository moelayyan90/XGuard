"""Synchronous agent middleware. No network activity until quote or check."""

import base64
import copy
import hashlib
import json
import time
import uuid
from collections.abc import Callable
from datetime import datetime
from typing import Any, Literal, ParamSpec, TypeVar

import httpx
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, utils

BASE = "https://api.xguardgate.com"
T = TypeVar("T")
P = ParamSpec("P")
Data = dict[str, Any]


def _decode(text: str) -> bytes:
    raw = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    if base64.urlsafe_b64encode(raw).decode().rstrip("=") != text:
        raise ValueError("noncanonical encoding")
    return raw


def _stable(obj: Any) -> str:
    return json.dumps(
        obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    )


def _digest(obj: Any) -> str:
    return hashlib.sha256(_stable(obj).encode()).hexdigest()


def verify_receipt(receipt: Data, key: Data) -> bool:
    try:
        a, b, s = receipt["proof"].split(".")
        h = json.loads(_decode(a))
        p = json.loads(_decode(b))
        if (
            h["alg"] != "ES256"
            or h["kid"] != "did:web:api.xguardgate.com#xguard-proofrail"
            or p["typ"] != "xguard-clearance-v2"
            or p["iss"] != BASE
            or _stable(p) != _stable(receipt["payload"])
        ):
            return False
        sig = _decode(s)
        if len(sig) != 64 or key["kty"] != "EC" or key["crv"] != "P-256":
            return False
        public = ec.EllipticCurvePublicNumbers(
            int.from_bytes(_decode(key["x"]), "big"),
            int.from_bytes(_decode(key["y"]), "big"),
            ec.SECP256R1(),
        ).public_key()
        der = utils.encode_dss_signature(
            int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big")
        )
        public.verify(der, (a + "." + b).encode(), ec.ECDSA(hashes.SHA256()))
        return True
    except (ValueError, TypeError, KeyError, AttributeError, InvalidSignature):
        return False


class Guard:
    def __init__(
        self,
        api_key: str | None = None,
        *,
        key: Data | None = None,
        prepaid: tuple[str, str] | None = None,
        pay: Callable[[httpx.Response], str] | None = None,
        fail_mode: Literal["closed", "open"] = "closed",
        ttl: float = 0,
        client: httpx.Client | None = None,
    ):
        if sum(bool(x) for x in (api_key, prepaid, pay)) > 1:
            raise ValueError("Select one payment rail")
        self.key = key
        self.api_key = api_key
        self.pay = pay
        self.prepaid = prepaid
        self.fail_mode = fail_mode
        self.ttl = max(0, min(ttl, 15))
        self.client = client
        self.cache: dict[str, tuple[float, Data]] = {}

    def _http(self, path: str, **kwargs: Any) -> httpx.Response:
        send = self.client.request if self.client else httpx.request
        return send(url=BASE + path, timeout=20, follow_redirects=False, **kwargs)

    def quote(self, action: Data) -> httpx.Response:
        return self._http(
            "/v2/clearance",
            method="POST",
            headers={"X-Guard-Client": "xguard-python/2"},
            json=action,
        )

    def check(self, action: Data) -> Data:
        ck = _stable(action)
        can_cache = (
            action["action"] == "read" and self.ttl > 0 and not action.get("nonce")
        )
        if can_cache and ck in self.cache and self.cache[ck][0] > time.time():
            return copy.deepcopy(self.cache[ck][1])
        query = {**action, "nonce": action.get("nonce") or str(uuid.uuid4())}
        headers = {
            "X-Guard-Client": "xguard-python/2",
            "Idempotency-Key": str(uuid.uuid4()),
        }
        if self.api_key:
            headers["Authorization"] = "Bearer " + self.api_key
        if self.prepaid:
            headers.update(
                {
                    "X-XGuard-Prepaid-Order": self.prepaid[0],
                    "X-XGuard-Checkout-Token": self.prepaid[1],
                }
            )
        r = self._http("/v2/clearance", method="POST", headers=headers, json=query)
        if r.status_code == 402 and self.pay:
            if not r.headers.get("payment-required") or not r.headers.get(
                "x-xguard-quote"
            ):
                raise ValueError("Not a payable offer")
            headers["X-XGuard-Quote"] = r.headers["x-xguard-quote"]
            headers["Payment-Signature"] = self.pay(r)
            r = self._http("/v2/clearance", method="POST", headers=headers, json=query)
        raw = r.raise_for_status().json()
        result: Data = raw.get("result", raw)
        rec = result["receipt"]
        key = (
            self.key
            or self._http("/api/intelligence/v1/proof-key", method="GET")
            .raise_for_status()
            .json()["jwk"]
        )
        if not verify_receipt(rec, key):
            raise ValueError("Invalid XGuard signature")
        p = rec["payload"]
        age = time.time() - datetime.fromisoformat(p["utc"]).timestamp()
        if (
            p["request_sha256"] != _digest(query)
            or p["evidence_sha256"] != _digest(result["evidence"])
            or p["verdict"] != result["verdict"]
            or p["target"] != query["target"]
            or p["action"] != query["action"]
            or not -30 <= age <= 120
        ):
            raise ValueError("Stale or mismatched clearance")
        if can_cache and p["verdict"] == "ALLOW":
            if len(self.cache) >= 100:
                self.cache.pop(next(iter(self.cache)))
            self.cache[ck] = (
                time.time() + min(self.ttl, 120 - age),
                copy.deepcopy(result),
            )
        return result

    def run(self, action: Data, execute: Callable[[], T]) -> T:
        try:
            result = self.check(action)
        except httpx.TransportError:
            if self.fail_mode == "open" and action["action"] == "read":
                return execute()
            raise
        if result["verdict"] != "ALLOW":
            raise PermissionError(
                result["verdict"] + " " + result["receipt"]["payload"]["id"]
            )
        return execute()

    def wrap(self, describe: Callable[P, Data], fn: Callable[P, T]) -> Callable[P, T]:
        def wrapped(*args: P.args, **kwargs: P.kwargs) -> T:
            return self.run(describe(*args, **kwargs), lambda: fn(*args, **kwargs))

        return wrapped
