// Submits the pages whose content changed in the latest production deploy to IndexNow. The build
// publishes /sitemap-lastmod.json (scripts/lastmod.mjs) with a `changed` list. The key is public by
// protocol and is read from the live key file, so no secret is needed.
// Usage: EXPECTED_COMMIT=<sha> node scripts/indexnow.mjs
import { pathToFileURL } from "node:url";

export const ORIGIN = "https://agentreadyvideo.org";
export const ENDPOINT = "https://api.indexnow.org/indexnow";
export const KEY_PATH = "/c41380040f6b80cbaf6410656821db87.txt";

export function changedUrls(manifest, origin = ORIGIN) {
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.changed) || !manifest.pages || typeof manifest.pages !== "object") {
    throw new Error("sitemap-lastmod.json is not a version 1 manifest");
  }
  const urls = manifest.changed.map((path) => {
    if (typeof path !== "string" || !path.startsWith("/") || !(path in manifest.pages)) throw new Error(`changed path is not a listed page: ${path}`);
    return new URL(path, origin).toString();
  });
  return [...new Set(urls)];
}

export async function submit({ origin = ORIGIN, expectedCommit, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(new URL("/sitemap-lastmod.json", origin), { redirect: "error", headers: { "cache-control": "no-cache" } });
  if (!res.ok) throw new Error(`sitemap-lastmod.json answered ${res.status}`);
  const manifest = await res.json();
  if (expectedCommit && manifest.commit !== expectedCommit) {
    throw new Error(`live manifest commit ${manifest.commit} is not the deployed commit ${expectedCommit}`);
  }
  const urls = changedUrls(manifest, origin);
  if (!urls.length) return { state: "none", urls };
  const keyLocation = new URL(KEY_PATH, origin).toString();
  const keyRes = await fetchImpl(keyLocation, { redirect: "error" });
  const key = keyRes.ok ? (await keyRes.text()).trim() : "";
  if (!/^[a-f0-9]{32}$/.test(key)) throw new Error("the live IndexNow key file is missing or malformed");
  const post = await fetchImpl(ENDPOINT, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(origin).host, key, keyLocation, urlList: urls }),
  });
  if (!post.ok) throw new Error(`IndexNow answered ${post.status}`);
  return { state: "submitted", urls, status: post.status };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  submit({ expectedCommit: process.env.EXPECTED_COMMIT || undefined })
    .then((r) => console.log(JSON.stringify(r)))
    .catch((e) => { console.error(e.message); process.exitCode = 1; });
}
