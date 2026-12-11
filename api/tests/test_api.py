from __future__ import annotations

import json
import time

from fastapi.testclient import TestClient

from app.main import create_app
from app.stripe_sig import sign_stripe_payload

TEST_SECRET = "whsec_unit_test_secret_12345"


def make_client() -> TestClient:
    app = create_app(db_path=":memory:", stripe_webhook_secret=TEST_SECRET)
    return TestClient(app)


def test_healthz_and_summary() -> None:
    with make_client() as client:
        assert client.get("/healthz").status_code == 200
        res = client.get("/v1/metrics/summary")
        assert res.status_code == 200
        body = res.json()
        assert body["total_spend_usd"] > 0
        assert len(body["tenants"]) == 5
        assert len(body["hourly_usage"]) == 12


def test_stripe_webhook_verified_and_idempotent() -> None:
    payload = json.dumps(
        {
            "id": "evt_test_idempotent_001",
            "type": "invoice.payment_failed",
            "data": {
                "object": {
                    "amount_due": 24900,
                    "metadata": {"tenant_id": "ten_kestrel"},
                }
            },
        }
    ).encode("utf-8")
    sig = sign_stripe_payload(payload, TEST_SECRET)

    with make_client() as client:
        first = client.post(
            "/v1/webhooks/stripe",
            content=payload,
            headers={"Content-Type": "application/json", "Stripe-Signature": sig},
        )
        assert first.status_code == 200
        assert first.json()["verified"] is True
        assert first.json()["duplicate"] is False
        assert first.json()["amount_usd"] == 249.0

        second = client.post(
            "/v1/webhooks/stripe",
            content=payload,
            headers={"Content-Type": "application/json", "Stripe-Signature": sig},
        )
        assert second.status_code == 200
        assert second.json()["duplicate"] is True

        tenants = client.get("/v1/metrics/summary").json()["tenants"]
        kestrel = next(t for t in tenants if t["id"] == "ten_kestrel")
        assert kestrel["status"] == "past_due"


def test_stripe_webhook_rejects_tampered_payload_and_expired_ts() -> None:
    payload = json.dumps({"id": "evt_tampered", "type": "invoice.paid"}).encode("utf-8")
    sig = sign_stripe_payload(payload, TEST_SECRET)
    tampered = payload.replace(b"invoice.paid", b"invoice.void")

    with make_client() as client:
        bad_sig = client.post(
            "/v1/webhooks/stripe",
            content=tampered,
            headers={"Content-Type": "application/json", "Stripe-Signature": sig},
        )
        assert bad_sig.status_code == 400

        expired_sig = sign_stripe_payload(payload, TEST_SECRET, timestamp=int(time.time()) - 900)
        expired = client.post(
            "/v1/webhooks/stripe",
            content=payload,
            headers={"Content-Type": "application/json", "Stripe-Signature": expired_sig},
        )
        assert expired.status_code == 400


def test_update_tenant_quota_lifts_throttle() -> None:
    with make_client() as client:
        res = client.patch(
            "/v1/tenants/ten_verve/quota",
            json={"plan": "enterprise", "monthly_token_limit": 50_000_000},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["plan"] == "enterprise"
        assert body["status"] == "active"
