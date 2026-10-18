import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { prisma } from "@/server/db/client";
import { readGuestHistory, readSubject } from "@/server/http/identity";
import { getAccountHistory } from "@/server/recently-viewed/recently-viewed.service";

/**
 * Per-request personalisation context, memoised with React.cache so several streamed
 * sections (top and bottom personal slots, recently viewed) read cookies and the database
 * once. "Returning" means there is enough behaviour to personalise meaningfully.
 */
export const getVisitorContext = cache(async () => {
  await connection();
  const subject = await readSubject();
  const [history, profile, sessionEvents] = await Promise.all([
    subject.userId ? getAccountHistory(subject.userId) : readGuestHistory(),
    subject.userId ? prisma.userPreferenceProfile.findUnique({ where: { userId: subject.userId }, select: { signalMass: true } }) : null,
    !subject.userId && subject.sessionId ? prisma.userEvent.count({ where: { sessionId: subject.sessionId, userId: null } }) : Promise.resolve(0),
  ]);
  const isReturning = history.length > 0 || (profile?.signalMass ?? 0) > 1 || sessionEvents >= 2;
  return { subject, recentlyViewedIds: history.map((entry) => entry.productId), isReturning };
});
