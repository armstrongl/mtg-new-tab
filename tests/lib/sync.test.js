// Cascade's tests/sync.test.js (commit 83102c5): deletion markers, backup
// schema 3, the GitHub client, and the sync merge. The tests of the full
// sync cycle use Cascade's storage, so tests/ext/sync.test.js runs the same
// cycle with the extension's store instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_ID, APP_NAME, BACKUP_SCHEMA_VERSION, DELETION_KEEP_DAYS, GITHUB_BACKUP_DIR, READABLE_BACKUP_VERSIONS, SYNC_FILE_NAME,
} from "../../src/lib/config.js";
import { cleanSettings, defaultSettings, makeBackup, mergeData, replaceData, validateBackup } from "../../src/lib/export.js";
import { createList, renameList } from "../../src/lib/lists.js";
import { createGitHub, GitHubError } from "../../src/lib/github.js";
import {
  backupFiles, backupTime, githubBackupPath, mergeForSync, parseRepo, parseSyncFile, syncErrorText, syncFileFrom, syncFileText, tokenUrl,
} from "../../src/lib/sync.js";
import { fakeClock, fixture } from "./helpers.js";
import { b64, fakeGitHub, json, unb64 } from "./fake-github.js";


// Backup schema 3 and deletion markers ------------------------------------------

test("backups are schema 3 and carry deletion markers", () => {
  assert.equal(BACKUP_SCHEMA_VERSION, 3);
  assert.deepEqual(READABLE_BACKUP_VERSIONS, [1, 2, 3]);
  const marker = { id: "x", kind: "list", deletedAt: "2026-02-01T00:00:00.000Z" };
  const b = makeBackup({ lists: [], presets: [], history: [], settings: defaultSettings(), deletions: [marker] }, "2026-02-02T00:00:00.000Z");
  assert.equal(b.schemaVersion, 3);
  assert.deepEqual(b.deletions, [marker]);
  assert.equal(validateBackup(JSON.parse(JSON.stringify(b))).ok, true);
});

test("schema 2 backups without deletion markers still import", () => {
  const clock = fakeClock();
  const old = {
    app: APP_ID, schemaVersion: 2, exportedAt: clock.now(),
    lists: [createList("Old", "collection", clock)], presets: [], history: [], settings: defaultSettings(),
  };
  const r = validateBackup(old);
  assert.equal(r.ok, true);
  assert.deepEqual(replaceData(r.backup).deletions, []);
  const merged = mergeData({ lists: [], presets: [], history: [], settings: defaultSettings(), deletions: [] }, r.backup);
  assert.deepEqual(merged.lists.map((l) => l.name), ["Old"]);
  assert.deepEqual(merged.deletions, []);
});

test("a schema 3 backup needs a valid deletions list", () => {
  const base = { app: APP_ID, schemaVersion: 3, exportedAt: "2026-02-02T00:00:00.000Z", lists: [], presets: [], history: [], settings: {} };
  assert.equal(validateBackup(base).ok, false);
  assert.equal(validateBackup({ ...base, deletions: [{ id: "x", kind: "card", deletedAt: "2026-02-01T00:00:00.000Z" }] }).ok, false);
  assert.equal(validateBackup({ ...base, deletions: [{ id: "x", kind: "list", deletedAt: "soon" }] }).ok, false);
  assert.equal(validateBackup({ ...base, deletions: [{ id: "x", kind: "preset", deletedAt: "2026-02-01T00:00:00.000Z" }] }).ok, true);
});

test("merge removes items deleted after their last change, and keeps items changed after", () => {
  const clock = fakeClock();
  const gone = createList("Gone", "collection", clock);
  const back = createList("Back", "collection", clock);
  const current = { lists: [gone, back], presets: [], history: [], settings: defaultSettings(), deletions: [] };
  const goneMarker = { id: gone.id, kind: "list", deletedAt: clock.now() };
  const backMarker = { id: back.id, kind: "list", deletedAt: clock.now() };
  const backAgain = renameList(back, "Back again", clock); // Changed after the delete.
  const incoming = {
    app: APP_ID, schemaVersion: 3, exportedAt: clock.now(),
    lists: [backAgain], presets: [], history: [], settings: defaultSettings(), deletions: [goneMarker, backMarker],
  };
  const merged = mergeData(current, incoming);
  assert.deepEqual(merged.lists.map((l) => l.name), ["Back again"]);
  assert.deepEqual(merged.deletions.map((d) => d.id), [gone.id]);
});

