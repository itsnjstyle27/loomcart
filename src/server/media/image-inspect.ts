/**
 * Upload validation without trusting the client: the format comes from magic bytes (never
 * the filename or the declared Content-Type), dimensions from the container headers, and
 * JPEG metadata segments (EXIF/XMP/IPTC can carry GPS coordinates and device serials) are
 * stripped before the bytes are stored. Pure functions over Uint8Array, so they are
 * unit-testable and run unchanged in any runtime.
 */
export type ImageFormat = "jpeg" | "png" | "webp" | "avif";
export type ImageInfo = { format: ImageFormat; width: number; height: number; contentType: string; extension: string };

const formats: Record<ImageFormat, { contentType: string; extension: string }> = {
  jpeg: { contentType: "image/jpeg", extension: "jpg" },
  png: { contentType: "image/png", extension: "png" },
  webp: { contentType: "image/webp", extension: "webp" },
  avif: { contentType: "image/avif", extension: "avif" },
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const ascii = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
const at = (bytes: Uint8Array, index: number) => bytes[index] ?? 0;
const u16be = (bytes: Uint8Array, index: number) => (at(bytes, index) << 8) | at(bytes, index + 1);
const u32be = (bytes: Uint8Array, index: number) => ((at(bytes, index) << 24) | (at(bytes, index + 1) << 16) | (at(bytes, index + 2) << 8) | at(bytes, index + 3)) >>> 0;
const u16le = (bytes: Uint8Array, index: number) => at(bytes, index) | (at(bytes, index + 1) << 8);
const u24le = (bytes: Uint8Array, index: number) => at(bytes, index) | (at(bytes, index + 1) << 8) | (at(bytes, index + 2) << 16);

export function sniffFormat(bytes: Uint8Array): ImageFormat | null {
  if (bytes.length < 16) return null;
  if (at(bytes, 0) === 0xff && at(bytes, 1) === 0xd8 && at(bytes, 2) === 0xff) return "jpeg";
  if (PNG_SIGNATURE.every((value, index) => at(bytes, index) === value)) return "png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  if (ascii(bytes, 4, 4) === "ftyp" && ["avif", "avis"].includes(ascii(bytes, 8, 4))) return "avif";
  return null;
}

function jpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (at(bytes, offset) !== 0xff) return null;
    const marker = at(bytes, offset + 1);
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    const length = u16be(bytes, offset + 2);
    // SOF0–SOF15, excluding DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: u16be(bytes, offset + 5), width: u16be(bytes, offset + 7) };
    }
    if (marker === 0xda || length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

function webpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  const chunk = ascii(bytes, 12, 4);
  if (chunk === "VP8X") return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
  if (chunk === "VP8 ") return { width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
  if (chunk === "VP8L") {
    const b0 = at(bytes, 21);
    const b1 = at(bytes, 22);
    const b2 = at(bytes, 23);
    const b3 = at(bytes, 24);
    return { width: 1 + (((b1 & 0x3f) << 8) | b0), height: 1 + (((b3 & 0xf) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)) };
  }
  return null;
}

function avifDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  // The image spatial extent ('ispe') property: 4 bytes version/flags, then width, height.
  const limit = Math.min(bytes.length - 16, 65_536);
  for (let index = 4; index < limit; index += 1) {
    if (at(bytes, index) === 0x69 && ascii(bytes, index, 4) === "ispe") return { width: u32be(bytes, index + 8), height: u32be(bytes, index + 12) };
  }
  return null;
}

export function inspectImage(bytes: Uint8Array): ImageInfo | null {
  const format = sniffFormat(bytes);
  if (!format) return null;
  let size: { width: number; height: number } | null;
  if (format === "png") size = ascii(bytes, 12, 4) === "IHDR" ? { width: u32be(bytes, 16), height: u32be(bytes, 20) } : null;
  else if (format === "jpeg") size = jpegDimensions(bytes);
  else if (format === "webp") size = webpDimensions(bytes);
  else size = avifDimensions(bytes);
  if (!size || size.width <= 0 || size.height <= 0) return null;
  return { format, ...size, ...formats[format] };
}

/** Remove APP1 (EXIF/XMP) and APP13 (IPTC) segments from a JPEG; everything else is copied verbatim. */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (at(bytes, 0) !== 0xff || at(bytes, 1) !== 0xd8) return bytes;
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (at(bytes, offset) !== 0xff) return bytes; // malformed: keep the original rather than corrupt it
    const marker = at(bytes, offset + 1);
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xda) {
      parts.push(bytes.subarray(offset)); // start of scan: entropy-coded data follows
      break;
    }
    const length = u16be(bytes, offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) return bytes;
    if (marker !== 0xe1 && marker !== 0xed) parts.push(bytes.subarray(offset, offset + 2 + length));
    offset += 2 + length;
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}
