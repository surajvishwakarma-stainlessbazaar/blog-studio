# Blog Studio

Small web app for the campaign team to write, edit, publish and delete Stainless Bazaar blog posts.
It calls the NestJS `/blog-studio/*` APIs with the user's **CRM login token** (pasted on the login screen).

## Run locally
```bash
cp .env.example .env     # set VITE_API_URL
npm install
npm run dev              # http://localhost:5173
```

## Env vars
| Name | Example | Use |
|---|---|---|
| `VITE_API_URL` | `https://api.stainlessbazaar.com` | NestJS base URL, no trailing slash |
| `VITE_SITE_URL` | `https://stainlessbazaar.com` | "View on site" links |
| `VITE_CDN_BASE_URL` | `https://cdn.stainlessbazaar.com` | **Required.** Exactly the API's `BLOG_CDN_BASE_URL`. Only images starting with it are kept (same rule as the API). If missing, the app shows a setup error. |

## Deploy on AWS Amplify
1. Push this folder to its own Git repo (or a monorepo folder; then set the app root in Amplify).
2. Amplify console → **Create new app** → **Host web app** → connect the repo and branch.
3. Amplify picks up `amplify.yml` (build `npm run build`, output `dist`).
4. **Environment variables**: add `VITE_API_URL` and `VITE_SITE_URL`.
5. **Rewrites and redirects** → add the SPA rule so deep links like `/posts/12` work:
   - Source: `</^[^.]+$|\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|webp|woff|woff2|ttf|map|json)$)([^.]+$)/>`
   - Target: `/index.html`
   - Type: `200 (Rewrite)`
6. Optional: custom domain, e.g. `blog-studio.stainlessbazaar.com`.
7. On the API set `BLOG_STUDIO_ORIGIN` to the Amplify URL / custom domain so CORS allows it.
8. Images are sent to the API (`POST /blog-studio/uploads`, multipart), which stores them in S3 under `blog/`.
   The bucket needs no CORS rule, but `blog/` must be publicly readable (or behind the CDN in `VITE_CDN_BASE_URL`).

## How to use
1. Log in to the CRM, copy your access token, paste it on the Blog Studio login screen.
2. **New post** → fill title, summary, topic, products, tags, date, cover + alt text, write the body.
   Use **H2** for main sections (they build the "In this post" box on the website).
3. **Preview** shows the card and the article roughly as the website shows them.
4. **Save draft** keeps it hidden; **Publish** puts it live (the website refreshes in a few seconds).
5. When the token expires you are sent back to the login screen; paste a fresh token from the CRM.

## Importing an HTML file (written with Claude)
On a post, click **Import HTML file** and select the `.html` file **and its images together** (Ctrl/Shift-click).
Blog Studio then:
1. Reads the fields from the file's `<head>` (table below) and the first `<h1>` (title).
2. Uploads every image to S3 (files matched by name with `<img src="...">`, and `data:` images embedded in the file)
   and points the HTML at the uploaded URLs. Images over 300 KB (cover 600 KB) are skipped with a warning.
3. Cleans the body to the allowlist: `h2 h3 p strong em ul ol li a img table thead tbody tr th td blockquote br`, plus the note box `<aside class="note">`.
   - Takes only `<article>`, else `<main>`, else `<body>`; drops `head`, `nav`, `header`, `footer`, any `aside` that is not `class="note"`, scripts, styles, forms, iframes, svg.
   - The `<h1>` that equals the title is removed (the website prints the title); other `h1` → `h2`, `h4–h6` → `h3`, `b` → `strong`, `i` → `em`.
   - All `class`, `style`, `id` and other attributes are removed (except `class="note"` on `aside`, and `width`/`height` on images); `div`/`span`/`section` are unwrapped.
   - Links: `https://stainlessbazaar.com/...` becomes `/...`; other `https://` kept; `http:`, `#`, `mailto:`, `javascript:` links removed (text kept).
   - Images not uploaded through Blog Studio (other websites) are removed: only `VITE_CDN_BASE_URL/...` images stay.
4. Shows a yellow list of warnings to fix, then you check **Preview** and save.
5. On save, every image without a size is loaded once and gets its real `width`/`height` (the website needs them
   to reserve the space). Images added with the **Image** button get their size right away.

The same cleaning runs again on every save, so the API only ever receives clean HTML in the `html` field
(as a JSON string in `POST/PATCH /blog-studio/posts`). The API sanitises once more on its side.

