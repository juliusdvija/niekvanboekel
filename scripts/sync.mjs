/**
 * npm run sync — moves new entries from the website's inbox (Vercel) into
 * this repository:
 *
 *   1. download the new entries and their photos/videos;
 *   2. add them to content/memories.json, commit and push;
 *   3. wait until Vercel has put that version live, and have the site empty
 *      its inbox. The site only deletes what it can see is live, so stopping
 *      halfway is always safe: just run the command again.
 *
 * Needs SYNC_SECRET in .env.local (the same value as in Vercel).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const JSON_FILE = "content/memories.json";
const MEDIA_DIR = "public/memories";
const BRANCH = "main";
const POLL_MS = 10_000;
const EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

process.chdir(ROOT);
if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");

// The "www" matters: redirects drop the Authorization header.
const SITE_URL = (process.env.SYNC_SITE_URL ?? "https://www.niekvanboekel.nl").replace(/\/$/, "");
const WAIT_MINUTES = Number(process.env.SYNC_WAIT_MINUTES ?? 10);

class SyncError extends Error {}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const lines = (text) => text.split("\n").filter(Boolean);
const isSyncPath = (file) => file === JSON_FILE || file.startsWith(`${MEDIA_DIR}/`);

async function callSite(method) {
  let response;
  try {
    response = await fetch(`${SITE_URL}/api/sync`, {
      method,
      headers: { authorization: `Bearer ${process.env.SYNC_SECRET}` },
    });
  } catch {
    throw new SyncError(`${SITE_URL} is niet bereikbaar.`);
  }
  if (response.status === 401) {
    throw new SyncError("De site weigert SYNC_SECRET. Staat in Vercel dezelfde waarde als in .env.local?");
  }
  if (response.status === 404) {
    throw new SyncError("De site kent /api/sync nog niet. Zet eerst de nieuwe versie live.");
  }
  if (!response.ok) throw new SyncError(`De site gaf een fout (${response.status}).`);
  return response.json();
}

/** Makes sure that pushing publishes the new memories and nothing else. */
function prepareRepository() {
  if (git("branch", "--show-current") !== BRANCH) {
    throw new SyncError(`Ga eerst naar de branch "${BRANCH}".`);
  }
  if (lines(git("diff", "--name-only", "HEAD", "--", JSON_FILE)).length > 0) {
    throw new SyncError(`${JSON_FILE} heeft wijzigingen die nog niet gecommit zijn. Commit die eerst.`);
  }
  git("fetch", "--quiet", "origin", BRANCH);
  try {
    git("merge", "--quiet", "--ff-only", `origin/${BRANCH}`);
  } catch {
    throw new SyncError("Deze map en GitHub lopen uiteen. Werk ze eerst bij met git pull.");
  }
  const unpushed = lines(git("diff", "--name-only", `origin/${BRANCH}`, "HEAD"));
  if (!unpushed.every(isSyncPath)) {
    throw new SyncError("Er staan nog andere commits klaar die niet gepusht zijn. Push die eerst zelf.");
  }
}

async function download(post, media) {
  const extension = EXTENSIONS[media.mime_type];
  if (!extension || !/^[\w-]+$/.test(media.id)) {
    throw new SyncError(`Onbekend bestand bij herinnering ${post.id}.`);
  }
  const response = await fetch(new URL(media.url, SITE_URL));
  if (!response.ok) throw new SyncError(`Kon ${media.url} niet downloaden (${response.status}).`);
  const data = Buffer.from(await response.arrayBuffer());
  const expected = Number(response.headers.get("content-length"));
  if (data.length === 0 || (expected && !response.headers.get("content-encoding") && expected !== data.length)) {
    throw new SyncError(`${media.url} is niet volledig gedownload.`);
  }
  const file = `${MEDIA_DIR}/${media.id}.${extension}`;
  fs.writeFileSync(file, data);
  return {
    file,
    entry: { url: `/memories/${media.id}.${extension}`, kind: media.kind, width: media.width, height: media.height },
  };
}

/** The live site can't measure photos itself, so each one needs its size in the JSON. */
async function addMissingDimensions(memories) {
  let added = 0;
  for (const media of memories.flatMap((memory) => memory.media)) {
    if (media.kind !== "image" || (media.width && media.height)) continue;
    try {
      const { autoOrient } = await sharp(path.join("public", media.url)).metadata();
      media.width = autoOrient.width;
      media.height = autoOrient.height;
      added++;
    } catch {
      console.warn(`  Let op: ${media.url} kan niet worden gelezen.`);
    }
  }
  return added;
}

async function main() {
  if (!process.env.SYNC_SECRET) throw new SyncError("SYNC_SECRET ontbreekt in .env.local.");
  prepareRepository();

  const memories = JSON.parse(fs.readFileSync(JSON_FILE, "utf8"));
  const known = new Set(memories.map((memory) => memory.id).filter(Boolean));
  const { posts } = await callSite("GET");
  const fresh = posts.filter((post) => !known.has(post.id));
  console.log(`${fresh.length} nieuwe herinnering(en) op de site.`);

  const files = [];
  const downloaded = [];
  for (const post of fresh) {
    const media = [];
    for (const item of post.media) {
      const { file, entry } = await download(post, item);
      files.push(file);
      media.push(entry);
    }
    downloaded.push({
      id: post.id,
      author_name: post.author_name,
      body: post.body,
      created_at: post.created_at,
      media,
    });
    console.log(`  Gedownload: ${post.author_name || "Anoniem"}, ${media.length} bestand(en)`);
  }

  // Something may have been deleted via /beheer while we were downloading.
  const remaining = fresh.length > 0 ? (await callSite("GET")).posts : [];
  const stillThere = new Set(remaining.map((post) => post.id));
  const added = downloaded.filter((memory) => stillThere.has(memory.id));
  const wanted = new Set(added.flatMap((memory) => memory.media.map((media) => `public${media.url}`)));
  for (const file of files) if (!wanted.has(file)) fs.rmSync(file);

  const result = [...added, ...memories];
  const measured = await addMissingDimensions(result);
  if (added.length > 0 || measured > 0) {
    fs.writeFileSync(JSON_FILE, JSON.stringify(result, null, 2));
    const paths = [JSON_FILE, ...wanted];
    git("add", "--", ...paths);
    const message =
      added.length > 0 ? `Add ${added.length} shared memories from the site` : "Add missing photo dimensions";
    git("commit", "--quiet", "-m", message, "--", ...paths);
  }
  if (git("rev-list", "--count", `origin/${BRANCH}..HEAD`) !== "0") {
    console.log("Publiceren...");
    git("push", "--quiet", "origin", BRANCH);
  }

  const ours = new Set(result.map((memory) => memory.id).filter(Boolean));
  const deadline = Date.now() + WAIT_MINUTES * 60_000;
  let announced = false;
  for (;;) {
    const { pending } = await callSite("POST");
    if (!pending.some((id) => ours.has(id))) break;
    if (Date.now() > deadline) {
      throw new SyncError(
        "De nieuwe versie staat nog niet live. Er is niets kwijt: kijk in Vercel of de deploy gelukt is en draai dit daarna opnieuw."
      );
    }
    if (!announced) console.log("Wachten tot de nieuwe versie live staat...");
    announced = true;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  console.log("Klaar: alles staat in het project en de tijdelijke opslag is opgeruimd.");
}

main().catch((error) => {
  console.error(error instanceof SyncError ? `\nGestopt: ${error.message}` : error);
  process.exitCode = 1;
});
