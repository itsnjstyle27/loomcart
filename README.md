# LoomCart

A production-style fashion store built on the **Next.js 16 App Router** (Cache Components, Server Actions, Turbopack) with **PostgreSQL + Prisma 7**. Beyond the catalogue, cart and Razorpay checkout, it **learns what each shopper likes** from their behaviour and uses that to rank a personalised "You might like" rail, with a reason attached to every pick and an analytics view that measures whether personalisation beats plain popularity.

![LoomCart home page](docs/screenshots/home.png)

| Personalised "You might like" rail | Product page |
|---|---|
| ![Recommendations with a reason under every pick](docs/screenshots/recommendations.png) | ![Product page with colour and size selection](docs/screenshots/product.png) |
| **Back office dashboard** | **Recommendation analytics** |
| ![Sales dashboard with revenue, funnel and alerts](docs/screenshots/admin-dashboard.png) | ![A/B comparison of recommender vs popularity with significance tests](docs/screenshots/admin-recommendations.png) |

- **Storefront**: editorial home page, URL-driven listings with facets, Postgres full-text search with type-ahead, product pages with colour-aware galleries and size guides, wishlist, recently viewed, reviews.
- **Commerce**: server-side carts for guests and accounts (merged on sign-in), coupons, GST-inclusive pricing, idempotent checkout, concurrency-safe stock reservation, Razorpay cards and UPI (plus a local mock gateway that exercises the same code paths), signed webhooks, reconciliation, refunds.
- **Personalisation**: behavioural event tracking, a time-decayed preference profile, a content-based recommender with diversity and exploration, explainable reasons, A/B-ready strategies and impression → click → bag → purchase attribution.
- **Back office**: sales dashboard, orders (fulfilment, tracking, refunds), product editor with uploads, inventory ledger, customers (suspension), recommendation analytics with significance testing, audit log.

| | |
|---|---|
| Framework | Next.js 16.4 (App Router, `cacheComponents`, PPR, Server Actions, `proxy.ts`), React 19.3, TypeScript 5.9 (strict) |
| Data | PostgreSQL 17, Prisma 7.10 (`prisma-client` generator, `@prisma/adapter-pg`), UUIDv7 ids, integer money |
| Cache / limits | Redis 8 (in-process fallback for local dev) |
| Payments | Razorpay (Orders API, Checkout, webhooks) behind a gateway port; mock gateway for development and E2E |
| UI | Tailwind CSS 4, Radix primitives, React Hook Form + zod, hand-built SVG charts |
| Tests | Vitest 5 (86 unit, 46 integration against PostgreSQL), Playwright 1.64 (22 end-to-end: 16 desktop, 6 on a mobile viewport) |
| Delivery | GitHub Actions CI, multi-stage Docker image (standalone output, non-root), docker-compose |

Deeper reading: [ARCHITECTURE.md](ARCHITECTURE.md) (design and trade-offs), [docs/API.md](docs/API.md) (HTTP API).

---

## Quick start

Requirements: **Node.js 20.9+** (22 recommended) and **pnpm 11** (`corepack enable` provides it). PostgreSQL comes from either an embedded server (no Docker) or docker-compose.

```bash
corepack enable
pnpm install
cp .env.example .env            # then set AUTH_SECRET and MOCK_PAYMENT_SECRET (32+ random characters each)
```

Start PostgreSQL, pick one:

```bash
pnpm services:local                        # embedded PostgreSQL 17 on 127.0.0.1:5432, data in .local/ (keep it running)
docker compose up -d postgres redis        # or: Docker
```

Create the schema, seed demo data and run:

```bash
pnpm db:deploy      # apply migrations
pnpm db:seed        # 50 products / 405 SKUs, demo shoppers, 90 days of orders, recommendation history
pnpm dev            # http://localhost:3000
```

### Demo accounts

| Account | Email | Password |
|---|---|---|
| Customer with a browsing history (streetwear-leaning) | `demo@loomcart.test` | `SEED_CUSTOMER_PASSWORD` from `.env` (seed default if empty) |
| Store admin (`/admin`) | `admin@loomcart.test` | `SEED_ADMIN_PASSWORD` from `.env` (seed default if empty) |

With `PAYMENT_PROVIDER=mock`, checkout opens a simulated Razorpay sheet: card `4111 1111 1111 1111` or UPI `success@upi` succeed; card `4000 0000 0000 0002` or `failure@upi` are declined. Emails are printed to the server log and listed at `/dev/mailbox` in development.

