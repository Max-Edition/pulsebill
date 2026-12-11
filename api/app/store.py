from __future__ import annotations

import sqlite3
from pathlib import Path

from .models import PlanTier, Tenant, UsageBucket, WebhookEventRecord, utc_now_iso

SEED_TENANTS: list[tuple[str, str, str, int, int, float, str]] = [
    ("ten_nordic_ai", "Nordic Logistics AI", "enterprise", 50_000_000, 34_820_000, 412.60, "active"),
    ("ten_kestrel", "Kestrel Support", "growth", 15_000_000, 11_940_000, 148.25, "active"),
    ("ten_verve", "Verve Legal Search", "growth", 15_000_000, 14_780_000, 189.40, "throttled"),
    ("ten_monolith", "Monolith Docs", "starter", 3_000_000, 1_120_000, 16.80, "active"),
    ("ten_finpulse", "FinPulse Ops", "enterprise", 80_000_000, 52_310_000, 628.90, "past_due"),
]

SEED_USAGE: list[UsageBucket] = [
    UsageBucket(hour="00:00", claude_tokens=1_420_000, gpt_tokens=980_000, gemini_tokens=1_850_000, cost_usd=42.10, p95_ms=318),
    UsageBucket(hour="02:00", claude_tokens=1_180_000, gpt_tokens=840_000, gemini_tokens=1_520_000, cost_usd=35.40, p95_ms=295),
    UsageBucket(hour="04:00", claude_tokens=1_050_000, gpt_tokens=790_000, gemini_tokens=1_410_000, cost_usd=31.90, p95_ms=284),
    UsageBucket(hour="06:00", claude_tokens=1_690_000, gpt_tokens=1_140_000, gemini_tokens=2_110_000, cost_usd=49.80, p95_ms=332),
    UsageBucket(hour="08:00", claude_tokens=2_480_000, gpt_tokens=1_620_000, gemini_tokens=2_940_000, cost_usd=71.30, p95_ms=368),
    UsageBucket(hour="10:00", claude_tokens=3_120_000, gpt_tokens=2_080_000, gemini_tokens=3_650_000, cost_usd=89.60, p95_ms=412),
    UsageBucket(hour="12:00", claude_tokens=3_490_000, gpt_tokens=2_290_000, gemini_tokens=3_920_000, cost_usd=98.40, p95_ms=429),
    UsageBucket(hour="14:00", claude_tokens=3_860_000, gpt_tokens=2_510_000, gemini_tokens=4_180_000, cost_usd=108.20, p95_ms=446),
    UsageBucket(hour="16:00", claude_tokens=3_410_000, gpt_tokens=2_140_000, gemini_tokens=3_710_000, cost_usd=94.75, p95_ms=398),
    UsageBucket(hour="18:00", claude_tokens=2_740_000, gpt_tokens=1_820_000, gemini_tokens=3_090_000, cost_usd=77.15, p95_ms=361),
    UsageBucket(hour="20:00", claude_tokens=2_150_000, gpt_tokens=1_460_000, gemini_tokens=2_540_000, cost_usd=61.40, p95_ms=340),
    UsageBucket(hour="22:00", claude_tokens=1_780_000, gpt_tokens=1_190_000, gemini_tokens=2_180_000, cost_usd=51.20, p95_ms=322),
]

SEED_EVENTS: list[tuple[str, str, str, int, int, int, float | None, str, str]] = [
    ("evt_3Qx9a2Lk8m01", "invoice.paid", "ten_nordic_ai", 1, 0, 200, 412.60, "2026-12-11T14:42:10Z", "Settled monthly usage invoice"),
    ("evt_3Qx9a2Lk8m02", "invoice.payment_failed", "ten_finpulse", 1, 0, 200, 628.90, "2026-12-11T14:19:04Z", "Card declined; marked tenant past_due"),
    ("evt_3Qx9a2Lk8m03", "customer.subscription.updated", "ten_kestrel", 1, 0, 200, 149.00, "2026-12-11T13:55:29Z", "Upgraded tier to growth (15M tokens)"),
    ("evt_3Qx9a2Lk8m04", "usage.threshold.reached", "ten_verve", 1, 0, 200, None, "2026-12-11T13:11:42Z", "98.5% quota used; soft rate-limit enabled"),
]


