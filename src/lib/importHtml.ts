// Turns an HTML file made by the campaign team (usually with Claude) into post fields.
//
// The campaigner selects the .html file, optionally meta.json (fields; wins over <meta> tags), plus any images
// it uses (same names as in <img src>).
// Images are uploaded to S3 through the API; data: images inside the file are uploaded too.
// Optional <meta> tags fill the side panel (see README "HTML file format"):
//   <title>, <meta name="description">, <meta name="keywords">, <meta name="sb:slug">,
//   <meta name="sb:topic">, <meta name="sb:products">, <meta name="sb:date">, <meta name="sb:author">,
//   <meta name="sb:cover"> (file name of the cover image), <meta name="sb:cover-alt">,
//   <meta name="sb:seo-title">, <meta name="sb:seo-description">

import { api, isDemo } from "./api";
import { IMAGE_TYPES, LIMITS, PRODUCTS, SLUG_RE, TOPICS, slugify } from "./constants";
import { pickArticleRoot, sanitizeBlogHtml } from "./sanitize";
import type { BlogPostInput } from "./types";

export interface ImportResult {
  fields: Partial<BlogPostInput>;
  warnings: string[];
  uploaded: number;
}

const MAX_HTML_FILE = 1024 * 1024; // raw file; the cleaned HTML must still be under 200 KB

const baseName = (path: string) => decodeURIComponent(path.split(/[?#]/)[0].split(/[\\/]/).pop() ?? "").toLowerCase();

function dataUrlToFile(dataUrl: string, name: string): File | null {
  const m = /^data:(image\/(?:webp|jpeg|png));base64,(.+)$/i.exec(dataUrl);
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: m[1].toLowerCase() });
}

const meta = (doc: Document, name: string) =>
  doc.querySelector(`meta[name="${name}" i], meta[property="${name}" i]`)?.getAttribute("content")?.trim() || undefined;

const list = (value?: string) =>
  (value ?? "")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

/** meta.json sent with the post (same format as the old content/blog/<slug>/meta.json). */
interface MetaJson {
  title?: string;
  slug?: string;
  summary?: string;
  topic?: string;
  date?: string;
  author?: string;
  cover?: string | null;
  coverAlt?: string;
  tags?: string[];
  products?: string[];
  seoTitle?: string;
  seoDescription?: string;
  draft?: boolean;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean) : undefined);

