import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed/index.ts",
  },
  datasource: {
    // `prisma generate` must work before a .env exists (postinstall, CI install step), so fall
    // back to the docker-compose URL. Migrate/seed commands read DATABASE_URL from the env.
    url: process.env.DATABASE_URL ?? "postgresql://loomcart:loomcart@localhost:5432/loomcart",
  },
});
