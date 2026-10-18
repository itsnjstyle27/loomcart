import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { deleteAddress, setDefaultAddress, updateAddress } from "@/server/addresses/address.service";
import { ValidationError } from "@/server/errors";

function assertId(id: string) {
  if (!z.uuid().safeParse(id).success) throw new ValidationError("Invalid address.");
}

/** PATCH updates (or `{ isDefault: true }` alone sets default); DELETE removes. Owner-scoped. */
export const PATCH = route<{ id: string }>(async (request, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  assertId(id);
  const body = await parseJson(request, z.record(z.string(), z.unknown()));
  if (Object.keys(body).length === 1 && body.isDefault === true) {
    await setDefaultAddress(user.id, id);
    return json({ ok: true });
  }
  return json(await updateAddress(user.id, id, body));
});

export const DELETE = route<{ id: string }>(async (_request, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  assertId(id);
  await deleteAddress(user.id, id);
  return json({ ok: true });
});
