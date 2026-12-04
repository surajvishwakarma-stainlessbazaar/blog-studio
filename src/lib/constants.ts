// Must match the allowed lists in the API (blog constants) and the website taxonomy.

export const TOPICS = [
  { id: "buying-guides", label: "Buying guides" },
  { id: "grades-and-finishes", label: "Grades and finishes" },
  { id: "selling", label: "Selling" },
  { id: "market-updates", label: "Market updates" },
  { id: "auctions", label: "Auctions" },
] as const;

export const PRODUCTS = [
  { id: "coil-hr-cr", label: "CR/HR Coils" },
  { id: "sheets", label: "Sheets" },
  { id: "blanks", label: "Blanks" },
  { id: "circles", label: "Circles" },
  { id: "triply-circles", label: "Triply circles" },
  { id: "patta", label: "Patta" },
  { id: "patti", label: "Patti" },
  { id: "pipes", label: "Pipes" },
  { id: "wire-rods", label: "Wire rods" },
] as const;

export const LIMITS = {
  title: 160,
  summary: 300,
  slug: 120,
  coverAlt: 200,
  seoTitle: 160,
  seoDescription: 300,
  tags: 10,
  tag: 40,
  htmlBytes: 200 * 1024,
  coverBytes: 600 * 1024,
  inlineBytes: 300 * 1024,
};

export const IMAGE_TYPES = ["image/webp", "image/jpeg", "image/png"];
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const DEFAULT_AUTHOR = "Stainless Bazaar team";
// "View on site" links are off for now (see PostsPage / EditorPage). Turn back on with VITE_SITE_URL.
// export const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) ?? "https://stainlessbazaar.com";

export const topicLabel = (id: string) => TOPICS.find((t) => t.id === id)?.label ?? id;

export const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-")
    .slice(0, LIMITS.slug)
    .replace(/-+$/, "");

export const today = () => new Date().toISOString().slice(0, 10);