### Using real Razorpay (test mode)

Set `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`, and point a Razorpay webhook (events `payment.captured`, `payment.failed`, `payment.authorized`, `order.paid`, `refund.processed`, `refund.failed`) at `{APP_URL}/api/webhooks/razorpay`. Use a tunnel such as `cloudflared` for a local machine. The key secret never reaches the browser; only the key id is returned by `POST /api/payments/create-order`.

---

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm start:standalone` | Develop; production build (prerenders the catalogue, needs the database); run the standalone server like the container does |
| `pnpm lint` · `pnpm typecheck` | ESLint (flat config, React Compiler rules) · route type generation + `tsc --noEmit` |
| `pnpm test` | Unit tests (pure logic, no I/O) |
| `pnpm test:integration` | Services against a real PostgreSQL (`DATABASE_URL_TEST`; its name must contain `test`, it is truncated between tests) |
| `pnpm test:e2e` | Playwright against the running app with seeded data. Locally it drives installed Chrome; `pnpm test:e2e:install` installs Chromium for CI-style runs |
| `pnpm db:deploy` · `pnpm db:migrate` · `pnpm db:seed` · `pnpm db:studio` | Apply migrations · create a migration in development · seed demo data · Prisma Studio |
| `pnpm services:local` | Embedded PostgreSQL (creates `loomcart` and `loomcart_test`) |
| `pnpm jobs:run [job] [json]` | Drain the job queue, optionally enqueueing a job first (e.g. `maintenance.reconcile-payments`) |
| `pnpm recs:explain <email> [SURFACE] [anchorSlug]` | Print a shopper's preference profile and ranked recommendations with reasons (`--anonymous` for cold start) |

---

## Project layout

```
src/
  app/                    Routes: (storefront), (auth), admin, api/*, uploads/[file], metadata routes
  components/             UI by feature (product, listing, cart, checkout, account, admin, recommendations, ui)
  actions/                Server Actions (auth, account, reviews, newsletter, admin)
  server/                 Domain services; nothing here is imported by client components
    auth/ cart/ checkout/ orders/ payments/ inventory/ pricing/ catalog/ personalization/
    events/ recently-viewed/ admin/ media/ jobs/ notifications/ cache/ security/ http/ db/ config/
  shared/                 Isomorphic code: money, listing URL codec, zod schemas, DTO types
  proxy.ts                Request id + optimistic auth redirects (formerly middleware)
  instrumentation.ts      Inline job scheduler + server error reporting
prisma/                   schema.prisma, migrations (with raw-SQL CHECK constraints, generated tsvector), seed
tests/                    unit/, integration/, e2e/, support/
scripts/                  local services, job runner, recommender explainer, standalone launcher
```

## Configuration

Every variable is documented in [.env.example](.env.example) and validated with zod on first use. Production refuses unsafe setups: the mock gateway is rejected unless `UNSAFE_ALLOW_MOCK_PAYMENTS=true` (meant for CI E2E only), Redis is required for multi-instance caches and rate limits (or an explicit `CACHE_DRIVER=memory`), and `AUTH_SECRET` must be 32+ characters and not a placeholder.

## Deployment

**Docker** (single host): `docker compose run --rm migrate` applies migrations (`… migrate pnpm db:seed` seeds), then `docker compose --profile app up --build` builds and runs the production image on port 3000. The image is a multi-stage build that ends in Next's standalone server on Alpine, running as a non-root user, with a `HEALTHCHECK` on `/api/health` and uploads on a volume. Because the build prerenders the catalogue, it needs a reachable, migrated database (compose passes one through `host.docker.internal`).

**Platforms** (Vercel, Render, Fly.io, Kubernetes): run `prisma migrate deploy` as a release step, provide `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, Razorpay keys and email settings, set `JOB_SCHEDULER=external` and call `POST /api/cron/tick` with `Authorization: Bearer $CRON_SECRET` every minute. For multiple instances, replace local upload storage with an object-storage adapter (the `MediaStorage` port is two methods).

## CI

`.github/workflows/ci.yml` runs four jobs on every push and pull request: lint + typecheck + unit tests; integration tests against PostgreSQL and Redis service containers plus a schema-drift check; a production build with Playwright end-to-end tests against the standalone server; and `pnpm audit --prod --audit-level high`.

## License

Code is under the [MIT License](LICENSE). Product photography is served from Unsplash under the Unsplash License; brand names are fictional.
