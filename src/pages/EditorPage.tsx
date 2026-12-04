import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, ApiError, isDemo } from "../lib/api";
import { importHtmlFiles } from "../lib/importHtml";
import { countImages, sanitizeBlogHtml } from "../lib/sanitize";
import { fillImageSizes } from "../lib/imageSize";
import { DEFAULT_AUTHOR, IMAGE_TYPES, LIMITS, PRODUCTS, /* SITE_URL, */ SLUG_RE, TOPICS, slugify, today } from "../lib/constants";
import type { BlogPostInput, PostStatus } from "../lib/types";
import { RichEditor } from "../components/RichEditor";
import { Preview } from "../components/Preview";

const EMPTY: BlogPostInput = {
  title: "",
  slug: "",
  summary: "",
  topic: "",
  date: today(),
  author: DEFAULT_AUTHOR,
  cover: null,
  coverAlt: "",
  tags: [],
  products: [],
  html: "",
  seoTitle: "",
  seoDescription: "",
  status: "draft",
};

type Errors = Partial<Record<keyof BlogPostInput, string>>;

function validate(p: BlogPostInput, publishing: boolean): Errors {
  const e: Errors = {};
  if (!p.title.trim()) e.title = "Title is required.";
  else if (p.title.length > LIMITS.title) e.title = `Max ${LIMITS.title} characters.`;
  if (!SLUG_RE.test(p.slug)) e.slug = "Lower case letters, numbers and single hyphens only.";
  if (!p.summary.trim()) e.summary = "Summary is required.";
  else if (p.summary.length > LIMITS.summary) e.summary = `Max ${LIMITS.summary} characters.`;
  if (!p.topic) e.topic = "Choose a topic.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) e.date = "Pick a date.";
  if (p.cover && !p.coverAlt?.trim()) e.coverAlt = "Describe the cover image.";
  if (!p.html.trim()) e.html = "Write the post.";
  else if (new Blob([p.html]).size > LIMITS.htmlBytes) e.html = "The post is too long (max 200 KB of text).";
  if (publishing && !/<h2[\s>]/i.test(p.html)) e.html = "Add at least one H2 heading (it builds the 'In this post' box).";
  // Checked on every save, drafts too: the API deletes an <img> without alt text, so the image would be lost
  const noAlt = (p.html.match(/<img(?![^>]*\balt="[^"]*\S[^"]*")[^>]*>/gi) ?? []).length;
  if (noAlt) e.html = `${noAlt} image(s) in the post have no alt text. Select the image, delete it and add it again with alt text.`;
  return e;
}

// Compare only what is saved, to warn before leaving with unsaved changes
const snapshot = (p: BlogPostInput) => JSON.stringify(p);

