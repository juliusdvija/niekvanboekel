"use server";

import { updateTag } from "next/cache";
import { createPost, type NewMedia } from "@/lib/db";
import { INBOX_TAG, isSharingOpen } from "@/lib/inbox";
import { UploadError, isBlobConfigured, isInboxBlobUrl, saveLocalUpload } from "@/lib/uploads";
import { ALLOWED_TYPES, MAX_FILES_PER_POST } from "@/lib/uploadShared";

export type SubmitState = {
  status: "idle" | "success" | "error";
  message?: string;
};

const MAX_BODY_LENGTH = 4000;
const MAX_NAME_LENGTH = 80;
const GENERIC_ERROR = "Er ging iets mis bij het opslaan. Probeer het opnieuw.";

type MediaInfo = { url?: string; mimeType: string; width: number | null; height: number | null };

/** Odd proportions would wreck the layout for everyone, so those count as unknown. */
function parseDimensions(width: unknown, height: unknown): Pick<MediaInfo, "width" | "height"> {
  if (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    (width as number) > 0 &&
    (height as number) > 0 &&
    (width as number) <= 20000 &&
    (height as number) <= 20000 &&
    (width as number) / (height as number) <= 8 &&
    (height as number) / (width as number) <= 8
  ) {
    return { width: width as number, height: height as number };
  }
  return { width: null, height: null };
}

/**
 * The browser describes its own uploads here (see components/UploadForm.tsx),
 * so this is fully client-controlled input and needs its own validation
 * before we trust it enough to store.
 */
function parseMediaInfo(raw: FormDataEntryValue | null): MediaInfo[] | null {
  if (typeof raw !== "string" || raw === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;

  const result: MediaInfo[] = [];
  for (const item of parsed as unknown[]) {
    if (typeof item !== "object" || item === null) return null;
    const { url, mimeType, width, height } = item as Record<string, unknown>;
    if (typeof mimeType !== "string" || !Object.hasOwn(ALLOWED_TYPES, mimeType)) return null;
    if (url !== undefined && (typeof url !== "string" || !isInboxBlobUrl(url))) return null;
    result.push({ url, mimeType, ...parseDimensions(width, height) });
  }
  return result;
}

export async function submitMemory(
  _prevState: SubmitState,
  formData: FormData
): Promise<SubmitState> {
  if (!isSharingOpen()) {
    return { status: "error", message: "Delen is op dit moment niet mogelijk." };
  }

  const authorName = String(formData.get("authorName") ?? "").trim().slice(0, MAX_NAME_LENGTH);
  const body = String(formData.get("body") ?? "").trim().slice(0, MAX_BODY_LENGTH);
  const info = parseMediaInfo(formData.get("mediaInfo"));
  // Only present locally; with Blob the files have already been uploaded.
  const files = isBlobConfigured()
    ? []
    : formData
        .getAll("files")
        .filter((entry): entry is File => entry instanceof File && entry.size > 0);

  if (info === null || (!isBlobConfigured() && files.length !== info.length)) {
    return { status: "error", message: GENERIC_ERROR };
  }
  if (!body && info.length === 0) {
    return { status: "error", message: "Voeg een tekstje toe, of minimaal één foto of video." };
  }
  if (info.length > MAX_FILES_PER_POST) {
    return {
      status: "error",
      message: `Je kan maximaal ${MAX_FILES_PER_POST} bestanden per keer delen.`,
    };
  }

  try {
    const media: NewMedia[] = [];
    for (const [index, item] of info.entries()) {
      const url = item.url ?? (files[index] && (await saveLocalUpload(files[index])));
      if (!url) return { status: "error", message: GENERIC_ERROR };
      media.push({ ...item, url, kind: ALLOWED_TYPES[item.mimeType] });
    }
    await createPost({ authorName: authorName || null, body: body || null, media });
  } catch (error) {
    if (error instanceof UploadError) {
      return { status: "error", message: error.message };
    }
    console.error("Kon herinnering niet opslaan:", error);
    return { status: "error", message: GENERIC_ERROR };
  }

  updateTag(INBOX_TAG);
  return {
    status: "success",
    message: "Bedankt voor het delen. Je herinnering staat direct op de pagina.",
  };
}
