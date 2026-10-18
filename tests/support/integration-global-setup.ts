import { execSync } from "node:child_process";
import { testDatabaseUrl } from "./test-database";

/** Bring the test database to the latest migration once per run. */
export default function setup() {
  const url = testDatabaseUrl();
  execSync("corepack pnpm exec prisma migrate deploy", { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
}