test("settings keep the date of the last synced settings change", () => {
  assert.equal(cleanSettings({ syncSettingsAt: "2026-02-01T00:00:00.000Z" }).syncSettingsAt, "2026-02-01T00:00:00.000Z");
  assert.equal(cleanSettings({ syncSettingsAt: "later" }).syncSettingsAt, null);
  assert.equal(defaultSettings().syncSettingsAt, null);
});

// Pure sync helpers --------------------------------------------------------------

test("parseRepo reads account/name and GitHub links", () => {
  assert.deepEqual(parseRepo("me/cards"), { owner: "me", repo: "cards" });
  assert.deepEqual(parseRepo(" https://github.com/me/cards.git "), { owner: "me", repo: "cards" });
  assert.deepEqual(parseRepo("github.com/me/my.cards-1/"), { owner: "me", repo: "my.cards-1" });
  assert.equal(parseRepo("cards"), null);
  assert.equal(parseRepo("me/cards/extra"), null);
  assert.equal(parseRepo("me/ca rds"), null);
});

test("the token link asks for Contents write on the repository's account", () => {
  const u = new URL(tokenUrl("me"));
  assert.equal(u.origin + u.pathname, "https://github.com/settings/personal-access-tokens/new");
  assert.equal(u.searchParams.get("contents"), "write");
  assert.equal(u.searchParams.get("target_name"), "me");
  assert.ok(u.searchParams.get("name").length <= 40);
});

test("the sync file is a schema 3 backup without history, with synced settings only", () => {
  const clock = fakeClock();
  const b = createList("B", "collection", clock);
  const a = createList("A", "collection", clock);
  const settings = { ...defaultSettings(), density: "nerd", lastUsedListId: a.id, lastBackupAt: clock.now() };
  const history = [{ id: "h", card: {}, query: "q", drawnAt: clock.now() }];
  const file = syncFileFrom({ lists: [b, a], presets: [], history, settings, deletions: [] }, clock.now());
  assert.equal(file.schemaVersion, 3);
  assert.deepEqual(file.history, []);
  assert.deepEqual(file.lists.map((l) => l.id), [a.id, b.id].sort());
  assert.equal(file.settings.density, "nerd");
  assert.equal(file.settings.lastUsedListId, null);
  assert.equal(file.settings.lastBackupAt, null);
  const parsed = parseSyncFile(syncFileText(file));
  assert.equal(parsed.ok, true);
  assert.equal(parseSyncFile("{not json").ok, false);
  assert.equal(parseSyncFile(JSON.stringify({ app: "other" })).ok, false);
});

test("mergeForSync takes newer synced settings, keeps device settings, and drops old markers", () => {
  const clock = fakeClock("2026-06-01T00:00:00.000Z");
  const now = "2026-06-01T00:10:00.000Z";
  const local = {
    lists: [], presets: [], history: [{ id: "h", card: {}, query: "q", drawnAt: now }],
    settings: { ...defaultSettings(), lastUsedListId: "mine", density: "comfortable", syncSettingsAt: "2026-05-01T00:00:00.000Z" },
    deletions: [{ id: "old", kind: "list", deletedAt: new Date(Date.parse(now) - (DELETION_KEEP_DAYS + 1) * 86400000).toISOString() }],
  };
  const remote = syncFileFrom({
    lists: [createList("R", "collection", clock)], presets: [], history: [],
    settings: { ...defaultSettings(), density: "nerd", browseSort: { order: "cmc", dir: "desc" }, syncSettingsAt: "2026-05-20T00:00:00.000Z" },
    deletions: [{ id: "new", kind: "list", deletedAt: now }],
  }, now);
  const m = mergeForSync(local, remote, now);
  assert.deepEqual(m.lists.map((l) => l.name), ["R"]);
  assert.equal(m.history.length, 1);
  assert.equal(m.settings.density, "nerd");
  assert.equal(m.settings.browseSort.order, "cmc");
  assert.equal(m.settings.lastUsedListId, "mine");
  assert.equal(m.settings.syncSettingsAt, "2026-05-20T00:00:00.000Z");
  assert.deepEqual(m.deletions.map((d) => d.id), ["new"]);
  // Older remote settings lose.
  const m2 = mergeForSync({ ...local, settings: { ...local.settings, syncSettingsAt: "2026-05-30T00:00:00.000Z" } }, remote, now);
  assert.equal(m2.settings.density, "comfortable");
});

