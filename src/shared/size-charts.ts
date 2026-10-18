/** Garment measurements in centimetres (converted to inches in the UI). */
export type SizeChartKind = "TOPS" | "BOTTOMS" | "FOOTWEAR" | "ONE_SIZE";

export const sizeCharts: Record<Exclude<SizeChartKind, "ONE_SIZE">, { columns: string[]; rows: (string | number)[][]; note: string; unit: "cm" | "uk" }> = {
  TOPS: {
    columns: ["Size", "Chest", "Waist", "Hip", "Length"],
    rows: [
      ["XS", 86, 72, 90, 68],
      ["S", 92, 78, 96, 70],
      ["M", 98, 84, 102, 72],
      ["L", 104, 90, 108, 74],
      ["XL", 112, 98, 116, 76],
    ],
    note: "Body measurements. Oversized styles are cut 8–12 cm roomier through the chest; size down for a closer fit.",
    unit: "cm",
  },
  BOTTOMS: {
    columns: ["Size", "Waist", "Hip", "Inseam", "Rise"],
    rows: [
      ["28 / XS", 72, 90, 78, 26],
      ["30 / S", 77, 95, 79, 27],
      ["32 / M", 82, 100, 80, 28],
      ["34 / L", 87, 105, 81, 29],
      ["36 / XL", 92, 110, 82, 30],
    ],
    note: "Measure your natural waist and the fullest part of your hips. Relaxed and baggy fits sit lower on the hip.",
    unit: "cm",
  },
  FOOTWEAR: {
    columns: ["UK", "EU", "US", "Foot length (cm)"],
    rows: [
      ["6", 40, 7, 24.6],
      ["7", 41, 8, 25.4],
      ["8", 42, 9, 26.2],
      ["9", 43, 10, 27.1],
      ["10", 44, 11, 27.9],
    ],
    note: "Stand on paper, mark heel and longest toe, and measure. Between sizes? Our leather styles stretch slightly, so size down.",
    unit: "uk",
  },
};
