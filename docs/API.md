# LoomCart HTTP API

JSON over HTTPS, served by Next.js Route Handlers under `/api`. Pages use Server Components and Server Actions; this API serves the client islands (bag, wishlist, checkout, tracking), the payment provider and operators.

## Conventions

- **Authentication**: the session cookie (`__Host-lc_session` in production, `lc_session` in development). Endpoints marked 🔒 return `401 UNAUTHORIZED` without a valid session; 🛡 also require a back-office permission (`403 FORBIDDEN`).
- **Guests**: the cart, wishlist and recently viewed work without an account through `HttpOnly` cookies (`lc_cart`, `lc_rv`, visitor id `lc_vid`) set by the server.
- **CSRF**: `POST`/`PATCH`/`DELETE` must be same-origin (`Origin` or `Sec-Fetch-Site`). Webhooks and cron are exempt and authenticated by signature or bearer secret.
- **Money** is always an integer number of paise (`…Minor`). Prices are GST-inclusive. Clients never send prices; every total is computed on the server.
- **Caching**: responses are `Cache-Control: no-store` unless stated.
- **Request ids**: every response carries `x-request-id` (propagated if you send one). Quote it when reporting a problem.
- **Errors** share one shape and never include stack traces:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some details need your attention.",
    "fieldErrors": { "postalCode": ["Enter a 6-digit PIN code."] },
    "requestId": "0f6c…"
  }
}
```

| Status | `code` | When |
|---|---|---|
| 422 | `VALIDATION_ERROR` | Body or query failed validation, invalid JSON or an oversized body (`fieldErrors` keyed by field path) |
| 401 | `UNAUTHORIZED` | No or invalid session; bad webhook signature or cron secret |
| 403 | `FORBIDDEN` | Missing permission, or a cross-origin state-changing request |
| 404 | `NOT_FOUND` | Unknown resource, or one that belongs to someone else |
| 409 | `CONFLICT` / `INVENTORY_ERROR` | Illegal state change; stock no longer available (`details.lines` lists `{ variantId, requested, available }`) |
| 402 | `PAYMENT_ERROR` | Payment could not be verified or was declined |
| 429 | `RATE_LIMITED` | Over a rate limit; honour `Retry-After` |
| 500 | `INTERNAL_ERROR` | Unexpected failure (logged with the request id) |

---

## Catalogue

### `GET /api/products`
Public catalogue. Two modes:

- `?ids=<uuid>,<uuid>,…` (max 100): product cards in the given order (used by the guest wishlist).
- Listing filters, identical to the `/products` page: `q`, `category`, `collection`, `brand`, `color`, `size`, `style` (comma-separated or repeated), `for` (`women`|`men`), `minPrice`, `maxPrice` (rupees), `sale=1`, `sort` (`featured`, `newest`, `price-asc`, `price-desc`, `rating`, `relevance`), `page`.

`Cache-Control: public, max-age=60, stale-while-revalidate=300`. Invalid filter values are dropped rather than rejected.

```json
{ "items": [ { "id": "…", "slug": "boxy-heavyweight-tee", "name": "Boxy Heavyweight Tee",
    "brand": { "name": "Raw Signal", "slug": "raw-signal" }, "category": { "name": "T-Shirts", "slug": "t-shirts", "parentSlug": "clothing" },
    "gender": "UNISEX", "style": "streetwear", "priceMinor": 189000, "compareAtPriceMinor": null, "currency": "INR",
    "image": { "url": "…", "alt": "…" }, "hoverImage": { "url": "…", "alt": "" },
    "colors": [{ "name": "Black", "hex": "#1a1a1a", "family": "black" }], "sizes": ["XS","S","M","L","XL"],
    "inStock": true, "isNew": false, "ratingAverage": 4.3, "ratingCount": 3 } ],
  "total": 14, "page": 1, "pageCount": 1 }
