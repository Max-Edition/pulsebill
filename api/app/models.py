from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field

PlanTier = Literal["starter", "growth", "enterprise"]


class Tenant(BaseModel):
    id: str
    name: str
    plan: PlanTier
    monthly_token_limit: int = Field(gt=0)
    tokens_used: int = Field(ge=0)
    spend_usd: float = Field(ge=0)
    status: Literal["active", "past_due", "throttled"]


class TenantQuotaUpdate(BaseModel):
    plan: PlanTier
    monthly_token_limit: int = Field(ge=100_000, le=500_000_000)


class WebhookEventRecord(BaseModel):
    event_id: str
    event_type: str
    tenant_id: str | None = None
    verified: bool
    duplicate: bool = False
    http_status: int
    amount_usd: float | None = None
    received_at: str
    detail: str


class UsageBucket(BaseModel):
    hour: str
    claude_tokens: int
    gpt_tokens: int
    gemini_tokens: int
    cost_usd: float
    p95_ms: int


class MetricsSummary(BaseModel):
    period: str
    total_spend_usd: float
    total_requests: int
    p95_latency_ms: int
    webhook_success_rate: float
    hourly_usage: list[UsageBucket]
    tenants: list[Tenant]
    recent_events: list[WebhookEventRecord]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
