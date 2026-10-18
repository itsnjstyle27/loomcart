import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { getEventSubject, readGuestHistory, writeGuestHistory } from "@/server/http/identity";
import { trackProductView } from "@/server/events/event.service";
import { enforceRateLimit, policies, clientAddress } from "@/server/security/rate-limit";

/**
 * POST /api/events/view { productId }: one qualified product view.
 * Updates recently viewed (account rows or the guest cookie), records the behaviour event
 * (deduplicated per visitor/product for ten minutes) and returns its id for dwell reporting.
 */
export const POST = route(async (request) => {
  await enforceRateLimit(policies.events, clientAddress(request.headers));
  const { productId } = await parseJson(request, z.object({ productId: z.uuid() }));
  const subject = await getEventSubject();
  const result = await trackProductView(subject, productId, subject.userId ? [] : await readGuestHistory());
  if (result.guestHistory) await writeGuestHistory(result.guestHistory);
  return json({ eventId: result.eventId });
});
