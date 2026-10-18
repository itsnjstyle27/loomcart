import type { UserEventType } from "@/generated/prisma/enums";
import { prisma, transaction, type Db } from "@/server/db/client";
import { loadAttributes } from "@/server/personalization/attributes.repository";
import {
  PROFILE_VERSION,
  applySignal,
  emptyProfile,
  fold,
  summarize,
  type ProfileState,
  type Signal,
  type SignalType,
} from "@/server/personalization/profile";
import type { JobPayload } from "@/server/jobs/queue";

/**
 * PreferenceService: maintains UserPreferenceProfile, the derived state the recommender reads.
 *
 *  - Incremental: every behavioural event applies one decayed update under a row lock
 *    (SELECT … FOR UPDATE), so concurrent events for one user never lose an update.
 *  - Rebuild: replays the last 180 days of raw UserEvents through the same fold (job, nightly
 *    or after an algorithm change). Raw events stay the source of truth.
 *  - Anonymous visitors: an ephemeral profile folded from their session's recent events.
 */
const REBUILD_WINDOW_DAYS = 180;

type StoredWeights = { w: Record<string, number>; s: Record<string, number>; pl: number; pw: number; r?: number };

function toStored(state: ProfileState, resetAt?: number): StoredWeights {
  return { w: state.weights, s: state.sizes, pl: state.priceLogSum, pw: state.priceWeight, ...(resetAt ? { r: resetAt } : {}) };
}

function fromRow(row: {
  featureWeights: unknown;
  signalMass: number;
  eventCount: number;
  decayAnchorAt: Date;
  lastEventAt: Date | null;
}): { state: ProfileState; resetAt?: number } {
  const stored = (row.featureWeights ?? {}) as Partial<StoredWeights>;
  return {
    state: {
      weights: stored.w ?? {},
      sizes: stored.s ?? {},
      priceLogSum: stored.pl ?? 0,
      priceWeight: stored.pw ?? 0,
      signalMass: row.signalMass,
      eventCount: row.eventCount,
      anchorAt: row.decayAnchorAt.getTime(),
      lastEventAt: row.lastEventAt?.getTime() ?? null,
    },
    resetAt: stored.r,
  };
}

