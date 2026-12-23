import { MAX_FILE_BYTES, MAX_FILE_MB, kindForType } from "@/lib/uploadShared";

/**
 * Runs in the visitor's browser, before anything is uploaded: shrinks photos
 * and measures photos and videos. That keeps the free storage and transfer
 * limits far away, and means the server never has to download a file to know
 * its proportions. Re-encoding also strips the GPS location phones put in
 * their photos.
 */

const MAX_EDGE_PX = 2048;
const JPEG_QUALITY = 0.85;
const VIDEO_METADATA_TIMEOUT_MS = 8000;

export type PreparedFile = {
  file: File;
  kind: "image" | "video";
  width: number | null;
  height: number | null;
};

function assertSize(file: File): void {
  if (file.size > MAX_FILE_BYTES) {
    const size = Math.ceil(file.size / (1024 * 1024));
    throw new Error(
      `"${file.name}" is te groot (${size} MB). Een bestand mag maximaal ${MAX_FILE_MB} MB zijn.`
    );
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("unreadable image"));
    image.src = url;
  });
}

async function prepareImage(file: File): Promise<PreparedFile> {
  const url = URL.createObjectURL(file);
  try {
    let image: HTMLImageElement;
    try {
      image = await loadImage(url);
    } catch {
      throw new Error(
        `"${file.name}" kan niet worden gelezen. Sla de foto op als JPG en probeer het opnieuw.`
      );
    }

    // naturalWidth/-Height already take the photo's EXIF rotation into account.
    const { naturalWidth, naturalHeight } = image;

    // Redrawing a GIF would freeze it on its first frame.
    if (file.type === "image/gif") {
      assertSize(file);
      return { file, kind: "image", width: naturalWidth, height: naturalHeight };
    }

    const scale = Math.min(1, MAX_EDGE_PX / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("De foto kon niet worden verwerkt. Probeer het opnieuw.");
    // JPEG has no transparency; without this, transparent parts turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY)
    );
    if (!blob) throw new Error("De foto kon niet worden verwerkt. Probeer het opnieuw.");
    return {
      file: new File([blob], file.name, { type: "image/jpeg" }),
      kind: "image",
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Unmeasurable videos are fine: the page then falls back to a landscape shape. */
async function prepareVideo(file: File): Promise<PreparedFile> {
  assertSize(file);
  const url = URL.createObjectURL(file);
  try {
    const size = await new Promise<{ width: number; height: number } | null>((resolve) => {
      const video = document.createElement("video");
      const timeout = setTimeout(() => resolve(null), VIDEO_METADATA_TIMEOUT_MS);
      const finish = (result: { width: number; height: number } | null) => {
        clearTimeout(timeout);
        resolve(result);
      };
      video.preload = "metadata";
      video.muted = true;
      video.onloadedmetadata = () =>
        finish(
          video.videoWidth && video.videoHeight
            ? { width: video.videoWidth, height: video.videoHeight }
            : null
        );
      video.onerror = () => finish(null);
      video.src = url;
    });
    return { file, kind: "video", width: size?.width ?? null, height: size?.height ?? null };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareUpload(file: File): Promise<PreparedFile> {
  // Some systems report no type at all for HEIC photos.
  if (file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name)) {
    return prepareImage(file);
  }
  if (kindForType(file.type) === "video") return prepareVideo(file);
  throw new Error(`"${file.name}" is geen foto of video die we kunnen tonen.`);
}
