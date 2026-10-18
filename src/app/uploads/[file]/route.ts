import { NextResponse } from "next/server";
import { route } from "@/server/http/route";
import { readUpload } from "@/server/media/media.service";

/**
 * GET /uploads/:file serves uploaded media from the storage port. File names are random
 * UUIDs (validated before touching the filesystem), so responses are immutable; the
 * sandboxing CSP and nosniff stop a crafted file from ever executing as a document.
 */
export const GET = route<{ file: string }>(async (_request, { params }) => {
  const { file } = await params;
  const { body, contentType } = await readUpload(file);
  return new NextResponse(Buffer.from(body), {
    headers: {
      "content-type": contentType,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
});
