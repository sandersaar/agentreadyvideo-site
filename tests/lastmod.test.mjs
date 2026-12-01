import test from "node:test";
import assert from "node:assert/strict";
import { resolveManifest, parseManifest, fetchPrevious, hashPage } from "../scripts/lastmod.mjs";
import { changedUrls, submit, KEY_PATH } from "../scripts/indexnow.mjs";

const NOW = "2026-12-01T10:00:00Z";
const seeds = { "/": "2026-09-24", "/faq": "2026-09-24" };

test("first deploy seeds dates and marks nothing changed", () => {
  const m = resolveManifest({ hashes: { "/": "a", "/faq": "b" }, seeds, now: NOW, commit: "abc" });
  assert.deepEqual(m.changed, []);
  assert.equal(m.pages["/"].lastmod, "2026-09-24T00:00:00Z");
  assert.equal(m.commit, "abc");
});

test("same hash keeps the old date, new hash gets build time", () => {
  const previous = parseManifest({ version: 1, pages: { "/": { hash: "a", lastmod: "2026-09-24T00:00:00Z" }, "/faq": { hash: "b", lastmod: "2026-09-24T00:00:00Z" } } });
  const m = resolveManifest({ hashes: { "/": "a", "/faq": "c", "/new": "d" }, seeds: { ...seeds, "/new": "2026-09-24" }, previous, now: NOW });
  assert.equal(m.pages["/"].lastmod, "2026-09-24T00:00:00Z");
  assert.equal(m.pages["/faq"].lastmod, NOW);
  assert.deepEqual(m.changed, ["/faq", "/new"]);
  assert.equal("commit" in m, false);
});

test("a malformed previous manifest throws", () => {
  assert.throws(() => parseManifest({ version: 2, pages: {} }));
  assert.throws(() => parseManifest({ version: 1, pages: { "/": { hash: "a", lastmod: "yesterday" } } }));
});

test("fetchPrevious: 404 is first deploy, other failures throw", async () => {
  assert.equal(await fetchPrevious("https://x.test", async () => ({ status: 404, ok: false })), undefined);
  await assert.rejects(fetchPrevious("https://x.test", async () => ({ status: 500, ok: false })));
  await assert.rejects(fetchPrevious("https://x.test", async () => { throw new Error("network"); }));
});

test("hashPage is stable", () => assert.equal(hashPage("x"), hashPage("x")));

const manifest = { version: 1, commit: "abc", pages: { "/": {}, "/faq": {} }, changed: ["/faq"] };

test("changedUrls builds absolute URLs and rejects unknown paths", () => {
  assert.deepEqual(changedUrls(manifest, "https://s.test"), ["https://s.test/faq"]);
  assert.throws(() => changedUrls({ ...manifest, changed: ["/nope"] }));
});

test("submit posts changed urls, and fails on a commit mismatch", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([String(url), init]);
    if (String(url).endsWith("sitemap-lastmod.json")) return { ok: true, json: async () => manifest };
    if (String(url).endsWith(KEY_PATH)) return { ok: true, text: async () => "c41380040f6b80cbaf6410656821db87\n" };
    return { ok: true, status: 200 };
  };
  const r = await submit({ origin: "https://s.test", expectedCommit: "abc", fetchImpl });
  assert.equal(r.state, "submitted");
  const body = JSON.parse(calls.at(-1)[1].body);
  assert.deepEqual(body.urlList, ["https://s.test/faq"]);
  assert.equal(body.host, "s.test");
  await assert.rejects(submit({ origin: "https://s.test", expectedCommit: "zzz", fetchImpl }));
});
