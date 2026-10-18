import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getEnv } from "@/server/config/env";
import { NotFoundError, ValidationError } from "@/server/errors";
import { audit } from "@/server/audit/audit.service";
import { prisma } from "@/server/db/client";
import { inspectImage, stripJpegMetadata } from "@/server/media/image-inspect";

/**
 * Product media uploads behind a storage port. `local` writes to UPLOAD_DIR and is served by
 * /uploads/[file]; an object-storage adapter (S3/R2/GCS) implements the same two methods.
 */
export interface MediaStorage {
  put(key: string, body: Uint8Array, contentType: string): Promise<{ url: string }>;
  get(key: string): Promise<Uint8Array>;
}

const fileNamePattern = /^[0-9a-f-]{36}\.(?:jpg|png|webp|avif)$/;

class LocalMediaStorage implements MediaStorage {
  constructor(private readonly root: string) {}

  async put(key: string, body: Uint8Array): Promise<{ url: string }> {
    await mkdir(this.root, { recursive: true });
    await writeFile(path.join(this.root, key), body, { flag: "wx" });
    return { url: `/uploads/${key}` };
  }

  async get(key: string): Promise<Uint8Array> {
    if (!fileNamePattern.test(key)) throw new NotFoundError("File");
    try {
      return await readFile(path.join(this.root, key));
    } catch {
      throw new NotFoundError("File");
    }
  }
}

let storage: MediaStorage | undefined;
export function getMediaStorage(): MediaStorage {
  storage ??= new LocalMediaStorage(path.resolve(getEnv().UPLOAD_DIR));
  return storage;
}

export const UPLOAD_LIMITS = { maxBytes: 5 * 1024 * 1024, minSide: 400, maxSide: 8000 } as const;

export async function uploadProductImage(file: File, actor: { userId: string; requestId?: string }) {
  if (file.size === 0) throw new ValidationError("The file is empty.");
  if (file.size > UPLOAD_LIMITS.maxBytes) throw new ValidationError("Images must be 5 MB or smaller.");
  const original = new Uint8Array(await file.arrayBuffer());
  const info = inspectImage(original);
  if (!info) throw new ValidationError("Upload a JPEG, PNG, WebP or AVIF image.");
  if (Math.min(info.width, info.height) < UPLOAD_LIMITS.minSide) throw new ValidationError(`Images must be at least ${UPLOAD_LIMITS.minSide}px on the short side.`);
  if (Math.max(info.width, info.height) > UPLOAD_LIMITS.maxSide) throw new ValidationError(`Images must be at most ${UPLOAD_LIMITS.maxSide}px on the long side.`);

  const body = info.format === "jpeg" ? stripJpegMetadata(original) : original;
  const key = `${randomUUID()}.${info.extension}`;
  const { url } = await getMediaStorage().put(key, body, info.contentType);
  await audit(prisma, {
    actorUserId: actor.userId,
    action: "media.upload",
    entityType: "Media",
    requestId: actor.requestId,
    changes: { url, bytes: body.length, width: info.width, height: info.height, format: info.format },
  });
  return { url, width: info.width, height: info.height, contentType: info.contentType };
}

export async function readUpload(key: string): Promise<{ body: Uint8Array; contentType: string }> {
  const body = await getMediaStorage().get(key);
  const info = inspectImage(body);
  if (!info) throw new NotFoundError("File");
  return { body, contentType: info.contentType };
}