```

### `GET /api/products/:slug`
Product detail: description, images (optionally per colour), variants with a **stock level** (`in_stock`, `low`, `out`), never exact counts.

### `GET /api/search/suggest?q=`
Type-ahead: up to a handful of products, categories and brands. Prefix matching on the full-text index, falling back to any-word matching.

---

## Cart

### `GET /api/cart`
The caller's cart, re-priced and stock-checked on every read.

```json
{ "id": "…", "itemCount": 2,
  "lines": [ { "id": "…", "productId": "…", "variantId": "…", "slug": "utility-cargo-pants", "name": "Utility Cargo Pants", "brand": "Fieldnote",
      "imageUrl": "…", "colorName": "Olive", "colorHex": "#5b6142", "size": "32", "quantity": 1, "maxQuantity": 6, "stockLevel": "in_stock",
      "unitPriceMinor": 349000, "compareAtPriceMinor": null, "previousPriceMinor": null, "lineTotalMinor": 349000, "issue": null } ],
  "totals": { "subtotalMinor": 349000, "discountMinor": 0, "shippingMinor": 0, "taxMinor": 37393, "totalMinor": 349000,
              "freeShippingThresholdMinor": 299900, "freeShippingRemainingMinor": 0 },
  "coupon": null, "hasIssues": false }
```

`issue` flags a line that can no longer be bought as is (`UNAVAILABLE`, `OUT_OF_STOCK`, `INSUFFICIENT_STOCK`), and `previousPriceMinor` is set when the price changed since the line was added. `hasIssues` blocks checkout until the shopper reviews the bag.

### `POST /api/cart` → 201
Add a variant: `{ productId, variantId? | size + color?, quantity?: 1–10, recommendationRequestId? }`. Quantity is capped by stock and the per-line limit. A guest's first add sets the cart cookie. Rate limited.

### `PATCH /api/cart/items/:id` · `DELETE /api/cart/items/:id`
`{ quantity: 0–10 }` (0 removes). `409 INVENTORY_ERROR` if more than available. Items are scoped to the caller's cart.

### `POST /api/cart/coupon` · `DELETE /api/cart/coupon`
`{ code }`. Eligibility (minimum subtotal, usage and per-customer limits, validity window) is checked on the server; the discount appears in `totals`.

---

## Wishlist and history

| Endpoint | |
|---|---|
| 🔒 `GET /api/wishlist` | Saved products with live availability |
| 🔒 `POST /api/wishlist` `{ productId }` | Save; returns the updated id list |
| 🔒 `DELETE /api/wishlist/:productId` | Remove; returns the updated id list |
| `GET /api/recently-viewed` | Last ten distinct products, newest first (account history or the guest cookie) |

Guests keep wishlist ids on the device; they are merged into the account on sign-in.

---

## Checkout and orders

### 🔒 `GET /api/checkout/preview?shipping=STANDARD|EXPRESS`
Authoritative totals for the review step, using the same pricing engine as order placement.

### 🔒 `POST /api/checkout`
Header **`Idempotency-Key`** (16–80 characters, one per checkout attempt). Body `{ addressId, shippingMethod }`.
Creates a `PENDING_PAYMENT` order from the server-side cart, snapshots it and reserves stock for 15 minutes. Returns `201` with `{ orderId, orderNumber, totalMinor, reused: false }`, or `200` with `reused: true` when the same key is retried. `409` if stock ran out (with per-line details), or if the shopper's previous order turns out to be paid (`details.paidOrderNumber`). Rate limited.

### 🔒 `GET /api/orders?page=` · `GET /api/orders/:orderNumber`
The caller's orders and an order's detail: lines, totals, GST, shipping address snapshot, payment summary, refunds, timeline, tracking. Another customer's order number is a 404.

### 🔒 `POST /api/orders/:orderNumber/cancel` `{ reason }`
Before dispatch only. An unpaid order releases its stock; a paid order is refunded in full and restocked.

---

## Payments

### 🔒 `POST /api/payments/create-order` `{ orderId }`
Creates (or reuses) the gateway order for a `PENDING_PAYMENT` order owned by the caller and returns what Checkout needs:

```json
{ "orderId": "…", "orderNumber": "LC-261009-BQSAE", "provider": "razorpay", "keyId": "rzp_test_…",
  "providerOrderId": "order_…", "amountMinor": 457200, "currency": "INR",
  "customer": { "name": "Aarav Mehta", "email": "demo@loomcart.test" }, "expiresAt": "2026-10-09T03:12:00.000Z" }
