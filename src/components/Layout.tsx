import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export function Layout({ children, onLogout }: { children: ReactNode; onLogout: () => void }) {
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/posts" className="brand">
          <span className="brand-mark">SB</span>
          <span>
            <strong>Blog Studio</strong>
            <small>Stainless Bazaar</small>
          </span>
        </Link>
        <nav>
          <Link to="/posts">Posts</Link>
          <Link to="/posts/new" className="btn btn-primary btn-sm">
            New post
          </Link>
          <button className="btn btn-ghost btn-sm" onClick={onLogout}>
            Log out
          </button>
        </nav>
      </header>
      <main className="container">
        {children}
      </main>
    </div>
  );
}