export function EditorPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();

  const [post, setPost] = useState<BlogPostInput>(EMPTY);
  const [savedStatus, setSavedStatus] = useState<PostStatus>("draft");
  // Same rule as the API: the slug is locked once the post has ever been published (publishedAt set), even after unpublishing
  const [everPublished, setEverPublished] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string; reload?: boolean } | null>(null);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [tagInput, setTagInput] = useState("");
  const [uploadingCover, setUploadingCover] = useState(false);
  const [importing, setImporting] = useState(false);
  // Yellow box: what the import changed, or what the server removed on save
  const [warnings, setWarnings] = useState<{ title: string; items: string[] } | null>(null);
  // updatedAt of the post as last loaded or saved; sent as expectedUpdatedAt
  const loadedUpdatedAt = useRef<string | undefined>(undefined);
  const importRef = useRef<HTMLInputElement>(null);
  const saved = useRef(snapshot(EMPTY));

  useEffect(() => {
    if (isNew) return;
    let alive = true;
    api
      .getPost(id!)
      .then((p) => {
        if (!alive) return;
        const loaded: BlogPostInput = {
          title: p.title ?? "",
          slug: p.slug ?? "",
          summary: p.summary ?? "",
          topic: p.topic ?? "",
          date: (p.date ?? today()).slice(0, 10),
          author: p.author || DEFAULT_AUTHOR,
          cover: p.cover ?? null,
          coverAlt: p.coverAlt ?? "",
          tags: p.tags ?? [],
          products: p.products ?? [],
          html: p.htmlRaw ?? p.html ?? "",
          seoTitle: p.seoTitle ?? "",
          seoDescription: p.seoDescription ?? "",
          status: p.status ?? "draft",
        };
        setPost(loaded);
        setSavedStatus(loaded.status);
        setEverPublished(Boolean(p.publishedAt) || loaded.status === "published");
        setSlugTouched(true);
        saved.current = snapshot(loaded);
        loadedUpdatedAt.current = p.updatedAt;
      })
      .catch((err) => setNotice({ type: "error", text: (err as Error).message }))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [id, isNew]);

  const dirty = snapshot(post) !== saved.current;
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = <K extends keyof BlogPostInput>(key: K, value: BlogPostInput[K]) => {
    setPost((p) => ({ ...p, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const onTitle = (title: string) => {
    setPost((p) => ({ ...p, title, slug: slugTouched || everPublished ? p.slug : slugify(title) }));
    setErrors((e) => ({ ...e, title: undefined, slug: undefined }));
  };

  const addTag = () => {
    const t = tagInput.trim().toLowerCase().slice(0, LIMITS.tag);
    if (!t || post.tags?.includes(t) || (post.tags?.length ?? 0) >= LIMITS.tags) return setTagInput("");
    set("tags", [...(post.tags ?? []), t]);
    setTagInput("");
  };

  const onTagKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTag();
    }
  };

  const toggleProduct = (pid: string) =>
    set("products", post.products?.includes(pid) ? post.products.filter((x) => x !== pid) : [...(post.products ?? []), pid]);

  const uploadCover = async (file: File) => {
    if (!IMAGE_TYPES.includes(file.type)) return setNotice({ type: "error", text: "Cover must be WebP, JPEG or PNG." });
    if (file.size > LIMITS.coverBytes) return setNotice({ type: "error", text: `Cover is too large. Max ${LIMITS.coverBytes / 1024} KB.` });
    setUploadingCover(true);
    try {
      set("cover", await api.uploadImage(file, "cover"));
    } catch (err) {
      setNotice({ type: "error", text: (err as Error).message });
    } finally {
      setUploadingCover(false);
    }
  };

  // Import an HTML file (made with Claude etc.) plus its images: cleans it and fills the form
  const importFiles = async (files: File[]) => {
    if (!files.length) return;
    if (post.html.trim() && !confirm("Replace the current post content with the imported file?")) return;
    setImporting(true);
    setNotice(null);
    setWarnings(null);
    try {
      const { fields, warnings, uploaded } = await importHtmlFiles(files);
      if (everPublished) delete fields.slug; // links to a live post must keep working
      else if (fields.slug) setSlugTouched(true);
      setPost((p) => ({ ...p, ...fields }));
      setErrors({});
      setWarnings(warnings.length ? { title: "Check these after the import", items: warnings } : null);
      setNotice({
        type: "ok",
        text: `Imported ${files.find((f) => /\.html?$/i.test(f.name))?.name ?? "file"}${uploaded ? ` and uploaded ${uploaded} image(s)` : ""}. Check the fields, then Preview and save.`,
      });
      setTab("write");
    } catch (err) {
      setNotice({ type: "error", text: (err as Error).message });
    } finally {
      setImporting(false);
    }
  };

  const save = async (status: PostStatus) => {
    // Always send cleaned HTML: same allowlist as the API and website
    const { html: cleanHtml } = sanitizeBlogHtml(post.html, { allowDataImages: isDemo() });
    // Every image gets its pixel size (the website needs it); images added without one are measured now
    const { html: sizedHtml, unmeasured } = await fillImageSizes(cleanHtml);
    const next = { ...post, html: sizedHtml, status };
    const errs = validate(next, status === "published");
    setErrors(errs);
    if (Object.keys(errs).length) {
      setNotice({ type: "error", text: "Fix the highlighted fields." });
      return;
    }
    if (status === "published" && savedStatus !== "published" && !confirm("Publish this post on the website now?")) return;
    if (status === "draft" && savedStatus === "published" && !confirm("Unpublish? The post will be removed from the website.")) return;

    setSaving(true);
    setNotice(null);
    const body: BlogPostInput = {
      ...next,
      cover: next.cover || null,
      coverAlt: next.cover ? next.coverAlt : null,
      seoTitle: next.seoTitle || null,
      seoDescription: next.seoDescription || null,
    };
    try {
      // expectedUpdatedAt: the API refuses (409) if someone else saved this post after we loaded it
      const res = isNew
        ? await api.createPost(body)
        : await api.updatePost(id!, { ...body, expectedUpdatedAt: loadedUpdatedAt.current });
      loadedUpdatedAt.current = res?.updatedAt ?? loadedUpdatedAt.current;
      saved.current = snapshot(next);
      setPost(next);
      setSavedStatus(status);
      setEverPublished((was) => was || status === "published" || Boolean(res?.publishedAt));
      setNotice({ type: "ok", text: status === "published" ? "Published. The website updates in a few seconds." : "Draft saved." });
      // The API keeps only images from its own image host. If it dropped any, say so instead of losing them silently.
      const lostImages = typeof res?.html === "string" ? countImages(next.html) - countImages(res.html) : 0;
      const lostCover = Boolean(next.cover) && res !== undefined && "cover" in res && !res.cover;
      // What the server's cleaning removed (normally nothing, because the HTML is cleaned here first)
      const items = [
        ...(res?.warnings ?? []),
        ...(lostImages > 0
          ? [`The server removed ${lostImages} image(s) from the post: only images uploaded with the Image button are kept. Upload them again, then save.`]
          : []),
        ...(lostCover ? ["The server did not keep the cover image. Upload it again in the Cover box, then save."] : []),
        ...(unmeasured ? [`${unmeasured} image(s) could not be loaded to read their size. They still show on the website, but the page may jump while they load. Save again to retry.`] : []),
      ];
      setWarnings(items.length ? { title: "Saved, but check these", items } : null);
      if (isNew && res?.id !== undefined) navigate(`/posts/${res.id}`, { replace: true });
    } catch (err) {
      const msg = (err as Error).message;
      const conflict = err instanceof ApiError && err.status === 409;
      if (conflict && /someone else/i.test(msg)) {
        setNotice({ type: "error", text: `${msg}\nCopy anything you want to keep first: reloading replaces your changes.`, reload: true });
        return;
      }
      if (conflict) setErrors((e) => ({ ...e, slug: "This slug is already used." }));
      setNotice({ type: "error", text: msg });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (isNew || !confirm("Delete this post? It will be removed from the website.")) return;
    try {
      await api.deletePost(id!);
      saved.current = snapshot(post);
      navigate("/posts");
    } catch (err) {
      setNotice({ type: "error", text: (err as Error).message });
    }
  };

  const counter = (value: string | null | undefined, max: number) => (
    <small className={`counter ${(value?.length ?? 0) > max ? "over" : ""}`}>
      {value?.length ?? 0}/{max}
    </small>
  );

  const slugLocked = everPublished;
  const statusText = useMemo(() => (savedStatus === "published" ? "Published" : "Draft"), [savedStatus]);

  if (loading) return <p className="muted">Loading post…</p>;

  return (
    <>
      <div className="page-head">
        <div>
          <button className="link-btn" onClick={() => navigate("/posts")}>
            ← All posts
          </button>
          <h1>{isNew ? "New post" : post.title || "Edit post"}</h1>
          <span className={`badge badge-${savedStatus}`}>{statusText}</span> {dirty && <span className="muted">· Unsaved changes</span>}
        </div>
        <div className="head-actions">
          <button className="btn btn-ghost" disabled={importing || saving} onClick={() => importRef.current?.click()} title="Select post.html, meta.json and the images together">
            {importing ? "Importing…" : "Import HTML + meta.json"}
          </button>
          <input
            ref={importRef}
            type="file"
            multiple
            hidden
            accept=".html,.htm,.json,text/html,application/json,image/webp,image/jpeg,image/png"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              importFiles(files);
            }}
          />
          {/* "View on site" is off for now; turn it back on together with VITE_SITE_URL.
          {savedStatus === "published" && (
            <a className="btn btn-ghost" href={`${SITE_URL}/blog/${post.slug}`} target="_blank" rel="noreferrer">
              View on site
            </a>
          )} */}
          <button className="btn btn-ghost" disabled={saving} onClick={() => save("draft")}>
            {savedStatus === "published" ? "Unpublish" : "Save draft"}
          </button>
          <button className="btn btn-primary" disabled={saving} onClick={() => save("published")}>
            {saving ? "Saving…" : savedStatus === "published" ? "Update" : "Publish"}
          </button>
        </div>
      </div>

      {notice && (
        <div className={`alert alert-${notice.type}`}>
          {notice.text}
          {notice.reload && (
            <div>
              <button className="btn btn-ghost btn-sm reload-btn" onClick={() => window.location.reload()}>
                Reload the latest version
              </button>
            </div>
          )}
        </div>
      )}
      {warnings && (
        <div className="alert alert-warn">
          <div className="warn-head">
            <strong>{warnings.title}</strong>
            <button className="link-btn" onClick={() => setWarnings(null)}>
              Dismiss
            </button>
          </div>
          <ul>
            {warnings.items.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="tabs tabs-line">
        <button className={`tab ${tab === "write" ? "tab-active" : ""}`} onClick={() => setTab("write")}>
          Write
        </button>
        <button className={`tab ${tab === "preview" ? "tab-active" : ""}`} onClick={() => setTab("preview")}>
          Preview
        </button>
      </div>

      {tab === "preview" ? (
        <Preview post={post} />
      ) : (
        <div className="editor-grid">
          <section className="card">
            <label className="field">
              <span>
                Title * {counter(post.title, LIMITS.title)}
              </span>
              <input className="input input-lg" value={post.title} onChange={(e) => onTitle(e.target.value)} placeholder="SS 304 vs 316: which grade do you need?" />
              {errors.title && <em className="err">{errors.title}</em>}
            </label>

            <label className="field">
              <span>
                Summary * {counter(post.summary, LIMITS.summary)}
              </span>
              <textarea rows={3} className="input" value={post.summary} onChange={(e) => set("summary", e.target.value)} placeholder="One or two sentences shown on the card and under the title." />
              {errors.summary && <em className="err">{errors.summary}</em>}
            </label>

            <div className="field">
              <span>Post *</span>
              <RichEditor value={post.html} onChange={(html) => set("html", html)} />
              {errors.html && <em className="err">{errors.html}</em>}
            </div>
          </section>

          <aside className="side">
            <section className="card">
              <h3>Details</h3>
              <label className="field">
                <span>Slug (URL) *</span>
                <div className="prefix-input">
                  <span>/blog/</span>
                  <input
                    className="input"
                    value={post.slug}
                    disabled={slugLocked}
                    onChange={(e) => {
                      setSlugTouched(true);
                      set("slug", e.target.value.toLowerCase());
                    }}
                  />
                </div>
                {slugLocked && <small className="muted">Locked because this post has been published, so its link keeps working.</small>}
                {errors.slug && <em className="err">{errors.slug}</em>}
              </label>

              <label className="field">
                <span>Topic *</span>
                <select className="input" value={post.topic} onChange={(e) => set("topic", e.target.value)}>
                  <option value="">Choose…</option>
                  {TOPICS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
                {errors.topic && <em className="err">{errors.topic}</em>}
              </label>

              <div className="field">
                <span>Products</span>
                <div className="checks">
                  {PRODUCTS.map((p) => (
                    <label key={p.id} className="check">
                      <input type="checkbox" checked={!!post.products?.includes(p.id)} onChange={() => toggleProduct(p.id)} />
                      {p.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className="field">
                <span>
                  Tags ({post.tags?.length ?? 0}/{LIMITS.tags})
                </span>
                <div className="chips">
                  {post.tags?.map((t) => (
                    <span key={t} className="chip">
                      {t}
                      <button type="button" onClick={() => set("tags", post.tags!.filter((x) => x !== t))} aria-label={`Remove ${t}`}>
                        ×
                      </button>
                    </span>
                  ))}
                  <input className="chip-input" value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={onTagKey} onBlur={addTag} placeholder="Type and press Enter" />
                </div>
              </div>

              <div className="row2">
                <label className="field">
                  <span>Published date *</span>
                  <input type="date" className="input" value={post.date} onChange={(e) => set("date", e.target.value)} />
                  {errors.date && <em className="err">{errors.date}</em>}
                </label>
                <label className="field">
                  <span>Author</span>
                  <input className="input" value={post.author} onChange={(e) => set("author", e.target.value)} />
                </label>
              </div>
            </section>

            <section className="card">
              <h3>Cover image</h3>
              {post.cover ? (
                <div className="cover-box">
                  <img src={post.cover} alt={post.coverAlt ?? ""} />
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => set("cover", null)}>
                    Remove
                  </button>
                </div>
              ) : (
                <label className="upload">
                  <input
                    type="file"
                    accept={IMAGE_TYPES.join(",")}
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) uploadCover(f);
                    }}
                  />
                  {uploadingCover ? "Uploading…" : "Upload cover (WebP/JPEG/PNG, max 600 KB, wide 16:10)"}
                </label>
              )}
              <label className="field">
                <span>Alt text {post.cover ? "*" : ""}</span>
                <input className="input" value={post.coverAlt ?? ""} maxLength={LIMITS.coverAlt} onChange={(e) => set("coverAlt", e.target.value)} placeholder="What the photo shows" />
                {errors.coverAlt && <em className="err">{errors.coverAlt}</em>}
              </label>
            </section>

            <section className="card">
              <h3>SEO (optional)</h3>
              <label className="field">
                <span>
                  SEO title {counter(post.seoTitle, LIMITS.seoTitle)}
                </span>
                <input className="input" value={post.seoTitle ?? ""} onChange={(e) => set("seoTitle", e.target.value)} placeholder="Defaults to the post title" />
              </label>
              <label className="field">
                <span>
                  SEO description {counter(post.seoDescription, LIMITS.seoDescription)}
                </span>
                <textarea rows={3} className="input" value={post.seoDescription ?? ""} onChange={(e) => set("seoDescription", e.target.value)} placeholder="Defaults to the summary" />
              </label>
            </section>

            {!isNew && (
              <button className="btn btn-danger-ghost btn-block" onClick={remove}>
                Delete post
              </button>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