### meta.json (optional, recommended)
Select a `meta.json` together with the HTML and images. Its values win over the `<meta>` tags in the HTML.
```json
{
  "title": "Buying Jindal Stainless material: what to ask for and check",
  "slug": "jindal-stainless-buying-guide",
  "summary": "What Jindal Stainless makes, how to name the mill on your order and the checks that apply to any mill-backed stainless steel.",
  "topic": "buying-guides",
  "date": "2026-12-24",
  "author": "Stainless Bazaar team",
  "cover": "cover.webp",
  "coverAlt": "A metal coil lifted by a crane inside an industrial hall",
  "tags": ["Jindal", "mill", "coil", "buying"],
  "products": ["coil-hr-cr", "sheets"],
  "seoTitle": "optional",
  "seoDescription": "optional",
  "draft": true
}
```
- `slug` is optional: without it the HTML file name is used (if not `post.html`), else the title.
- `cover` is the file name of an image selected in the same import (or an already-uploaded `https://` URL).
- `draft` is read but an import always opens as a draft; click **Publish** when ready.
- Unknown fields are ignored with a warning; topics/products outside the allowed lists are skipped with a warning.

### HTML file format (give this to Claude)
| Tag | Fills |
|---|---|
| `<title>` or first `<h1>` | Title |
| `<meta name="description" content="...">` | Summary (max 300) |
| `<meta name="keywords" content="304, 316, grades">` | Tags (max 10) |
| `<meta name="sb:slug" content="304-vs-316">` | Slug |
| `<meta name="sb:topic" content="grades-and-finishes">` | Topic: buying-guides, grades-and-finishes, selling, market-updates, auctions |
| `<meta name="sb:products" content="sheets, coil-hr-cr">` | Products: coil-hr-cr, sheets, blanks, circles, triply-circles, patta, patti, pipes, wire-rods |
| `<meta name="sb:date" content="2026-12-04">` | Published date |
| `<meta name="sb:author" content="...">` | Author |
| `<meta name="sb:cover" content="cover.webp">` + `<meta name="sb:cover-alt" content="...">` | Cover image (file selected with the HTML) |
| `<meta name="sb:seo-title">`, `<meta name="sb:seo-description">` | SEO fields |

Prompt the campaign team can paste into Claude:
```text
Write a blog post for Stainless Bazaar as ONE html file. Rules:
- In <head>: <title>, <meta name="description"> (max 300 chars), <meta name="keywords"> (up to 10, comma separated),
  <meta name="sb:slug"> (lowercase-hyphen), <meta name="sb:topic"> (one of: buying-guides, grades-and-finishes, selling,
  market-updates, auctions), <meta name="sb:products"> (any of: coil-hr-cr, sheets, blanks, circles, triply-circles,
  patta, patti, pipes, wire-rods), <meta name="sb:cover" content="cover.webp">, <meta name="sb:cover-alt">.
- In <body>, inside one <article>: one <h1> with the title, then sections with <h2> (and <h3> if needed).
- Use only: h1, h2, h3, p, strong, em, ul, ol, li, a, img, table, thead, tbody, tr, th, td, blockquote.
- For a tip or warning box use <aside class="note"><p>...</p></aside>.
- No CSS, no classes, no scripts, no divs for layout.
- Internal links as paths like /buy, /sell, /blog/304-vs-316. External links only https.
- Images: <img src="file-name.webp" alt="what it shows">, WebP, max 300 KB each (cover 600 KB, 16:10).
- Short paragraphs, plain Indian English, 600–1200 words.
```

## Rules that match the API
- **Alt text** is required for every image on every save (drafts too): the API deletes an image without alt.
- **Slug** is locked once the post has ever been published (`publishedAt` set), even after unpublishing.
- **Errors:** 401 → back to the login screen; 403 → role not allowed; 409 → slug taken; 429 → wait a minute;
  503 on upload → `BLOG_CDN_BASE_URL` missing on the API; 400 → the API's messages, one per line.

## API it expects
| Method | Path |
|---|---|
| GET | `/blog-studio/posts?status=&q=&page=&limit=` → `data` = this page's posts, `pagination.total` = all matches |
| GET | `/blog-studio/posts/:id` |
| POST | `/blog-studio/posts` |
| PATCH | `/blog-studio/posts/:id` |
| DELETE | `/blog-studio/posts/:id` |
| POST | `/blog-studio/uploads` → `{ uploadUrl, publicUrl }` |

Body for create/update: `{ title, slug, summary, topic, date, author, cover, coverAlt, tags, products, html, seoTitle, seoDescription, status }`.
