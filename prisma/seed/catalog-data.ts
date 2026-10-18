/**
 * Seed catalog. Photography is hot-linked from Unsplash (free licence, unbranded items
 * selected by hand); `image` values are Unsplash photo paths, expanded to CDN URLs with
 * size/crop parameters at render time.
 */
export type SeedColor = { name: string; hex: string; image?: string };

export type SeedProduct = {
  slug: string;
  name: string;
  brand: string;
  category: string;
  gender: "WOMEN" | "MEN" | "UNISEX";
  style: string;
  fit?: string;
  price: number; // rupees
  compareAt?: number;
  material: string;
  care: string;
  description: string;
  tags: string[];
  colors: SeedColor[];
  sizes: "ALPHA" | "WAIST" | "SHOES" | "ONE";
  extras?: string[];
  publishedDaysAgo: number;
  salesCount: number;
  /** Deterministic stock shape for demo scenarios. */
  stock?: "normal" | "low" | "sparse";
};

export const brands = [
  { slug: "halden-studio", name: "Halden Studio", description: "Unhurried tailoring and quiet essentials, cut in natural fibres." },
  { slug: "raw-signal", name: "Raw Signal", description: "Heavyweight streetwear built on boxy shapes and washed colour." },
  { slug: "kiln-and-co", name: "Kiln & Co.", description: "Everyday basics, knitwear and layers designed to be worn hard." },
  { slug: "paloma-row", name: "Paloma Row", description: "Easy, sculptural womenswear in linen, satin and soft knits." },
  { slug: "fieldnote", name: "Fieldnote", description: "Utility outerwear and workwear-inspired trousers." },
  { slug: "stride-lab", name: "Stride Lab", description: "Clean-lined sneakers and boots with long-wearing soles." },
  { slug: "oru-goods", name: "Oru Goods", description: "Leather goods and accessories made to soften with use." },
  { slug: "northbound-denim", name: "Northbound Denim", description: "Considered denim from selvedge to relaxed carpenter fits." },
];

export const departments = [
  { slug: "clothing", name: "Clothing", sortOrder: 1, image: "photo-1779406167603-d0afe0a4cdd7" },
  { slug: "footwear", name: "Footwear", sortOrder: 2, image: "photo-1608629601270-a0007becead3" },
  { slug: "accessories", name: "Accessories", sortOrder: 3, image: "photo-1718622795525-2295971921ba" },
];

export const categories = [
  { slug: "t-shirts", name: "T-Shirts", parent: "clothing", sizeChart: "TOPS", sortOrder: 1, image: "photo-1789110854055-fc924935fd09" },
  { slug: "shirts", name: "Shirts", parent: "clothing", sizeChart: "TOPS", sortOrder: 2, image: "photo-1713881587420-113c1c43e28a" },
  { slug: "knitwear", name: "Knitwear", parent: "clothing", sizeChart: "TOPS", sortOrder: 3, image: "photo-1625910513394-ea511bed44ca" },
  { slug: "hoodies-sweatshirts", name: "Hoodies & Sweatshirts", parent: "clothing", sizeChart: "TOPS", sortOrder: 4, image: "photo-1677538537484-324385aff147" },
  { slug: "jeans", name: "Jeans", parent: "clothing", sizeChart: "BOTTOMS", sortOrder: 5, image: "photo-1714143136367-7bb68f3f0669" },
  { slug: "trousers", name: "Trousers", parent: "clothing", sizeChart: "BOTTOMS", sortOrder: 6, image: "photo-1789110853687-71692f0e86be" },
  { slug: "cargo-pants", name: "Cargo Pants", parent: "clothing", sizeChart: "BOTTOMS", sortOrder: 7, image: "photo-1686577670399-da59d48d5f70" },
  { slug: "dresses", name: "Dresses", parent: "clothing", sizeChart: "TOPS", sortOrder: 8, image: "photo-1789110853872-f416085557fa" },
  { slug: "jackets-coats", name: "Jackets & Coats", parent: "clothing", sizeChart: "TOPS", sortOrder: 9, image: "photo-1619603364937-8d7af41ef206" },
  { slug: "blazers", name: "Blazers", parent: "clothing", sizeChart: "TOPS", sortOrder: 10, image: "photo-1779400202564-ac01487e35e7" },
  { slug: "sneakers", name: "Sneakers", parent: "footwear", sizeChart: "FOOTWEAR", sortOrder: 1, image: "photo-1561282109-3a8f490997cc" },
  { slug: "boots", name: "Boots", parent: "footwear", sizeChart: "FOOTWEAR", sortOrder: 2, image: "photo-1618947085672-1dcb69696c33" },
  { slug: "loafers-sandals", name: "Loafers & Sandals", parent: "footwear", sizeChart: "FOOTWEAR", sortOrder: 3, image: "photo-1777987601447-266e128de448" },
  { slug: "bags", name: "Bags", parent: "accessories", sizeChart: "ONE_SIZE", sortOrder: 1, image: "photo-1574365569389-a10d488ca3fb" },
  { slug: "hats", name: "Caps & Hats", parent: "accessories", sizeChart: "ONE_SIZE", sortOrder: 2, image: "photo-1521369909029-2afed882baee" },
  { slug: "small-accessories", name: "Belts & Eyewear", parent: "accessories", sizeChart: "ONE_SIZE", sortOrder: 3, image: "photo-1587310311582-aa7610e90826" },
] as const;

const careCotton = "Machine wash cold, inside out, with like colours. Dry flat in shade. Warm iron on reverse.";
const careLinen = "Machine wash cold on a gentle cycle. Line dry. Linen softens and creases naturally with wear.";
const careWool = "Hand wash cold or dry clean. Dry flat. Store folded, never on a hanger.";
const careDenim = "Wash rarely, cold and inside out. Line dry to keep the indigo deep.";
const careLeather = "Wipe clean with a dry cloth. Condition every few months. Keep away from direct heat.";
const careTechnical = "Machine wash cold, close all zips. Do not tumble dry or iron the shell.";
const careFootwear = "Brush off dirt after wear, use a damp cloth for marks, and let dry naturally away from heat.";

