export type PostStatus = "draft" | "published";
export type UploadKind = "cover" | "inline";

export interface BlogPostInput {
  title: string;
  slug: string;
  summary: string;
  topic: string;
  date: string;
  author?: string;
  cover?: string | null;
  coverAlt?: string | null;
  tags?: string[];
  products?: string[];
  html: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  status: PostStatus;
}

export interface BlogPost extends BlogPostInput {
  id: number | string;
  htmlRaw?: string;
  readMinutes?: number;
  publishedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  /** Create/update answers only: what the server's HTML cleaning removed. */
  warnings?: string[];
}

/** PATCH body: any field, plus the updatedAt the editor loaded (409 if someone else saved since). */
export type BlogPostUpdate = Partial<BlogPostInput> & { expectedUpdatedAt?: string };

export interface PostListResult {
  list: BlogPost[];
  total: number;
}
