from __future__ import annotations

import hashlib
import hmac
import time


class SignatureVerificationError(ValueError):
    pass


def sign_stripe_payload(payload: bytes, secret: str, timestamp: int | None = None) -> str:
    ts = int(time.time()) if timestamp is None else timestamp
    signed_payload = f"{ts}.".encode("utf-8") + payload
    digest = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return f"t={ts},v1={digest}"


def verify_stripe_signature(
    payload: bytes,
    sig_header: str | None,
    secret: str,
    tolerance_seconds: int = 300,
    now: int | None = None,
) -> int:
    if not sig_header:
        raise SignatureVerificationError("Missing Stripe-Signature header")

    parts: dict[str, list[str]] = {}
    for item in sig_header.split(","):
        key, sep, value = item.strip().partition("=")
        if not sep:
            continue
        parts.setdefault(key, []).append(value)

    if "t" not in parts or "v1" not in parts:
        raise SignatureVerificationError("Malformed Stripe-Signature header")

    try:
        timestamp = int(parts["t"][0])
    except ValueError as exc:
        raise SignatureVerificationError("Invalid signature timestamp") from exc

    current_ts = int(time.time()) if now is None else now
    if abs(current_ts - timestamp) > tolerance_seconds:
        raise SignatureVerificationError("Timestamp outside tolerance window")

    signed_payload = f"{timestamp}.".encode("utf-8") + payload
    expected = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()

    if not any(hmac.compare_digest(expected, candidate) for candidate in parts["v1"]):
        raise SignatureVerificationError("Signature mismatch")

    return timestamp
