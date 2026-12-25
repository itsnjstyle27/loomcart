# LoomCart architecture

This document explains how LoomCart is put together and why. It follows a request from the storefront through checkout and payment, then covers personalisation, the back office, and the cross-cutting concerns (security, jobs, observability, testing). Each section ends with the trade-offs that were made deliberately.

```
Browser ──► proxy.ts (request id, optimistic auth redirect)
   │
   ├─► App Router pages ── Server Components ──► "use cache" catalogue queries ──┐
   │        │ streamed Suspense islands (session, cart, recommendations)        │
   │        └─ Server Actions (auth, account, admin) ──┐                         │
   └─► /api/* Route Handlers (cart, checkout, payments, events, webhooks) ─────┤
                                                                                ▼
                     src/server/* domain services ──► Prisma (adapter-pg) ──► PostgreSQL
                         │            │                                        ▲
                         │            └─► KeyValueStore (Redis | in-process) ──┘ rate limits, caches,
                         │                                                       served sets, mock gateway
                         └─► PaymentGateway port ──► Razorpay | Mock      Job table (outbox, SKIP LOCKED)
```

Layering is strict: `app/` and `components/` call `server/` services (never Prisma directly); services own transactions, authorization-sensitive queries and invariants; `shared/` holds isomorphic code (money, the listing URL codec, zod schemas, DTO types) used on both sides so the client and server cannot disagree. Every server module that must never reach a browser bundle imports `server-only`.

---

## 1. Rendering and caching

The app runs with `cacheComponents: true` and partial prefetching. Pages are split into a **static shell** (prerendered at build, served instantly) and **streamed islands** that need request data.

- **Catalogue reads** (`server/catalog/catalog.queries.ts`) are `"use cache"` functions keyed by their arguments, with custom lifetimes (`catalog`: revalidate hourly, `merchandising`: 15 minutes) and tags (`catalog`, `taxonomy`, `collections`, `product:<id>`, `product-slug:<slug>`, `reviews:<id>`). A listing URL is canonicalised by `shared/listing.ts` (sorted keys and values), so equivalent filters share one cache entry.
- **Invalidation** goes through one module (`server/cache/invalidation.ts`). A single product changed by an admin or a stock movement is expired immediately (`revalidateTag(tag, { expire: 0 })`, so the next product page blocks on fresh data); listings use stale-while-revalidate (`"max"`). Outside a request scope (scripts, jobs, tests) the call is a logged no-op.
- **Request-time data** (session, cart counts, recommendations, recently viewed) is read inside `<Suspense>` boundaries after `await connection()`. Pages pass `params`/`searchParams` promises into Suspense children rather than awaiting them at the top, so the shell never waits on the URL.
- **Client state** for the header badge, bag drawer and wishlist hearts lives in a tiny `useSyncExternalStore` store (`components/shop/shop-store.ts`) hydrated by a streamed server island. Product cards stay server components inside cached grids; only the heart and quick-add are client islands.
- Product pages are prerendered for every active slug (`generateStaticParams`); stock badges are cached, but cart and checkout always re-read live stock and prices.

**Trade-offs.** Cached grids can show a sold-out badge up to a revalidation late; that is acceptable because the cart and checkout are authoritative. The CSP uses `'unsafe-inline'` for scripts because nonce-based CSP forces every page to render dynamically, which would throw away the prerendered shells; all other directives are tight (see §9).

## 2. Data model

`prisma/schema.prisma` plus raw SQL in migrations for what Prisma cannot express:

- **Money** is integer minor units (`*Minor`, paise) everywhere; formatting happens only at the edge.
- **UUIDv7** primary keys: index-friendly ordering without exposing sequential ids.
- **CHECK constraints**: non-negative prices, compare-at above price, `0 ≤ reserved ≤ stock`, cart quantities 1–10, ratings 1–5, order totals consistent (`total = subtotal − discount + shipping`), refund and coupon bounds. The database rejects impossible states even if a bug slips past the service layer.
- **Partial unique indexes**: one default address per user; one active cart per user.
- **Search**: a generated `tsvector` column (name weighted A, a denormalised `searchDocument` with brand, category path, colours, style and tags weighted B) with a GIN index. The expression is mirrored in the Prisma schema so `migrate diff` stays empty (CI checks this).
- **Orders are immutable snapshots**: product name, SKU, colour, size, image, unit price, tax rate and line totals are copied onto `OrderItem`; the shipping address is a JSON snapshot. Later catalogue edits never rewrite history.
- **Ledgers**: `InventoryTransaction` (every stock movement, with order, actor, reason and an idempotency key), `OrderEvent` (status timeline), `PaymentEvent`, `WebhookEvent` (inbox), `AuditLog`.

