// Demo mode: a fake in-browser API so every screen can be tried without the NestJS backend.
// Posts are kept in localStorage; images become data URLs.

import type { BlogPost, BlogPostInput, PostListResult, UploadKind } from "./types";

const STORE_KEY = "sb_blog_demo_posts";
export const DEMO_TOKEN = "demo";

const seed = (): BlogPost[] => {
  const now = new Date().toISOString();
  return [
    {
      id: 1,
      title: "How to choose between 304 and 202 stainless steel",
      slug: "304-vs-202-stainless-steel",
      summary: "A quick guide to the two most common grades and where each one fits.",
      topic: "grades-and-finishes",
      date: now.slice(0, 10),
      author: "Stainless Bazaar team",
      cover: null,
      coverAlt: null,
      tags: ["304", "202", "grades"],
      products: ["sheets", "coil-hr-cr"],
      html: "<h2>Why grade matters</h2><p>Grade decides corrosion resistance and price.</p><h2>When to pick 304</h2><p>Kitchens, food plants and outdoor use.</p>",
      status: "published",
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      readMinutes: 2,
    },
    {
      id: 2,
      title: "Monthly market update (draft)",
      slug: "monthly-market-update",
      summary: "Prices and demand trends this month.",
      topic: "market-updates",
      date: now.slice(0, 10),
      author: "Stainless Bazaar team",
      tags: ["prices"],
      products: ["pipes"],
      html: "<h2>Prices</h2><p>Write the update here.</p>",
      status: "draft",
      createdAt: now,
      updatedAt: now,
      readMinutes: 1,
    },
  ];
};

const load = (): BlogPost[] => {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  const s = seed();
  save(s);
  return s;
};

const save = (posts: BlogPost[]) => {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(posts));
  } catch {
    /* ignore */
  }
};

const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 200));
const readMinutes = (html: string) => Math.max(1, Math.round(html.replace(/<[^>]+>/g, " ").split(/\s+/).length / 200));

export const mockApi = {
  verifyToken: async (_token: string) => delay({}),

  listPosts: async (params: { status?: string; q?: string; page?: number; limit?: number }): Promise<PostListResult> => {
    let list = load();
    if (params.status) list = list.filter((p) => p.status === params.status);
    if (params.q) {
      const q = params.q.toLowerCase();
      list = list.filter((p) => p.title.toLowerCase().includes(q) || p.summary.toLowerCase().includes(q));
    }
    list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const total = list.length;
    const limit = params.limit ?? 20;
    const page = params.page ?? 1;
    return delay({ list: list.slice((page - 1) * limit, page * limit), total });
  },

  getPost: async (id: string | number) => {
    const post = load().find((p) => String(p.id) === String(id));
    if (!post) throw new Error("Post not found");
    return delay(post);
  },

  createPost: async (input: BlogPostInput) => {
    const posts = load();
    const now = new Date().toISOString();
    const id = posts.reduce((m, p) => Math.max(m, Number(p.id) || 0), 0) + 1;
    const post: BlogPost = {
      ...input,
      id,
      createdAt: now,
      updatedAt: now,
      publishedAt: input.status === "published" ? now : null,
      readMinutes: readMinutes(input.html),
    };
    save([post, ...posts]);
    return delay(post);
  },

  updatePost: async (id: string | number, input: Partial<BlogPostInput>) => {
    const posts = load();
    const i = posts.findIndex((p) => String(p.id) === String(id));
    if (i < 0) throw new Error("Post not found");
    const now = new Date().toISOString();
    const prev = posts[i];
    const post: BlogPost = {
      ...prev,
      ...input,
      updatedAt: now,
      publishedAt: input.status === "published" ? (prev.publishedAt ?? now) : input.status === "draft" ? null : prev.publishedAt,
      readMinutes: readMinutes(input.html ?? prev.html),
    };
    posts[i] = post;
    save(posts);
    return delay(post);
  },

  deletePost: async (id: string | number) => {
    save(load().filter((p) => String(p.id) !== String(id)));
    return delay({});
  },

  uploadImage: (file: File, _kind: UploadKind) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Could not read image"));
      reader.readAsDataURL(file);
    }),
};
