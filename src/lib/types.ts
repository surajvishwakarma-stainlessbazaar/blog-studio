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
}

export interface PostListResult {
  list: BlogPost[];
  total: number;
}
