import Link from "next/link";
import { getSiteConfig } from "@/lib/config";
import { isSharingOpen } from "@/lib/inbox";
import { isBlobConfigured } from "@/lib/uploads";
import { UploadForm } from "@/components/UploadForm";

export const dynamic = "force-dynamic";

export default function DeelPage() {
  const config = getSiteConfig();

  return (
    <main className="flex-1 px-6 py-16 sm:py-24">
      <div className="mx-auto max-w-lg">
        <Link href="/" className="text-sm text-muted hover:text-foreground">
          ← Terug
        </Link>

        <h1 className="mt-6 font-serif text-3xl text-foreground">
          Deel een herinnering aan {config.name}
        </h1>
        <p className="mt-3 text-sm text-muted">
          {isSharingOpen()
            ? "Je bericht komt direct op de pagina te staan."
            : "Delen is op dit moment niet mogelijk."}
        </p>

        {isSharingOpen() && (
          <div className="mt-10">
            <UploadForm blobEnabled={isBlobConfigured()} />
          </div>
        )}
      </div>
    </main>
  );
}
