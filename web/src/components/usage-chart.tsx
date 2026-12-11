"use client";

import { useState } from "react";
import {
  ModelKey,
  UsageBucket,
  bucketCost,
  bucketValue,
  formatTokens,
  formatUsd,
} from "@/lib/billing";

interface UsageChartProps {
  buckets: UsageBucket[];
  model: ModelKey;
}

export function UsageChart({ buckets, model }: UsageChartProps) {
  const [activeIndex, setActiveIndex] = useState<number>(7);
  const values = buckets.map((b) => bucketValue(b, model));
  const maxVal = Math.max(...values, 1);
  const selected = buckets[activeIndex] ?? buckets[0];

  const barColors: Record<ModelKey, string> = {
    all: "var(--accent)",
    claude: "#d97706",
    gpt: "#10b981",
    gemini: "#3b82f6",
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[var(--border)] pb-3">
        <div>
          <p className="text-xs font-medium text-[var(--muted)]">
            Selected window ({selected.hour} UTC)
          </p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">
            {formatTokens(bucketValue(selected, model))} tokens
            <span className="ml-2 text-sm font-normal text-[var(--muted)]">
              {formatUsd(bucketCost(selected, model))}
            </span>
          </p>
        </div>
        <div className="font-mono text-xs tabular-nums text-[var(--muted)]">
          P95 gateway latency: <span className="text-[var(--ink)]">{selected.p95_ms} ms</span>
        </div>
      </div>

      <div
        className="grid grid-cols-12 items-end gap-2 pt-2"
        style={{ height: "184px" }}
        role="img"
        aria-label="Hourly token usage bar chart"
      >
        {buckets.map((bucket, idx) => {
          const val = bucketValue(bucket, model);
          const pct = Math.max(8, Math.round((val / maxVal) * 100));
          const isSelected = idx === activeIndex;

          return (
            <button
              key={bucket.hour}
              type="button"
              onClick={() => setActiveIndex(idx)}
              onMouseEnter={() => setActiveIndex(idx)}
              className="group flex h-full flex-col items-center justify-end gap-2 focus:outline-none"
              aria-label={`${bucket.hour} UTC: ${formatTokens(val)} tokens`}
            >
              <div className="relative flex h-full w-full items-end">
                <div
                  className="w-full rounded-t-[3px] transition-all duration-150"
                  style={{
                    height: `${pct}%`,
                    backgroundColor: barColors[model],
                    opacity: isSelected ? 1 : 0.42,
                  }}
                />
              </div>
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  isSelected ? "font-semibold text-[var(--ink)]" : "text-[var(--muted)]"
                }`}
              >
                {bucket.hour.slice(0, 2)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
