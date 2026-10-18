import "server-only";
import { setSessionCookie } from "@/server/auth/session";
import type { IssuedSession } from "@/server/auth/auth.service";
import { mergeGuestCart } from "@/server/cart/cart.service";
import { mergeGuestHistory } from "@/server/recently-viewed/recently-viewed.service";
import { mergeGuestWishlist } from "@/server/wishlist/wishlist.service";
import { adoptSessionEvents } from "@/server/events/event.service";
import { rebuildProfile } from "@/server/personalization/preference.service";
import { invalidateRecommendations } from "@/server/personalization/recommendation-cache";
import { ensureVisitorId, readGuestCartToken, readGuestHistory, writeGuestCartToken, writeGuestHistory } from "@/server/http/identity";
import { logger } from "@/server/observability/logger";

/**
 * After a successful sign-in or registration: set the session cookie, then fold everything
 * the visitor did anonymously into the account so nothing is lost at the login wall:
 *
 *   guest cart → account cart (merged, stock-capped)      recently viewed → merged by time
 *   guest wishlist (localStorage ids) → account wishlist   anonymous events → user events
 *
 * and rebuild the preference profile so the very next page is personalised.
 * Each merge is independent and failure-tolerant: sign-in never fails because of a merge.
 */
const log = logger.child("sign-in");

export async function completeSignIn(session: IssuedSession, guest: { wishlistIds: string[] }): Promise<void> {
  await setSessionCookie(session.token, session.expiresAt);
  const userId = session.userId;
  const [visitorId, cartToken, history] = await Promise.all([ensureVisitorId(), readGuestCartToken(), readGuestHistory()]);

  const steps: [string, () => Promise<unknown>][] = [
    ["cart", async () => {
      await mergeGuestCart(userId, cartToken);
      if (cartToken) await writeGuestCartToken(null);
    }],
    ["recently-viewed", async () => {
      await mergeGuestHistory(userId, history);
      if (history.length) await writeGuestHistory(null);
    }],
    ["wishlist", () => mergeGuestWishlist(userId, guest.wishlistIds, { userId, sessionId: visitorId })],
    ["events", () => adoptSessionEvents(userId, visitorId)],
  ];
  for (const [name, step] of steps) {
    try {
      await step();
    } catch (error) {
      log.warn("guest merge step failed", { step: name, error });
    }
  }
  try {
    await rebuildProfile(userId);
    await invalidateRecommendations({ userId, sessionId: visitorId });
  } catch (error) {
    log.warn("profile rebuild after sign-in failed", { error });
  }
}