All timestamps are `timestamp(3)` holding UTC (Prisma's convention). Every database session is pinned to `TimeZone=UTC` in the connection options, so raw SQL that uses `now()` (token expiry, job scheduling, conditional updates) compares and writes in the same frame regardless of the server's default zone. The integration suite caught this: on a server running in IST, 30-minute reset tokens appeared to have expired 5½ hours earlier.

## 3. Authentication and authorization

- **Passwords**: scrypt (N=2¹⁵, r=8, p=1) encoded as `scrypt$N$r$p$salt$key`, so parameters can be raised later and `needsRehash` upgrades hashes on login. Parsing rejects out-of-range parameters so a tampered hash cannot trigger a huge allocation.
- **Sessions**: an opaque 256-bit token in an `HttpOnly`, `SameSite=Lax` cookie (`__Host-` prefixed and `Secure` in production); only its SHA-256 is stored. 30-day expiry, slid forward at most once a day. Suspension, password reset and "sign out other devices" delete rows, which takes effect on the next request.
- **Enumeration resistance**: unknown email and wrong password take the same path, including one scrypt verification against a dummy hash, and return the same message. Password reset responds identically whether or not the account exists. Registration necessarily reveals existing emails, so it is rate limited.
- **One-time tokens** (email verification, reset) are stored as digests and consumed with a single conditional `UPDATE … RETURNING`, so two concurrent clicks cannot both succeed. A new reset link invalidates older ones; a reset signs out every session.
- **Authorization** is a permission matrix (`server/auth/authorization.ts`): call sites ask for `orders:refund` or `catalog:write`, never for a role. Resource ownership is enforced by scoping queries to the caller (another customer's order is a 404, not a 403). Admin pages, Server Actions and admin APIs each check independently; `/admin` answers 404 to non-staff so the back office is not discoverable. `proxy.ts` only does an optimistic cookie-presence redirect for UX.
- **CSRF**: Server Actions are origin-checked by Next.js; Route Handlers that change state require same-origin `Origin`/`Sec-Fetch-Site` (webhooks and cron are exempt and authenticated by HMAC/bearer secret instead).

## 4. Cart and checkout

**Carts are server-side for everyone.** A guest gets a random cart token (hashed in the database) in an `HttpOnly` cookie; creating a cart takes a transaction-scoped advisory lock so concurrent first adds cannot create two. Adds are capped by available stock and a per-line limit, and never accept a price from the client. On sign-in the guest cart is merged into the account cart in one transaction (quantities summed and re-capped, the guest coupon kept if the account cart has none), along with the guest wishlist, recently-viewed history and anonymous events.

**Pricing** (`server/pricing/pricing.ts`) is a pure engine over integer paise used by the cart, the checkout preview and order placement, so the three can never disagree:

- prices are GST-inclusive (Indian MRP); the engine computes the tax *contained* in each line (apparel/footwear 5% up to ₹2,500 per piece after discount, 18% above; other goods 18%);
- coupon discounts are split across lines with the largest-remainder method, so line discounts sum exactly to the order discount;
- shipping thresholds are evaluated on merchandise after discount.

**Placing an order** (`server/checkout/checkout.service.ts`) is one transaction:

```
validate cart → price (engine) → create order + immutable snapshots
→ reserve stock (conditional UPDATEs, all-or-nothing) → claim a coupon use → commit
```

- **Idempotency**: the client sends an `Idempotency-Key` per checkout attempt; `(userId, checkoutKey)` is unique, so a double click or network retry returns the existing order. Changing the address, delivery method, code or bag starts a new attempt, which replaces the shopper's earlier unpaid order. If that order turns out to be paid, the checkout stops with a 409 naming it.
- **Reservation without oversell**: each line is one statement, `UPDATE … SET reserved = reserved + q WHERE id = $1 AND isActive AND stock − reserved ≥ q`. Lines are processed in variant-id order (consistent lock order, no deadlocks between two carts that share items). If any line updates zero rows the transaction rolls back and the API answers 409 with per-line availability. The integration suite runs five concurrent checkouts for one remaining unit: exactly one wins.
- **Expiry**: stock is held for 15 minutes. Every release (the `expire-reservations` job, a cancellation, a new checkout) first asks the gateway whether a payment is in flight (slow UPI approvals), then releases the reservation, marks the order `EXPIRED` and releases the coupon claim.
- **Coupons**: per-user and global limits are enforced with a conditional increment at reservation time; the redemption is confirmed on payment and released on expiry or cancellation.

## 5. Payments

`PaymentGateway` is a port with two adapters: Razorpay (Orders API, Checkout, webhooks, refunds via the official SDK) and a mock gateway with the same contract and signature scheme for local development and E2E tests. All flows below run through the same service code for both.

```
POST /api/checkout ─► order PENDING_PAYMENT, stock reserved
POST /api/payments/create-order ─► gateway order for the server-computed amount (reused if one exists)
   Razorpay Checkout (card / UPI) ─► { order_id, payment_id, signature }
POST /api/payments/verify ─┐
                           ├─► finalizeCapturedPayment(paymentId)   ◄── whichever arrives first wins
POST /api/webhooks/razorpay┘        conditional claim: UPDATE payment SET status = CAPTURED WHERE status IN (CREATED, AUTHORIZED)
```

- **Signature checks** use the provider order id *stored on our side*, never the one echoed by the browser, so a signature from a cheaper order cannot be replayed. After the signature, the payment is fetched from the gateway and its order id, amount and currency are compared with ours. Comparisons are constant-time.
- **Webhooks** are verified over the raw body (re-serialised JSON would not match), then written to a `WebhookEvent` inbox keyed by provider event id with `INSERT … ON CONFLICT DO NOTHING`. Replays are acknowledged as duplicates; processing failures return 500 so the provider retries.
- **Exactly-once finalisation**: the client verification and the webhook race. Finalisation begins with a conditional status update, so only one caller performs the side effects: order `PAID`, reservation converted to a sale (ledger), coupon confirmed, recommendation purchases attributed, purchased lines removed from the cart, confirmation email queued. Tested by running verify plus two webhook deliveries concurrently.
- **Edge cases**: a capture arriving after expiry is honoured if stock is still available (`LATE_SALE`), otherwise refunded automatically; a second capture for an already-paid order is refunded (`DUPLICATE_PAYMENT`); a periodic reconciliation asks the gateway about sessions that were not captured, least recently checked first, and retries refunds that were not sent.
- **Refunds** (customer cancellation before dispatch, or an operator) restock unshipped items, move the order to `REFUND_PENDING`, call the gateway after commit, and complete on the synchronous response or the `refund.processed` webhook. Sending holds an advisory lock and looks for an existing gateway refund with our id first, so a crash or a second worker cannot refund twice. An operator can send a rejected refund again.
- **PCI scope**: card and UPI details are entered only in Razorpay Checkout; LoomCart stores the provider ids, method and a display label ("Visa •••• 1111"), never card data. The key secret and webhook secret stay server-side.

## 6. Inventory

`ProductVariant` holds `stockQuantity` and `reservedQuantity`; available = stock − reserved. Every movement (restock, reservation, release, sale, return, adjustment) is a conditional single-statement update plus an `InventoryTransaction` row with the resulting levels, order, actor and reason. Movements carry deterministic idempotency keys (`sale:<order>:<variant>`), so a retried job cannot apply one twice. Admin corrections refuse to take stock below the units reserved for open orders.

## 7. Background jobs

`Job` is a table-backed queue and outbox. Work that must happen after a commit (emails, profile rebuilds, payment reconciliation) is enqueued *inside* the business transaction, so it exists if and only if the change committed. Workers claim with `SELECT … FOR UPDATE SKIP LOCKED`, retry with exponential backoff, recover stuck jobs, and deduplicate periodic jobs per time window. Enqueues use `ON CONFLICT DO NOTHING` rather than catching unique violations, because a failed insert would abort the caller's transaction.

Driven by `JOB_SCHEDULER=inline` (an interval started from `instrumentation.ts`, for a single node) or `external` (`POST /api/cron/tick` with a bearer secret). `pnpm jobs:run` drains or enqueues from a shell. Request handlers also kick the worker with `after()` so emails go out promptly without blocking the response.

## 8. Personalisation

### Signals

Behaviour is recorded as `UserEvent` rows by the services that perform the action (cart, wishlist, payment finalisation), plus a small, schema-validated browsing beacon (`POST /api/events`) that can only report low-weight signals such as clicks, searches and category views. A client cannot forge a purchase or a cart add. Product views are deduplicated per visitor for 10 minutes; a view lasting 30 seconds or more adds an engagement signal.

| Signal | Weight | Signal | Weight |
|---|---|---|---|
| Product click | 0.5 | Wishlist add | 4 |
| Product view | 1 | Cart add | 5 |
| Repeated view | 1.6 | Purchase | 8 |
| Engaged view (≥30 s) | 0.6 | Wishlist remove | −2 |
| Search | 0.8 | Cart remove | −1.5 |

### Profile

Each product is a sparse, interpretable feature vector: `cat:cargo-pants` (1.0), `style:streetwear` (0.9), `brand:…` (0.7), `fit:oversized` (0.55), `color:black` (0.5, or the chosen colour only), price band (0.4), department, audience and tags. A shopper's profile is the time-decayed sum of signal × product vector:

```
w_k(t) = Σ_events weight(event) · feature_k(product) · 2^(−(t − t_event) / 21 days)
```

The sum is maintained **incrementally** (decay the stored weights to the new event time, then add), under a row lock, so an update is O(keys) and never re-reads history. A full rebuild replays raw events through the same fold, so both paths give the same profile by construction (asserted in unit and integration tests). The profile also keeps a decayed geometric price centre, preferred sizes, and a positive **signal mass** that drives confidence: `c = 1 − e^(−mass/9)` (about two cart adds or eight views ≈ 0.6). Shoppers can reset their profile from their account.

### Ranking (content-v1)

```
relevance = 0.72·cos(user⁺, item) + 0.18·priceFit + 0.10·sizeFit − 0.35·cos(user⁻, item)
prior     = 0.50·popularity + 0.30·trending + 0.20·freshness
base      = c·relevance + (1 − c)·prior
score     = (0.88·base + 0.12·prior) · audienceFit − penalties + tiny seeded jitter
```

- **Cold start** is not a separate code path: with no signal, confidence is 0 and the score is the popularity prior (decayed demand, recomputed hourly). As signal accrues, personal relevance blends in smoothly.
- **Surfaces**: product pages weight similarity to the anchor product; the bag suggests items that complete the look (same style, different outfit slot); home and account use the profile.
- **Exclusions and penalties**: purchased and anchor products are excluded; items in the bag or wishlist, over-viewed items and items repeatedly shown without a click are demoted; sold-out products are filtered with a live stock check at serve time.
- **Audience fit** is learned from behaviour (menswear vs womenswear engagement), never from a declared attribute.
- **Diversity**: Maximal Marginal Relevance (λ = 0.72) with per-brand and per-category caps, then about 20% of slots (never the first) go to popular items from categories the shopper has not explored yet, once confidence passes 0.25.
- **Explanations** come from the feature group that contributed most ("Based on your interest in streetwear", "Because you saved the Boxy Heavyweight Tee", "Pairs with your Utility Cargo Pants", "Trending in hoodies"). Scores never leave the server.
- **Determinism**: jitter is seeded by subject and day, so a rail is stable within a day and varies across days.

### Serving, caching and measurement

`getRecommendations` caches ranked lists per strategy, surface, subject and anchor (15 minutes for accounts, 10 for guests). Invalidation uses per-subject **generation counters** bumped by meaningful events (cart, wishlist, purchase, every third view), so no key scanning is needed. Every served rail gets a `requestId`; the exact set served is remembered for two hours, and impressions and clicks are only accepted for products in that set and for the same visitor. Cart adds carry the request id, and payment finalisation attributes the purchase and revenue to the impression.

**A/B testing**: `RecommendationStrategy` is an interface; `RECOMMENDER_EXPERIMENT="content-v1:90,popularity-v1:10"` assigns each subject a sticky arm by hash. `/admin/recommendations` compares arms on CTR, add-to-bag rate, purchase rate and revenue per 1,000 impressions with a pooled two-proportion z-test, flags arms too small to call, and shows CTR by slot position (position bias), by surface and by reason. `pnpm recs:explain` prints what the recommender would show someone and why.

**Recently viewed** keeps the last ten distinct products: an upserted row per (user, product), trimmed in the same transaction for accounts; a validated, size-limited cookie for guests; merged by true view time on sign-in.

## 9. Security summary

| Area | Measure |
|---|---|
| Input | zod at every boundary (Route Handlers, Server Actions, search params, job payloads, webhooks); body size caps |
| Money and stock | Server-side pricing only; integer arithmetic; CHECK constraints; transactions; conditional updates |
| Payments | HMAC verification against stored ids, gateway cross-check, raw-body webhooks, inbox dedupe, idempotent finalisation, no card data |
| Sessions | Opaque tokens hashed at rest, `HttpOnly`/`SameSite`/`Secure`/`__Host-`, rotation on sign-in, revocation |
| Abuse | Sliding-window rate limits (login per account and per IP, registration, reset, cart, checkout, payment, search, events, uploads) in Redis with an in-process fallback |
| Headers | CSP (`frame-ancestors 'none'`, `object-src 'none'`, Razorpay origins only), HSTS in production, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY`, COOP |
| Uploads | Admin-only; type sniffed from magic bytes; dimension limits; EXIF/XMP stripped from JPEGs; random file names; served with `default-src 'none'; sandbox` |
| Redirects | `next` parameters restricted to same-site paths |
| Secrets | Validated at startup; never `NEXT_PUBLIC_`; logger redacts tokens, passwords, secrets and card-like fields |
| Dependencies | `pnpm audit --prod` gate in CI; transitive patches pinned with pnpm overrides |

## 10. Back office

`/admin` covers the dashboard (net revenue, orders, AOV, new customers, add-to-bag rate with deltas vs the previous period; revenue by IST day; shopper funnel; top products with demand signals; low stock), orders (filter, search, fulfilment with carrier and tracking, refunds with confirmation), products (one editor for fields, imagery, uploads and the variant matrix; variants are retired, never deleted, because orders reference them), inventory (on-hand vs reserved, low-stock and sold-out filters, adjust dialog with idempotency, per-variant ledger), customers (lifetime value, style profile, activity, suspension that signs them out everywhere), recommendation analytics and the audit log. Every change is audited in the same transaction as the change.

Charts are hand-built SVG (a column chart, a multi-line chart, small-multiple rate bars and sparklines): thin marks, one axis from zero, a palette validated for colour-vision deficiency and contrast, keyboard-reachable tooltips and a table view for every chart. Analytics are range-bounded aggregate queries over indexed OLTP tables; at larger scale they would move to nightly rollups or a warehouse without changing the page contracts.

## 11. Observability

Structured JSON logs (pretty in development) with a request id that `proxy.ts` assigns or propagates and `route()` attaches to every log line and error response; recursive redaction of sensitive keys; one access-log line per API request with duration; `onRequestError` in `instrumentation.ts` reports server render errors; `/api/health` checks the database and cache for load balancers and the Docker `HEALTHCHECK`. Error responses expose a stable code, a safe message and the request id, never stack traces.

## 12. Testing

- **Unit** (86): pricing and GST, allocation, coupons, the order state machine, authorization and open-redirect protection, signatures, password hashing, the rate limiter, URL and cookie codecs, profile decay and incremental-vs-rebuild equivalence, ranking behaviour (cold start, exclusions, diversity, determinism, explanations without scores), experiment assignment, statistics, upload inspection and EXIF stripping, product validation.
- **Integration** (46, real PostgreSQL): auth flows, cart merge, idempotent checkout, the last-unit race, reservation expiry, verify-vs-webhook race, webhook replay and forgery, lost payment confirmations, refunds (retries, early webhooks, duplicate charges), recently viewed, events → profile, recommendations with served-set validation and attribution, admin product/inventory/customer operations, dashboard totals. The harness refuses to run unless the test database is distinct from `DATABASE_URL` and named `*test*`.
- **End-to-end** (22, Playwright: 16 desktop, the 6 storefront specs again on a mobile viewport): browsing, filters and sorting, search, product page, bag, recently viewed, guest wishlist, registration and sign-in, card checkout, declined-then-retried UPI, recommendations, and admin authorization in both directions.

## 13. Known limitations and next steps

- Local upload storage suits a single node; multi-instance deployments need an object-storage `MediaStorage` adapter (S3/R2/GCS).
- Analytics read OLTP tables; a rollup table or warehouse would take over at scale.
- Recommendations are content-based with popularity priors. The strategy interface and logged impressions are in place for collaborative filtering or a learned ranker trained on the attribution data.
- Prisma's query interpreter issues overlapping queries on a transaction client, which triggers a `pg` 8 deprecation warning in tests; it is a library behaviour to revisit with the next Prisma release.
- Real Razorpay test-mode keys were not exercised in this environment; the mock gateway follows the same contract and signature scheme, and the Razorpay adapter is a thin mapping over the official SDK.
