import { afterEach, describe, expect, it } from "vitest";
import { checkoutSignature, verifyCheckoutSignature, verifyWebhookSignature, webhookSignature } from "@/server/payments/signatures";
import { hashPassword, needsRehash, verifyPassword } from "@/server/auth/password";
import { checkRateLimit, clientAddress } from "@/server/security/rate-limit";
import { MemoryStore, setStoreForTests } from "@/server/cache/store";

const SECRET = "test-secret-0123456789abcdef0123456789";

describe("Razorpay signatures", () => {
  it("verifies a checkout signature against the stored order id", () => {
    const signature = checkoutSignature(SECRET, "order_A", "pay_1");
    expect(verifyCheckoutSignature(SECRET, "order_A", "pay_1", signature)).toBe(true);
    expect(verifyCheckoutSignature(SECRET, "order_A", "pay_1", signature.toUpperCase())).toBe(true);
  });

  it("rejects a signature replayed from another order or payment", () => {
    const signature = checkoutSignature(SECRET, "order_CHEAP", "pay_1");
    expect(verifyCheckoutSignature(SECRET, "order_EXPENSIVE", "pay_1", signature)).toBe(false);
    expect(verifyCheckoutSignature(SECRET, "order_CHEAP", "pay_2", signature)).toBe(false);
  });

  it("rejects malformed signatures and an empty secret", () => {
    expect(verifyCheckoutSignature(SECRET, "order_A", "pay_1", "not-hex")).toBe(false);
    expect(verifyCheckoutSignature("", "order_A", "pay_1", checkoutSignature("", "order_A", "pay_1"))).toBe(false);
  });

  it("verifies webhooks over the raw body only", () => {
    const body = '{"event":"payment.captured","payload":{"amount":100}}';
    const signature = webhookSignature(SECRET, body);
    expect(verifyWebhookSignature(SECRET, body, signature)).toBe(true);
    // Re-serialising the JSON (whitespace/key order) must not verify.
    expect(verifyWebhookSignature(SECRET, JSON.stringify(JSON.parse(body), null, 1), signature)).toBe(false);
    expect(verifyWebhookSignature(SECRET, body, null)).toBe(false);
    expect(verifyWebhookSignature("other-secret-0123456789abcdef012345", body, signature)).toBe(false);
  });
});

describe("password hashing", () => {
  it("hashes with a random salt and verifies", async () => {
    const [a, b] = await Promise.all([hashPassword("correct horse battery"), hashPassword("correct horse battery")]);
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse battery", a)).toBe(true);
    expect(await verifyPassword("wrong horse battery", a)).toBe(false);
    expect(needsRehash(a)).toBe(false);
  });

  it("refuses tampered parameters instead of allocating huge memory", async () => {
    const encoded = await hashPassword("another strong one");
    const parts = encoded.split("$");
    parts[1] = String(2 ** 24);
    expect(await verifyPassword("another strong one", parts.join("$"))).toBe(false);
    expect(needsRehash(parts.join("$"))).toBe(true);
  });

  it("enforces length bounds", async () => {
    await expect(hashPassword("short")).rejects.toThrow();
    await expect(hashPassword("x".repeat(129))).rejects.toThrow();
  });
});

describe("sliding-window rate limiter", () => {
  afterEach(() => setStoreForTests(new MemoryStore()));

  it("allows up to the limit then blocks with a retry hint", async () => {
    setStoreForTests(new MemoryStore());
    const policy = { name: "unit-test", limit: 3, windowMs: 60_000 };
    const now = 1_000_000 * 60_000; // start of a window
    const results = [];
    for (let attempt = 0; attempt < 4; attempt += 1) results.push(await checkRateLimit(policy, "client-1", now + attempt));
    expect(results.map((result) => result.allowed)).toEqual([true, true, true, false]);
    expect(results[3]?.retryAfterSeconds).toBeGreaterThan(0);
    // Another identifier has its own budget.
    expect((await checkRateLimit(policy, "client-2", now)).allowed).toBe(true);
  });

  it("weights the previous window so bursts cannot straddle a boundary", async () => {
    setStoreForTests(new MemoryStore());
    const policy = { name: "unit-boundary", limit: 4, windowMs: 60_000 };
    const windowStart = 2_000_000 * 60_000;
    for (let attempt = 0; attempt < 4; attempt += 1) await checkRateLimit(policy, "burst", windowStart + 59_000);
    // 1 second into the next window, ~98% of the previous window still counts.
    expect((await checkRateLimit(policy, "burst", windowStart + 61_000)).allowed).toBe(false);
  });

  it("uses only the first forwarded hop", () => {
    expect(clientAddress(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientAddress(new Headers())).toBe("unknown");
  });
});
