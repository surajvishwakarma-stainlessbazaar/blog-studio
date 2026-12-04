// Cleans post HTML to the exact allowlist the API and website accept.
// Used twice: when a campaigner imports an HTML file (often written by Claude/ChatGPT as a full page)
// and again right before every save, so only clean HTML is ever sent to the API.
// The API sanitises again on its side; this is for a correct preview and clear warnings.

import DOMPurify from "dompurify";

export const ALLOWED_TAGS = [
  "h2", "h3", "p", "strong", "em", "ul", "ol", "li", "a", "img",
  "table", "thead", "tbody", "tr", "th", "td", "blockquote", "br", "aside",
];
// width/height are kept on img only, class only as aside class="note" (checked after DOMPurify)
const ALLOWED_ATTR = ["href", "src", "alt", "width", "height", "colspan", "rowspan", "class"];

/** Image size the website needs to reserve space: a whole number of pixels, 1 to 4000 (same rule as the website). */
export const isImageSize = (v: string | null) => v !== null && /^\d{1,4}$/.test(v) && Number(v) >= 1 && Number(v) <= 4000;

// Removed together with everything inside them
const DROP_WITH_CONTENT = [
  "script", "style", "noscript", "template", "iframe", "object", "embed", "svg", "math", "canvas",
  "form", "button", "input", "select", "textarea", "nav", "footer", "header", "head", "title", "meta", "link",
];

const SITE_HOSTS = ["stainlessbazaar.com", "www.stainlessbazaar.com"];
const CDN_BASE = (import.meta.env.VITE_CDN_BASE_URL as string | undefined)?.replace(/\/+$/, "") ?? "";

export interface SanitizeResult {
  html: string;
  warnings: string[];
}

export interface SanitizeOptions {
  /** Allow data:image URLs (demo mode stores images that way). */
  allowDataImages?: boolean;
  /** Text of an <h1> to drop because it is the post title (the website prints the title itself). */
  title?: string;
}

