import { describe, expect, it } from "vitest";
import { compareRates, normalCdf, percentChange, rate } from "@/server/admin/stats";
import { inspectImage, sniffFormat, stripJpegMetadata } from "@/server/media/image-inspect";
import { isAllowedImageReference, productInputSchema } from "@/server/admin/product-admin.service";
import { windowFor } from "@/server/admin/analytics.service";

describe("analytics statistics", () => {
  it("guards divisions and baselines", () => {
    expect(rate(1, 0)).toBe(0);
    expect(percentChange(10, 0)).toBeNull();
    expect(percentChange(0, 0)).toBe(0);
    expect(percentChange(15, 10)).toBeCloseTo(0.5, 10);
  });

  it("approximates the normal CDF", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
  });

  it("calls a large CTR difference significant", () => {
    const result = compareRates({ successes: 180, trials: 2_000 }, { successes: 100, trials: 2_000 });
    expect(result.lift).toBeCloseTo(0.8, 6);
    expect(result.significant).toBe(true);
    expect(result.pValue!).toBeLessThan(0.001);
  });

  it("does not call noise significant and flags tiny arms", () => {
    expect(compareRates({ successes: 52, trials: 1_000 }, { successes: 50, trials: 1_000 }).significant).toBe(false);
    const tiny = compareRates({ successes: 3, trials: 20 }, { successes: 0, trials: 20 });
    expect(tiny.insufficientData).toBe(true);
    expect(tiny.significant).toBe(false);
  });

  it("builds day windows in store time (IST)", () => {
    // 2026-10-09 02:00 IST is still 8 Oct in UTC; the window must end on 9 Oct.
    const window = windowFor("7d", Date.UTC(2026, 9, 8, 20, 30));
    expect(window.days).toHaveLength(7);
    expect(window.days.at(-1)).toBe("2026-10-09");
    expect(window.days[0]).toBe("2026-10-03");
    expect(window.from.toISOString()).toBe("2026-10-02T18:30:00.000Z");
    expect(window.previousFrom.getTime()).toBe(window.from.getTime() - 7 * 86_400_000);
  });
});

function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

function jpeg({ exif }: { exif: boolean }): Uint8Array {
  const segments: number[] = [0xff, 0xd8];
  segments.push(0xff, 0xe0, 0x00, 0x10, ...Array.from({ length: 14 }, () => 0x4a)); // APP0 JFIF (kept)
  if (exif) segments.push(0xff, 0xe1, 0x00, 0x0a, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x47, 0x50); // APP1 Exif "GP…"
  segments.push(0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x58, 0x03, 0x20, ...Array.from({ length: 10 }, () => 0)); // SOF0 600×800 (length 17)
  segments.push(0xff, 0xda, 0x00, 0x08, 1, 2, 3, 4, 5, 6, 0xff, 0xd9); // SOS + data + EOI
  return Uint8Array.from(segments);
}

describe("upload validation", () => {
  it("identifies formats by magic bytes, not by name", () => {
    expect(sniffFormat(png(800, 1000))).toBe("png");
    expect(sniffFormat(jpeg({ exif: false }))).toBe("jpeg");
    expect(sniffFormat(new TextEncoder().encode("<svg onload=alert(1)>…………"))).toBeNull();
  });

  it("reads dimensions from the container header", () => {
    expect(inspectImage(png(800, 1000))).toMatchObject({ format: "png", width: 800, height: 1000, contentType: "image/png" });
    expect(inspectImage(jpeg({ exif: false }))).toMatchObject({ format: "jpeg", width: 800, height: 600 });
  });

  it("strips EXIF/XMP segments and keeps the image decodable", () => {
    const original = jpeg({ exif: true });
    const stripped = stripJpegMetadata(original);
    expect(stripped.length).toBe(original.length - 12);
    expect(Buffer.from(stripped).includes(Buffer.from("Exif"))).toBe(false);
    expect(inspectImage(stripped)).toMatchObject({ width: 800, height: 600 });
    expect(Array.from(stripped.slice(-2))).toEqual([0xff, 0xd9]);
  });

  it("leaves malformed JPEGs untouched rather than corrupting them", () => {
    const broken = Uint8Array.from([0xff, 0xd8, 0x00, 0x01, 0x02, 0x03]);
    expect(stripJpegMetadata(broken)).toBe(broken);
  });
});

describe("product editor validation", () => {
  const base = {
    name: "Boxy Heavyweight Tee",
    slug: "boxy-heavyweight-tee",
    description: "A dense 280 GSM jersey tee with dropped shoulders.",
    brandId: "01a11e84-d0ee-735a-8bf1-d9680728c7ed",
    categoryId: "01a11e84-d0ee-735a-8bf1-d9680728c7ee",
    gender: "UNISEX",
    status: "ACTIVE",
    priceMinor: 1_790_00,
    compareAtPriceMinor: null,
    material: "Cotton",
    style: "streetwear",
    careInstructions: "Wash cold",
    images: [{ url: "https://images.unsplash.com/photo-123", alt: "Front view" }],
    variants: [{ colorName: "Black", colorHex: "#111111", size: "M" }],
  };

  it("accepts a valid aggregate", () => {
    expect(productInputSchema.safeParse(base).success).toBe(true);
  });

  it("only allows our CDN and our own uploads as image sources", () => {
    expect(isAllowedImageReference("/uploads/1c5a4b9e-eb11-4e45-9026-3464b0ebbcd9.png")).toBe(true);
    expect(isAllowedImageReference("photo-1779406167603-d0afe0a4cdd7")).toBe(true);
    expect(isAllowedImageReference("https://evil.test/x.png")).toBe(false);
    expect(isAllowedImageReference("javascript:alert(1)")).toBe(false);
    expect(isAllowedImageReference("/uploads/../../.env")).toBe(false);
  });

  it("rejects a compare-at price at or below the price, duplicate variants, and an unsellable active product", () => {
    const issues = (input: object) => (productInputSchema.safeParse(input).error?.issues ?? []).map((issue) => issue.path.join("."));
    expect(issues({ ...base, compareAtPriceMinor: 1_790_00 })).toContain("compareAtPriceMinor");
    expect(issues({ ...base, variants: [base.variants[0], { ...base.variants[0], colorName: "black" }] })).toContain("variants.1.size");
    expect(issues({ ...base, variants: [{ ...base.variants[0], isActive: false }] })).toContain("status");
    expect(issues({ ...base, priceMinor: 12.5 })).toContain("priceMinor");
  });
});
