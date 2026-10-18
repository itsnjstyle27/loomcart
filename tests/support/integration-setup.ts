import { afterAll, beforeEach } from "vitest";
import { testDatabaseUrl } from "./test-database";

// Point every module at the test database before any of them creates a client.
process.env.DATABASE_URL = testDatabaseUrl();
process.env.PAYMENT_PROVIDER = "mock";
process.env.MOCK_PAYMENT_SECRET ||= "integration-mock-payment-secret-0123456789";
process.env.AUTH_SECRET ||= "integration-auth-secret-0123456789abcdefghij";
process.env.EMAIL_PROVIDER = "console";
process.env.JOB_SCHEDULER = "external";
process.env.LOG_LEVEL = "error";
delete process.env.REDIS_URL;
delete process.env.RECOMMENDER_EXPERIMENT;

const { resetDatabase } = await import("./fixtures");
const { getPrisma } = await import("@/server/db/client");
const { MemoryStore, setStoreForTests } = await import("@/server/cache/store");

beforeEach(async () => {
  setStoreForTests(new MemoryStore());
  await resetDatabase();
});

afterAll(async () => {
  await getPrisma().$disconnect();
});
