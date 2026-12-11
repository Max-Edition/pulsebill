import { BillingConsole } from "@/components/billing-console";
import { INITIAL_SUMMARY, MetricsSummary } from "@/lib/billing";

async function loadInitialSummary(): Promise<{
  data: MetricsSummary;
  source: "fastapi" | "standalone";
}> {
  const apiBase = process.env.API_BASE_URL;
  if (!apiBase) {
    return { data: INITIAL_SUMMARY, source: "standalone" };
  }

  try {
    const res = await fetch(`${apiBase}/v1/metrics/summary`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) {
      return { data: INITIAL_SUMMARY, source: "standalone" };
    }
    const data = (await res.json()) as MetricsSummary;
    return { data, source: "fastapi" };
  } catch {
    return { data: INITIAL_SUMMARY, source: "standalone" };
  }
}

export default async function Page() {
  const { data, source } = await loadInitialSummary();
  return <BillingConsole initialData={data} apiSource={source} />;
}
