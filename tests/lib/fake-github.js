// A fake GitHub for sync tests, copied from Cascade's tests/sync.test.js
// (commit 83102c5). It answers with real response bodies from
// tests/fixtures/github-*.json, records every request, and keeps the files.
import { SYNC_FILE_NAME } from "../../src/lib/config.js";
import { fixture } from "./helpers.js";

// Helpers ------------------------------------------------------------------------

export const b64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const x of bytes) bin += String.fromCharCode(x);
  return btoa(bin);
};
export const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

export const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

/**
 * A fake GitHub with one private repository. It records every request and
 * keeps one file. `failNext` makes the next matching request fail once.
 */
export function fakeGitHub({ isPrivate = true, token = "good-token", readOnly = false } = {}) {
  const gh = {
    /** Runs before the fake answers a PUT, as if something happened during the write. */
    onPut: null,
    file: null, // { text, sha }
    requests: [],
    shaCount: 0,
    failNext: null, // { method, status, body, before?: () => void }
    async fetch(url, init = {}) {
      const u = new URL(url);
      const method = init.method ?? "GET";
      const headers = new Headers(init.headers);
      gh.requests.push({ method, path: u.pathname, headers, body: init.body ? JSON.parse(init.body) : null });
      if (headers.get("Authorization") !== `Bearer ${token}`) return json(401, fixture("github-401"));
      if (gh.failNext && gh.failNext.method === method) {
        const f = gh.failNext;
        gh.failNext = null;
        f.before?.();
        return json(f.status, f.body ?? { message: "Conflict" });
      }
      if (u.pathname === "/repos/me/cards") {
        return json(200, { ...fixture("github-repo"), name: "cards", full_name: "me/cards", private: isPrivate });
      }
      const prefix = "/repos/me/cards/contents/";
      const path = decodeURIComponent(u.pathname.slice(prefix.length));
      if (u.pathname.startsWith(prefix) && path !== SYNC_FILE_NAME) return gh.other(method, path, init, readOnly);
      if (u.pathname !== `/repos/me/cards/contents/${SYNC_FILE_NAME}`) return json(404, fixture("github-contents-404"));
      if (method === "GET") {
        if (!gh.file) return json(404, fixture("github-contents-404"));
        if (headers.get("Accept") === "application/vnd.github.raw+json") {
          return new Response(gh.file.text, { status: 200 });
        }
        const big = gh.file.text.length > 1_000_000;
        return json(200, {
          ...fixture("github-contents"),
          name: SYNC_FILE_NAME,
          path: SYNC_FILE_NAME,
          sha: gh.file.sha,
          size: gh.file.text.length,
          encoding: big ? "none" : "base64",
          content: big ? "" : b64(gh.file.text).replace(/(.{60})/g, "$1\n"),
        });
      }
      if (method === "PUT") {
        if (gh.onPut) await gh.onPut();
        if (readOnly) return json(403, { message: "Resource not accessible by personal access token" });
        const body = JSON.parse(init.body);
        if ((gh.file?.sha ?? undefined) !== body.sha) return json(409, { message: "is at a different sha" });
        gh.put(unb64(body.content));
        return json(gh.file ? 200 : 201, { content: { ...fixture("github-contents"), sha: gh.file.sha }, commit: {} });
      }
      return json(404, fixture("github-contents-404"));
    },
    /** Files other than the sync file, by path. */
    files: new Map(),
    /** Answers for files other than the sync file, and for folders. */
    async other(method, path, init, ro) {
      const sample = fixture("github-dir")[0];
      if (method === "GET") {
        const f = gh.files.get(path);
        if (f) return json(200, { ...fixture("github-contents"), name: path.split("/").pop(), path, sha: f.sha, encoding: "base64", content: b64(f.text) });
        const inDir = [...gh.files.keys()].filter((k) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes("/"));
        if (!inDir.length) return json(404, fixture("github-contents-404"));
        return json(200, inDir.map((k) => ({ ...sample, name: k.split("/").pop(), path: k, sha: gh.files.get(k).sha, type: "file" })));
      }
      if (method === "PUT") {
        if (ro) return json(403, { message: "Resource not accessible by personal access token" });
        const body = JSON.parse(init.body);
        if ((gh.files.get(path)?.sha ?? undefined) !== body.sha) return json(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
        gh.files.set(path, { text: unb64(body.content), sha: `sha-${++gh.shaCount}` });
        return json(201, { content: { ...fixture("github-contents"), path, sha: gh.files.get(path).sha }, commit: {} });
      }
      return json(404, fixture("github-contents-404"));
    },
    /** Writes the file as another device would. */
    put(text) {
      gh.file = { text, sha: `sha-${++gh.shaCount}` };
    },
    remote() {
      return gh.file ? JSON.parse(gh.file.text) : null;
    },
    puts() {
      return gh.requests.filter((r) => r.method === "PUT").length;
    },
  };
  return gh;
}
