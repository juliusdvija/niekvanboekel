import fs from "fs";
import path from "path";

/**
 * The permanent home of every shared memory: content/memories.json, with its
 * photos and videos under public/memories. New entries arrive in the inbox
 * (lib/inbox.ts) and are moved here by `npm run sync`. To add or remove one
 * by hand, edit the file (and drop/delete the media file next to it).
 */

export type MemoryMedia = {
  /** Path under /public, e.g. "/memories/xxx.jpg", or a Blob URL while still in the inbox. */
  url: string;
  kind: "image" | "video";
  /** Filled in by `npm run sync`. */
  width?: number | null;
  height?: number | null;
};

export type Memory = {
  /** The inbox entry this came from; missing for older memories. */
  id?: string;
  author_name: string | null;
  body: string | null;
  created_at: string;
  media: MemoryMedia[];
};

export type PostWithMedia = Omit<Memory, "id" | "media"> & {
  id: string;
  media: (MemoryMedia & { id: string })[];
};

const MEMORIES_PATH = path.join(process.cwd(), "content", "memories.json");

export function getRepoPosts(): PostWithMedia[] {
  const memories = JSON.parse(fs.readFileSync(MEMORIES_PATH, "utf-8")) as Memory[];
  return memories.map((memory, index) => ({
    ...memory,
    id: memory.id ?? `memory-${index}`,
    media: memory.media.map((media) => ({ ...media, id: media.url })),
  }));
}