test("every sync error has plain text", () => {
  for (const code of ["unauthorized", "forbidden", "not-found", "public-repo", "conflict", "rate-limited", "network", "server", "bad-file"]) {
    assert.match(syncErrorText(code), /^[A-Z].+\.$/, code);
  }
});

// GitHub client ------------------------------------------------------------------

test("readFile sends the token and GitHub's headers, and decodes the file", async () => {
  const calls = [];
  const gh = createGitHub({
    token: "tok",
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return json(200, fixture("github-contents"));
    },
  });
  const f = await gh.readFile("octocat", "Hello-World", "README");
  assert.equal(f.text, "Hello World!\n");
  assert.equal(f.sha, fixture("github-contents").sha);
  assert.equal(calls[0].url, "https://api.github.com/repos/octocat/Hello-World/contents/README");
  const h = new Headers(calls[0].init.headers);
  assert.equal(h.get("Authorization"), "Bearer tok");
  assert.equal(h.get("Accept"), "application/vnd.github+json");
  assert.equal(h.get("X-GitHub-Api-Version"), "2022-11-28");
  assert.equal(h.get("User-Agent"), null);
  assert.equal(calls[0].init.cache, "no-store");
});

test("readFile returns null for a missing file, and errors have codes", async () => {
  const reply = (status, body, headers) => createGitHub({ token: "t", fetchImpl: async () => json(status, body, headers) });
  assert.equal(await reply(404, fixture("github-contents-404")).readFile("a", "b", "c"), null);
  const code = async (p) => p.then(() => "none", (e) => (e instanceof GitHubError ? e.code : `not a GitHubError: ${e}`));
  assert.equal(await code(reply(401, fixture("github-401")).readFile("a", "b", "c")), "unauthorized");
  assert.equal(await code(reply(403, { message: "Resource not accessible by personal access token" }).readFile("a", "b", "c")), "forbidden");
  assert.equal(await code(reply(403, { message: "API rate limit exceeded" }, { "x-ratelimit-remaining": "0" }).readFile("a", "b", "c")), "rate-limited");
  assert.equal(await code(reply(429, {}).readFile("a", "b", "c")), "rate-limited");
  assert.equal(await code(reply(502, {}).readFile("a", "b", "c")), "server");
  assert.equal(await code(reply(404, fixture("github-contents-404")).getRepo("a", "b")), "not-found");
  const offline = createGitHub({ token: "t", fetchImpl: async () => { throw new TypeError("Failed to fetch"); } });
  assert.equal(await code(offline.readFile("a", "b", "c")), "network");
});

test("readFile asks for the raw file when GitHub leaves out a large file's content", async () => {
  const gh = fakeGitHub();
  gh.put(JSON.stringify({ big: "x".repeat(1_100_000) }));
  const client = createGitHub({ token: "good-token", fetchImpl: (u, i) => gh.fetch(u, i) });
  const f = await client.readFile("me", "cards", SYNC_FILE_NAME);
  assert.equal(JSON.parse(f.text).big.length, 1_100_000);
  assert.equal(f.sha, gh.file.sha);
});