class BillingStore:
    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        if db_path != ":memory:":
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._conn:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS tenants (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    plan TEXT NOT NULL,
                    monthly_token_limit INTEGER NOT NULL,
                    tokens_used INTEGER NOT NULL,
                    spend_usd REAL NOT NULL,
                    status TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS webhook_events (
                    event_id TEXT PRIMARY KEY,
                    event_type TEXT NOT NULL,
                    tenant_id TEXT,
                    verified INTEGER NOT NULL,
                    duplicate INTEGER NOT NULL DEFAULT 0,
                    http_status INTEGER NOT NULL,
                    amount_usd REAL,
                    received_at TEXT NOT NULL,
                    detail TEXT NOT NULL
                );
                """
            )
            count = self._conn.execute("SELECT COUNT(*) FROM tenants").fetchone()[0]
            if count == 0:
                self._conn.executemany(
                    "INSERT INTO tenants VALUES (?, ?, ?, ?, ?, ?, ?)",
                    SEED_TENANTS,
                )
            ev_count = self._conn.execute("SELECT COUNT(*) FROM webhook_events").fetchone()[0]
            if ev_count == 0:
                self._conn.executemany(
                    "INSERT INTO webhook_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    SEED_EVENTS,
                )

    def close(self) -> None:
        self._conn.close()

    def list_tenants(self) -> list[Tenant]:
        rows = self._conn.execute("SELECT * FROM tenants ORDER BY spend_usd DESC").fetchall()
        return [Tenant(**dict(r)) for r in rows]

    def update_tenant_quota(self, tenant_id: str, plan: PlanTier, monthly_token_limit: int) -> Tenant | None:
        row = self._conn.execute("SELECT * FROM tenants WHERE id = ?", (tenant_id,)).fetchone()
        if not row:
            return None

        status = row["status"]
        if status == "throttled" and row["tokens_used"] < monthly_token_limit:
            status = "active"
        elif status == "active" and row["tokens_used"] >= monthly_token_limit:
            status = "throttled"

        with self._conn:
            self._conn.execute(
                "UPDATE tenants SET plan = ?, monthly_token_limit = ?, status = ? WHERE id = ?",
                (plan, monthly_token_limit, status, tenant_id),
            )
        updated = self._conn.execute("SELECT * FROM tenants WHERE id = ?", (tenant_id,)).fetchone()
        return Tenant(**dict(updated))

    def record_webhook(
        self,
        event_id: str,
        event_type: str,
        tenant_id: str | None,
        verified: bool,
        http_status: int,
        amount_usd: float | None,
        detail: str,
    ) -> WebhookEventRecord:
        existing = self._conn.execute(
            "SELECT * FROM webhook_events WHERE event_id = ?",
            (event_id,),
        ).fetchone()
        if existing:
            return WebhookEventRecord(
                event_id=existing["event_id"],
                event_type=existing["event_type"],
                tenant_id=existing["tenant_id"],
                verified=bool(existing["verified"]),
                duplicate=True,
                http_status=200,
                amount_usd=existing["amount_usd"],
                received_at=existing["received_at"],
                detail="Duplicate event ignored (idempotency hit)",
            )

        now = utc_now_iso()
        with self._conn:
            self._conn.execute(
                "INSERT INTO webhook_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (event_id, event_type, tenant_id, int(verified), 0, http_status, amount_usd, now, detail),
            )
            if verified and tenant_id:
                if event_type == "invoice.payment_failed":
                    self._conn.execute(
                        "UPDATE tenants SET status = 'past_due' WHERE id = ?",
                        (tenant_id,),
                    )
                elif event_type == "invoice.paid":
                    self._conn.execute(
                        "UPDATE tenants SET status = 'active' WHERE id = ?",
                        (tenant_id,),
                    )

        return WebhookEventRecord(
            event_id=event_id,
            event_type=event_type,
            tenant_id=tenant_id,
            verified=verified,
            duplicate=False,
            http_status=http_status,
            amount_usd=amount_usd,
            received_at=now,
            detail=detail,
        )

    def list_events(self, limit: int = 25) -> list[WebhookEventRecord]:
        rows = self._conn.execute(
            "SELECT * FROM webhook_events ORDER BY received_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [
            WebhookEventRecord(
                event_id=r["event_id"],
                event_type=r["event_type"],
                tenant_id=r["tenant_id"],
                verified=bool(r["verified"]),
                duplicate=bool(r["duplicate"]),
                http_status=r["http_status"],
                amount_usd=r["amount_usd"],
                received_at=r["received_at"],
                detail=r["detail"],
            )
            for r in rows
        ]

    def hourly_usage(self) -> list[UsageBucket]:
        return SEED_USAGE
