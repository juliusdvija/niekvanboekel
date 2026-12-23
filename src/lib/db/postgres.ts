/**
 * Production backend: hosted Postgres, used whenever a database URL is set
 * (i.e. on Vercel, once a Postgres storage integration is attached) — see
 * types.ts for the exact env var names checked, and index.ts for how the
 * backend gets picked.
 */
import { Pool } from "pg";
import { randomUUID } from "crypto";
import type { CreatePostInput, InboxPost, MediaRow, PostRow } from "./types";
import { resolveDatabaseUrl } from "./types";

declare global {
  var __memorialPgPool: Pool | undefined;
  var __memorialPgSchema: Promise<void> | undefined;
}

function getPool(): Pool {
  if (!global.__memorialPgPool) {
    global.__memorialPgPool = new Pool({
      connectionString: resolveDatabaseUrl(),
      ssl: { rejectUnauthorized: false },
      max: 3,
      // The homepage waits for this: give up quickly and show the
      // repository's memories when the database can't be reached.
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
    });
  }
  return global.__memorialPgPool;
}

function ensureSchema(): Promise<void> {
  if (!global.__memorialPgSchema) {
    // Deliberately not the "posts"/"media" tables from before October 2026:
    // everything in those already lives in content/memories.json, so reading
    // them again would show every old memory twice.
    global.__memorialPgSchema = getPool()
      .query(
        `
        CREATE TABLE IF NOT EXISTS inbox_posts (
          id TEXT PRIMARY KEY,
          author_name TEXT,
          body TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS inbox_media (
          id TEXT PRIMARY KEY,
          post_id TEXT NOT NULL REFERENCES inbox_posts(id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          url TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          kind TEXT NOT NULL,
          width INTEGER,
          height INTEGER,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_inbox_media_post_id ON inbox_media(post_id);
        `
      )
      .then(() => undefined)
      .catch((error) => {
        // Don't remember a failure: the next request should try again.
        global.__memorialPgSchema = undefined;
        throw error;
      });
  }
  return global.__memorialPgSchema;
}

export async function getInboxPosts(): Promise<InboxPost[]> {
  await ensureSchema();
  const pool = getPool();
  const { rows: posts } = await pool.query<PostRow>(
    `SELECT id, author_name, body, created_at FROM inbox_posts ORDER BY created_at DESC`
  );
  if (posts.length === 0) return [];

  const { rows: media } = await pool.query<MediaRow>(
    `SELECT id, post_id, url, mime_type, kind, width, height, created_at
     FROM inbox_media WHERE post_id = ANY($1) ORDER BY position ASC`,
    [posts.map((post) => post.id)]
  );
  return posts.map((post) => ({
    ...post,
    media: media.filter((item) => item.post_id === post.id),
  }));
}

export async function createPost(input: CreatePostInput): Promise<void> {
  await ensureSchema();
  const client = await getPool().connect();
  const postId = randomUUID();
  const now = new Date().toISOString();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO inbox_posts (id, author_name, body, created_at) VALUES ($1, $2, $3, $4)`,
      [postId, input.authorName, input.body, now]
    );
    for (const [position, media] of input.media.entries()) {
      await client.query(
        `INSERT INTO inbox_media (id, post_id, position, url, mime_type, kind, width, height, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          randomUUID(),
          postId,
          position,
          media.url,
          media.mimeType,
          media.kind,
          media.width,
          media.height,
          now,
        ]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function removePost(id: string): Promise<void> {
  await ensureSchema();
  await getPool().query(`DELETE FROM inbox_posts WHERE id = $1`, [id]);
}
