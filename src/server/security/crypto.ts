import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** 256-bit URL-safe random token (session cookies, guest carts, email links). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hmacSha256Hex(secret: string, message: string | Buffer): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

/**
 * Constant-time comparison of two hex/ASCII strings. Length differences return false without
 * short-circuiting on content, so timing does not reveal how many leading characters matched.
 */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

/** Keyed, non-reversible digest for values we index but must not store raw (IP addresses). */
export function opaqueDigest(value: string): string {
  const key = process.env.AUTH_SECRET ?? "loomcart-development-digest-key";
  return hmacSha256Hex(key, value);
}
