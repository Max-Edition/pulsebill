# PulseBill

Usage-based API token metering, tenant quota enforcement, and signed Stripe webhook ingestion built with Next.js (App Router, TypeScript, Tailwind CSS v4) and FastAPI (Python 3.12+).

![PulseBill Console](./preview.png)

## Architecture

```mermaid
flowchart LR
  Client[Browser UI] -->|Next.js App Router| Web[web :3000]
  Stripe[Stripe Webhook] -->|Stripe-Signature HMAC-SHA256| Api[FastAPI :8000]
  Web -->|/api/webhooks/stripe| Api
  Api -->|Idempotency + Tenant State| DB[(SQLite / PostgreSQL)]
```

## What is included

- **Signed Stripe webhook verification (`api/app/stripe_sig.py`, `web/src/app/api/webhooks/stripe/route.ts`)**: validates `t=<ts>,v1=<hmac>` signatures over raw request bytes using constant-time comparison, enforces a 300s replay window, and deduplicates repeat deliveries by Stripe `event_id`.
- **Interactive billing console (`web/src/components/billing-console.tsx`)**: filterable 24h model token burn chart, live webhook dispatcher (with body-tamper and duplicate-replay test toggles), inline tenant quota updates, and container-query responsive tables.
- **Containerized stack (`docker-compose.yml`)**: multi-stage builds, non-root runtime users, loopback-only host bindings, and healthcheck-gated startup.

## Running locally

### 1. FastAPI backend + tests

```bash
cd api
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pytest -v
uvicorn app.main:app --reload --port 8000
```

### 2. Next.js frontend

Works standalone (runs local HMAC verification in the route handler) or connected to the FastAPI container via `API_BASE_URL=http://127.0.0.1:8000`.

```bash
cd web
npm install
npm run dev
```

### 3. Full stack via Docker Compose

```bash
cp .env.example .env
docker compose up --build
```
