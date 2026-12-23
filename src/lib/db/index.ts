/**
 * The inbox: entries shared via the site that haven't been moved into the
 * repository yet (see scripts/sync.mjs). It has two backends: a local SQLite
 * file for development, and hosted Postgres for production (Vercel). Which
 * one runs is decided here, by whether a database URL is set.
 *
 * Dynamic import() means the one not in use is never evaluated, so
 * better-sqlite3's native binary is never touched in production and pg never
 * opens a connection locally.
 */
import type { CreatePostInput, DbBackend } from "./types";
import { resolveDatabaseUrl } from "./types";

function getBackend(): Promise<DbBackend> {
  return resolveDatabaseUrl() ? import("./postgres") : import("./sqlite");
}

export async function getInboxPosts() {
  return (await getBackend()).getInboxPosts();
}

export async function createPost(input: CreatePostInput) {
  return (await getBackend()).createPost(input);
}

export async function removePost(id: string) {
  return (await getBackend()).removePost(id);
}

export { resolveDatabaseUrl } from "./types";
export type { CreatePostInput, InboxPost, MediaRow, NewMedia, PostRow } from "./types";
