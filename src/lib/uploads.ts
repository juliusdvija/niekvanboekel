import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { del, list } from "@vercel/blob";
import {
  ALLOWED_TYPES,
  INBOX_PREFIX,
  MAX_FILE_BYTES,
  MAX_FILE_MB,
  extensionFor,
} from "@/lib/uploadShared";

export class UploadError extends Error {}

/**
 * Vercel Blob is available either via a static BLOB_READ_WRITE_TOKEN, or
 * (the current default when a Blob store is attached from the dashboard)
 * via BLOB_STORE_ID plus an OIDC token Vercel injects automatically at
 * runtime — the @vercel/blob SDK picks whichever is present on its own.
 */
export function isBlobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

/**
 * Whether a URL points at an upload in our own store. The browser reports
 * these URLs itself, so without this check anyone could have files from
 * elsewhere shown on the page and synced into the repository.
 */
export function isInboxBlobUrl(raw: string): boolean {
  const storeId =
    process.env.BLOB_STORE_ID?.replace(/^store_/, "") ??
    process.env.BLOB_READ_WRITE_TOKEN?.split("_")[3];
  if (!storeId) return false;
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      url.host === `${storeId.toLowerCase()}.public.blob.vercel-storage.com` &&
      /^\/inbox\/[\w-]+\.[a-z0-9]+$/.test(url.pathname) &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

/** Local development only: in production the browser uploads straight to Blob. */
export async function saveLocalUpload(file: File): Promise<string> {
  if (!ALLOWED_TYPES[file.type]) {
    throw new UploadError(`Bestandstype niet ondersteund: ${file.type || "onbekend"}`);
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new UploadError(`Bestand is te groot (max ${MAX_FILE_MB}MB): ${file.name}`);
  }
  const uploadDir = path.join(process.cwd(), "public", "uploads");
  await fs.promises.mkdir(uploadDir, { recursive: true });
  const fileName = `${randomUUID()}.${extensionFor(file.type)}`;
  await fs.promises.writeFile(
    path.join(uploadDir, fileName),
    Buffer.from(await file.arrayBuffer())
  );
  return `/uploads/${fileName}`;
}

export async function deleteUploadedFile(url: string): Promise<void> {
  if (url.startsWith("http")) {
    await del(url);
    return;
  }
  const target = path.join(process.cwd(), "public", "uploads", path.basename(url));
  await fs.promises.rm(target, { force: true });
}

const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes uploads that never became an entry, e.g. because someone closed
 * the page halfway. Recent ones are left alone: their entry may still follow.
 */
export async function deleteOrphanedBlobs(usedUrls: Set<string>): Promise<void> {
  if (!isBlobConfigured()) return;
  const { blobs } = await list({ prefix: INBOX_PREFIX });
  const usedPaths = new Set([...usedUrls].map((url) => new URL(url).pathname));
  const orphans = blobs.filter(
    (blob) =>
      !usedPaths.has(new URL(blob.url).pathname) && Date.now() - blob.uploadedAt.getTime() > ORPHAN_AGE_MS
  );
  if (orphans.length > 0) await del(orphans.map((blob) => blob.url));
}