async function readMetaJson(file: File | undefined, warnings: string[]): Promise<MetaJson> {
  if (!file) return {};
  if (file.size > 64 * 1024) throw new Error(`${file.name} is too large for a meta file.`);
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    throw new Error(`${file.name} is not valid JSON. Check commas and quotes.`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${file.name} must be a JSON object { ... }.`);
  const o = raw as Record<string, unknown>;
  const known = ["title", "slug", "summary", "topic", "date", "author", "cover", "coverAlt", "tags", "products", "seoTitle", "seoDescription", "draft"];
  const unknown = Object.keys(o).filter((k) => !known.includes(k));
  if (unknown.length) warnings.push(`${file.name}: ignored unknown fields ${unknown.join(", ")}.`);
  return {
    title: str(o.title),
    slug: str(o.slug)?.toLowerCase(),
    summary: str(o.summary),
    topic: str(o.topic),
    date: str(o.date),
    author: str(o.author),
    cover: str(o.cover),
    coverAlt: str(o.coverAlt),
    tags: strList(o.tags),
    products: strList(o.products)?.map((p) => p.toLowerCase()),
    seoTitle: str(o.seoTitle),
    seoDescription: str(o.seoDescription),
    draft: typeof o.draft === "boolean" ? o.draft : undefined,
  };
}

export async function importHtmlFiles(files: File[]): Promise<ImportResult> {
  const htmlFile = files.find((f) => /\.html?$/i.test(f.name) || f.type === "text/html");
  if (!htmlFile) throw new Error("Choose the .html file of the post (and its meta.json and images, if any).");
  if (htmlFile.size > MAX_HTML_FILE) throw new Error("The HTML file is larger than 1 MB. Remove embedded images and add them as separate files.");

  const warnings: string[] = [];
  const jsonFiles = files.filter((f) => /\.json$/i.test(f.name) || f.type === "application/json");
  if (jsonFiles.length > 1) warnings.push(`More than one JSON file selected: only ${jsonFiles[0].name} was read.`);
  const mj = await readMetaJson(jsonFiles[0], warnings);
  const images = new Map(files.filter((f) => IMAGE_TYPES.includes(f.type)).map((f) => [f.name.toLowerCase(), f]));
  const usedImages = new Set<string>();
  const doc = new DOMParser().parseFromString(await htmlFile.text(), "text/html");

  // ---- Fields: meta.json wins, then the HTML <meta> tags, then the first heading
  const h1 = doc.querySelector("h1")?.textContent?.trim();
  const htmlTitle = (h1 || doc.title || "").trim() || undefined;
  const title = (mj.title ?? htmlTitle)?.slice(0, LIMITS.title);
  if ((mj.title?.length ?? 0) > LIMITS.title) warnings.push(`Title was cut to ${LIMITS.title} characters.`);
  const fields: Partial<BlogPostInput> = {};
  if (title) fields.title = title;

  const summary = mj.summary ?? meta(doc, "description") ?? meta(doc, "og:description");
  if (summary) {
    fields.summary = summary.slice(0, LIMITS.summary);
    if (summary.length > LIMITS.summary) warnings.push(`Summary was cut to ${LIMITS.summary} characters.`);
  } else warnings.push('No summary found (meta.json "summary" or <meta name="description">): write it yourself.');

  // Slug: meta.json, sb:slug, the HTML file name (when it is not just "post"), else from the title
  const fileSlug = htmlFile.name.replace(/\.html?$/i, "").toLowerCase();
  const slug = [mj.slug, meta(doc, "sb:slug")?.toLowerCase(), fileSlug !== "post" && fileSlug !== "index" ? fileSlug : undefined].find(
    (s) => s && SLUG_RE.test(s),
  );
  if (slug) fields.slug = slug;
  else if (title) fields.slug = slugify(title);

  const topic = mj.topic ?? meta(doc, "sb:topic");
  if (topic && TOPICS.some((t) => t.id === topic)) fields.topic = topic;
  else if (topic) warnings.push(`Topic "${topic}" is not one of the allowed topics: choose it in the side panel.`);

  const products = mj.products ?? list(meta(doc, "sb:products"));
  const okProducts = products.filter((p) => PRODUCTS.some((x) => x.id === p));
  if (okProducts.length) fields.products = okProducts;
  if (okProducts.length < products.length) warnings.push(`Products not allowed and skipped: ${products.filter((p) => !okProducts.includes(p)).join(", ")}.`);

  // meta.json tags keep their case ("Jindal"); keyword tags from <meta> are lower case
  const tags = (mj.tags ?? list(meta(doc, "keywords"))).map((t) => t.slice(0, LIMITS.tag));
  const uniqueTags = tags.filter((t, i) => tags.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i);
  if (uniqueTags.length) fields.tags = uniqueTags.slice(0, LIMITS.tags);
  if (uniqueTags.length > LIMITS.tags) warnings.push(`Only the first ${LIMITS.tags} tags were kept.`);

  const date = mj.date ?? meta(doc, "sb:date");
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) fields.date = date;
  else if (date) warnings.push(`Date "${date}" is not YYYY-MM-DD: pick it in the side panel.`);
  const author = mj.author ?? meta(doc, "sb:author");
  if (author) fields.author = author.slice(0, 80);
  const seoTitle = mj.seoTitle ?? meta(doc, "sb:seo-title");
  if (seoTitle) fields.seoTitle = seoTitle.slice(0, LIMITS.seoTitle);
  const seoDescription = mj.seoDescription ?? meta(doc, "sb:seo-description");
  if (seoDescription) fields.seoDescription = seoDescription.slice(0, LIMITS.seoDescription);
  // Import never publishes: the post is always saved as a draft first, whatever "draft" says
  if (mj.draft === false) warnings.push('meta.json says "draft": false. Imported posts open as drafts; click Publish when ready.');

  // ---- Images: upload each one once and point the HTML at the uploaded URL
  let uploaded = 0;
  const uploadCache = new Map<string, string>();
  const upload = async (file: File, kind: "cover" | "inline"): Promise<string | null> => {
    const max = kind === "cover" ? LIMITS.coverBytes : LIMITS.inlineBytes;
    if (file.size > max) {
      warnings.push(`${file.name} is ${Math.round(file.size / 1024)} KB, over the ${max / 1024} KB limit. Compress it (WebP) and add it again.`);
      return null;
    }
    const key = `${kind}:${file.name}:${file.size}`;
    if (uploadCache.has(key)) return uploadCache.get(key)!;
    try {
      const url = await api.uploadImage(file, kind);
      uploadCache.set(key, url);
      uploaded++;
      return url;
    } catch (err) {
      warnings.push(`${file.name} could not be uploaded: ${(err as Error).message}`);
      return null;
    }
  };

  const coverName = mj.cover ?? meta(doc, "sb:cover");
  if (coverName && /^https:\/\//i.test(coverName)) {
    fields.cover = coverName; // already uploaded (e.g. re-import of an exported post)
    fields.coverAlt = mj.coverAlt ?? meta(doc, "sb:cover-alt") ?? "";
  } else if (coverName) {
    const file = images.get(baseName(coverName));
    if (file) {
      usedImages.add(file.name.toLowerCase());
      const url = await upload(file, "cover");
      if (url) {
        fields.cover = url;
        fields.coverAlt = mj.coverAlt ?? meta(doc, "sb:cover-alt") ?? "";
        if (!fields.coverAlt) warnings.push("Add alt text for the cover image.");
      }
    } else warnings.push(`Cover image "${coverName}" was not selected with the HTML file. Select it too, or upload it in the Cover box.`);
  }

  const root = pickArticleRoot(doc);
  let n = 0;
  for (const img of Array.from(root.querySelectorAll("img"))) {
    const src = img.getAttribute("src") ?? "";
    let file: File | null | undefined;
    if (src.startsWith("data:")) file = dataUrlToFile(src, `image-${++n}.${src.slice(11, 15).replace(/[;+].*/, "")}`);
    else if (!/^https?:\/\//i.test(src)) file = images.get(baseName(src));

    if (file) {
      usedImages.add(file.name.toLowerCase());
      const url = await upload(file, "inline");
      if (url) img.setAttribute("src", url);
      else img.remove();
    } else if (!/^https:\/\//i.test(src)) {
      warnings.push(`Image "${baseName(src) || "(embedded)"}" was not found among the selected files and was removed.`);
      img.remove();
    }
  }

  const unused = Array.from(images.keys()).filter((k) => !usedImages.has(k));
  if (unused.length) warnings.push(`Not used in the post: ${unused.join(", ")}.`);

  // ---- Body
  const { html, warnings: w } = sanitizeBlogHtml(root.outerHTML, { title: fields.title, allowDataImages: isDemo() });
  warnings.push(...w);
  if (!html) throw new Error("No post content was found in the file.");
  if (new Blob([html]).size > LIMITS.htmlBytes) warnings.push("The cleaned post is over 200 KB. Shorten it before saving.");
  if (!/<h2[\s>]/i.test(html)) warnings.push("No H2 headings found: add some so the 'In this post' box is filled.");
  fields.html = html;

  return { fields, warnings: Array.from(new Set(warnings)), uploaded };
}
