import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

/** Monogram favicon generated at build time (no binary assets in the repo). */
export default function Icon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#151413", color: "#f7f4ef", fontSize: 40, fontFamily: "Georgia, serif" }}>
        L
      </div>
    ),
    size,
  );
}