export const products: SeedProduct[] = [
  // ─── T-shirts ────────────────────────────────────────────────────────────────────────────
  {
    slug: "boxy-heavyweight-tee", name: "Boxy Heavyweight Tee", brand: "raw-signal", category: "t-shirts", gender: "UNISEX", style: "streetwear", fit: "oversized",
    price: 1790, material: "280 GSM organic cotton jersey", care: careCotton,
    description: "Our signature oversized tee in a dense 280 GSM jersey that holds its shape. Dropped shoulders, a wide body and a ribbed collar that will not stretch out.",
    tags: ["oversized", "heavyweight", "essentials", "cotton"],
    colors: [
      { name: "Black", hex: "#141414", image: "photo-1789110854055-fc924935fd09" },
      { name: "Bone White", hex: "#EEE9DF", image: "photo-1789110854086-fd55cb767e94" },
    ],
    sizes: "ALPHA", extras: ["photo-1789110520587-73ddefb5941d"], publishedDaysAgo: 12, salesCount: 410,
  },
  {
    slug: "oversized-washed-tee", name: "Oversized Washed Tee", brand: "raw-signal", category: "t-shirts", gender: "UNISEX", style: "streetwear", fit: "oversized",
    price: 1590, compareAt: 1990, material: "240 GSM garment-washed cotton", care: careCotton,
    description: "A vintage-feel tee, garment washed for a soft hand and a faded, lived-in colour. Cut long and loose with a slightly cropped sleeve.",
    tags: ["oversized", "washed", "vintage", "cotton"],
    colors: [
      { name: "Charcoal", hex: "#4A4A48", image: "photo-1780566759997-6a4eabceaa10" },
      { name: "Faded Grey", hex: "#A7A6A2", image: "photo-1780566036300-357f47cc2b59" },
    ],
    sizes: "ALPHA", extras: ["photo-1696063972707-781c8f573e41"], publishedDaysAgo: 30, salesCount: 260,
  },
  {
    slug: "essential-crew-tee", name: "Essential Crew Tee", brand: "kiln-and-co", category: "t-shirts", gender: "UNISEX", style: "minimal", fit: "regular",
    price: 990, material: "180 GSM combed cotton", care: careCotton,
    description: "The tee you reach for first. Mid-weight combed cotton, a clean regular fit and a neckline finished to sit flat all day.",
    tags: ["essentials", "everyday", "cotton", "basics"],
    colors: [
      { name: "White", hex: "#F7F7F5", image: "photo-1661181475147-bbd20ef65781" },
      { name: "Black", hex: "#1A1A1A", image: "photo-1559893088-c0787ebfc084" },
      { name: "Sky Blue", hex: "#AFCBE0", image: "photo-1687757660306-0c845fbddb9e" },
    ],
    sizes: "ALPHA", publishedDaysAgo: 120, salesCount: 640,
  },
  {
    slug: "script-graphic-tee", name: "Script Graphic Tee", brand: "raw-signal", category: "t-shirts", gender: "UNISEX", style: "streetwear", fit: "oversized",
    price: 1890, material: "240 GSM cotton, water-based screen print", care: careCotton,
    description: "A boxy tee finished with a fine script chest print. Printed with water-based inks so the graphic stays soft and breathes with the fabric.",
    tags: ["graphic", "oversized", "print", "cotton"],
    colors: [
      { name: "Black", hex: "#151515", image: "photo-1627225925683-1da7021732ea" },
      { name: "White", hex: "#F4F4F2", image: "photo-1627225924765-552d49cf47ad" },
    ],
    sizes: "ALPHA", publishedDaysAgo: 6, salesCount: 95,
  },
  {
    slug: "relaxed-pocket-tee", name: "Relaxed Pocket Tee", brand: "kiln-and-co", category: "t-shirts", gender: "UNISEX", style: "relaxed", fit: "relaxed",
    price: 1190, material: "200 GSM slub cotton", care: careCotton,
    description: "Slub cotton with an easy, relaxed body and a single patch pocket. The kind of tee that looks better with every wash.",
    tags: ["relaxed", "pocket", "slub", "cotton"],
    colors: [{ name: "Olive", hex: "#6B6A45", image: "photo-1629137525253-739adcd9c774" }],
    sizes: "ALPHA", extras: ["photo-1720733904672-05a27bda90bc"], publishedDaysAgo: 75, salesCount: 140, stock: "low",
  },

  // ─── Shirts ──────────────────────────────────────────────────────────────────────────────
  {
    slug: "linen-camp-collar-shirt", name: "Linen Camp-Collar Shirt", brand: "halden-studio", category: "shirts", gender: "MEN", style: "minimal", fit: "relaxed",
    price: 3290, material: "100% European flax linen", care: careLinen,
    description: "A short-sleeve camp-collar shirt in breathable flax linen. Boxy through the body with a straight hem made to be worn untucked.",
    tags: ["linen", "summer", "resort", "camp-collar"],
    colors: [
      { name: "Ecru", hex: "#E8E0CF", image: "photo-1713881587420-113c1c43e28a" },
      { name: "Sky", hex: "#B9C7D8", image: "photo-1713881842156-3d9ef36418cc" },
      { name: "Navy", hex: "#283246", image: "photo-1713881649391-a1c8ddaf83cd" },
    ],
    sizes: "ALPHA", extras: ["photo-1627686011747-74adda3d2343"], publishedDaysAgo: 18, salesCount: 175,
  },
  {
    slug: "oxford-button-down-shirt", name: "Oxford Button-Down Shirt", brand: "kiln-and-co", category: "shirts", gender: "MEN", style: "classic", fit: "regular",
    price: 2490, material: "Washed cotton Oxford cloth", care: careCotton,
    description: "A wardrobe staple in garment-washed Oxford cloth. Soft roll button-down collar, a back box pleat and a regular fit that works tucked or loose.",
    tags: ["oxford", "workwear", "classic", "cotton"],
    colors: [{ name: "Light Blue", hex: "#AFC4DD", image: "photo-1624835567150-0c530a20d8cc" }],
    sizes: "ALPHA", extras: ["photo-1713636221187-d2c2c50ece34"], publishedDaysAgo: 210, salesCount: 330,
  },
  {
    slug: "oversized-poplin-shirt", name: "Oversized Poplin Shirt", brand: "paloma-row", category: "shirts", gender: "WOMEN", style: "minimal", fit: "oversized",
    price: 2790, material: "Crisp cotton poplin", care: careCotton,
    description: "An oversized poplin shirt with dropped shoulders and deep cuffs. Wear it buttoned, open over a slip dress, or knotted at the waist.",
    tags: ["poplin", "oversized", "minimal", "cotton"],
    colors: [{ name: "White", hex: "#FAFAF8", image: "photo-1644483878395-858cd642538e" }],
    sizes: "ALPHA", extras: ["photo-1753395298699-cb9dcd9f9e96"], publishedDaysAgo: 40, salesCount: 160,
  },

  // ─── Knitwear ────────────────────────────────────────────────────────────────────────────
  {
    slug: "merino-crewneck-sweater", name: "Merino Crewneck Sweater", brand: "kiln-and-co", category: "knitwear", gender: "MEN", style: "minimal", fit: "regular",
    price: 4290, material: "Extra-fine 18.5 micron merino wool", care: careWool,
    description: "Fine-gauge merino that is warm without bulk and soft enough to wear against skin. A clean crewneck that layers under a coat or over a shirt.",
    tags: ["merino", "knit", "layering", "winter"],
    colors: [{ name: "Black", hex: "#1C1C1C", image: "photo-1768696081771-062d3b0ab4f0" }],
    sizes: "ALPHA", extras: ["photo-1768696081732-0a6dbfcef379"], publishedDaysAgo: 60, salesCount: 120,
  },
  {
    slug: "ribbed-mock-neck-sweater", name: "Ribbed Mock-Neck Sweater", brand: "halden-studio", category: "knitwear", gender: "MEN", style: "minimal", fit: "slim",
    price: 3890, material: "Merino and cashmere blend rib", care: careWool,
    description: "A close-fitting mock neck in a soft merino-cashmere rib. Polished under tailoring, quietly sharp on its own.",
    tags: ["knit", "mock-neck", "tailoring", "winter"],
    colors: [{ name: "Grey", hex: "#9EA0A3", image: "photo-1784653193043-4bb1d2ff4719" }],
    sizes: "ALPHA", publishedDaysAgo: 8, salesCount: 44,
  },
  {
    slug: "knit-polo", name: "Textured Knit Polo", brand: "halden-studio", category: "knitwear", gender: "MEN", style: "minimal", fit: "regular",
    price: 3490, material: "Cotton-silk textured knit", care: careWool,
    description: "A knitted polo with a subtle textured stitch and an open collar. Smarter than a tee, easier than a shirt.",
    tags: ["knit", "polo", "smart-casual", "summer"],
    colors: [
      { name: "Black", hex: "#1B1B1B", image: "photo-1625910513413-c23b8bb81cba" },
      { name: "Stone", hex: "#B9B2A6", image: "photo-1625910513394-ea511bed44ca" },
    ],
    sizes: "ALPHA", publishedDaysAgo: 25, salesCount: 98,
  },
  {
    slug: "chunky-rib-cardigan", name: "Chunky Rib Cardigan", brand: "paloma-row", category: "knitwear", gender: "WOMEN", style: "relaxed", fit: "oversized",
    price: 4990, compareAt: 6490, material: "Wool and alpaca blend", care: careWool,
    description: "A generous, chunky-rib cardigan with horn-effect buttons. Oversized enough to wear as a light jacket through the cooler months.",
    tags: ["knit", "cardigan", "cosy", "winter"],
    colors: [
      { name: "Honey", hex: "#C9A66B", image: "photo-1683315565563-f72590773805" },
      { name: "Heather Grey", hex: "#8F8C88", image: "photo-1579206464424-7e43a81cadc1" },
    ],
    sizes: "ALPHA", extras: ["photo-1634901581982-6b408cf4226a"], publishedDaysAgo: 90, salesCount: 85, stock: "sparse",
  },

  // ─── Hoodies & sweatshirts ───────────────────────────────────────────────────────────────
  {
    slug: "heavyweight-pullover-hoodie", name: "Heavyweight Pullover Hoodie", brand: "raw-signal", category: "hoodies-sweatshirts", gender: "UNISEX", style: "streetwear", fit: "oversized",
    price: 3290, material: "450 GSM brushed-back cotton fleece", care: careCotton,
    description: "A substantial 450 GSM hoodie with a double-layer hood, kangaroo pocket and dropped shoulders. Brushed inside for warmth, built to last years.",
    tags: ["hoodie", "heavyweight", "oversized", "fleece"],
    colors: [
      { name: "Black", hex: "#161616", image: "photo-1677538537484-324385aff147" },
      { name: "Grey Marl", hex: "#9A9A98", image: "photo-1632073143817-8cd5b2165e20" },
      { name: "Sand", hex: "#CDBEA0", image: "photo-1685328403755-de1d57e12e63" },
    ],
    sizes: "ALPHA", extras: ["photo-1673092147872-5ddb03194341"], publishedDaysAgo: 22, salesCount: 380,
  },
  {
    slug: "garment-dyed-crew-sweatshirt", name: "Garment-Dyed Crew Sweatshirt", brand: "raw-signal", category: "hoodies-sweatshirts", gender: "UNISEX", style: "streetwear", fit: "relaxed",
    price: 2690, material: "380 GSM loopback cotton", care: careCotton,
    description: "Loopback cotton dyed after sewing for rich, slightly uneven colour. A relaxed crew with ribbed cuffs and hem.",
    tags: ["sweatshirt", "garment-dyed", "relaxed", "cotton"],
    colors: [
      { name: "White", hex: "#F3F2EE", image: "photo-1620799140408-edc6dcb6d633" },
      { name: "Washed Black", hex: "#2B2B2B", image: "photo-1521567097888-2c5fc40a8660" },
      { name: "Marigold", hex: "#E58A2B", image: "photo-1578587018452-892bacefd3f2" },
    ],
    sizes: "ALPHA", publishedDaysAgo: 45, salesCount: 190,
  },

  // ─── Jeans ───────────────────────────────────────────────────────────────────────────────
  {
    slug: "straight-leg-selvedge-jeans", name: "Straight-Leg Selvedge Jeans", brand: "northbound-denim", category: "jeans", gender: "MEN", style: "classic", fit: "regular",
    price: 4490, material: "13.5 oz Japanese selvedge denim", care: careDenim,
    description: "Rigid Japanese selvedge cut to a clean straight leg. It starts crisp and breaks in to fit you, with a selvedge cuff when turned up.",
    tags: ["denim", "selvedge", "straight", "classic"],
    colors: [
      { name: "Indigo", hex: "#2C3A5A", image: "photo-1714143136367-7bb68f3f0669" },
      { name: "Raw Black", hex: "#1D1F24", image: "photo-1718252540617-6ecda2b56b57" },
    ],
    sizes: "WAIST", extras: ["photo-1754555009601-498e9873197e"], publishedDaysAgo: 150, salesCount: 230,
  },
  {
    slug: "baggy-carpenter-jeans", name: "Baggy Carpenter Jeans", brand: "northbound-denim", category: "jeans", gender: "UNISEX", style: "streetwear", fit: "baggy",
    price: 3990, material: "12 oz rigid cotton denim", care: careDenim,
    description: "A wide, low-slung carpenter fit with a hammer loop and utility pocket. Light-washed and made to stack over chunky sneakers.",
    tags: ["denim", "baggy", "carpenter", "wide-leg"],
    colors: [{ name: "Light Wash", hex: "#8FA6C2", image: "photo-1674075872359-a174bc7ed420" }],
    sizes: "WAIST", extras: ["photo-1616178193482-4dad15347c26"], publishedDaysAgo: 14, salesCount: 150,
  },
  {
    slug: "high-rise-wide-leg-jeans", name: "High-Rise Wide-Leg Jeans", brand: "northbound-denim", category: "jeans", gender: "WOMEN", style: "relaxed", fit: "wide",
    price: 3790, compareAt: 4590, material: "Comfort-stretch cotton denim", care: careDenim,
    description: "A flattering high rise into a long, wide leg. A touch of stretch for comfort, a vintage-inspired wash for character.",
    tags: ["denim", "wide-leg", "high-rise", "vintage"],
    colors: [
      { name: "Mid Blue", hex: "#5E7FA8", image: "photo-1598554747436-c9293d6a588f" },
      { name: "Light Blue", hex: "#A8BDD6", image: "photo-1683126257977-5142e52acc7e" },
    ],
    sizes: "WAIST", publishedDaysAgo: 55, salesCount: 205,
  },

  // ─── Trousers ────────────────────────────────────────────────────────────────────────────
  {
    slug: "relaxed-linen-trousers", name: "Relaxed Linen Trousers", brand: "paloma-row", category: "trousers", gender: "WOMEN", style: "relaxed", fit: "relaxed",
    price: 2990, material: "Washed European linen", care: careLinen,
    description: "Washed linen trousers with an elasticated back waist and a straight, easy leg. Cool, light and endlessly wearable from May to September.",
    tags: ["linen", "summer", "relaxed", "drawstring"],
    colors: [
      { name: "Natural", hex: "#D3C4A8", image: "photo-1789110853687-71692f0e86be" },
      { name: "Sage", hex: "#A9C4B4", image: "photo-1789110520410-4fce7246f844" },
      { name: "Terracotta", hex: "#C8553D", image: "photo-1789110854331-6d3cabfef781" },
      { name: "Blush", hex: "#D9B8B5", image: "photo-1789110520406-ebee1a8b4f23" },
    ],
    sizes: "ALPHA", publishedDaysAgo: 16, salesCount: 210,
  },
  {
    slug: "pleated-wide-leg-trousers", name: "Pleated Wide-Leg Trousers", brand: "halden-studio", category: "trousers", gender: "WOMEN", style: "tailored", fit: "wide",
    price: 4290, material: "Fluid wool-blend twill", care: careWool,
    description: "Front-pleated trousers in a fluid twill that drapes from a high waist to a full-length wide leg. Sharp enough for the office, soft enough for weekends.",
    tags: ["tailored", "pleated", "wide-leg", "workwear"],
    colors: [
      { name: "Black", hex: "#191919", image: "photo-1762331224129-783a3ea1fc3f" },
      { name: "Navy", hex: "#1F2638", image: "photo-1768289222386-93b3e854cf31" },
    ],
    sizes: "ALPHA", publishedDaysAgo: 35, salesCount: 140,
  },

  // ─── Cargo pants ─────────────────────────────────────────────────────────────────────────
  {
    slug: "utility-cargo-pants", name: "Utility Cargo Pants", brand: "fieldnote", category: "cargo-pants", gender: "UNISEX", style: "streetwear", fit: "relaxed",
    price: 3490, material: "Heavy cotton ripstop", care: careCotton,
    description: "Our best-selling cargo in heavy cotton ripstop. Bellows pockets, articulated knees and an adjustable hem so they sit right over any shoe.",
    tags: ["cargo", "utility", "ripstop", "relaxed"],
    colors: [
      { name: "Olive", hex: "#5B5A3C", image: "photo-1686577670399-da59d48d5f70" },
      { name: "Black", hex: "#1C1C1C", image: "photo-1661784396787-2a43e31a5689" },
    ],
    sizes: "WAIST", extras: ["photo-1686577670370-c4a09bb59aa8", "photo-1691407981600-62ebb537a0f2"], publishedDaysAgo: 28, salesCount: 470,
  },
  {
    slug: "parachute-cargo-pants", name: "Parachute Cargo Pants", brand: "raw-signal", category: "cargo-pants", gender: "UNISEX", style: "streetwear", fit: "baggy",
    price: 3290, material: "Crinkled nylon", care: careTechnical,
    description: "Featherlight crinkled nylon cut wide and long, with toggle hems you can cinch or leave to pool. Volume without weight.",
    tags: ["cargo", "parachute", "nylon", "baggy"],
    colors: [
      { name: "Black", hex: "#191919", image: "photo-1770918655041-5de83c95ccf9" },
      { name: "Stone", hex: "#BDB3A0", image: "photo-1718431672925-5ed7773cce80" },
    ],
    sizes: "ALPHA", extras: ["photo-1728088734937-973546275483"], publishedDaysAgo: 9, salesCount: 160,
  },
  {
    slug: "tapered-ripstop-cargos", name: "Tapered Ripstop Cargos", brand: "fieldnote", category: "cargo-pants", gender: "UNISEX", style: "utility", fit: "tapered",
    price: 3190, compareAt: 3990, material: "Cotton-nylon ripstop", care: careCotton,
    description: "A slimmer, tapered cargo in tough ripstop with low-profile pockets. Built for days that start on a bike and end at dinner.",
    tags: ["cargo", "tapered", "ripstop", "utility"],
    colors: [
      { name: "Khaki", hex: "#A68E66", image: "photo-1617747935924-9c8b5daccb09" },
      { name: "Olive Drab", hex: "#4F5236", image: "photo-1714030282710-4f003762bfb1" },
    ],
    sizes: "WAIST", publishedDaysAgo: 48, salesCount: 120,
  },

  // ─── Dresses ─────────────────────────────────────────────────────────────────────────────
  {
    slug: "satin-slip-midi-dress", name: "Satin Slip Midi Dress", brand: "paloma-row", category: "dresses", gender: "WOMEN", style: "occasion", fit: "regular",
    price: 4590, material: "Recycled satin", care: "Hand wash cold or dry clean. Hang to dry. Cool iron on reverse.",
    description: "A bias-cut slip in liquid recycled satin with adjustable straps and a midi hem. Dress it up with heels or down with a tee underneath.",
    tags: ["slip", "satin", "midi", "occasion"],
    colors: [
      { name: "Black", hex: "#141414", image: "photo-1656284518334-710b60cd63a0" },
      { name: "Champagne", hex: "#D8C7A6", image: "photo-1613415873569-02bfdd371106" },
    ],
    sizes: "ALPHA", extras: ["photo-1618037208874-021263b58d69"], publishedDaysAgo: 20, salesCount: 180,
  },
  {
    slug: "belted-linen-dress", name: "Belted Linen Dress", brand: "paloma-row", category: "dresses", gender: "WOMEN", style: "relaxed", fit: "regular",
    price: 3990, material: "Washed linen", care: careLinen,
    description: "A short-sleeve linen dress with a self-tie belt and patch pockets. Effortless in the heat, polished enough for lunch reservations.",
    tags: ["linen", "summer", "belted", "midi"],
    colors: [
      { name: "Terracotta", hex: "#C9573F", image: "photo-1789110853872-f416085557fa" },
      { name: "Ecru", hex: "#ECE6D8", image: "photo-1789110520302-3df8ce0410f0" },
    ],
    sizes: "ALPHA", extras: ["photo-1789110853833-bc1a883da2d6"], publishedDaysAgo: 11, salesCount: 140,
  },
  {
    slug: "knit-column-dress", name: "Knit Column Dress", brand: "paloma-row", category: "dresses", gender: "WOMEN", style: "minimal", fit: "slim",
    price: 4290, material: "Viscose-blend rib knit", care: careWool,
    description: "A long-sleeve rib-knit column that skims the body. Pair with boots in winter and sandals on cooler summer nights.",
    tags: ["knit", "column", "minimal", "winter"],
    colors: [{ name: "Black", hex: "#161616", image: "photo-1647370973915-afa54747ea16" }],
    sizes: "ALPHA", extras: ["photo-1759229874810-26aa9a3dda92"], publishedDaysAgo: 100, salesCount: 110,
  },
  {
    slug: "floral-tiered-midi-dress", name: "Floral Tiered Midi Dress", brand: "paloma-row", category: "dresses", gender: "WOMEN", style: "romantic", fit: "regular",
    price: 3890, compareAt: 4890, material: "Printed crinkle viscose", care: "Hand wash cold. Hang to dry.",
    description: "A tiered midi in a moody floral print with puff sleeves and a V-neck. Floaty, feminine and easy to pack.",
    tags: ["floral", "midi", "tiered", "summer"],
    colors: [{ name: "Midnight Floral", hex: "#26304A", image: "photo-1602010069450-0a62034f235c" }],
    sizes: "ALPHA", extras: ["photo-1511130558090-00af810c21b1"], publishedDaysAgo: 80, salesCount: 75, stock: "low",
  },

  // ─── Jackets & coats ─────────────────────────────────────────────────────────────────────
  {
    slug: "wool-blend-overcoat", name: "Wool-Blend Overcoat", brand: "halden-studio", category: "jackets-coats", gender: "MEN", style: "tailored", fit: "regular",
    price: 9990, material: "Italian wool and cashmere blend", care: "Dry clean only. Brush after wear and hang on a shaped hanger.",
    description: "A single-breasted overcoat in an Italian wool-cashmere blend. Knee length, softly structured and lined for a smooth layer over knitwear.",
    tags: ["coat", "wool", "tailored", "winter"],
    colors: [{ name: "Camel", hex: "#B08A5E", image: "photo-1619603364937-8d7af41ef206" }],
    sizes: "ALPHA", extras: ["photo-1619603364904-c0498317e145"], publishedDaysAgo: 3, salesCount: 40,
  },
  {
    slug: "belted-wrap-coat", name: "Belted Wrap Coat", brand: "paloma-row", category: "jackets-coats", gender: "WOMEN", style: "tailored", fit: "relaxed",
    price: 8990, material: "Double-faced wool blend", care: "Dry clean only.",
    description: "A double-faced wool wrap coat with wide lapels and a tie belt. Unlined for a soft, fluid fall.",
    tags: ["coat", "wool", "wrap", "winter"],
    colors: [{ name: "Camel", hex: "#B9925F", image: "photo-1744707850576-7e31b3ce5021" }],
    sizes: "ALPHA", extras: ["photo-1539533113208-f6df8cc8b543"], publishedDaysAgo: 5, salesCount: 35,
  },
  {
    slug: "classic-trench-coat", name: "Classic Trench Coat", brand: "paloma-row", category: "jackets-coats", gender: "WOMEN", style: "classic", fit: "regular",
    price: 7490, material: "Water-repellent cotton gabardine", care: "Dry clean. Re-proof annually.",
    description: "A double-breasted trench in water-repellent cotton gabardine with storm flaps and a removable belt. Built for every forecast.",
    tags: ["trench", "outerwear", "classic", "water-repellent"],
    colors: [{ name: "Stone", hex: "#CDBA97", image: "photo-1651491646869-3f18f4d30be0" }],
    sizes: "ALPHA", extras: ["photo-1641674311012-06fb1ac6e0c6"], publishedDaysAgo: 130, salesCount: 95,
  },
  {
    slug: "denim-trucker-jacket", name: "Denim Trucker Jacket", brand: "northbound-denim", category: "jackets-coats", gender: "UNISEX", style: "classic", fit: "regular",
    price: 4290, material: "12 oz cotton denim", care: careDenim,
    description: "The trucker, done right: chest pockets, pleated front panels and a fit that layers over a hoodie without swamping.",
    tags: ["denim", "jacket", "layering", "classic"],
    colors: [
      { name: "Mid Wash", hex: "#4B6A92", image: "photo-1555583743-991174c11425" },
      { name: "Light Wash", hex: "#9DB2CC", image: "photo-1523205565295-f8e91625443b" },
    ],
    sizes: "ALPHA", extras: ["photo-1537465978529-d23b17165b3b"], publishedDaysAgo: 110, salesCount: 160,
  },
  {
    slug: "water-repellent-field-jacket", name: "Water-Repellent Field Jacket", brand: "fieldnote", category: "jackets-coats", gender: "MEN", style: "utility", fit: "regular",
    price: 6490, material: "Waxed-finish cotton canvas", care: careTechnical,
    description: "A four-pocket field jacket in water-repellent cotton canvas with a corduroy-lined collar. It only gets better as it wears in.",
    tags: ["field-jacket", "utility", "outerwear", "water-repellent"],
    colors: [
      { name: "Olive", hex: "#6C6B4E", image: "photo-1625327009034-039a65fa3153" },
      { name: "Rust", hex: "#B05B2C", image: "photo-1782485183743-ed69baf15f10" },
      { name: "Sand", hex: "#C8B48F", image: "photo-1670253304068-97a5b3cefdad" },
    ],
    sizes: "ALPHA", publishedDaysAgo: 33, salesCount: 105,
  },
  {
    slug: "recycled-down-puffer", name: "Recycled Down Puffer", brand: "fieldnote", category: "jackets-coats", gender: "UNISEX", style: "utility", fit: "regular",
    price: 7490, compareAt: 8990, material: "Recycled nylon shell, recycled down fill", care: careTechnical,
    description: "Warm, light and packable: recycled down in a baffled nylon shell with a high collar and two-way zip.",
    tags: ["puffer", "down", "winter", "outerwear"],
    colors: [
      { name: "Black", hex: "#151515", image: "photo-1614031679232-0dae776a72ee" },
      { name: "Olive", hex: "#5D6145", image: "photo-1614079290101-0c2181ac8ea3" },
    ],
    sizes: "ALPHA", publishedDaysAgo: 95, salesCount: 125,
  },
  {
    slug: "varsity-bomber-jacket", name: "Varsity Bomber Jacket", brand: "raw-signal", category: "jackets-coats", gender: "UNISEX", style: "streetwear", fit: "oversized",
    price: 5990, material: "Melton wool body, faux-leather sleeves", care: "Specialist clean only.",
    description: "A heavyweight varsity with a melton wool body, contrast sleeves and striped rib trims. Oversized through the shoulder for easy layering.",
    tags: ["varsity", "bomber", "oversized", "jacket"],
    colors: [
      { name: "Chocolate", hex: "#5A3D2B", image: "photo-1771310961705-c8b34eddbe9e" },
      { name: "Forest", hex: "#284235", image: "photo-1682354163828-d1d56c380431" },
    ],
    sizes: "ALPHA", extras: ["photo-1771310978744-41f8f5c0c120"], publishedDaysAgo: 7, salesCount: 70,
  },

  // ─── Blazers ─────────────────────────────────────────────────────────────────────────────
  {
    slug: "unstructured-linen-blazer", name: "Unstructured Linen Blazer", brand: "halden-studio", category: "blazers", gender: "MEN", style: "tailored", fit: "regular",
    price: 7490, material: "Linen and cotton blend", care: "Dry clean or gentle hand wash. Steam to refresh.",
    description: "A soft-shouldered, half-lined blazer in a breathable linen blend. Tailoring for warm days and long dinners.",
    tags: ["blazer", "linen", "tailored", "summer"],
    colors: [{ name: "Sand", hex: "#D2C3A4", image: "photo-1643104897341-c7b504c161f9" }],
    sizes: "ALPHA", extras: ["photo-1666728514990-dd5bf3565324"], publishedDaysAgo: 27, salesCount: 60,
  },
  {
    slug: "double-breasted-blazer", name: "Double-Breasted Blazer", brand: "paloma-row", category: "blazers", gender: "WOMEN", style: "tailored", fit: "relaxed",
    price: 7990, material: "Stretch wool-blend crepe", care: "Dry clean only.",
    description: "A relaxed double-breasted blazer with strong shoulders and a longline cut. Wear it as a suit or over denim.",
    tags: ["blazer", "tailored", "double-breasted", "workwear"],
    colors: [{ name: "Black", hex: "#141414", image: "photo-1779400202564-ac01487e35e7" }],
    sizes: "ALPHA", extras: ["photo-1779400201925-6c6048bee7e5"], publishedDaysAgo: 2, salesCount: 25,
  },

  // ─── Footwear ────────────────────────────────────────────────────────────────────────────
  {
    slug: "court-leather-sneaker", name: "Court Leather Sneaker", brand: "stride-lab", category: "sneakers", gender: "UNISEX", style: "streetwear", fit: "regular",
    price: 5490, material: "Full-grain leather upper, natural rubber cupsole", care: careFootwear,
    description: "A clean court sneaker in full-grain leather on a stitched rubber cupsole. Minimal enough for tailoring, tough enough for every day.",
    tags: ["sneaker", "leather", "minimal", "white"],
    colors: [
      { name: "White", hex: "#F6F6F4", image: "photo-1561282109-3a8f490997cc" },
      { name: "Chalk", hex: "#E7E1D4", image: "photo-1645784127380-77aeb81be500" },
    ],
    sizes: "SHOES", extras: ["photo-1645106281642-735548e5b488", "photo-1636262900147-fb56689b61c5"], publishedDaysAgo: 50, salesCount: 520,
  },
  {
    slug: "chunky-trail-sneaker", name: "Chunky Trail Sneaker", brand: "stride-lab", category: "sneakers", gender: "UNISEX", style: "streetwear", fit: "regular",
    price: 6290, material: "Suede and mesh upper, EVA midsole", care: careFootwear,
    description: "A sculpted, chunky sole with trail-inspired grip and a layered suede-and-mesh upper. Big on cushioning, bigger on presence.",
    tags: ["sneaker", "chunky", "trail", "streetwear"],
    colors: [
      { name: "Stone", hex: "#C2B4A0", image: "photo-1758702701300-372126112cb4" },
      { name: "Cloud White", hex: "#F0EFEB", image: "photo-1652370658121-cd0060db5fa9" },
    ],
    sizes: "SHOES", publishedDaysAgo: 10, salesCount: 210,
  },
  {
    slug: "canvas-high-top", name: "Canvas High-Top", brand: "stride-lab", category: "sneakers", gender: "UNISEX", style: "streetwear", fit: "regular",
    price: 2990, material: "Organic cotton canvas, vulcanised rubber sole", care: careFootwear,
    description: "A timeless vulcanised high-top in heavy organic canvas. Cushioned insole, contrast foxing and laces that stay tied.",
    tags: ["sneaker", "high-top", "canvas", "classic"],
    colors: [
      { name: "Black", hex: "#1A1A1A", image: "photo-1562105962-2fbaaf107fe3" },
      { name: "Off White", hex: "#EDE8DC", image: "photo-1681718631486-c2246ffce63e" },
      { name: "Moss", hex: "#7B7A63", image: "photo-1578269174432-a8073d86c2e0" },
    ],
    sizes: "SHOES", publishedDaysAgo: 140, salesCount: 300,
  },
  {
    slug: "panelled-court-sneaker", name: "Panelled Court Sneaker", brand: "stride-lab", category: "sneakers", gender: "UNISEX", style: "minimal", fit: "regular",
    price: 4990, material: "Leather and suede panels", care: careFootwear,
    description: "Tonal leather and suede panels on a slim, low-profile sole. A softer take on the court shoe.",
    tags: ["sneaker", "suede", "minimal", "low-top"],
    colors: [{ name: "Sand", hex: "#D8C4A3", image: "photo-1603808033176-9d134e6f2c74" }],
    sizes: "SHOES", extras: ["photo-1603808033192-082d6919d3e1"], publishedDaysAgo: 19, salesCount: 85,
  },
  {
    slug: "suede-chelsea-boot", name: "Chelsea Boot", brand: "halden-studio", category: "boots", gender: "MEN", style: "classic", fit: "regular",
    price: 6990, material: "Suede or calf leather upper, leather sole with rubber insert", care: careLeather,
    description: "A slim Chelsea boot with elasticated sides and a pull tab, on a Goodyear-welted sole that can be resoled for years.",
    tags: ["boots", "chelsea", "leather", "classic"],
    colors: [
      { name: "Tan Suede", hex: "#A86B3C", image: "photo-1608629601270-a0007becead3" },
      { name: "Dark Brown", hex: "#4A2E21", image: "photo-1777987601677-3059be0e1388" },
    ],
    sizes: "SHOES", extras: ["photo-1777987601423-f350ac29b3e9"], publishedDaysAgo: 85, salesCount: 135,
  },
  {
    slug: "lug-sole-combat-boot", name: "Lug-Sole Combat Boot", brand: "stride-lab", category: "boots", gender: "UNISEX", style: "streetwear", fit: "regular",
    price: 7490, material: "Polished leather upper, lug rubber sole", care: careLeather,
    description: "Polished leather on a chunky lug sole with a side zip for easy on and off. Heavy-duty, but surprisingly light underfoot.",
    tags: ["boots", "combat", "leather", "lug-sole"],
    colors: [{ name: "Black", hex: "#111111", image: "photo-1618947085672-1dcb69696c33" }],
    sizes: "SHOES", extras: ["photo-1613673720017-56e42d90fee4", "photo-1784549759161-c400c85c7845"], publishedDaysAgo: 42, salesCount: 115,
  },
  {
    slug: "penny-loafer", name: "Penny Loafer", brand: "halden-studio", category: "loafers-sandals", gender: "MEN", style: "tailored", fit: "regular",
    price: 5990, material: "Polished calf leather, leather sole", care: careLeather,
    description: "A hand-finished penny loafer in polished calf with a leather sole. The easiest way to make anything look considered.",
    tags: ["loafer", "leather", "tailored", "classic"],
    colors: [
      { name: "Cognac", hex: "#8A4B27", image: "photo-1777987601447-266e128de448" },
      { name: "Black", hex: "#141414", image: "photo-1661332445185-6e2ca6754fc4" },
    ],
    sizes: "SHOES", extras: ["photo-1675947258177-aa8120ddefa3"], publishedDaysAgo: 58, salesCount: 95,
  },
  {
    slug: "leather-slide-sandal", name: "Leather Slide Sandal", brand: "oru-goods", category: "loafers-sandals", gender: "UNISEX", style: "relaxed", fit: "regular",
    price: 2490, material: "Vegetable-tanned leather, cork footbed", care: careLeather,
    description: "A two-strap slide in vegetable-tanned leather on a contoured cork footbed that moulds to your foot.",
    tags: ["sandal", "leather", "summer", "slide"],
    colors: [{ name: "Brown", hex: "#6A4027", image: "photo-1585120824848-8a5cd41493d2" }],
    sizes: "SHOES", extras: ["photo-1628375385879-1af64230c2e1"], publishedDaysAgo: 24, salesCount: 120,
  },

  // ─── Accessories ─────────────────────────────────────────────────────────────────────────
  {
    slug: "everyday-canvas-tote", name: "Everyday Canvas Tote", brand: "oru-goods", category: "bags", gender: "UNISEX", style: "minimal",
    price: 1490, material: "16 oz organic cotton canvas", care: "Spot clean. Hand wash cold if needed and air dry.",
    description: "A heavy canvas tote with long handles and an inner pocket. Holds a laptop, a lunch and the rest of your day.",
    tags: ["tote", "canvas", "everyday", "bag"],
    colors: [
      { name: "Natural", hex: "#E4DCC8", image: "photo-1574365569389-a10d488ca3fb" },
      { name: "Black", hex: "#1A1A1A", image: "photo-1572196284554-4e321b0e7e0b" },
    ],
    sizes: "ONE", extras: ["photo-1663573690125-d326a87a2535"], publishedDaysAgo: 100, salesCount: 280,
  },
  {
    slug: "leather-crossbody-bag", name: "Leather Crossbody Bag", brand: "oru-goods", category: "bags", gender: "UNISEX", style: "minimal",
    price: 4490, material: "Full-grain leather, cotton lining", care: careLeather,
    description: "A compact crossbody in full-grain leather with an adjustable strap and a zipped main compartment. Fits phone, wallet, keys.",
    tags: ["crossbody", "leather", "bag", "minimal"],
    colors: [
      { name: "Tan", hex: "#A0602F", image: "photo-1718622795525-2295971921ba" },
      { name: "Black", hex: "#151515", image: "photo-1620786514684-ff35b5aae55e" },
    ],
    sizes: "ONE", publishedDaysAgo: 36, salesCount: 140,
  },
  {
    slug: "nylon-sling-bag", name: "Nylon Sling Bag", brand: "raw-signal", category: "bags", gender: "UNISEX", style: "streetwear",
    price: 1990, material: "Recycled ripstop nylon", care: "Wipe clean with a damp cloth.",
    description: "A cross-chest sling in recycled ripstop with a quick-release buckle and a hidden back pocket. Hands-free, everywhere.",
    tags: ["sling", "bag", "nylon", "streetwear"],
    colors: [{ name: "Black", hex: "#161616", image: "photo-1625581117981-40491ac0f480" }],
    sizes: "ONE", extras: ["photo-1625581117741-93cebc88f8a1"], publishedDaysAgo: 13, salesCount: 230,
  },
  {
    slug: "washed-six-panel-cap", name: "Washed Six-Panel Cap", brand: "raw-signal", category: "hats", gender: "UNISEX", style: "streetwear",
    price: 1190, material: "Garment-washed cotton twill", care: "Spot clean only.",
    description: "A soft, unstructured six-panel cap in garment-washed twill with a curved peak and a brass adjuster.",
    tags: ["cap", "washed", "streetwear", "hat"],
    colors: [
      { name: "Washed Black", hex: "#3A3A3A", image: "photo-1521369909029-2afed882baee" },
      { name: "White", hex: "#F2F2EF", image: "photo-1691256676359-20e5c6d4bc92" },
      { name: "Stone", hex: "#CFC3AE", image: "photo-1656166229825-8bb5c3214111" },
    ],
    sizes: "ONE", publishedDaysAgo: 38, salesCount: 310,
  },
  {
    slug: "ribbed-beanie", name: "Ribbed Beanie", brand: "kiln-and-co", category: "hats", gender: "UNISEX", style: "relaxed",
    price: 890, material: "Merino wool blend", care: careWool,
    description: "A fisherman-rib beanie in a soft merino blend with a deep turn-up. Warm, breathable and never itchy.",
    tags: ["beanie", "knit", "winter", "hat"],
    colors: [
      { name: "Mustard", hex: "#C99A2E", image: "photo-1630691650107-53dd500d2907" },
      { name: "Rust", hex: "#A85B2F", image: "photo-1612887726773-e64e20cf08fe" },
      { name: "Oatmeal", hex: "#CDBFA8", image: "photo-1664289321749-07316ab5e374" },
    ],
    sizes: "ONE", publishedDaysAgo: 105, salesCount: 260,
  },
  {
    slug: "leather-belt", name: "Leather Belt", brand: "oru-goods", category: "small-accessories", gender: "UNISEX", style: "classic",
    price: 1690, material: "Vegetable-tanned leather, brass buckle", care: careLeather,
    description: "A 3.5 cm belt cut from a single strip of vegetable-tanned leather with a solid brass buckle. It will outlast your jeans.",
    tags: ["belt", "leather", "classic", "accessory"],
    colors: [
      { name: "Brown", hex: "#5C3A22", image: "photo-1664286074176-5206ee5dc878" },
      { name: "Tan", hex: "#B06C33", image: "photo-1666723043169-22e29545675c" },
    ],
    sizes: "ONE", extras: ["photo-1664285612706-b32633c95820"], publishedDaysAgo: 200, salesCount: 180,
  },
  {
    slug: "round-acetate-sunglasses", name: "Round Acetate Sunglasses", brand: "oru-goods", category: "small-accessories", gender: "UNISEX", style: "classic",
    price: 2290, material: "Handmade acetate frame, polarised UV400 lenses", care: "Clean with the included cloth. Store in the case.",
    description: "Softly rounded handmade acetate frames with polarised UV400 lenses. A shape that suits almost everyone.",
    tags: ["sunglasses", "acetate", "summer", "eyewear"],
    colors: [
      { name: "Tortoise", hex: "#6B4425", image: "photo-1587310311582-aa7610e90826" },
      { name: "Black", hex: "#121212", image: "photo-1584036553516-bf83210aa16c" },
    ],
    sizes: "ONE", extras: ["photo-1590564310418-66304f55a2c2"], publishedDaysAgo: 44, salesCount: 150,
  },
];