test("writeFile sends UTF-8 base64 and the old sha, and a 409 is a conflict", async () => {
  const gh = fakeGitHub();
  const client = createGitHub({ token: "good-token", fetchImpl: (u, i) => gh.fetch(u, i) });
  const sha1 = await client.writeFile("me", "cards", SYNC_FILE_NAME, "Æther ✓\n", null, "Add file");
  assert.equal(gh.file.text, "Æther ✓\n");
  assert.equal(sha1, gh.file.sha);
  const put = gh.requests.at(-1);
  assert.equal(put.body.message, "Add file");
  assert.equal(put.body.sha, undefined);
  await client.writeFile("me", "cards", SYNC_FILE_NAME, "two", gh.file.sha, "Update");
  assert.equal(gh.file.text, "two");
  await assert.rejects(client.writeFile("me", "cards", SYNC_FILE_NAME, "three", "stale", "Update"), (e) => e.code === "conflict");
});


test("GitHub's other 403 and 422 answers get the right codes", async () => {
  const reply = (status, body, headers) => createGitHub({ token: "t", fetchImpl: async () => json(status, body, headers) });
  const code = async (p) => p.then(() => "none", (e) => e.code);
  assert.equal(await code(reply(403, { message: "You have exceeded a secondary rate limit" }, { "retry-after": "60" }).readFile("a", "b", "c")), "rate-limited");
  assert.equal(await code(reply(422, { message: "Invalid request.\n\n\"sha\" wasn't supplied." }).writeFile("a", "b", "c", "x", null, "m")), "conflict");
  assert.equal(await code(reply(422, { message: "Invalid request." }).writeFile("a", "b", "c", "x", null, "m")), "server");
});

// Backups on GitHub ----------------------------------------------------------------

test("a backup on GitHub goes in the backups folder, named for the date and time", () => {
  assert.equal(GITHUB_BACKUP_DIR, "backups");
  assert.equal(githubBackupPath("2026-11-12T14:03:22.456Z"), `backups/${APP_ID}-backup-2026-11-12-140322.json`);
});

test("backupFiles keeps JSON files, newest first, from a real folder listing", () => {
  const listing = [
    ...fixture("github-dir"),
    { ...fixture("github-dir")[0], name: `${APP_ID}-backup-2026-11-01-090000.json`, path: `backups/${APP_ID}-backup-2026-11-01-090000.json` },
    { ...fixture("github-dir")[0], name: `${APP_ID}-backup-2026-11-12-140322.json`, path: `backups/${APP_ID}-backup-2026-11-12-140322.json` },
    { ...fixture("github-dir")[0], name: "old.json", path: "backups/old.json", type: "dir" },
  ];
  assert.deepEqual(backupFiles(listing).map((f) => f.name), [
    `${APP_ID}-backup-2026-11-12-140322.json`,
    `${APP_ID}-backup-2026-11-01-090000.json`,
  ]);
  assert.equal(backupFiles(listing)[0].path, `backups/${APP_ID}-backup-2026-11-12-140322.json`);
});

test("listDir reads a real folder listing, and a missing folder is empty", async () => {
  const gh = createGitHub({
    token: "tok",
    fetchImpl: async (url) => (url.endsWith("/contents/backups")
      ? json(404, fixture("github-contents-404"))
      : json(200, fixture("github-dir"))),
  });
  assert.deepEqual((await gh.listDir("octocat", "Spoon-Knife", "")).map((f) => f.name), ["README.md", "index.html", "styles.css"]);
  assert.deepEqual(await gh.listDir("me", "cards", "backups"), []);
});

test("backupTime reads the time from a backup name, and backupFiles sorts by it", () => {
  assert.equal(backupTime(`${APP_ID}-backup-2026-11-12-140322.json`), "2026-11-12T14:03:22.000Z");
  assert.equal(backupTime("my-backup.json"), null);
  const f = (name) => ({ ...fixture("github-dir")[0], name, path: `backups/${name}` });
  assert.deepEqual(backupFiles([f("zzz.json"), f(`${APP_ID}-backup-2026-11-01-090000.json`), f(`${APP_ID}-backup-2026-11-12-140322.json`), f("aaa.json")])
    .map((x) => x.name), [`${APP_ID}-backup-2026-11-12-140322.json`, `${APP_ID}-backup-2026-11-01-090000.json`, "aaa.json", "zzz.json"]);
  assert.equal(backupFiles([f(`${APP_ID}-backup-2026-11-01-090000.json`)])[0].time, "2026-11-01T09:00:00.000Z");
});

