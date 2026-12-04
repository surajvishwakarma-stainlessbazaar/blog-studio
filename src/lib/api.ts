// Talks to the NestJS blog-studio APIs with the CRM login token (Authorization: Bearer).
// The token lives in sessionStorage only: it is gone when the tab closes.

import type { BlogPost, BlogPostInput, BlogPostUpdate, PostListResult, UploadKind } from "./types";
import { ApiError } from "./errors";
import { DEMO_TOKEN, mockApi } from "./mockApi";

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ?? "";
const TOKEN_KEY = "sb_blog_token";

export { ApiError };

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

/** The API's response envelope (global TransformInterceptor). */
interface Envelope<T> {
  statusCode?: number;
  message?: string | string[];
  data?: T;
  pagination?: { total?: number; page?: number; pageParRecord?: number } | null;
}

// Plain-language messages for statuses whose API text is not meant for campaigners
const STATUS_TEXT: Record<number, string> = {
  403: "Your CRM role is not allowed to manage blogs. Ask an admin for Admin, Super Admin or Management access.",
  413: "The post is too large to save.",
  429: "Too many requests. Wait a minute and try again.",
  503: "Image uploads are not set up on the server yet (BLOG_CDN_BASE_URL is missing). Tell the tech team.",
};

async function requestEnvelope<T>(path: string, init: RequestInit = {}, token = tokenStore.get()): Promise<Envelope<T>> {
  if (!API_URL) throw new ApiError("VITE_API_URL is not set.", 0);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        // FormData (image upload) sets its own multipart Content-Type with the boundary
        ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your internet connection and try again.", 0);
  }

  let body: Envelope<T> | null = null;
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }

  if (!res.ok) {
    if (res.status === 401) onUnauthorized();
    // 400 validation errors come as a list; show each on its own line
    const apiMsg = Array.isArray(body?.message) ? body!.message.join("\n") : body?.message;
    const msg = STATUS_TEXT[res.status] ?? apiMsg ?? `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return body ?? {};
}

async function request<T>(path: string, init: RequestInit = {}, token = tokenStore.get()): Promise<T> {
  return (await requestEnvelope<T>(path, init, token)).data as T;
}

const realApi = {
  /** Checks a token by listing one post. */
  verifyToken: (token: string) => request<unknown>("/blog-studio/posts?limit=1", {}, token),

  listPosts: async (params: { status?: string; q?: string; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    // data = this page's posts; pagination.total = all matching posts (server-side paging)
    const res = await requestEnvelope<BlogPost[]>(`/blog-studio/posts?${qs}`);
    const list = Array.isArray(res.data) ? res.data : [];
    return { list, total: res.pagination?.total ?? list.length } satisfies PostListResult;
  },

  getPost: (id: string | number) => request<BlogPost>(`/blog-studio/posts/${id}`),

  createPost: (input: BlogPostInput) =>
    request<BlogPost>("/blog-studio/posts", { method: "POST", body: JSON.stringify(input) }),

  updatePost: (id: string | number, input: BlogPostUpdate) =>
    request<BlogPost>(`/blog-studio/posts/${id}`, { method: "PATCH", body: JSON.stringify(input) }),

  deletePost: (id: string | number) => request<unknown>(`/blog-studio/posts/${id}`, { method: "DELETE" }),

  /** Sends the image to the API, which stores it in S3 under blog/ and returns its public CDN URL. */
  uploadImage: async (file: File, kind: UploadKind): Promise<string> => {
    const form = new FormData();
    form.append("kind", kind);
    form.append("file", file, file.name);
    try {
      const { publicUrl } = await request<{ publicUrl: string }>("/blog-studio/uploads", { method: "POST", body: form });
      return publicUrl;
    } catch (err) {
      // 413 here means the file is over the server's limit (not the post)
      if (err instanceof ApiError && err.status === 413) throw new ApiError("The image is too large. Use a smaller WebP or JPEG image.", 413);
      throw err;
    }
  },
};

/** Demo mode: logged in with the demo token, or VITE_DEMO=true. Uses fake in-browser data. */
export const isDemo = () => import.meta.env.VITE_DEMO === "true" || tokenStore.get() === DEMO_TOKEN;

export const api: typeof realApi = new Proxy(realApi, {
  get: (target, key: keyof typeof realApi) => (isDemo() ? mockApi[key] : target[key]),
});
