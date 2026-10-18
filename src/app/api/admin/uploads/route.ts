import { route, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { assertCan } from "@/server/auth/authorization";
import { ValidationError } from "@/server/errors";
import { enforceRateLimit, policies } from "@/server/security/rate-limit";
import { UPLOAD_LIMITS, uploadProductImage } from "@/server/media/media.service";

/**
 * POST /api/admin/uploads (multipart, field "file"). Admin-only, same-origin, rate limited;
 * the declared size is checked before the body is buffered and the bytes are validated by
 * content, not by name or Content-Type.
 */
export const POST = route(async (request, { requestId }) => {
  const user = await requireUser();
  assertCan(user, "media:upload");
  await enforceRateLimit(policies.upload, `upload:${user.id}`);
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (!declared || declared > UPLOAD_LIMITS.maxBytes + 64 * 1024) throw new ValidationError("Images must be 5 MB or smaller.");
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new ValidationError("Choose an image to upload.");
  return json(await uploadProductImage(file, { userId: user.id, requestId }), { status: 201 });
});
