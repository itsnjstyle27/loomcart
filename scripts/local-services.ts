/**
 * Docker-free local PostgreSQL for development and integration tests.
 *
 * `docker compose up -d` is the primary path (it also provides Redis). This script exists for
 * machines without Docker: it runs a real PostgreSQL 17 server from the `embedded-postgres`
 * binaries, so transactions, row locks and CHECK constraints behave exactly as in production.
 * Without REDIS_URL the app falls back to an in-process store outside production.
 *
 *   pnpm services:local            # start and keep running (Ctrl+C to stop)
 */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const port = Number(process.env.LOCAL_PG_PORT ?? 5432);
const databaseDir = path.resolve(".local/postgres");
const databases = ["loomcart", "loomcart_test"];

async function ensureDatabases() {
  const client = new pg.Client({ host: "127.0.0.1", port, user: "loomcart", password: "loomcart", database: "postgres" });
  await client.connect();
  try {
    for (const name of databases) {
      const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
      if (exists.rowCount === 0) {
        // Identifiers cannot be parameterised; names come from the constant list above.
        // UTF8 explicitly: on Windows the cluster default follows the OS code page (WIN1252).
        await client.query(`CREATE DATABASE "${name}" OWNER loomcart ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`);
        console.log(`created database ${name}`);
      }
    }
  } finally {
    await client.end();
  }
}

async function main() {
  const server = new EmbeddedPostgres({
    databaseDir,
    user: "loomcart",
    password: "loomcart",
    port,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => undefined,
  });

  if (!existsSync(path.join(databaseDir, "PG_VERSION"))) {
    console.log("initialising PostgreSQL cluster in .local/postgres");
    await server.initialise();
  }
  await server.start();
  await ensureDatabases();
  console.log(`PostgreSQL ready on postgresql://loomcart:loomcart@127.0.0.1:${port}/loomcart`);

  const shutdown = async () => {
    console.log("stopping PostgreSQL");
    await server.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
