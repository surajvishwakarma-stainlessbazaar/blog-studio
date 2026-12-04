import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { /* SITE_URL, */ topicLabel } from "../lib/constants";
import type { BlogPost } from "../lib/types";

const PAGE_SIZE = 20;
const TABS = [
  { id: "", label: "All" },
  { id: "draft", label: "Drafts" },
  { id: "published", label: "Published" },
];

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");

export function PostsPage() {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listPosts({ status, q: query, page, limit: PAGE_SIZE });
      setPosts(res.list);
      setTotal(res.total);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [status, query, page]);

  useEffect(() => {
    load();
  }, [load]);

  // Debounce the search box
  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setQuery(q.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const remove = async (post: BlogPost) => {
    if (!confirm(`Delete "${post.title}"? It will be removed from the website.`)) return;
    try {
      await api.deletePost(post.id);
      load();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Posts</h1>
          <p className="muted">{total} posts</p>
        </div>
        <Link to="/posts/new" className="btn btn-primary">
          New post
        </Link>
      </div>

      <div className="toolbar">
        <div className="tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`pill ${status === t.id ? "pill-active" : ""}`}
              onClick={() => {
                setStatus(t.id);
                setPage(1);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input className="input search" placeholder="Search title or slug" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card table-card">
        <table className="table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Status</th>
              <th>Topic</th>
              <th>Date</th>
              <th>Updated</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="empty">
                  Loading…
                </td>
              </tr>
            ) : posts.length === 0 ? (
              <tr>
                <td colSpan={6} className="empty">
                  No posts yet. <Link to="/posts/new">Write the first one</Link>.
                </td>
              </tr>
            ) : (
              posts.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/posts/${p.id}`} className="title-link">
                      {p.title}
                    </Link>
                    <div className="sub">/blog/{p.slug}</div>
                  </td>
                  <td>
                    <span className={`badge badge-${p.status}`}>{p.status === "published" ? "Published" : "Draft"}</span>
                  </td>
                  <td>{topicLabel(p.topic)}</td>
                  <td>{fmt(p.date)}</td>
                  <td>{fmt(p.updatedAt)}</td>
                  <td className="actions">
                    {/* "View" is off for now; turn it back on together with VITE_SITE_URL.
                    {p.status === "published" && (
                      <a href={`${SITE_URL}/blog/${p.slug}`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                        View
                      </a>
                    )} */}
                    <Link to={`/posts/${p.id}`} className="btn btn-ghost btn-sm">
                      Edit
                    </Link>
                    <button className="btn btn-danger-ghost btn-sm" onClick={() => remove(p)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="pager">
          <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}
