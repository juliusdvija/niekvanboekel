/**
 * Local development backend: a SQLite file on disk. Used whenever no
 * database URL is set — see index.ts for how the backend is picked.
 */
import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { CreatePostInput, InboxPost, MediaRow, PostRow } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "memorial.db");

declare global {
  var __memorialSqliteDb: Database.Database | undefined;
}

function getDb(): Database.Database {
  if (!global.__memorialSqliteDb) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const db = new Database(DB_PATH);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    // Same tables as postgres.ts — see there for why they aren't "posts"/"media".
    db.exec(`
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
    `);
    global.__memorialSqliteDb = db;
  }
  return global.__memorialSqliteDb;
}

export async function getInboxPosts(): Promise<InboxPost[]> {
  const db = getDb();
  const posts = db
    .prepare("SELECT id, author_name, body, created_at FROM inbox_posts ORDER BY created_at DESC")
    .all() as PostRow[];
  const mediaStmt = db.prepare<[string]>(
    `SELECT id, post_id, url, mime_type, kind, width, height, created_at
     FROM inbox_media WHERE post_id = ? ORDER BY position ASC`
  );
  return posts.map((post) => ({ ...post, media: mediaStmt.all(post.id) as MediaRow[] }));
}

export async function createPost(input: CreatePostInput): Promise<void> {
  const db = getDb();
  const postId = randomUUID();
  const now = new Date().toISOString();
  const insertMedia = db.prepare(
    `INSERT INTO inbox_media (id, post_id, position, url, mime_type, kind, width, height, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  db.transaction(() => {
    db.prepare(
      "INSERT INTO inbox_posts (id, author_name, body, created_at) VALUES (?, ?, ?, ?)"
    ).run(postId, input.authorName, input.body, now);
    input.media.forEach((media, position) => {
      insertMedia.run(
        randomUUID(),
        postId,
        position,
        media.url,
        media.mimeType,
        media.kind,
        media.width,
        media.height,
        now
      );
    });
  })();
}

export async function removePost(id: string): Promise<void> {
  getDb().prepare("DELETE FROM inbox_posts WHERE id = ?").run(id);
}
