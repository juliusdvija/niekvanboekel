import { createHash, timingSafeEqual } from "crypto";
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { getInboxPosts } from "@/lib/db";
import { INBOX_TAG, deleteInboxPost } from "@/lib/inbox";
import { getRepoPosts } from "@/lib/memories";
import { deleteOrphanedBlobs } from "@/lib/uploads";

/**
 * The server half of scripts/sync.mjs, protected by SYNC_SECRET.
 *
 *   GET   everything in the inbox
 *   POST  empties the inbox of entries that are live from the repository
 */

function isAuthorized(request: Request): boolean {
  const secret = process.env.SYNC_SECRET;
  if (!secret) return false;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(
    hash(request.headers.get("authorization") ?? ""),
    hash(`Bearer ${secret}`)
  );
}

const unauthorized = () => NextResponse.json({ error: "Niet geautoriseerd." }, { status: 401 });

export async function GET(request: Request): Promise<NextResponse> {
  if (!isAuthorized(request)) return unauthorized();
  return NextResponse.json({ posts: await getInboxPosts() });
}

/**
 * Decides for itself what's safe to delete: only entries in the
 * memories.json this very deployment was built with. Until the new version
 * is live they simply count as pending.
 */
export async function POST(request: Request): Promise<NextResponse> {
  if (!isAuthorized(request)) return unauthorized();

  const live = new Set(getRepoPosts().map((post) => post.id));
  const posts = await getInboxPosts();
  const synced = posts.filter((post) => live.has(post.id));
  const pending = posts.filter((post) => !live.has(post.id));

  for (const post of synced) {
    await deleteInboxPost(post);
  }
  if (synced.length > 0) revalidateTag(INBOX_TAG, { expire: 0 });
  await deleteOrphanedBlobs(new Set(pending.flatMap((post) => post.media.map((m) => m.url))));

  return NextResponse.json({
    removed: synced.map((post) => post.id),
    pending: pending.map((post) => post.id),
  });
}
