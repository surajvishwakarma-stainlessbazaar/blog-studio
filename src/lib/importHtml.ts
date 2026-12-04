// Turns an HTML file made by the campaign team (usually with Claude) into post fields.
//
// The campaigner selects the .html file, plus any images it uses (same names as in <img src>).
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

export async function importHtmlFiles(files: File[]): Promise<ImportResult> {
  const htmlFile = files.find((f) => /\.html?$/i.test(f.name) || f.type === "text/html");
  if (!htmlFile) throw new Error("Choose the .html file of the post (and its images, if any).");
  if (htmlFile.size > MAX_HTML_FILE) throw new Error("The HTML file is larger than 1 MB. Remove embedded images and add them as separate files.");

  const warnings: string[] = [];
  const images = new Map(files.filter((f) => IMAGE_TYPES.includes(f.type)).map((f) => [f.name.toLowerCase(), f]));
  const usedImages = new Set<string>();
  const doc = new DOMParser().parseFromString(await htmlFile.text(), "text/html");

  // ---- Fields from the head / first heading
  const h1 = doc.querySelector("h1")?.textContent?.trim();
  const title = (h1 || doc.title || "").trim().slice(0, LIMITS.title) || undefined;
  const fields: Partial<BlogPostInput> = {};
  if (title) fields.title = title;

  const summary = meta(doc, "description") ?? meta(doc, "og:description");
  if (summary) fields.summary = summary.slice(0, LIMITS.summary);
  else warnings.push('No <meta name="description"> found: write the summary yourself.');

  const slug = meta(doc, "sb:slug")?.toLowerCase();
  if (slug && SLUG_RE.test(slug)) fields.slug = slug;
  else if (title) fields.slug = slugify(title);

  const topic = meta(doc, "sb:topic");
  if (topic && TOPICS.some((t) => t.id === topic)) fields.topic = topic;
  else if (topic) warnings.push(`Topic "${topic}" is not one of the allowed topics: choose it in the side panel.`);

  const products = list(meta(doc, "sb:products"));
  const okProducts = products.filter((p) => PRODUCTS.some((x) => x.id === p));
  if (okProducts.length) fields.products = okProducts;
  if (okProducts.length < products.length) warnings.push("Some products in sb:products are not allowed and were skipped.");

  const tags = list(meta(doc, "keywords")).map((t) => t.slice(0, LIMITS.tag));
  if (tags.length) fields.tags = Array.from(new Set(tags)).slice(0, LIMITS.tags);

  const date = meta(doc, "sb:date");
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) fields.date = date;
  const author = meta(doc, "sb:author");
  if (author) fields.author = author.slice(0, 80);
  const seoTitle = meta(doc, "sb:seo-title");
  if (seoTitle) fields.seoTitle = seoTitle.slice(0, LIMITS.seoTitle);
  const seoDescription = meta(doc, "sb:seo-description");
  if (seoDescription) fields.seoDescription = seoDescription.slice(0, LIMITS.seoDescription);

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

  const coverName = meta(doc, "sb:cover");
  if (coverName) {
    const file = images.get(baseName(coverName));
    if (file) {
      usedImages.add(file.name.toLowerCase());
      const url = await upload(file, "cover");
      if (url) {
        fields.cover = url;
        fields.coverAlt = meta(doc, "sb:cover-alt") ?? "";
        if (!fields.coverAlt) warnings.push("Add alt text for the cover image.");
      }
    } else warnings.push(`Cover image "${coverName}" was not selected with the HTML file.`);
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