```

### 🔒 `POST /api/payments/verify`
The Razorpay Checkout success handler's payload: `{ orderId, providerOrderId, providerPaymentId, signature }`. The HMAC is checked against the provider order id stored on the server; the payment is then fetched from the gateway and its order, amount and currency compared before the order is finalised. Returns `{ orderNumber, status }`. Safe to call more than once; the webhook confirms independently.

### `POST /api/webhooks/razorpay`
For Razorpay only. Verified with `X-Razorpay-Signature` over the raw body; deduplicated by `X-Razorpay-Event-Id`. Handles `payment.captured`, `order.paid`, `payment.authorized`, `payment.failed`, `refund.processed`, `refund.failed`. Responses: `200 { "status": "processed" | "duplicate" | "ignored" }`, `401` for a bad signature, `500` to request a retry. Body limit 256 KB.

### 🔒 `POST /api/payments/mock/authorize` (development and E2E only)
Plays the part of Razorpay Checkout for the mock gateway: `{ providerOrderId, method: "CARD" | "UPI", outcome: "success" | "failure" }`. Returns the same `{ providerPaymentId, signature }` triple Checkout would, then delivers a signed webhook to `/api/webhooks/mock`. 404 unless `PAYMENT_PROVIDER=mock`, and refused in production unless explicitly allowed.

---

## Personalisation and tracking

### `GET /api/recommendations?surface=HOME|PRODUCT|CART|ACCOUNT&anchor=<productId>&limit=1–16`
```json
{ "requestId": "…", "algorithmVersion": "content-v1", "personalized": true,
  "items": [ { "position": 1, "reason": "PREFERRED_STYLE", "explanation": "Based on your interest in streetwear", "product": { "…": "card" } } ] }
```
Scores are never returned. `requestId` identifies the served set for impression and click tracking.

### `POST /api/events`
Batched browsing beacons, at most 20 per request (32 KB), each validated on its own (invalid ones are dropped):

| `type` | Fields |
|---|---|
| `PRODUCT_CLICK` | `productId`, `source?` |
| `SEARCH` | `query`, `resultCount?` |
| `CATEGORY_VIEW` / `BRAND_VIEW` | `categorySlug` / `brandSlug` |
| `RECOMMENDATION_IMPRESSION` | `requestId`, `productIds[]` (only products in that served set count) |
| `RECOMMENDATION_CLICK` | `requestId`, `productId` |
| `ENGAGEMENT` | `eventId` (of the view), `dwellMs` |

Cart, wishlist and purchase events cannot be sent by clients; the services that perform those actions record them. Returns `202 { accepted }`. Rate limited.

### `POST /api/events/view` `{ productId }`
Records one qualified product view (deduplicated per visitor for 10 minutes), updates recently viewed and, for accounts, the preference profile. Returns `{ eventId }` for the engagement beacon.

---

## Account

| Endpoint | |
|---|---|
| 🔒 `GET /api/account/addresses` | Address book (default first) |
| 🔒 `POST /api/account/addresses` | Create: `fullName`, `phone` (10-digit Indian mobile), `line1`, `line2?`, `landmark?`, `city`, `state` (Indian state or UT), `postalCode` (6-digit PIN), `label?`, `isDefault?` |
| 🔒 `PATCH /api/account/addresses/:id` | Update, or `{ isDefault: true }` to make it the default |
| 🔒 `DELETE /api/account/addresses/:id` | Remove (order snapshots are unaffected) |

Profile, password, sessions and personalisation reset are Server Actions on the account pages.

---

## Operations

### 🛡 `POST /api/admin/uploads`
`multipart/form-data` with a `file` field. JPEG, PNG, WebP or AVIF identified by content, 5 MB maximum, 400–8,000 px. JPEG metadata (EXIF/XMP/IPTC) is stripped. Returns `201 { url, width, height, contentType }`; the URL is served from `GET /uploads/:file` with an immutable cache and a sandboxing CSP. Requires `media:upload`; rate limited.

Other back-office writes (products, stock, fulfilment, refunds, customer status) are Server Actions on the `/admin` pages, each checking a permission and writing an audit entry.

### `POST /api/cron/tick`
`Authorization: Bearer $CRON_SECRET`. Enqueues periodic jobs (deduplicated per window) and drains due jobs. For `JOB_SCHEDULER=external`.

### `GET /api/health`
`200 { "status": "ok", "checks": { "database": "ok", "cache": "ok" }, "latencyMs": 3 }`, or `503` with `"degraded"`. No versions, hostnames or error details.

---

## Rate limits

Sliding window, keyed by a digest of the account or client address.

| Policy | Limit |
|---|---|
| Sign-in (per account + IP) | 8 / 15 min |
| Sign-in (per IP) | 40 / 15 min |
| Registration, password reset | 5 / hour |
| Cart changes | 120 / min |
| Checkout | 20 / 10 min |
| Payment create/verify | 30 / 10 min |
| Catalogue and search | 120 / min |
| Event beacons | 240 / min |
| Uploads | 30 / 10 min |
