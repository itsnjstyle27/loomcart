# syntax=docker/dockerfile:1.7
#
# LoomCart production image: Next.js standalone output on a small, non-root Node runtime.
#
#   docker compose up -d postgres redis && docker compose run --rm migrate      # schema (+ seed)
#   docker compose --profile app up --build                                    # build + run
#
# The build prerenders catalogue pages (Cache Components), so it reads the catalogue from
# PostgreSQL: pass DATABASE_URL as a build argument pointing at a reachable, migrated
# database (docker-compose.yml wires this up). The argument only exists in the build stage;
# the runtime image receives its configuration from the environment.

ARG NODE_VERSION=22.18.0

FROM node:${NODE_VERSION}-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

# ── Dependencies (cached on the lockfile) ───────────────────────────────────────────────────
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
# postinstall runs `prisma generate`, which needs the schema copied above.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile

# ── Tooling image: migrations, seed and jobs (`docker compose run --rm migrate …`) ─────────
FROM deps AS tools
COPY . .
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# ── Build ───────────────────────────────────────────────────────────────────────────────────
FROM tools AS builder
ARG DATABASE_URL
RUN test -n "$DATABASE_URL" || (echo "Build needs DATABASE_URL (a migrated, seeded database) to prerender the catalogue." && exit 1)
RUN DATABASE_URL="$DATABASE_URL" pnpm build

# ── Runtime ─────────────────────────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    UPLOAD_DIR=/data/uploads

RUN addgroup -S -g 1001 nodejs \
 && adduser -S -u 1001 -G nodejs nextjs \
 && mkdir -p /data/uploads \
 && chown -R nextjs:nodejs /data

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000
VOLUME ["/data/uploads"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
