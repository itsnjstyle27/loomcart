import "dotenv/config";

/**
 * Integration tests TRUNCATE every table, so they must never point at a database anyone
 * cares about. The URL comes from DATABASE_URL_TEST, must differ from DATABASE_URL, and the
 * database name must contain "test".
 */
export function testDatabaseUrl(): string {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error("Set DATABASE_URL_TEST to a disposable PostgreSQL database to run integration tests.");
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(name)) throw new Error(`Refusing to run integration tests against "${name}": the database name must contain "test".`);
  if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === new URL(url).pathname && new URL(process.env.DATABASE_URL).host === new URL(url).host) {
    throw new Error("DATABASE_URL_TEST must not be the same database as DATABASE_URL.");
  }
  return url;
}