export const collections = [
  {
    slug: "the-street-edit",
    title: "The Street Edit",
    eyebrow: "Collection 01",
    description: "Heavyweight tees, wide cargos and chunky soles: the uniform for city days.",
    image: "photo-1559697242-a465f2578a95",
    products: [
      "boxy-heavyweight-tee", "oversized-washed-tee", "script-graphic-tee", "heavyweight-pullover-hoodie", "garment-dyed-crew-sweatshirt",
      "baggy-carpenter-jeans", "utility-cargo-pants", "parachute-cargo-pants", "tapered-ripstop-cargos", "varsity-bomber-jacket",
      "chunky-trail-sneaker", "canvas-high-top", "nylon-sling-bag", "washed-six-panel-cap",
    ],
  },
  {
    slug: "quiet-tailoring",
    title: "Quiet Tailoring",
    eyebrow: "Collection 02",
    description: "Soft shoulders, fluid trousers and leather underfoot. Tailoring without the stiffness.",
    image: "photo-1668952135120-7d997b1b3778",
    products: [
      "wool-blend-overcoat", "unstructured-linen-blazer", "double-breasted-blazer", "pleated-wide-leg-trousers", "merino-crewneck-sweater",
      "ribbed-mock-neck-sweater", "knit-polo", "oxford-button-down-shirt", "penny-loafer", "suede-chelsea-boot", "classic-trench-coat",
    ],
  },
  {
    slug: "summer-linen",
    title: "Summer in Linen",
    eyebrow: "Collection 03",
    description: "Breathable flax, sun-faded colour and easy shapes for long, warm days.",
    image: "photo-1783113298321-6fffb39a4f8b",
    products: [
      "linen-camp-collar-shirt", "relaxed-linen-trousers", "belted-linen-dress", "oversized-poplin-shirt",
      "leather-slide-sandal", "everyday-canvas-tote", "round-acetate-sunglasses",
    ],
  },
];

export const sizeSets = {
  ALPHA: ["XS", "S", "M", "L", "XL"],
  WAIST: ["28", "30", "32", "34", "36"],
  SHOES: ["UK 6", "UK 7", "UK 8", "UK 9", "UK 10"],
  ONE: ["One Size"],
} as const;
