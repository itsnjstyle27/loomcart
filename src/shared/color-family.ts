/**
 * Maps a merchandised colour name ("Washed Black", "Grey Marl", "Bone White") to a small set
 * of families used for filtering and as a recommendation feature. Keyword match first (names
 * carry intent: "Olive Drab" is green even if the hex reads brown), hex hue as the fallback.
 */
export const colorFamilies = [
  { slug: "black", label: "Black", swatch: "#161616" },
  { slug: "white", label: "White", swatch: "#F5F3EE" },
  { slug: "grey", label: "Grey", swatch: "#9A9A98" },
  { slug: "beige", label: "Beige", swatch: "#D6C6A8" },
  { slug: "brown", label: "Brown", swatch: "#7A4E2D" },
  { slug: "green", label: "Green", swatch: "#5F6B45" },
  { slug: "blue", label: "Blue", swatch: "#5E7FA8" },
  { slug: "navy", label: "Navy", swatch: "#232C42" },
  { slug: "red", label: "Red", swatch: "#B84A36" },
  { slug: "orange", label: "Orange", swatch: "#E08A2E" },
  { slug: "yellow", label: "Yellow", swatch: "#D7AE3A" },
  { slug: "pink", label: "Pink", swatch: "#DDB5B2" },
  { slug: "multi", label: "Multi", swatch: "conic-gradient(#b84a36,#d7ae3a,#5f6b45,#5e7fa8,#b84a36)" },
] as const;

export type ColorFamily = (typeof colorFamilies)[number]["slug"];

const keywordRules: [RegExp, ColorFamily][] = [
  [/floral|print|multi/i, "multi"],
  [/navy|midnight/i, "navy"],
  [/black|ink|charcoal(?!\s*grey)/i, "black"],
  [/white|ecru|bone|chalk|cloud|ivory|off.?white/i, "white"],
  [/grey|gray|marl|stone(?!.*wash)|silver/i, "grey"],
  [/olive|sage|moss|forest|green|drab/i, "green"],
  [/indigo|blue|sky|wash|denim/i, "blue"],
  [/tan|cognac|brown|chocolate|camel|rust(?!y)|suede/i, "brown"],
  [/sand|natural|beige|khaki|oat|champagne|nude|honey/i, "beige"],
  [/terracotta|red|burgundy|oxblood/i, "red"],
  [/marigold|orange/i, "orange"],
  [/mustard|yellow|gold/i, "yellow"],
  [/pink|blush|rose/i, "pink"],
];

function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return null;
  const value = Number.parseInt(match[1], 16);
  const r = ((value >> 16) & 255) / 255;
  const g = ((value >> 8) & 255) / 255;
  const b = (value & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
  return { h, s, l };
}

export function colorFamilyOf(name: string, hex: string): ColorFamily {
  for (const [pattern, family] of keywordRules) if (pattern.test(name)) return family;
  const hsl = hexToHsl(hex);
  if (!hsl) return "multi";
  if (hsl.l < 0.16) return "black";
  if (hsl.l > 0.88) return "white";
  if (hsl.s < 0.12) return "grey";
  if (hsl.h < 15 || hsl.h >= 345) return "red";
  if (hsl.h < 40) return hsl.l < 0.45 ? "brown" : "orange";
  if (hsl.h < 65) return hsl.s < 0.45 ? "beige" : "yellow";
  if (hsl.h < 170) return "green";
  if (hsl.h < 255) return hsl.l < 0.3 ? "navy" : "blue";
  return "pink";
}

export function colorFamilyLabel(slug: string): string {
  return colorFamilies.find((family) => family.slug === slug)?.label ?? slug;
}
