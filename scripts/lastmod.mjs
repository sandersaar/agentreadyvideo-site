// Truthful sitemap lastmod. A page's lastmod moves only when its rendered output changes, never on a
// plain rebuild: search engines ignore a lastmod that is always new. The build hashes each page and
// compares it with the manifest the previous production deploy published at /sitemap-lastmod.json.
// Same hash keeps the old date. A new hash gets the build time. With no previous manifest (first
// deploy) every page keeps its seeded date and nothing counts as changed.
import { createHash } from "node:crypto";

export const MANIFEST_PATH = "/sitemap-lastmod.json";
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

export const hashPage = (html) => createHash("sha256").update(html).digest("hex");

/** Seeds use midnight UTC of the page's editorial date, so the manifest holds one format. */
export const seedInstant = (date) => `${date}T00:00:00Z`;

export const toInstant = (date) => date.toISOString().replace(/\.\d{3}Z$/, "Z");

/** Reads a published manifest. Anything malformed throws: dates must never reset silently. */
export function parseManifest(value) {
  if (!value || typeof value !== "object" || value.version !== 1 || !value.pages || typeof value.pages !== "object") {
    throw new Error("previous sitemap-lastmod.json is not a version 1 manifest");
  }
  const pages = {};
  for (const [path, entry] of Object.entries(value.pages)) {
    if (!entry || typeof entry.hash !== "string" || !entry.hash || !INSTANT.test(entry.lastmod ?? "")) {
      throw new Error(`previous sitemap-lastmod.json has a malformed entry for ${path}`);
    }
    pages[path] = { hash: entry.hash, lastmod: entry.lastmod };
  }
  return { version: 1, pages, changed: [] };
}

/**
 * hashes: {path: hash}. seeds: {path: YYYY-MM-DD}. previous: parsed manifest or undefined (first deploy).
 * now: YYYY-MM-DDTHH:MM:SSZ.
 */
export function resolveManifest({ hashes, seeds, previous, now, commit }) {
  if (!INSTANT.test(now)) throw new Error(`now must be YYYY-MM-DDTHH:MM:SSZ, got ${now}`);
  const pages = {};
  const changed = [];
  for (const [path, hash] of Object.entries(hashes)) {
    const before = previous?.pages[path];
    if (!previous) {
      pages[path] = { hash, lastmod: seedInstant(seeds[path]) };
    } else if (before && before.hash === hash) {
      pages[path] = before;
    } else {
      pages[path] = { hash, lastmod: now };
      changed.push(path);
    }
  }
  return { version: 1, ...(commit ? { commit } : {}), pages, changed };
}

/** Fetches the live manifest. 404 means first deploy (undefined). Any other failure throws. */
export async function fetchPrevious(origin, fetchImpl = fetch) {
  const res = await fetchImpl(new URL(MANIFEST_PATH, origin), { redirect: "error", headers: { "cache-control": "no-cache" } });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`previous sitemap-lastmod.json answered ${res.status}`);
  return parseManifest(await res.json());
}
