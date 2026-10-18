import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Two projects:
 *  - unit: pure logic (pricing, state machines, ranking, codecs). No I/O, runs in parallel.
 *  - integration: services against a real PostgreSQL database (DATABASE_URL_TEST), migrated
 *    once by the global setup and truncated between files. Runs serially because tests share
 *    one database.
 *
 * `server-only` throws when imported outside a React Server environment, so it is aliased to
 * an empty module; the boundary it guards is enforced by the Next.js build, not by tests.
 */
const alias = {
  "@": path.resolve(import.meta.dirname, "src"),
  "server-only": path.resolve(import.meta.dirname, "tests/support/server-only.ts"),
};

export default defineConfig({
  resolve: { alias },
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"] },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["tests/support/integration-global-setup.ts"],
          setupFiles: ["tests/support/integration-setup.ts"],
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
