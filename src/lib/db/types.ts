/**
 * Vercel's Postgres marketplace integrations don't all use the same env var
 * name (e.g. the Neon integration uses STORAGE_DATABASE_URL) — check the
 * conventional name first, then fall back to that.
 */
export function resolveDatabaseUrl(): string | undefined {
  return process.env.DATABASE_URL ?? process.env.STORAGE_DATABASE_URL;
}

export type MediaRow = {
  id: string;
  post_id: string;
  /** "/uploads/xxx.jpg" locally, a Vercel Blob URL in production. */
  url: string;
  mime_type: string;
  kind: "image" | "video";
  /** Measured in the browser at upload; null when that didn't work. */
  width: number | null;
  height: number | null;
  created_at: string;
};

export type PostRow = {
  id: string;
  author_name: string | null;
  body: string | null;
  created_at: string;
};

export type InboxPost = PostRow & { media: MediaRow[] };

export type NewMedia = {
  url: string;
  mimeType: string;
  kind: "image" | "video";
  width: number | null;
  height: number | null;
};

export type CreatePostInput = {
  authorName: string | null;
  body: string | null;
  media: NewMedia[];
};

/** Implemented by both the local (SQLite) and production (Postgres) backends — see index.ts for how one gets picked. */
export interface DbBackend {
  /** Every entry still in the inbox, newest first. */
  getInboxPosts(): Promise<InboxPost[]>;
  createPost(input: CreatePostInput): Promise<void>;
  /** Deletes the post and its media rows. The files themselves are the caller's job — see lib/inbox.ts. */
  removePost(id: string): Promise<void>;
}