async function save(db: Db, userId: string, state: ProfileState, resetAt?: number) {
  const summary = summarize(state);
  const data = {
    featureWeights: toStored(state, resetAt),
    topCategories: summary.topCategories,
    topBrands: summary.topBrands,
    topColors: summary.topColors,
    topSizes: summary.topSizes,
    topStyles: summary.topStyles,
    priceCenterMinor: summary.priceCenterMinor,
    signalMass: state.signalMass,
    eventCount: state.eventCount,
    decayAnchorAt: new Date(state.anchorAt),
    lastEventAt: state.lastEventAt ? new Date(state.lastEventAt) : null,
    version: PROFILE_VERSION,
  };
  await db.userPreferenceProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

export async function getProfileState(userId: string, db: Db = prisma): Promise<ProfileState> {
  const row = await db.userPreferenceProfile.findUnique({ where: { userId } });
  return row ? fromRow(row).state : emptyProfile();
}

/** Incremental update for one signal, serialised per user by a row lock. */
export async function applySignalToUser(userId: string, signal: Signal): Promise<void> {
  await transaction(async (tx) => {
    // Ensure the row exists, then lock it for the read-modify-write.
    await tx.$executeRaw`
      INSERT INTO "UserPreferenceProfile" ("userId", "decayAnchorAt", "updatedAt")
      VALUES (${userId}::uuid, now(), now())
      ON CONFLICT ("userId") DO NOTHING`;
    const rows = await tx.$queryRaw<
      { featureWeights: unknown; signalMass: number; eventCount: number; decayAnchorAt: Date; lastEventAt: Date | null }[]
    >`SELECT "featureWeights", "signalMass", "eventCount", "decayAnchorAt", "lastEventAt"
      FROM "UserPreferenceProfile" WHERE "userId" = ${userId}::uuid FOR UPDATE`;
    const row = rows[0];
    if (!row) return;
    const { state, resetAt } = fromRow(row);
    if (resetAt && signal.at < resetAt) return;
    await save(tx, userId, applySignal(state, signal), resetAt);
  });
}

// ─── Event → signal ────────────────────────────────────────────────────────────────────────

type EventRow = {
  type: UserEventType;
  productId: string | null;
  occurredAt: Date;
  metadata: unknown;
  category: { slug: string } | null;
  brand: { slug: string } | null;
};

function metadataOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function eventsToSignals(db: Db, events: EventRow[]): Promise<Signal[]> {
  const attributes = await loadAttributes(
    db,
    events.flatMap((event) => (event.productId ? [event.productId] : [])),
  );
  const signals: Signal[] = [];
  for (const event of events) {
    if (event.type === "RECOMMENDATION_IMPRESSION") continue;
    const metadata = metadataOf(event.metadata);
    let type: SignalType = event.type as SignalType;
    if (event.type === "PRODUCT_VIEW" && metadata.repeat === true) type = "REPEATED_VIEW";
    const product = event.productId ? attributes.get(event.productId) : undefined;
    if (event.productId && !product) continue;
    signals.push({
      type,
      at: event.occurredAt.getTime(),
      product,
      color: typeof metadata.colorFamily === "string" ? metadata.colorFamily : undefined,
      size: typeof metadata.size === "string" ? metadata.size : undefined,
      query: typeof metadata.query === "string" ? metadata.query : undefined,
      categorySlug: event.category?.slug,
      brandSlug: event.brand?.slug,
    });
    if (event.type === "PRODUCT_VIEW" && metadata.engaged === true) {
      signals.push({ type: "ENGAGED_VIEW", at: event.occurredAt.getTime(), product });
    }
  }
  return signals;
}

const eventSelect = {
  type: true,
  productId: true,
  occurredAt: true,
  metadata: true,
  category: { select: { slug: true } },
  brand: { select: { slug: true } },
} as const;

/** Full recomputation from raw events (job handler, seed, after algorithm changes). */
export async function rebuildProfile(userId: string, now = Date.now()): Promise<ProfileState> {
  const existing = await prisma.userPreferenceProfile.findUnique({ where: { userId } });
  const resetAt = existing ? fromRow(existing).resetAt : undefined;
  const since = new Date(Math.max(now - REBUILD_WINDOW_DAYS * 86_400_000, resetAt ?? 0));
  // Newest 5,000 within the window (older signals have decayed to near zero anyway).
  const events = await prisma.userEvent.findMany({
    where: { userId, occurredAt: { gte: since } },
    orderBy: { occurredAt: "desc" },
    take: 5_000,
    select: eventSelect,
  });
  const state = fold(await eventsToSignals(prisma, events.reverse()), now);
  await save(prisma, userId, state, resetAt);
  return state;
}

export async function rebuildProfileJob(payload: JobPayload<"profile.rebuild">) {
  await rebuildProfile(payload.userId);
}

/** Ephemeral profile for an anonymous visitor from their recent session events. */
export async function sessionProfile(sessionId: string, now = Date.now()): Promise<ProfileState> {
  const events = await prisma.userEvent.findMany({
    where: { sessionId, userId: null, occurredAt: { gte: new Date(now - 30 * 86_400_000) } },
    orderBy: { occurredAt: "desc" },
    take: 100,
    select: eventSelect,
  });
  return fold(await eventsToSignals(prisma, events.reverse()), now);
}

/** "Reset my recommendations": history is kept for analytics but ignored for personalisation. */
export async function resetProfile(userId: string): Promise<void> {
  const now = Date.now();
  await save(prisma, userId, emptyProfile(now), now);
}

export async function getProfileSummary(userId: string) {
  const row = await prisma.userPreferenceProfile.findUnique({
    where: { userId },
    select: { topCategories: true, topBrands: true, topColors: true, topSizes: true, topStyles: true, priceCenterMinor: true, eventCount: true, updatedAt: true, signalMass: true },
  });
  return row;
}
