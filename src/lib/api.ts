// Talks to the NestJS blog-studio APIs with the CRM login token (Authorization: Bearer).
// The token lives in sessionStorage only: it is gone when the tab closes.

import type { BlogPost, BlogPostInput, PostListResult, UploadKind } from "./types";
import { DEMO_TOKEN, mockApi } from "./mockApi";

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ?? "";
const TOKEN_KEY = "sb_blog_token";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const tokenStore = {
  get: (): string | null => {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (token: string) => {
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* private mode: token stays in memory via the caller */
    }
  },
  clear: () => {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

// Called on any 401 so the app can send the user back to the token screen
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

async function request<T>(path: string, init: RequestInit = {}, token = tokenStore.get()): Promise<T> {
  if (!API_URL) throw new ApiError("VITE_API_URL is not set.", 0);
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });

  let body: { message?: string | string[]; data?: unknown } | null = null;
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }

  if (!res.ok) {
    const msg = Array.isArray(body?.message) ? body!.message.join(", ") : body?.message;
    if (res.status === 401) onUnauthorized();
    throw new ApiError(msg || `Request failed (${res.status})`, res.status);
  }
  return body?.data as T;
}

// The list endpoint may return a bare array or { list, total }; normalise both
function toListResult(data: unknown): PostListResult {
  if (Array.isArray(data)) return { list: data as BlogPost[], total: data.length };
  const d = (data ?? {}) as { list?: BlogPost[]; items?: BlogPost[]; total?: number; count?: number };
  const list = d.list ?? d.items ?? [];
  return { list, total: d.total ?? d.count ?? list.length };
}

const realApi = {
  /** Checks a token by listing one post. */
  verifyToken: (token: string) => request<unknown>("/blog-studio/posts?limit=1", {}, token),

  listPosts: async (params: { status?: string; q?: string; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return toListResult(await request<unknown>(`/blog-studio/posts?${qs}`));
  },

  getPost: (id: string | number) => request<BlogPost>(`/blog-studio/posts/${id}`),

  createPost: (input: BlogPostInput) =>
    request<BlogPost>("/blog-studio/posts", { method: "POST", body: JSON.stringify(input) }),

  updatePost: (id: string | number, input: Partial<BlogPostInput>) =>
    request<BlogPost>(`/blog-studio/posts/${id}`, { method: "PATCH", body: JSON.stringify(input) }),

  deletePost: (id: string | number) => request<unknown>(`/blog-studio/posts/${id}`, { method: "DELETE" }),

  /** Gets a presigned URL, PUTs the file straight to S3, returns the public CDN URL. */
  uploadImage: async (file: File, kind: UploadKind): Promise<string> => {
    const { uploadUrl, publicUrl } = await request<{ uploadUrl: string; publicUrl: string }>("/blog-studio/uploads", {
      method: "POST",
      body: JSON.stringify({ kind, contentType: file.type, size: file.size }),
    });
    const put = await fetch(uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
    if (!put.ok) throw new ApiError(`Image upload failed (${put.status})`, put.status);
    return publicUrl;
  },
};

/** Demo mode: logged in with the demo token, or VITE_DEMO=true. Uses fake in-browser data. */
export const isDemo = () => import.meta.env.VITE_DEMO === "true" || tokenStore.get() === DEMO_TOKEN;

export const api: typeof realApi = new Proxy(realApi, {
  get: (target, key: keyof typeof realApi) => (isDemo() ? mockApi[key] : target[key]),
});
