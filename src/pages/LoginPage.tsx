import { useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { DEMO_TOKEN } from "../lib/mockApi";

export function LoginPage({ onLogin, expired }: { onLogin: (token: string) => void; expired: boolean }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(expired ? "Your token has expired. Paste a new one from the CRM." : null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = token.trim().replace(/^Bearer\s+/i, "");
    if (!value) return setError("Paste your CRM token.");
    setLoading(true);
    setError(null);
    try {
      await api.verifyToken(value);
      onLogin(value);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setError(
        status === 401
          ? `This token is not valid or has expired (server says: ${(err as Error).message}). Log in to the CRM and copy a fresh token.`
          : status === 403
            ? "Your CRM role is not allowed to manage blogs."
            : (err as Error).message,
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand brand-lg">
          <span className="brand-mark">SB</span>
          <span>
            <strong>Blog Studio</strong>
            <small>Stainless Bazaar</small>
          </span>
        </div>
        <p className="muted">Paste the access token from your CRM login to write and publish blog posts.</p>
        <label className="field">
          <span>Access token</span>
          <textarea
            rows={4}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="eyJhbGciOi..."
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        {error && <div className="alert alert-error">{error}</div>}
        <button className="btn btn-primary btn-block" disabled={loading}>
          {loading ? "Checking…" : "Continue"}
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={() => onLogin(DEMO_TOKEN)}>
          Try demo (no backend, sample data)
        </button>
        <p className="hint">The token is kept only in this browser tab and is removed when you close it.</p>
      </form>
    </div>
  );
}
