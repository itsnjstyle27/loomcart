import { ImageResponse } from "next/og";

export const alt = "LoomCart — considered clothing, chosen for you";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Default social card for pages without their own Open Graph image. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#f7f4ef", color: "#151413", fontFamily: "Georgia, serif" }}>
        <div style={{ fontSize: 40 }}>LoomCart</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 92, lineHeight: 1 }}>Dressed for the life</div>
          <div style={{ fontSize: 92, lineHeight: 1, fontStyle: "italic", color: "#3b3835" }}>you actually live.</div>
        </div>
        <div style={{ fontSize: 22, letterSpacing: 4, textTransform: "uppercase", color: "#7a746c", fontFamily: "system-ui, sans-serif" }}>Essentials · Tailoring · Streetwear</div>
      </div>
    ),
    size,
  );
}
