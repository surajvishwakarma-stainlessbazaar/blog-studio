// The website reserves space for each image from its width/height (no jump while the page loads),
// so every <img> is saved with its real pixel size. Images that arrive without one (imported HTML,
// older posts) are measured here right before saving.

import { isImageSize } from "./sanitize";

const LOAD_TIMEOUT_MS = 8000;

export interface ImageSize {
  width: number;
  height: number;
}

/** Natural size of an image URL (CDN or data:), or null if it cannot be loaded in time. */
export function measureImage(src: string): Promise<ImageSize | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const done = (size: ImageSize | null) => {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      resolve(size);
    };
    const timer = setTimeout(() => done(null), LOAD_TIMEOUT_MS);
    img.onload = () => done(img.naturalWidth && img.naturalHeight ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onerror = () => done(null);
    img.src = src;
  });
}

/** Natural size of a picked file, before it is uploaded. */
export async function measureFile(file: File): Promise<ImageSize | null> {
  const url = URL.createObjectURL(file);
  try {
    return await measureImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The size written on the image: kept as is when valid, else scaled down to the website's 4000 px limit. */
export function toImageSize({ width, height }: ImageSize): ImageSize {
  const scale = Math.min(1, 4000 / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Adds width/height to every <img> that has no valid size. Returns the HTML and how many images
 * could not be measured (those are saved without a size; the website still shows them).
 */
export async function fillImageSizes(html: string): Promise<{ html: string; unmeasured: number }> {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const missing = Array.from(doc.body.querySelectorAll("img")).filter(
    (img) => !isImageSize(img.getAttribute("width")) || !isImageSize(img.getAttribute("height")),
  );
  if (!missing.length) return { html, unmeasured: 0 };

  let unmeasured = 0;
  await Promise.all(
    missing.map(async (img) => {
      const size = await measureImage(img.getAttribute("src") ?? "");
      if (!size) {
        unmeasured++;
        return;
      }
      const { width, height } = toImageSize(size);
      img.setAttribute("width", String(width));
      img.setAttribute("height", String(height));
    }),
  );
  return { html: doc.body.innerHTML, unmeasured };
}
