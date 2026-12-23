/**
 * Constants and pure helpers shared between server-only upload code
 * (lib/uploads.ts, the /api/blob-upload route) and the client upload form —
 * this file must stay free of Node built-ins so it can be bundled for the
 * browser.
 */

export const ALLOWED_TYPES: Record<string, "image" | "video"> = {
  // No HEIC: most browsers can't show it. The upload form turns it into a
  // JPEG first, on devices that can read it (see lib/prepareUpload.ts).
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/gif": "image",
  "video/mp4": "video",
  "video/quicktime": "video",
  "video/webm": "video",
};

export const ALLOWED_CONTENT_TYPES = Object.keys(ALLOWED_TYPES);

export const MAX_FILE_MB = 25;
export const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
export const MAX_FILES_PER_POST = 6;

/** Every upload goes in this Blob folder, so cleaning up never touches anything else in the store. */
export const INBOX_PREFIX = "inbox/";

export function kindForType(mimeType: string): "image" | "video" | undefined {
  return ALLOWED_TYPES[mimeType];
}

export function extensionFor(mimeType: string): string {
  switch (mimeType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "video/mp4":
      return "mp4";
    case "video/quicktime":
      return "mov";
    case "video/webm":
      return "webm";
    default:
      return "bin";
  }
}
