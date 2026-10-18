import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Prisma } from "@/generated/prisma/client";

/**
 * One PrismaClient per process (reused across dev hot reloads via globalThis), using the
 * node-postgres driver adapter. Repositories accept a `Db` so the same function works with
 * the root client or inside an interactive transaction.
 */
export type Db = PrismaClient | Prisma.TransactionClient;

const globalForPrisma = globalThis as unknown as { __loomcartPrisma?: PrismaClient };

function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  // Prisma stores DateTime as UTC in `timestamp` columns. Pin every session to UTC so raw
  // SQL using now() (token expiry, job scheduling, conditional updates) compares and writes
  // in the same frame, whatever the server's default TimeZone is.
  const adapter = new PrismaPg({ connectionString, max: Number(process.env.DATABASE_POOL_SIZE ?? 10), options: "-c TimeZone=UTC" });
  return new PrismaClient({
    adapter,
    log: process.env.PRISMA_LOG_QUERIES === "true" ? ["query", "warn", "error"] : ["warn", "error"],
  });
}

export function getPrisma(): PrismaClient {
  globalForPrisma.__loomcartPrisma ??= createClient();
  return globalForPrisma.__loomcartPrisma;
}

/** Lazily-initialised client proxy so importing this module never opens a connection. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property, receiver) {
    const client = getPrisma();
    const value = Reflect.get(client, property, receiver === prisma ? client : receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

/**
 * Run `fn` in an interactive transaction. READ COMMITTED (Postgres default) is sufficient for
 * our write paths because every contended update is a single conditional statement
 * (e.g. `UPDATE … WHERE stock - reserved >= $qty`), which Postgres re-evaluates after acquiring
 * the row lock. Pass `isolationLevel` for the rare path that needs more.
 */
export function transaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { isolationLevel?: Prisma.TransactionIsolationLevel; timeoutMs?: number } = {},
): Promise<T> {
  return getPrisma().$transaction(fn, {
    isolationLevel: options.isolationLevel,
    timeout: options.timeoutMs ?? 15_000,
    maxWait: 5_000,
  });
}

/**
 * Transaction-scoped advisory lock on an arbitrary key: serialises a find-or-create (or any
 * critical section) across concurrent requests and instances; released at COMMIT/ROLLBACK.
 */
export async function advisoryLock(db: Prisma.TransactionClient | PrismaClient, key: string): Promise<void> {
  await db.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))) AS l`;
}

export function isUniqueViolation(error: unknown, target?: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  if (!target) return true;
  return JSON.stringify(error.meta ?? {}).includes(target);
}

/** Postgres CHECK constraint violations surface as P2004 / raw 23514 depending on the call path. */
export function isCheckViolation(error: unknown, constraint?: string): boolean {
  const text = error instanceof Error ? `${error.message} ${JSON.stringify((error as { meta?: unknown }).meta ?? {})}` : "";
  const matches = /23514|check constraint|P2004/i.test(text) || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2004");
  return matches && (!constraint || text.includes(constraint));
}

export { Prisma };
