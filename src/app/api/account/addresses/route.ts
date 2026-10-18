import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { createAddress, listAddresses } from "@/server/addresses/address.service";

/** GET/POST /api/account/addresses — the caller's address book. */
export const GET = route(async () => {
  const user = await requireUser();
  return json(await listAddresses(user.id));
});

export const POST = route(async (request) => {
  const user = await requireUser();
  const body = await parseJson(request, z.record(z.string(), z.unknown()));
  return json(await createAddress(user.id, body), { status: 201 });
});
