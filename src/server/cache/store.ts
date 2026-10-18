import { createClient } from "redis";
import { logger } from "@/server/observability/logger";

/**
 * Minimal key-value contract the application needs from Redis. Everything that touches Redis
 * goes through this interface, so the in-memory implementation can stand in for local
 * development and tests, and a managed KV (Upstash, ElastiCache) is a one-file swap.
 */
export interface KeyValueStore {
  readonly driver: "redis" | "memory";
  get(key: string): Promise<string | null>;
  /** Returns false when `onlyIfAbsent` is set and the key already exists (SET NX semantics). */
  set(key: string, value: string, options?: { ttlSeconds?: number; onlyIfAbsent?: boolean }): Promise<boolean>;
  del(...keys: string[]): Promise<void>;
  /** Atomically increment and (on first increment) set the expiry. Returns the new count. */
  incr(key: string, ttlMs: number): Promise<number>;
}

const log = logger.child("cache");

// ─── In-memory (development / tests / explicit single-instance deployments) ───────────────

type Entry = { value: string; expiresAt: number | null };

export class MemoryStore implements KeyValueStore {
  readonly driver = "memory" as const;
  private readonly entries = new Map<string, Entry>();

  private live(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  private sweep() {
    if (this.entries.size < 10_000) return;
    const now = Date.now();
    for (const [key, entry] of this.entries) if (entry.expiresAt !== null && entry.expiresAt <= now) this.entries.delete(key);
  }

  async get(key: string) {
    return this.live(key)?.value ?? null;
  }

  async set(key: string, value: string, options: { ttlSeconds?: number; onlyIfAbsent?: boolean } = {}) {
    if (options.onlyIfAbsent && this.live(key)) return false;
    this.entries.set(key, { value, expiresAt: options.ttlSeconds ? Date.now() + options.ttlSeconds * 1_000 : null });
    this.sweep();
    return true;
  }

  async del(...keys: string[]) {
    for (const key of keys) this.entries.delete(key);
  }

  async incr(key: string, ttlMs: number) {
    const entry = this.live(key);
    const next = (entry ? Number(entry.value) : 0) + 1;
    this.entries.set(key, { value: String(next), expiresAt: entry?.expiresAt ?? Date.now() + ttlMs });
    this.sweep();
    return next;
  }

  clear() {
    this.entries.clear();
  }
}

// ─── Redis ─────────────────────────────────────────────────────────────────────────────────

const INCR_WITH_EXPIRY = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return count
`;

function connectRedis(url: string) {
  return createClient({
    url,
    socket: { connectTimeout: 2_000, reconnectStrategy: (retries: number) => Math.min(retries * 200, 3_000) },
  });
}

type RedisClient = ReturnType<typeof connectRedis>;

export class RedisStore implements KeyValueStore {
  readonly driver = "redis" as const;
  private client: RedisClient | undefined;
  private connecting: Promise<RedisClient> | undefined;

  constructor(private readonly url: string) {}

  private async connection(): Promise<RedisClient> {
    if (this.client?.isReady) return this.client;
    this.connecting ??= (async () => {
      const client = connectRedis(this.url);
      client.on("error", (error: unknown) => log.warn("redis client error", { error }));
      await client.connect();
      this.client = client;
      return client;
    })().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  async get(key: string) {
    const client = await this.connection();
    return client.get(key);
  }

  async set(key: string, value: string, options: { ttlSeconds?: number; onlyIfAbsent?: boolean } = {}) {
    const client = await this.connection();
    const result = await client.set(key, value, {
      ...(options.ttlSeconds ? { expiration: { type: "EX" as const, value: options.ttlSeconds } } : {}),
      ...(options.onlyIfAbsent ? { condition: "NX" as const } : {}),
    });
    return result === "OK";
  }

  async del(...keys: string[]) {
    if (keys.length === 0) return;
    const client = await this.connection();
    await client.del(keys);
  }

  async incr(key: string, ttlMs: number) {
    const client = await this.connection();
    const result = await client.eval(INCR_WITH_EXPIRY, { keys: [key], arguments: [String(ttlMs)] });
    return Number(result);
  }
}

// ─── Resolution ────────────────────────────────────────────────────────────────────────────

const globalForStore = globalThis as unknown as { __loomcartStore?: KeyValueStore };

/**
 * Process-wide store. Driver selection mirrors env validation: Redis when REDIS_URL is set,
 * otherwise memory (development/tests, or an explicit CACHE_DRIVER=memory).
 */
export function getStore(): KeyValueStore {
  if (globalForStore.__loomcartStore) return globalForStore.__loomcartStore;
  const driver = process.env.CACHE_DRIVER ?? (process.env.REDIS_URL ? "redis" : "memory");
  const store = driver === "redis" && process.env.REDIS_URL ? new RedisStore(process.env.REDIS_URL) : new MemoryStore();
  if (store.driver === "memory" && process.env.NODE_ENV !== "test") {
    log.info("using in-process key-value store (set REDIS_URL for shared rate limits and caches)");
  }
  globalForStore.__loomcartStore = store;
  return store;
}

export function setStoreForTests(store: KeyValueStore) {
  globalForStore.__loomcartStore = store;
}

/**
 * Cache-aside helper that degrades gracefully: if the store is unreachable the loader runs
 * and the error is logged, so a Redis outage slows pages down instead of breaking them.
 */
export async function cached<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
  parse: (raw: unknown) => T | undefined,
): Promise<T> {
  const store = getStore();
  try {
    const raw = await store.get(key);
    if (raw !== null) {
      const value = parse(JSON.parse(raw) as unknown);
      if (value !== undefined) return value;
    }
  } catch (error) {
    log.warn("cache read failed", { key, error });
  }
  const value = await load();
  try {
    await store.set(key, JSON.stringify(value), { ttlSeconds });
  } catch (error) {
    log.warn("cache write failed", { key, error });
  }
  return value;
}
