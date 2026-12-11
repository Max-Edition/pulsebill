import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const DEMO_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET ??
  "whsec_local_dev_demo_secret_do_not_use_in_prod";

const seenEventIds = new Set<string>([
  "evt_3Qx9a2Lk8m01",
  "evt_3Qx9a2Lk8m02",
  "evt_3Qx9a2Lk8m03",
  "evt_3Qx9a2Lk8m04",
]);

interface DispatchRequest {
  event_id: string;
  event_type: string;
  tenant_id: string;
  amount_cents: number;
  tamper_payload?: boolean;
}

function signPayload(rawBody: string, secret: string, ts: number): string {
  const mac = crypto
    .createHmac("sha256", secret)
    .update(`${ts}.${rawBody}`, "utf8")
    .digest("hex");
  return `t=${ts},v1=${mac}`;
}

function verifySignature(
  rawBody: string,
  sigHeader: string,
  secret: string
): boolean {
  const fields = Object.fromEntries(
    sigHeader.split(",").map((part) => {
      const idx = part.indexOf("=");
      return idx === -1 ? [part, ""] : [part.slice(0, idx), part.slice(idx + 1)];
    })
  );
  if (!fields.t || !fields.v1) return false;

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(`${fields.t}.${rawBody}`, "utf8")
    .digest("hex");

  const expected = Buffer.from(expectedHex, "hex");
  const received = Buffer.from(fields.v1, "hex");
  if (expected.length !== received.length) return false;
  return crypto.timingSafeEqual(expected, received);
}

export async function POST(req: NextRequest) {
  let input: DispatchRequest;
  try {
    input = (await req.json()) as DispatchRequest;
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body" }, { status: 400 });
  }

  const eventId = String(input.event_id ?? "").trim();
  const eventType = String(input.event_type ?? "").trim();
  const tenantId = String(input.tenant_id ?? "").trim();
  const amountCents = Number(input.amount_cents ?? 0);

  if (!eventId || !eventType || !tenantId) {
    return NextResponse.json(
      { detail: "event_id, event_type, and tenant_id are required" },
      { status: 422 }
    );
  }

  const stripePayload = {
    id: eventId,
    object: "event",
    api_version: "2025-02-24.acacia",
    type: eventType,
    data: {
      object: {
        amount_paid: eventType === "invoice.paid" ? amountCents : 0,
        amount_due: amountCents,
        currency: "usd",
        metadata: { tenant_id: tenantId },
      },
    },
  };

  const originalRaw = JSON.stringify(stripePayload);
  const ts = Math.floor(Date.now() / 1000);
  const sigHeader = signPayload(originalRaw, DEMO_SECRET, ts);
  const deliveredRaw = input.tamper_payload
    ? originalRaw.replace(`"amount_due":${amountCents}`, `"amount_due":100`)
    : originalRaw;

  const upstreamBase = process.env.API_BASE_URL;
  if (upstreamBase) {
    try {
      const upstream = await fetch(`${upstreamBase}/v1/webhooks/stripe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Stripe-Signature": sigHeader,
        },
        body: deliveredRaw,
        cache: "no-store",
      });
      const data = await upstream.json();
      return NextResponse.json(
        {
          ...data,
          http_status: upstream.status,
          verified: upstream.ok,
          signature_header: sigHeader,
          payload_preview: deliveredRaw,
        },
        { status: upstream.status }
      );
    } catch {
      // Fallback to local verification
    }
  }

  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const valid = verifySignature(deliveredRaw, sigHeader, DEMO_SECRET);

  if (!valid) {
    return NextResponse.json(
      {
        event_id: eventId,
        event_type: eventType,
        tenant_id: tenantId,
        verified: false,
        duplicate: false,
        http_status: 400,
        amount_usd: Number((amountCents / 100).toFixed(2)),
        received_at: nowIso,
        detail: "Signature mismatch: body modified after HMAC signing",
        signature_header: sigHeader,
        payload_preview: deliveredRaw,
      },
      { status: 400 }
    );
  }

  const duplicate = seenEventIds.has(eventId);
  seenEventIds.add(eventId);

  const detailByType: Record<string, string> = {
    "invoice.paid": "Invoice settled; tenant status confirmed active",
    "invoice.payment_failed": "Payment failed; tenant flagged past_due",
    "customer.subscription.updated": "Subscription tier synchronized",
    "charge.dispute.created": "Dispute logged for ops review",
  };

  return NextResponse.json({
    event_id: eventId,
    event_type: eventType,
    tenant_id: tenantId,
    verified: true,
    duplicate,
    http_status: 200,
    amount_usd: Number((amountCents / 100).toFixed(2)),
    received_at: nowIso,
    detail: duplicate
      ? "Duplicate event ignored (idempotency hit)"
      : (detailByType[eventType] ?? `Processed ${eventType}`),
    signature_header: sigHeader,
    payload_preview: deliveredRaw,
  });
}
