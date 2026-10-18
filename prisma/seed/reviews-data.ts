/** Review copy for seed data. Generic enough to read naturally across categories. */
export const reviewerNames = ["Meera Iyer", "Kabir Sethi", "Ananya Rao", "Rohan Kapoor", "Isha Malhotra", "Vikram Nair", "Tara Banerjee", "Dev Choudhary"];

type Template = { title: (rating: number) => string; body: (product: string) => string };

const praise = (rating: number, high: string, mid: string) => (rating >= 5 ? high : rating >= 4 ? mid : "Good, with caveats");

export const reviewTemplates: Template[] = [
  {
    title: (rating) => praise(rating, "Exactly what I wanted", "Really nice, would buy again"),
    body: (product) => `The ${product} feels better in person than in the photos. The fabric has real weight to it and it has held up well after several washes.`,
  },
  {
    title: (rating) => praise(rating, "My most-worn piece this season", "Great everyday option"),
    body: (product) => `I have worn the ${product} almost every week since it arrived. Easy to style, and the colour is true to the pictures.`,
  },
  {
    title: (rating) => praise(rating, "Beautifully made", "Solid quality for the price"),
    body: (product) => `Stitching and finishing on the ${product} are excellent. Delivery was quick and the packaging was minimal and plastic-free.`,
  },
  {
    title: (rating) => praise(rating, "Perfect fit", "Fits well, check the size guide"),
    body: (product) => `Sizing on the ${product} was spot on for me after checking the size guide. Comfortable from the first wear.`,
  },
  {
    title: (rating) => praise(rating, "Worth every rupee", "Happy with this purchase"),
    body: (product) => `I was on the fence about the ${product} but I am glad I went for it. It looks considered without trying too hard.`,
  },
];
