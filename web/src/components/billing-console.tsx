"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Terminal,
  XCircle,
} from "lucide-react";
import {
  MetricsSummary,
  ModelKey,
  PLAN_DEFAULTS,
  PlanTier,
  Tenant,
  WebhookEventRecord,
  bucketCost,
  bucketValue,
  formatTokens,
  formatUsd,
} from "@/lib/billing";
import { UsageChart } from "./usage-chart";

interface BillingConsoleProps {
  initialData: MetricsSummary;
  apiSource: "fastapi" | "standalone";
}

const MODEL_TABS: { key: ModelKey; label: string }[] = [
  { key: "all", label: "All models" },
  { key: "claude", label: "Claude Sonnet" },
  { key: "gpt", label: "GPT-4.1 Mini" },
  { key: "gemini", label: "Gemini Flash" },
];

const EVENT_TYPES = [
  "invoice.paid",
  "invoice.payment_failed",
  "customer.subscription.updated",
  "charge.dispute.created",
] as const;

export function BillingConsole({ initialData, apiSource }: BillingConsoleProps) {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [model, setModel] = useState<ModelKey>("all");
  const [tenants, setTenants] = useState<Tenant[]>(initialData.tenants);
  const [events, setEvents] = useState<WebhookEventRecord[]>(initialData.recent_events);
  const [selectedEvent, setSelectedEvent] = useState<WebhookEventRecord | null>(
    initialData.recent_events[0] ?? null
  );

  const [targetTenantId, setTargetTenantId] = useState<string>("ten_finpulse");
  const [eventType, setEventType] = useState<(typeof EVENT_TYPES)[number]>("invoice.paid");
  const [tamperPayload, setTamperPayload] = useState<boolean>(false);
  const [replayLast, setReplayLast] = useState<boolean>(false);
  const [dispatching, setDispatching] = useState<boolean>(false);
  const [lastEventId, setLastEventId] = useState<string>("evt_3Qx9a2Lk8m01");

  const [editingTenantId, setEditingTenantId] = useState<string | null>(null);
  const [draftPlan, setDraftPlan] = useState<PlanTier>("growth");
  const [draftLimitM, setDraftLimitM] = useState<number>(15);

  const filteredSpend = useMemo(
    () =>
      Number(
        initialData.hourly_usage
          .reduce((acc, b) => acc + bucketCost(b, model), 0)
          .toFixed(2)
      ),
    [initialData.hourly_usage, model]
  );

  const filteredTokens = useMemo(
    () => initialData.hourly_usage.reduce((acc, b) => acc + bucketValue(b, model), 0),
    [initialData.hourly_usage, model]
  );

  const verifiedRate = useMemo(() => {
    if (!events.length) return 100;
    const ok = events.filter((e) => e.verified).length;
    return Number(((ok / events.length) * 100).toFixed(1));
  }, [events]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  }

  function startEditTenant(tenant: Tenant) {
    setEditingTenantId(tenant.id);
    setDraftPlan(tenant.plan);
    setDraftLimitM(Math.round(tenant.monthly_token_limit / 1_000_000));
  }

  function saveTenantQuota(tenantId: string) {
    const newLimit = Math.max(1, draftLimitM) * 1_000_000;
    setTenants((prev) =>
      prev.map((t) => {
        if (t.id !== tenantId) return t;
        let nextStatus = t.status;
        if (t.status === "throttled" && t.tokens_used < newLimit) {
          nextStatus = "active";
        } else if (t.status === "active" && t.tokens_used >= newLimit) {
          nextStatus = "throttled";
        }
        return {
          ...t,
          plan: draftPlan,
          monthly_token_limit: newLimit,
          status: nextStatus,
        };
      })
    );
    setEditingTenantId(null);
  }

  async function dispatchWebhook() {
    setDispatching(true);
    const tenant = tenants.find((t) => t.id === targetTenantId) ?? tenants[0];
    const eventId = replayLast
      ? lastEventId
      : `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    try {
      const res = await fetch("/api/webhooks/stripe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: eventId,
          event_type: eventType,
          tenant_id: tenant.id,
          amount_cents: Math.round(tenant.spend_usd * 100),
          tamper_payload: tamperPayload,
        }),
      });
      const record = (await res.json()) as WebhookEventRecord;
      setLastEventId(record.event_id);
      setEvents((prev) => [record, ...prev.slice(0, 19)]);
      setSelectedEvent(record);

      if (record.verified && !record.duplicate && record.tenant_id) {
        if (record.event_type === "invoice.paid") {
          setTenants((prev) =>
            prev.map((t) => (t.id === record.tenant_id ? { ...t, status: "active" } : t))
          );
        } else if (record.event_type === "invoice.payment_failed") {
          setTenants((prev) =>
            prev.map((t) => (t.id === record.tenant_id ? { ...t, status: "past_due" } : t))
          );
        }
      }
    } finally {
      setDispatching(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] font-mono text-xs font-semibold">
              PB
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight">PulseBill</h1>
                <span className="rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--muted)]">
                  {apiSource === "fastapi" ? "FastAPI live" : "HMAC local"}
                </span>
              </div>
              <p className="hidden text-xs text-[var(--muted)] sm:block">
                API token metering & Stripe webhook verification
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1 font-mono text-xs text-[var(--muted)] md:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              us-east-1 / prod
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:text-[var(--ink)]"
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <section
          aria-label="Key metrics"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div className="metric-card-shell rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="metric-card-inner">
              <div className="metric-card-header">
                <span className="text-xs font-medium text-[var(--muted)]">24h metered spend</span>
                <span className="font-mono text-[11px] text-emerald-500">+6.4%</span>
              </div>
              <p className="font-mono text-2xl font-semibold tracking-tight tabular-nums">
                {formatUsd(filteredSpend)}
              </p>
              <p className="font-mono text-xs tabular-nums text-[var(--muted)]">
                {formatTokens(filteredTokens)} tokens billed
              </p>
            </div>
          </div>

          <div className="metric-card-shell rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="metric-card-inner">
              <div className="metric-card-header">
                <span className="text-xs font-medium text-[var(--muted)]">Gateway requests</span>
                <Activity className="h-3.5 w-3.5 text-[var(--muted)]" />
              </div>
              <p className="font-mono text-2xl font-semibold tracking-tight tabular-nums">
                {initialData.total_requests.toLocaleString("en-US")}
              </p>
              <p className="font-mono text-xs tabular-nums text-[var(--muted)]">
                P95 latency {initialData.p95_latency_ms} ms
              </p>
            </div>
          </div>

          <div className="metric-card-shell rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="metric-card-inner">
              <div className="metric-card-header">
                <span className="text-xs font-medium text-[var(--muted)]">Stripe webhook auth</span>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              </div>
              <p className="font-mono text-2xl font-semibold tracking-tight tabular-nums">
                {verifiedRate}%
              </p>
              <p className="font-mono text-xs tabular-nums text-[var(--muted)]">
                HMAC-SHA256 + idempotency
              </p>
            </div>
          </div>

          <div className="metric-card-shell rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="metric-card-inner">
              <div className="metric-card-header">
                <span className="text-xs font-medium text-[var(--muted)]">Tenants needing action</span>
                <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
              </div>
              <p className="font-mono text-2xl font-semibold tracking-tight tabular-nums">
                {tenants.filter((t) => t.status !== "active").length}
                <span className="ml-1 text-sm font-normal text-[var(--muted)]">
                  / {tenants.length}
                </span>
              </p>
              <p className="font-mono text-xs text-[var(--muted)]">
                past_due or quota-throttled
              </p>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 lg:col-span-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Token consumption by model</h2>
                <p className="text-xs text-[var(--muted)]">
                  2-hour rollups from gateway usage logs
                </p>
              </div>
              <div
                className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5"
                role="tablist"
                aria-label="Filter usage by model"
              >
                {MODEL_TABS.map((tab) => {
                  const active = model === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setModel(tab.key)}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                          : "text-[var(--muted)] hover:text-[var(--ink)]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <UsageChart buckets={initialData.hourly_usage} model={model} />
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 lg:col-span-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Stripe webhook verifier</h2>
                <p className="text-xs text-[var(--muted)]">
                  Dispatches signed events to <code className="font-mono">/api/webhooks/stripe</code>
                </p>
              </div>
              <Terminal className="h-4 w-4 text-[var(--muted)]" />
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span className="text-[var(--muted)]">Tenant</span>
                  <select
                    value={targetTenantId}
                    onChange={(e) => setTargetTenantId(e.target.value)}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.status})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 text-xs">
                  <span className="text-[var(--muted)]">Event type</span>
                  <select
                    value={eventType}
                    onChange={(e) =>
                      setEventType(e.target.value as (typeof EVENT_TYPES)[number])
                    }
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
                  >
                    {EVENT_TYPES.map((ev) => (
                      <option key={ev} value={ev}>
                        {ev}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-xs">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={tamperPayload}
                    onChange={(e) => setTamperPayload(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent)]"
                  />
                  <span>Modify body after signing (verify 400 HMAC rejection)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={replayLast}
                    onChange={(e) => setReplayLast(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent)]"
                  />
                  <span>
                    Replay last event ID (<code className="font-mono">{lastEventId}</code>)
                  </span>
                </label>
              </div>

              <button
                type="button"
                disabled={dispatching}
                onClick={dispatchWebhook}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${dispatching ? "animate-spin" : ""}`} />
                {dispatching ? "Verifying signature..." : "Dispatch signed webhook"}
              </button>

              {selectedEvent && (
                <div className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-medium">{selectedEvent.event_id}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                        selectedEvent.verified
                          ? selectedEvent.duplicate
                            ? "bg-amber-500/15 text-amber-500"
                            : "bg-emerald-500/15 text-emerald-500"
                          : "bg-rose-500/15 text-rose-500"
                      }`}
                    >
                      HTTP {selectedEvent.http_status}
                      {selectedEvent.duplicate ? " DUP" : ""}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted)]">{selectedEvent.detail}</p>
                  {selectedEvent.signature_header && (
                    <p className="mt-2 truncate font-mono text-[11px] text-[var(--muted)]">
                      Stripe-Signature: {selectedEvent.signature_header}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5">
            <div>
              <h2 id="tenants-table-title" className="text-sm font-semibold">
                Tenant quotas & billing state
              </h2>
              <p className="text-xs text-[var(--muted)]">
                Adjust monthly limits inline to lift soft rate-limits
              </p>
            </div>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tenants-table-title"
            className="data-table-region px-5 py-2"
          >
            <table className="data-table text-xs">
              <caption className="sr-only">Tenant quotas and monthly token consumption</caption>
              <thead>
                <tr className="text-left text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
                  <th scope="col" className="py-2.5 pr-4">Tenant</th>
                  <th scope="col" className="px-3 py-2.5">Plan</th>
                  <th scope="col" className="px-3 py-2.5">Token quota</th>
                  <th scope="col" className="px-3 py-2.5 text-right">MTD spend</th>
                  <th scope="col" className="px-3 py-2.5">Status</th>
                  <th scope="col" className="py-2.5 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {tenants.map((tenant) => {
                  const pct = Math.min(
                    100,
                    Math.round((tenant.tokens_used / tenant.monthly_token_limit) * 100)
                  );
                  const isEditing = editingTenantId === tenant.id;

                  return (
                    <tr key={tenant.id} className="hover:bg-[var(--surface-subtle)]/50">
                      <th scope="row" className="py-3 pr-4">
                        <div className="font-medium text-[var(--ink)]">{tenant.name}</div>
                        <div className="font-mono text-[11px] text-[var(--muted)]">
                          {tenant.id}
                        </div>
                      </th>
                      <td data-label="Plan" className="px-3 py-3">
                        {isEditing ? (
                          <select
                            value={draftPlan}
                            onChange={(e) => {
                              const nextPlan = e.target.value as PlanTier;
                              setDraftPlan(nextPlan);
                              setDraftLimitM(PLAN_DEFAULTS[nextPlan] / 1_000_000);
                            }}
                            className="rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 font-mono text-xs"
                          >
                            <option value="starter">starter</option>
                            <option value="growth">growth</option>
                            <option value="enterprise">enterprise</option>
                          </select>
                        ) : (
                          <span className="rounded border border-[var(--border)] px-2 py-0.5 font-mono text-[11px]">
                            {tenant.plan}
                          </span>
                        )}
                      </td>
                      <td data-label="Token quota" className="px-3 py-3">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5 font-mono">
                            <input
                              type="number"
                              min={1}
                              max={250}
                              value={draftLimitM}
                              onChange={(e) => setDraftLimitM(Number(e.target.value))}
                              className="w-20 rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 text-xs"
                            />
                            <span className="text-[var(--muted)]">M / mo</span>
                          </div>
                        ) : (
                          <div className="min-w-[160px] space-y-1">
                            <div className="flex justify-between font-mono text-[11px] tabular-nums">
                              <span>{formatTokens(tenant.tokens_used)}</span>
                              <span className="text-[var(--muted)]">
                                {formatTokens(tenant.monthly_token_limit)} ({pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor:
                                    pct >= 95
                                      ? "#ef4444"
                                      : pct >= 80
                                        ? "#f59e0b"
                                        : "var(--accent)",
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </td>
                      <td
                        data-label="MTD spend"
                        className="px-3 py-3 text-right font-mono tabular-nums"
                      >
                        {formatUsd(tenant.spend_usd)}
                      </td>
                      <td data-label="Status" className="px-3 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono text-[11px] ${
                            tenant.status === "active"
                              ? "text-emerald-500"
                              : tenant.status === "throttled"
                                ? "text-amber-500"
                                : "text-rose-500"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              tenant.status === "active"
                                ? "bg-emerald-500"
                                : tenant.status === "throttled"
                                  ? "bg-amber-500"
                                  : "bg-rose-500"
                            }`}
                          />
                          {tenant.status}
                        </span>
                      </td>
                      <td data-label="Action" className="py-3 pl-3 text-right">
                        {isEditing ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => saveTenantQuota(tenant.id)}
                              className="rounded bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTenantId(null)}
                              className="rounded border border-[var(--border)] px-2 py-1 text-xs text-[var(--muted)]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditTenant(tenant)}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)] transition-colors hover:text-[var(--ink)]"
                          >
                            Edit quota
                            <ChevronRight className="h-3 w-3" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          <div className="border-b border-[var(--border)] px-5 py-3.5">
            <h2 id="events-table-title" className="text-sm font-semibold">
              Webhook delivery log
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Click any row to inspect signature headers and verification output
            </p>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="events-table-title"
            className="data-table-region px-5 py-2"
          >
            <table className="data-table text-xs">
              <caption className="sr-only">Recent Stripe webhook deliveries</caption>
              <thead>
                <tr className="text-left text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
                  <th scope="col" className="py-2.5 pr-4">Event ID</th>
                  <th scope="col" className="px-3 py-2.5">Type</th>
                  <th scope="col" className="px-3 py-2.5">Tenant</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Amount</th>
                  <th scope="col" className="px-3 py-2.5">Result</th>
                  <th scope="col" className="py-2.5 pl-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {events.map((ev, index) => (
                  <tr
                    key={`${ev.event_id}-${index}`}
                    onClick={() => setSelectedEvent(ev)}
                    className="cursor-pointer hover:bg-[var(--surface-subtle)]/50"
                  >
                    <th scope="row" className="py-2.5 pr-4 font-mono text-[11px]">
                      {ev.event_id}
                    </th>
                    <td data-label="Type" className="px-3 py-2.5 font-mono text-[11px]">
                      {ev.event_type}
                    </td>
                    <td
                      data-label="Tenant"
                      className="px-3 py-2.5 font-mono text-[11px] text-[var(--muted)]"
                    >
                      {ev.tenant_id ?? "—"}
                    </td>
                    <td
                      data-label="Amount"
                      className="px-3 py-2.5 text-right font-mono tabular-nums"
                    >
                      {ev.amount_usd !== null ? formatUsd(ev.amount_usd) : "—"}
                    </td>
                    <td data-label="Result" className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                          ev.verified
                            ? ev.duplicate
                              ? "text-amber-500"
                              : "text-emerald-500"
                            : "text-rose-500"
                        }`}
                      >
                        {ev.verified ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {ev.http_status}
                        {ev.duplicate ? " duplicate" : ev.verified ? " verified" : " rejected"}
                      </span>
                    </td>
                    <td
                      data-label="Timestamp"
                      className="py-2.5 pl-3 text-right font-mono text-[11px] tabular-nums text-[var(--muted)]"
                    >
                      {ev.received_at.replace("T", " ").replace("Z", "")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