/** Normalise a link: site links become paths, https stays, anything else is removed (null). */
export function cleanHref(href: string): string | null {
  const v = href.trim();
  if (/^\/(?!\/)/.test(v)) return v;
  if (!/^https?:\/\//i.test(v)) return null; // #anchor, mailto:, javascript:, relative paths
  try {
    const url = new URL(v);
    if (SITE_HOSTS.includes(url.hostname)) return `${url.pathname}${url.search}${url.hash}` || "/";
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** False when VITE_CDN_BASE_URL is missing: then no uploaded image can be kept, so the app shows a setup error. */
export const isCdnConfigured = () => Boolean(CDN_BASE);

// Same rule as the API: only images from BLOG_CDN_BASE_URL (what the upload returns). Anything else the API
// would delete silently, so it is removed here, with a warning, before the campaigner saves.
function isAllowedImage(src: string, allowData: boolean): boolean {
  if (allowData && /^data:image\/(webp|jpeg|png);base64,/i.test(src)) return true;
  return Boolean(CDN_BASE) && src.startsWith(`${CDN_BASE}/`) && !/\s/.test(src);
}

function rename(el: Element, tag: string) {
  const next = el.ownerDocument.createElement(tag);
  while (el.firstChild) next.appendChild(el.firstChild);
  el.replaceWith(next);
  return next;
}

/** The part of a full page that holds the article: <article>, else <main>, else <body>. */
export function pickArticleRoot(doc: Document): Element {
  return doc.querySelector("article") ?? doc.querySelector("main") ?? doc.body;
}

export function sanitizeBlogHtml(input: string, opts: SanitizeOptions = {}): SanitizeResult {
  const warnings = new Set<string>();
  const doc = new DOMParser().parseFromString(input, "text/html");
  const root = pickArticleRoot(doc);

  root.querySelectorAll(DROP_WITH_CONTENT.join(",")).forEach((el) => el.remove());
  // <aside class="note"> is the website's note box; any other aside is a page sidebar and goes with its content
  root.querySelectorAll("aside").forEach((el) => {
    if (!el.classList.contains("note")) el.remove();
  });

  // Headings: the page title is printed by the website, sections must be h2/h3
  root.querySelectorAll("h1").forEach((h1) => {
    const text = h1.textContent?.trim() ?? "";
    if (opts.title && text.toLowerCase() === opts.title.trim().toLowerCase()) h1.remove();
    else {
      rename(h1, "h2");
      warnings.add("An extra H1 heading was changed to H2.");
    }
  });
  root.querySelectorAll("h4, h5, h6").forEach((h) => rename(h, "h3"));
  root.querySelectorAll("b").forEach((b) => rename(b, "strong"));
  root.querySelectorAll("i").forEach((i) => rename(i, "em"));
  root.querySelectorAll("th > p:only-child, td > p:only-child").forEach((p) => p.replaceWith(...Array.from(p.childNodes)));

  // Links
  root.querySelectorAll("a").forEach((a) => {
    const href = cleanHref(a.getAttribute("href") ?? "");
    if (href) a.setAttribute("href", href);
    else {
      a.replaceWith(...Array.from(a.childNodes));
      warnings.add("Links that were not a site path or an https:// address were removed (text kept).");
    }
  });

  // Images
  root.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src") ?? "";
    if (!isAllowedImage(src, !!opts.allowDataImages)) {
      img.remove();
      warnings.add("Images not uploaded through Blog Studio were removed. Upload them with the Image button.");
      return;
    }
    if (!img.getAttribute("alt")?.trim()) warnings.add("Some images have no alt text. Add it before publishing.");
    // An image alone in a <figure> keeps its caption as a paragraph
    const fig = img.closest("figure");
    if (fig) {
      const cap = fig.querySelector("figcaption");
      const p = doc.createElement("p");
      if (cap?.textContent?.trim()) p.textContent = cap.textContent.trim();
      fig.replaceWith(img, ...(p.textContent ? [p] : []));
    }
  });

  const clean = DOMPurify.sanitize(root.innerHTML, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    KEEP_CONTENT: true,
    ALLOW_DATA_ATTR: false,
    // With a custom ALLOWED_URI_REGEXP DOMPurify checks every attribute value against it, so the number
    // attributes (sizes, table spans) are marked as not URLs; otherwise they would always be dropped
    ADD_URI_SAFE_ATTR: ["width", "height", "colspan", "rowspan"],
    ALLOWED_URI_REGEXP: /^(?:https:|\/(?!\/)|data:image\/(?:webp|jpeg|png);base64,)/i,
  });

  // Tidy: drop empty paragraphs/headings and stray whitespace between blocks
  const out = new DOMParser().parseFromString(`<body>${clean}</body>`, "text/html").body;
  // Only img keeps its size and only aside keeps a class (always "note")
  out.querySelectorAll("[class]").forEach((el) => el.removeAttribute("class"));
  out.querySelectorAll("aside").forEach((el) => el.setAttribute("class", "note"));
  out.querySelectorAll("[width], [height]").forEach((el) => {
    for (const attr of ["width", "height"]) {
      if (el.tagName !== "IMG" || !isImageSize(el.getAttribute(attr))) el.removeAttribute(attr);
    }
  });
  out.querySelectorAll("p, h2, h3, li, blockquote, aside").forEach((el) => {
    if (!el.textContent?.trim() && !el.querySelector("img, br")) el.remove();
  });
  // Inline content left directly in the body (from unwrapped <div>s) is grouped into one paragraph per run
  const INLINE = new Set(["#text", "STRONG", "EM", "A", "BR"]);
  let run: HTMLParagraphElement | null = null;
  Array.from(out.childNodes).forEach((node) => {
    if (!INLINE.has(node.nodeName)) {
      run = null;
      return;
    }
    if (!run) {
      if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) return node.remove();
      run = out.ownerDocument.createElement("p");
      node.before(run);
    }
    run.appendChild(node);
  });
  out.querySelectorAll("p").forEach((p) => {
    while (p.lastChild?.nodeName === "BR") p.lastChild.remove();
    // No stray line breaks from the source file at the start or end of a paragraph
    if (p.firstChild?.nodeType === Node.TEXT_NODE) p.firstChild.textContent = p.firstChild.textContent!.replace(/^\s+/, "");
    if (p.lastChild?.nodeType === Node.TEXT_NODE) p.lastChild.textContent = p.lastChild.textContent!.replace(/\s+$/, "");
    if (!p.textContent?.trim() && !p.querySelector("img")) p.remove();
  });

  if (input.length && /<(div|span|section)[\s>]/i.test(input) && /\b(style|class)=/i.test(input)) {
    warnings.add("Styling (fonts, colours, layout boxes) was removed. The website applies its own design.");
  }

  return { html: out.innerHTML.replace(/>\s+</g, "><").trim(), warnings: Array.from(warnings) };
}

/** Plain text word count of HTML, for read time. */
export const wordCount = (html: string) => html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
