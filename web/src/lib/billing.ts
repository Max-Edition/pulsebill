export type PlanTier = "starter" | "growth" | "enterprise";
export type TenantStatus = "active" | "past_due" | "throttled";
export type ModelKey = "all" | "claude" | "gpt" | "gemini";

export interface Tenant {
  id: string;
  name: string;
  plan: PlanTier;
  monthly_token_limit: number;
  tokens_used: number;
  spend_usd: number;
  status: TenantStatus;
}

export interface UsageBucket {
  hour: string;
  claude_tokens: number;
  gpt_tokens: number;
  gemini_tokens: number;
  cost_usd: number;
  p95_ms: number;
}

export interface WebhookEventRecord {
  event_id: string;
  event_type: string;
  tenant_id: string | null;
  verified: boolean;
  duplicate: boolean;
  http_status: number;
  amount_usd: number | null;
  received_at: string;
  detail: string;
  signature_header?: string;
  payload_preview?: string;
}

export interface MetricsSummary {
  period: string;
  total_spend_usd: number;
  total_requests: number;
  p95_latency_ms: number;
  webhook_success_rate: number;
  hourly_usage: UsageBucket[];
  tenants: Tenant[];
  recent_events: WebhookEventRecord[];
}

export const INITIAL_SUMMARY: MetricsSummary = {
  period: "24h",
  total_spend_usd: 811.2,
  total_requests: 184_920,
  p95_latency_ms: 429,
  webhook_success_rate: 100.0,
  hourly_usage: [
    { hour: "00:00", claude_tokens: 1_420_000, gpt_tokens: 980_000, gemini_tokens: 1_850_000, cost_usd: 42.1, p95_ms: 318 },
    { hour: "02:00", claude_tokens: 1_180_000, gpt_tokens: 840_000, gemini_tokens: 1_520_000, cost_usd: 35.4, p95_ms: 295 },
    { hour: "04:00", claude_tokens: 1_050_000, gpt_tokens: 790_000, gemini_tokens: 1_410_000, cost_usd: 31.9, p95_ms: 284 },
    { hour: "06:00", claude_tokens: 1_690_000, gpt_tokens: 1_140_000, gemini_tokens: 2_110_000, cost_usd: 49.8, p95_ms: 332 },
    { hour: "08:00", claude_tokens: 2_480_000, gpt_tokens: 1_620_000, gemini_tokens: 2_940_000, cost_usd: 71.3, p95_ms: 368 },
    { hour: "10:00", claude_tokens: 3_120_000, gpt_tokens: 2_080_000, gemini_tokens: 3_650_000, cost_usd: 89.6, p95_ms: 412 },
    { hour: "12:00", claude_tokens: 3_490_000, gpt_tokens: 2_290_000, gemini_tokens: 3_920_000, cost_usd: 98.4, p95_ms: 429 },
    { hour: "14:00", claude_tokens: 3_860_000, gpt_tokens: 2_510_000, gemini_tokens: 4_180_000, cost_usd: 108.2, p95_ms: 446 },
    { hour: "16:00", claude_tokens: 3_410_000, gpt_tokens: 2_140_000, gemini_tokens: 3_710_000, cost_usd: 94.75, p95_ms: 398 },
    { hour: "18:00", claude_tokens: 2_740_000, gpt_tokens: 1_820_000, gemini_tokens: 3_090_000, cost_usd: 77.15, p95_ms: 361 },
    { hour: "20:00", claude_tokens: 2_150_000, gpt_tokens: 1_460_000, gemini_tokens: 2_540_000, cost_usd: 61.4, p95_ms: 340 },
    { hour: "22:00", claude_tokens: 1_780_000, gpt_tokens: 1_190_000, gemini_tokens: 2_180_000, cost_usd: 51.2, p95_ms: 322 },
  ],
  tenants: [
    {
      id: "ten_finpulse",
      name: "FinPulse Ops",
      plan: "enterprise",
      monthly_token_limit: 80_000_000,
      tokens_used: 52_310_000,
      spend_usd: 628.9,
      status: "past_due",
    },
    {
      id: "ten_nordic_ai",
      name: "Nordic Logistics AI",
      plan: "enterprise",
      monthly_token_limit: 50_000_000,
      tokens_used: 34_820_000,
      spend_usd: 412.6,
      status: "active",
    },
    {
      id: "ten_verve",
      name: "Verve Legal Search",
      plan: "growth",
      monthly_token_limit: 15_000_000,
      tokens_used: 14_780_000,
      spend_usd: 189.4,
      status: "throttled",
    },
    {
      id: "ten_kestrel",
      name: "Kestrel Support",
      plan: "growth",
      monthly_token_limit: 15_000_000,
      tokens_used: 11_940_000,
      spend_usd: 148.25,
      status: "active",
    },
    {
      id: "ten_monolith",
      name: "Monolith Docs",
      plan: "starter",
      monthly_token_limit: 3_000_000,
      tokens_used: 1_120_000,
      spend_usd: 16.8,
      status: "active",
    },
  ],
  recent_events: [
    {
      event_id: "evt_3Qx9a2Lk8m01",
      event_type: "invoice.paid",
      tenant_id: "ten_nordic_ai",
      verified: true,
      duplicate: false,
      http_status: 200,
      amount_usd: 412.6,
      received_at: "2026-12-11T14:42:10Z",
      detail: "Invoice settled; tenant status confirmed active",
    },
    {
      event_id: "evt_3Qx9a2Lk8m02",
      event_type: "invoice.payment_failed",
      tenant_id: "ten_finpulse",
      verified: true,
      duplicate: false,
      http_status: 200,
      amount_usd: 628.9,
      received_at: "2026-12-11T14:19:04Z",
      detail: "Payment failed; tenant flagged past_due",
    },
    {
      event_id: "evt_3Qx9a2Lk8m03",
      event_type: "customer.subscription.updated",
      tenant_id: "ten_kestrel",
      verified: true,
      duplicate: false,
      http_status: 200,
      amount_usd: 149.0,
      received_at: "2026-12-11T13:55:29Z",
      detail: "Subscription tier synchronized",
    },
    {
      event_id: "evt_3Qx9a2Lk8m04",
      event_type: "usage.threshold.reached",
      tenant_id: "ten_verve",
      verified: true,
      duplicate: false,
      http_status: 200,
      amount_usd: null,
      received_at: "2026-12-11T13:11:42Z",
      detail: "98.5% quota used; soft rate-limit enabled",
    },
  ],
};

export const PLAN_DEFAULTS: Record<PlanTier, number> = {
  starter: 3_000_000,
  growth: 15_000_000,
  enterprise: 60_000_000,
};

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

export function formatUsd(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function bucketValue(bucket: UsageBucket, model: ModelKey): number {
  if (model === "claude") return bucket.claude_tokens;
  if (model === "gpt") return bucket.gpt_tokens;
  if (model === "gemini") return bucket.gemini_tokens;
  return bucket.claude_tokens + bucket.gpt_tokens + bucket.gemini_tokens;
}

export function bucketCost(bucket: UsageBucket, model: ModelKey): number {
  if (model === "all") return bucket.cost_usd;
  const rates = { claude: 15, gpt: 8, gemini: 4 } as const;
  const tokens = bucketValue(bucket, model);
  return Number(((tokens / 1_000_000) * rates[model]).toFixed(2));
}
