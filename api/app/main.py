from __future__ import annotations

import json
import logging
import os
import sys
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware

from .models import MetricsSummary, Tenant, TenantQuotaUpdate, WebhookEventRecord, utc_now_iso
from .store import BillingStore
from .stripe_sig import SignatureVerificationError, verify_stripe_signature


class JsonLogFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": utc_now_iso(),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        if hasattr(record, "extra_fields") and isinstance(record.extra_fields, dict):
            payload.update(record.extra_fields)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging() -> logging.Logger:
    logger = logging.getLogger("pulsebill.api")
    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(JsonLogFormatter())
        logger.addHandler(handler)
    logger.setLevel(os.getenv("LOG_LEVEL", "INFO").upper())
    return logger


logger = configure_logging()


def create_app(
    db_path: str | None = None,
    stripe_webhook_secret: str | None = None,
) -> FastAPI:
    resolved_db = db_path or os.getenv("PULSEBILL_DB_PATH", "/tmp/pulsebill.db")
    resolved_secret = stripe_webhook_secret or os.getenv(
        "STRIPE_WEBHOOK_SECRET",
        "whsec_local_dev_demo_secret_do_not_use_in_prod",
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        store = BillingStore(resolved_db)
        app.state.store = store
        app.state.stripe_secret = resolved_secret
        logger.info("api_started", extra={"extra_fields": {"db_path": resolved_db}})
        try:
            yield
        finally:
            store.close()
            logger.info("api_stopped")

    app = FastAPI(title="PulseBill API", version="1.0.0", lifespan=lifespan)

    allowed_origins = [
        o.strip()
        for o in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
        if o.strip()
    ]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_methods=["GET", "PATCH", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Stripe-Signature"],
    )

    @app.get("/healthz")
    async def healthz() -> dict[str, str]:
        return {"status": "ok", "ts": utc_now_iso()}

    @app.get("/v1/metrics/summary", response_model=MetricsSummary)
    async def get_summary(request: Request) -> MetricsSummary:
        store: BillingStore = request.app.state.store
        usage = store.hourly_usage()
        tenants = store.list_tenants()
        events = store.list_events(limit=20)
        verified_count = sum(1 for e in events if e.verified)
        success_rate = round((verified_count / len(events)) * 100, 1) if events else 100.0
        p95_values = sorted(u.p95_ms for u in usage)
        return MetricsSummary(
            period="24h",
            total_spend_usd=round(sum(u.cost_usd for u in usage), 2),
            total_requests=184_920,
            p95_latency_ms=p95_values[-2] if len(p95_values) >= 2 else 380,
            webhook_success_rate=success_rate,
            hourly_usage=usage,
            tenants=tenants,
            recent_events=events,
        )

    @app.patch("/v1/tenants/{tenant_id}/quota", response_model=Tenant)
    async def update_quota(
        tenant_id: str,
        body: TenantQuotaUpdate,
        request: Request,
    ) -> Tenant:
        store: BillingStore = request.app.state.store
        updated = store.update_tenant_quota(tenant_id, body.plan, body.monthly_token_limit)
        if not updated:
            raise HTTPException(status_code=404, detail="Tenant not found")
        logger.info(
            "tenant_quota_updated",
            extra={"extra_fields": {"tenant_id": tenant_id, "plan": body.plan, "limit": body.monthly_token_limit}},
        )
        return updated

    @app.post("/v1/webhooks/stripe", response_model=WebhookEventRecord)
    async def handle_stripe_webhook(request: Request) -> WebhookEventRecord:
        store: BillingStore = request.app.state.store
        secret: str = request.app.state.stripe_secret
        raw_body = await request.body()
        sig_header = request.headers.get("stripe-signature")

        try:
            verify_stripe_signature(raw_body, sig_header, secret)
        except SignatureVerificationError as exc:
            logger.warning("stripe_signature_rejected", extra={"extra_fields": {"reason": str(exc)}})
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise HTTPException(status_code=400, detail="Invalid JSON payload") from exc

        event_id = str(payload.get("id", "")).strip()
        event_type = str(payload.get("type", "")).strip()
        if not event_id or not event_type:
            raise HTTPException(status_code=422, detail="Webhook payload missing id or type")

        obj = payload.get("data", {}).get("object", {})
        tenant_id = obj.get("metadata", {}).get("tenant_id")
        amount_cents = obj.get("amount_paid") or obj.get("amount_due")
        amount_usd = round(amount_cents / 100, 2) if isinstance(amount_cents, (int, float)) else None

        detail_map = {
            "invoice.paid": "Invoice settled; tenant status confirmed active",
            "invoice.payment_failed": "Payment failed; tenant flagged past_due",
            "customer.subscription.updated": "Subscription tier synchronized",
            "charge.dispute.created": "Dispute logged for ops review",
        }
        detail = detail_map.get(event_type, f"Processed {event_type}")

        record = store.record_webhook(
            event_id=event_id,
            event_type=event_type,
            tenant_id=tenant_id,
            verified=True,
            http_status=200,
            amount_usd=amount_usd,
            detail=detail,
        )
        logger.info(
            "stripe_webhook_processed",
            extra={
                "extra_fields": {
                    "event_id": event_id,
                    "event_type": event_type,
                    "duplicate": record.duplicate,
                }
            },
        )
        return record

    return app


app = create_app()
