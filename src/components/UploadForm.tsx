"use client";

import { useRef, useState } from "react";
import { uploadPresigned } from "@vercel/blob/client";
import { submitMemory, type SubmitState } from "@/app/deel/actions";
import { prepareUpload } from "@/lib/prepareUpload";
import {
  INBOX_PREFIX,
  MAX_FILES_PER_POST,
  MAX_FILE_MB,
  extensionFor,
} from "@/lib/uploadShared";

const initialState: SubmitState = { status: "idle" };

export function UploadForm({ blobEnabled }: { blobEnabled: boolean }) {
  const [state, setState] = useState<SubmitState>(initialState);
  const [previews, setPreviews] = useState<{ url: string; isVideo: boolean }[]>([]);
  const [uploadStatus, setUploadStatus] = useState<{ busy: boolean; error?: string }>({
    busy: false,
  });
  // Belt-and-suspenders against double submits: disabling the button via
  // React state still leaves a brief window — between the click and the
  // re-render that actually sets the disabled attribute — where a fast
  // double-tap fires the handler twice. This ref is checked synchronously,
  // before any state update or async work, so it closes that gap.
  const isSubmittingRef = useRef(false);

  function handleFilesChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    previews.forEach((p) => URL.revokeObjectURL(p.url));
    setPreviews(
      files.map((file) => ({
        url: URL.createObjectURL(file),
        isVideo: file.type.startsWith("video/"),
      }))
    );
  }

  if (state.status === "success") {
    return (
      <div className="rounded-2xl bg-surface p-8 text-center ring-1 ring-border">
        <p className="font-serif text-xl text-foreground">Bedankt.</p>
        <p className="mt-2 text-sm text-muted">{state.message}</p>
      </div>
    );
  }

  return (
    <form
      // onSubmit rather than a form action: React clears the form after an
      // action, also when it failed, and nobody should lose what they wrote
      // because a video turned out to be too big.
      onSubmit={async (event) => {
        event.preventDefault();
        if (isSubmittingRef.current) return;
        isSubmittingRef.current = true;
        const formData = new FormData(event.currentTarget);

        try {
          setState(initialState);
          setUploadStatus({ busy: true });

          const files = formData
            .getAll("files")
            .filter((entry): entry is File => entry instanceof File && entry.size > 0);
          formData.delete("files");

          if (files.length > MAX_FILES_PER_POST) {
            setUploadStatus({
              busy: false,
              error: `Je kan maximaal ${MAX_FILES_PER_POST} bestanden per keer delen.`,
            });
            return;
          }

          if (files.length > 0) {
            try {
              // Prepare everything first, so an unusable file is reported
              // before anything has been uploaded.
              const prepared = [];
              for (const file of files) prepared.push(await prepareUpload(file));

              const mediaInfo = [];
              for (const { file, width, height } of prepared) {
                let url: string | undefined;
                if (blobEnabled) {
                  // Straight from the browser to Vercel Blob — server actions
                  // on Vercel cap request bodies at ~4.5MB. Only the resulting
                  // URLs travel through the server action below.
                  const pathname = `${INBOX_PREFIX}${crypto.randomUUID()}.${extensionFor(file.type)}`;
                  const blob = await uploadPresigned(pathname, file, {
                    access: "public",
                    handleUploadUrl: "/api/blob-upload",
                    contentType: file.type,
                  });
                  url = blob.url;
                } else {
                  formData.append("files", file);
                }
                mediaInfo.push({ url, mimeType: file.type, width, height });
              }
              formData.set("mediaInfo", JSON.stringify(mediaInfo));
            } catch (error) {
              setUploadStatus({
                busy: false,
                error:
                  error instanceof Error
                    ? error.message
                    : "Uploaden is niet gelukt. Probeer het opnieuw.",
              });
              return;
            }
          }

          const result = await submitMemory(initialState, formData);
          setUploadStatus({ busy: false });
          setState(result);
          if (result.status === "success") {
            previews.forEach((p) => URL.revokeObjectURL(p.url));
            setPreviews([]);
          }
        } catch {
          setUploadStatus({
            busy: false,
            error: "Versturen is niet gelukt. Controleer je verbinding en probeer het opnieuw.",
          });
        } finally {
          isSubmittingRef.current = false;
        }
      }}
      className="space-y-6"
    >
      <div>
        <label htmlFor="authorName" className="block text-sm font-medium text-foreground">
          Naam <span className="text-muted font-normal">(optioneel)</span>
        </label>
        <input
          id="authorName"
          name="authorName"
          type="text"
          maxLength={80}
          className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none focus:ring-2 focus:ring-accent"
          placeholder="Jouw naam"
        />
      </div>

      <div>
        <label htmlFor="body" className="block text-sm font-medium text-foreground">
          Jouw herinnering
        </label>
        <textarea
          id="body"
          name="body"
          rows={6}
          maxLength={4000}
          className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none focus:ring-2 focus:ring-accent"
          placeholder="Deel een herinnering, gedachte of foto..."
        />
      </div>

      <div>
        <label htmlFor="files" className="block text-sm font-medium text-foreground">
          Foto&apos;s of video&apos;s <span className="text-muted font-normal">(optioneel, max {MAX_FILES_PER_POST}, video&apos;s tot{" "}
            {MAX_FILE_MB} MB)</span>
        </label>
        <input
          id="files"
          name="files"
          type="file"
          accept="image/*,video/*"
          multiple
          onChange={handleFilesChange}
          className="mt-1.5 w-full text-sm text-muted file:mr-4 file:rounded-full file:border-0 file:bg-accent file:px-4 file:py-2 file:text-sm file:font-medium file:text-accent-foreground file:cursor-pointer"
        />
        {previews.length > 0 && (
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {previews.map((preview, index) =>
              preview.isVideo ? (
                <video
                  key={index}
                  src={preview.url}
                  className="h-24 w-full rounded-lg object-cover"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={index}
                  src={preview.url}
                  alt=""
                  className="h-24 w-full rounded-lg object-cover"
                />
              )
            )}
          </div>
        )}
      </div>

      {(state.status === "error" || uploadStatus.error) && (
        <p className="text-sm text-red-600">{uploadStatus.error ?? state.message}</p>
      )}

      <button
        type="submit"
        disabled={uploadStatus.busy}
        className="w-full rounded-full bg-accent px-6 py-3 text-sm font-medium text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-60"
      >
        {uploadStatus.busy ? "Bezig met versturen..." : "Herinnering delen"}
      </button>
    </form>
  );
}
