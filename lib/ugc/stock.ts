// The free photos that go behind a post until a business adds its own.
//
// Every one is CC0: the photographer gave up their rights, so anyone may post it, change it and
// sell with it, and nobody has to be credited. The page each came from is kept anyway, so the
// licence can be checked. None shows a face, a brand or a readable sign, because a stranger's
// face or somebody else's logo has no place in a business's post.

type Trade = "food" | "make" | "shop" | "desk";
type Photo = { id: string; trade: Trade; from: string };

const RP = "https://www.rawpixel.com/image/", SS = "https://stocksnap.io/photo/";
export const STOCK: Photo[] = [
  { id: "bread", trade: "food", from: `${RP}5918528/image-public-domain-food-free` },
  { id: "clay", trade: "make", from: `${RP}3305530/free-photo-image-pottery-public-domain-cc0` },
  { id: "laptop", trade: "desk", from: `${RP}8809250/photo-image-books-hands-social-media` },
  { id: "leather", trade: "shop", from: `${SS}wallets-notepads-109C4CC715` },
  { id: "coffee", trade: "food", from: `${SS}coffee-cup-CQQMILRZPU` },
  { id: "carving", trade: "make", from: `${SS}calipers-carpenter-GWIDWSKJJJ` },
  { id: "desk-coffee", trade: "desk", from: `${SS}coffee-cup-AAQEBOVP95` },
  { id: "fabric", trade: "shop", from: `${SS}fabric-swatches-JURBIGIY5L` },
  { id: "bakery-shelves", trade: "food", from: `${RP}5901216/photo-image-public-domain-food-free` },
  { id: "sewing", trade: "make", from: `${SS}sewingmachine-fabric-KIQZK3COIU` },
  { id: "lamp", trade: "desk", from: `${RP}5966240/laptop-desk-light-lamp` },
  { id: "ceramics", trade: "shop", from: `${SS}ceramics-pottery-SWDR6XR7YS` },
  { id: "pan", trade: "food", from: `${RP}448225/free-photo-image-food-photography-cooking-pan` },
  { id: "tools", trade: "make", from: `${RP}3237401/free-photo-image-hammer-wood-creative-commons` },
  { id: "stem", trade: "shop", from: `${RP}5926415/photo-image-public-domain-leaf-plant` },
  { id: "desk-flowers", trade: "desk", from: `${SS}laptop-desk-5ZWVFTADET` },
  { id: "grains", trade: "food", from: `${RP}5923193/photo-image-public-domain-free-nuts` },
];

const SAYS: Record<Trade, RegExp> = {
  food: /\b(?:bak(?:e|es|ed|er|ery|ing)|bread|cakes?|brownies?|caf[eé]|coffee|tea|chai|food|restaurants?|kitchen|cook\w*|meals?|snacks?|sweets|dessert|catering|spices?|grocer\w*|dosa|biryani|pizza|juice)\b/i,
  make: /\b(?:handmade|hand-?crafted|crafts?|pottery|wood\w*|carpent\w*|furniture|tailor\w*|stitch\w*|sew\w*|repairs?|workshop|factory|manufactur\w*|plumb\w*|electrician|interiors?)\b/i,
  shop: /\b(?:shop|store|boutique|cloth\w*|fashion|saree?s?|kurtas?|jewell?\w*|gifts?|plants?|nursery|decor|leather|bags?|wear|flowers?|florist|salon|beauty|skincare)\b/i,
  desk: /\b(?:software|saas|apps?|ai|agents?|platform|api|developers?|automat\w*|agency|consult\w*|accounting|legal|courses?|online tool|dashboard|data|marketing|startups?|founders?)\b/i,
};

/**
 * The set in the order that suits this business, and how many of them do. A bakery's post with a
 * laptop behind it is worse than the same loaf twice, so only those go in unasked.
 */
export function stockFor(about: string, kind?: string): { ids: string[]; fit: number } {
  const fits = (Object.keys(SAYS) as Trade[]).filter((t) => SAYS[t].test(about));
  const first: Trade | undefined = kind === "agent" ? "desk" : fits[0];
  const own = STOCK.filter((p) => p.trade === first);
  return { ids: [...own, ...STOCK.filter((p) => p.trade !== first)].map((p) => p.id), fit: own.length || STOCK.length };
}

export const stockSrc = (id: string, small = false) => `/studio/stock/${id}${small ? "-s" : ""}.webp`;
