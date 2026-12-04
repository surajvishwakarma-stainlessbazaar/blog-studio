import { isDemo } from "../lib/api";
import { topicLabel } from "../lib/constants";
import { sanitizeBlogHtml } from "../lib/sanitize";
import type { BlogPostInput } from "../lib/types";

// Rough preview of the website's card and article. The website renders the API's cleaned HTML;
// this uses the editor HTML cleaned in the browser, so tiny differences are possible.

const fmtDate = (d: string) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

const readMinutes = (html: string) => {
  const words = html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
};

export function Preview({ post }: { post: BlogPostInput }) {
  const clean = sanitizeBlogHtml(post.html, { allowDataImages: isDemo() }).html;
  const headings = Array.from(new DOMParser().parseFromString(clean, "text/html").querySelectorAll("h2")).map((h) => h.textContent ?? "");
  const minutes = readMinutes(clean);

  return (
    <div className="preview">
      <h3 className="preview-label">Card on /blog</h3>
      <div className="pv-card">
        <div className="pv-cover">{post.cover ? <img src={post.cover} alt={post.coverAlt ?? ""} /> : <span>No cover</span>}</div>
        <div className="pv-body">
          <span className="pv-pill">{topicLabel(post.topic)}</span>
          <h4>{post.title || "Untitled post"}</h4>
          <p>{post.summary}</p>
          <small>
            {fmtDate(post.date)} · {minutes} min read
          </small>
        </div>
      </div>

      <h3 className="preview-label">Article page</h3>
      <div className="pv-article">
        <div className="pv-main">
          <span className="pv-pill">{topicLabel(post.topic)}</span>
          <h1>{post.title || "Untitled post"}</h1>
          <p className="pv-lede">{post.summary}</p>
          <small className="muted">
            {post.author} · {fmtDate(post.date)} · {minutes} min read
          </small>
          {post.cover && <img className="pv-hero" src={post.cover} alt={post.coverAlt ?? ""} />}
          <div className="prose" dangerouslySetInnerHTML={{ __html: clean }} />
          {!!post.tags?.length && (
            <div className="pv-tags">
              {post.tags.map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
          )}
        </div>
        <aside className="pv-side">
          <strong>In this post</strong>
          {headings.length ? (
            <ul>
              {headings.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">Add H2 headings to fill this box.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
