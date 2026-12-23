import { unstable_cache } from "next/cache";
import { getInboxPosts, removePost, resolveDatabaseUrl, type InboxPost } from "@/lib/db";
import { getRepoPosts, type PostWithMedia } from "@/lib/memories";
import { deleteUploadedFile, isBlobConfigured } from "@/lib/uploads";

/** Expire this whenever an entry is added or removed. */
export const INBOX_TAG = "inbox";

/**
 * Sharing needs both a database and a Blob store in production. Locally
 * there's always SQLite and the disk.
 */
export function isSharingOpen(): boolean {
  if (!process.env.VERCEL) return true;
  return Boolean(resolveDatabaseUrl()) && isBlobConfigured();
}

/**
 * Cached so visitors don't each wake the database, which the free plan
 * allows only a limited number of hours per month.
 */
const getCachedInboxPosts = unstable_cache(getInboxPosts, ["inbox-posts"], {
  tags: [INBOX_TAG],
  revalidate: 60 * 60,
});

/** Entries that aren't part of this deployment's memories.json yet. */
function withoutSynced(posts: InboxPost[]): InboxPost[] {
  const synced = new Set(getRepoPosts().map((post) => post.id));
  return posts.filter((post) => !synced.has(post.id));
}

export async function getUnsyncedPosts(): Promise<InboxPost[]> {
  return withoutSynced(await getInboxPosts());
}

/**
 * Everything on the homepage: the repository's memories plus the inbox. If
 * the inbox can't be reached (a free-plan limit, an outage) the site simply
 * carries on with what's in the repository.
 */
export async function getAllPosts(): Promise<PostWithMedia[]> {
  let inbox: InboxPost[] = [];
  if (isSharingOpen()) {
    try {
      inbox = withoutSynced(await getCachedInboxPosts());
    } catch (error) {
      console.error("Inbox niet bereikbaar, alleen de vaste herinneringen getoond:", error);
    }
  }
  return [...inbox, ...getRepoPosts()];
}

/** Files first: if that fails the entry stays, so it can be tried again. */
export async function deleteInboxPost(post: InboxPost): Promise<void> {
  for (const media of post.media) {
    await deleteUploadedFile(media.url);
  }
  await removePost(post.id);
}
