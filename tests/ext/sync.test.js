// Cascade's sync cycle (src/lib/sync-cycle.js) run against the extension's
// store, with the scenarios from Cascade's tests/sync.test.js (commit
// 83102c5). Each "device" has its own chrome.storage area and talks to one
// shared fake GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { APP_ID, APP_NAME, SYNC_FILE_NAME } from "../../src/lib/config.js";
import { validateBackup } from "../../src/lib/export.js";
import { createGitHub } from "../../src/lib/github.js";
import { createList } from "../../src/lib/lists.js";
import { syncErrorText, syncFileFrom, syncFileText } from "../../src/lib/sync.js";
import { createSyncer } from "../../src/lib/sync-cycle.js";
import { createStore } from "../../src/ext/store.js";
import { fakeClock } from "../lib/helpers.js";
import { fakeGitHub, json } from "../lib/fake-github.js";
import { fakeArea } from "./fake-chrome.js";

/**
 * A device: the extension's store in its own storage area, and a syncer
 * that talks to the shared fake GitHub. importAll is Cascade's name for the
 * store's importBackup.
 */
function device(gh, clock, { wrap = (s) => s, onLocalChange } = {}) {
  const store = createStore(fakeArea(), clock);
  const storage = { ...store, importAll: store.importBackup };
  const syncer = createSyncer({
    storage: wrap(storage),
    clock,
    makeClient: (token) => createGitHub({ token, fetchImpl: (u, i) => gh.fetch(u, i) }),
    onLocalChange,
  });
  return { storage, syncer };
}

async function connected(gh, clock) {
  const d = device(gh, clock);
  const r = await d.syncer.connect({ owner: "me", repo: "cards", token: "good-token" });
  assert.equal(r.ok, true, JSON.stringify(r));
  return d;
}

const names = async (storage) => (await storage.getLists()).map((l) => l.name).sort();

test("connect refuses a public repository and a bad token, and changes no data", async () => {
  const clock = fakeClock();
  const pub = device(fakeGitHub({ isPrivate: false }), clock);
  const r1 = await pub.syncer.connect({ owner: "me", repo: "cards", token: "good-token" });
  assert.deepEqual(r1, { ok: false, error: "public-repo" });
  assert.equal(await pub.storage.getSyncState(), null);
  const gh = fakeGitHub();
  const d = device(gh, clock);
  await d.storage.saveList(createList("Mine", "collection", clock));
  const r2 = await d.syncer.connect({ owner: "me", repo: "cards", token: "wrong" });
  assert.deepEqual(r2, { ok: false, error: "unauthorized" });
  assert.equal(await d.storage.getSyncState(), null);
  assert.deepEqual(await names(d.storage), ["Mine"]);
  assert.equal(gh.puts(), 0);
});

test("the first sync writes the file to an empty repository", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = device(gh, clock);
  await d.storage.saveList(createList("Elves", "collection", clock));
  await d.syncer.connect({ owner: "me", repo: "cards", token: "good-token" });
  assert.deepEqual(gh.remote().lists.map((l) => l.name), ["Elves"]);
  const state = await d.storage.getSyncState();
  assert.equal(state.sha, gh.file.sha);
  assert.ok(state.lastSyncAt);
  assert.equal(state.lastError, null);
});

test("two devices end up with the same lists, and a delete reaches both", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const a = await connected(gh, clock);
  const b = await connected(gh, clock);
  const elves = createList("Elves", "collection", clock);
  await a.storage.saveList(elves);
  await a.syncer.syncNow();
  await b.storage.saveList(createList("Goblins", "deck", clock));
  const r = await b.syncer.syncNow();
  assert.equal(r.ok, true);
  assert.equal(r.changedLocal, true);
  assert.deepEqual(await names(b.storage), ["Elves", "Goblins"]);
  await a.syncer.syncNow();
  assert.deepEqual(await names(a.storage), ["Elves", "Goblins"]);
  await a.storage.deleteList(elves.id);
  await a.syncer.syncNow();
  await b.syncer.syncNow();
  assert.deepEqual(await names(b.storage), ["Goblins"]);
  assert.deepEqual(gh.remote().deletions.map((d) => d.id), [elves.id]);
});

test("a duplicated list syncs as a new list, and deleting the first list keeps the copy", async () => {
  const { duplicateList } = await import("../../src/lib/lists.js");
  const clock = fakeClock();
  const gh = fakeGitHub();
  const a = await connected(gh, clock);
  const b = await connected(gh, clock);
  const elves = createList("Elves", "deck", clock);
  await a.storage.saveList(elves);
  await a.syncer.syncNow();
  await b.syncer.syncNow();
  const copy = duplicateList(elves, clock);
  await a.storage.saveList(copy);
  await a.syncer.syncNow();
  await b.syncer.syncNow();
  assert.deepEqual(await names(b.storage), ["Elves", "Elves (copy)"]);
  assert.deepEqual(gh.remote().lists.map((l) => l.id).sort(), [copy.id, elves.id].sort());
  await a.storage.deleteList(elves.id);
  await a.syncer.syncNow();
  await b.syncer.syncNow();
  assert.deepEqual(await names(b.storage), ["Elves (copy)"]);
});

test("a sync with no changes doesn't write to GitHub", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = await connected(gh, clock);
  const before = gh.puts();
  const r = await d.syncer.syncNow();
  assert.equal(r.ok, true);
  assert.equal(r.changedLocal, false);
  assert.equal(gh.puts(), before);
});

test("when another device writes first, the sync reads again and keeps both changes", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const a = await connected(gh, clock);
  const b = await connected(gh, clock);
  await a.storage.saveList(createList("From A", "collection", clock));
  await b.storage.saveList(createList("From B", "collection", clock));
  const bText = syncFileText(syncFileFrom(await b.storage.exportAll(), clock.now()));
  // B writes between A's read and A's write, so A's write is refused.
  gh.failNext = { method: "PUT", status: 409, before: () => gh.put(bText) };
  const r = await a.syncer.syncNow();
  assert.equal(r.ok, true);
  assert.equal(gh.failNext, null);
  assert.deepEqual(gh.remote().lists.map((l) => l.name).sort(), ["From A", "From B"]);
  assert.deepEqual(await names(a.storage), ["From A", "From B"]);
});

test("a token that stops working is reported, and local data stays", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = await connected(gh, clock);
  await d.storage.saveSyncState({ ...(await d.storage.getSyncState()), token: "revoked" });
  await d.storage.saveList(createList("Keep me", "collection", clock));
  const r = await d.syncer.syncNow();
  assert.deepEqual(r, { ok: false, error: "unauthorized" });
  assert.equal((await d.storage.getSyncState()).lastError, "unauthorized");
  assert.deepEqual(await names(d.storage), ["Keep me"]);
});

test("a file on GitHub that isn't a valid sync file stops the sync without changes", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = await connected(gh, clock);
  gh.put("{ broken");
  const before = gh.puts();
  await d.storage.saveList(createList("Mine", "collection", clock));
  const r = await d.syncer.syncNow();
  assert.deepEqual(r, { ok: false, error: "bad-file" });
  assert.equal(gh.puts(), before);
  assert.deepEqual(await names(d.storage), ["Mine"]);
});

test("syncs started together run one at a time", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = await connected(gh, clock);
  let active = 0;
  let most = 0;
  const realFetch = gh.fetch;
  gh.fetch = async (u, i) => {
    active++;
    most = Math.max(most, active);
    await new Promise((r) => setTimeout(r, 5));
    try {
      return await realFetch(u, i);
    } finally {
      active--;
    }
  };
  await d.storage.saveList(createList("X", "collection", clock));
  const results = await Promise.all([d.syncer.syncNow(), d.syncer.syncNow(), d.syncer.syncNow()]);
  assert.ok(results.every((r) => r.ok));
  assert.equal(most, 1);
  assert.deepEqual(gh.remote().lists.map((l) => l.name), ["X"]);
});

// Fixes from the review --------------------------------------------------------

test("the app hears about changed data before the write to GitHub starts", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const events = [];
  const a = await connected(gh, clock);
  await a.storage.saveList(createList("From A", "collection", clock));
  await a.syncer.syncNow();
  const b = device(gh, clock, { onLocalChange: () => events.push(`local after ${gh.puts()} writes`) });
  await b.storage.saveList(createList("From B", "collection", clock));
  const before = gh.puts();
  await b.syncer.connect({ owner: "me", repo: "cards", token: "good-token" });
  assert.deepEqual(events, [`local after ${before} writes`]);
});

test("Disconnect during a write doesn't bring the token back", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = await connected(gh, clock);
  await d.storage.saveList(createList("X", "collection", clock));
  gh.onPut = () => d.syncer.disconnect();
  await d.syncer.syncNow();
  assert.equal(await d.storage.getSyncState(), null);
});

test("a list saved while a sync reads local data is kept, and history isn't rewritten", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const a = await connected(gh, clock);
  await a.storage.saveList(createList("Remote", "collection", clock));
  await a.syncer.syncNow();
  let once = false;
  const late = createList("Saved during sync", "collection", clock);
  const b = device(gh, clock, {
    wrap: (st) => ({
      ...st,
      async collect() {
        const r = await st.collect();
        if (!once) {
          once = true;
          await st.saveList(late);
          await st.addHistory({ name: "Late card" }, "q");
        }
        return r;
      },
    }),
  });
  const r = await b.syncer.connect({ owner: "me", repo: "cards", token: "good-token" });
  assert.equal(r.ok, true);
  assert.deepEqual(await names(b.storage), ["Remote", "Saved during sync"]);
  assert.deepEqual((await b.storage.getHistory()).map((h) => h.card.name), ["Late card"]);
  assert.ok(gh.remote().lists.some((l) => l.id === late.id));
});

test("Replace import while connected removes the other lists on GitHub too", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = await connected(gh, clock);
  const keep = createList("Keep", "collection", clock);
  await d.storage.saveList(keep);
  await d.storage.saveList(createList("Drop", "collection", clock));
  const backup = await d.storage.exportAll();
  backup.lists = backup.lists.filter((l) => l.id === keep.id);
  await d.syncer.syncNow();
  await d.storage.importAll(backup, "replace");
  await d.syncer.syncNow();
  assert.deepEqual(gh.remote().lists.map((l) => l.name), ["Keep"]);
  assert.deepEqual(await names(d.storage), ["Keep"]);
});

test("a token that can read but not write doesn't stay connected", async () => {
  const clock = fakeClock();
  const d = device(fakeGitHub({ readOnly: true }), clock);
  const r = await d.syncer.connect({ owner: "me", repo: "cards", token: "good-token" });
  assert.deepEqual(r, { ok: false, error: "forbidden" });
  assert.equal(await d.storage.getSyncState(), null);
});

test("a sync that throws doesn't block the next one", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  let fail = false;
  const d = device(gh, clock, {
    wrap: (st) => ({ ...st, async collect() { if (fail) { fail = false; throw new Error("storage broke"); } return st.collect(); } }),
  });
  await d.syncer.connect({ owner: "me", repo: "cards", token: "good-token" });
  fail = true;
  const r1 = await d.syncer.syncNow();
  assert.equal(r1.ok, false);
  const r2 = await d.syncer.syncNow();
  assert.equal(r2.ok, true);
});

test("export to GitHub writes a full backup with history and every setting, and never the token", async () => {
  const gh = fakeGitHub();
  const clock = fakeClock();
  const d = await connected(gh, clock);
  await d.storage.saveList(createList("Mine", "collection", clock));
  const before = gh.puts();
  const r = await d.syncer.exportBackup();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(gh.puts(), before + 1);
  assert.match(r.path, new RegExp(`^backups/${APP_ID}-backup-\\d{4}-\\d{2}-\\d{2}-\\d{6}\\.json$`));
  const text = gh.files.get(r.path).text;
  assert.ok(!text.includes("good-token"));
  const v = validateBackup(JSON.parse(text));
  assert.equal(v.ok, true);
  assert.deepEqual(v.backup.lists.map((l) => l.name), ["Mine"]);
  const full = await d.storage.exportAll();
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), Object.keys(full).sort());
  assert.deepEqual(v.backup.settings, full.settings);
  assert.equal(r.exportedAt, JSON.parse(text).exportedAt);
  const put = gh.requests.findLast((x) => x.method === "PUT");
  assert.equal(put.body.sha, undefined);
  assert.equal(put.body.message, `Back up ${APP_NAME} data`);
});

test("list and read backups on GitHub, newest first", async () => {
  const gh = fakeGitHub();
  const clock = fakeClock();
  const d = await connected(gh, clock);
  assert.deepEqual(await d.syncer.listBackups(), { ok: true, files: [] });
  const first = await d.syncer.exportBackup();
  await d.storage.saveList(createList("Later", "collection", clock));
  const second = await d.syncer.exportBackup();
  assert.notEqual(first.path, second.path);
  const list = await d.syncer.listBackups();
  assert.equal(list.ok, true);
  assert.deepEqual(list.files.map((f) => f.path), [second.path, first.path]);
  const read = await d.syncer.readBackup(second.path);
  assert.equal(read.ok, true);
  assert.deepEqual(validateBackup(JSON.parse(read.text)).backup.lists.map((l) => l.name), ["Later"]);
});

test("backups on GitHub need a connection, and errors have codes", async () => {
  const gh = fakeGitHub({ readOnly: true });
  const clock = fakeClock();
  const lone = device(gh, clock);
  assert.deepEqual(await lone.syncer.exportBackup(), { ok: false, error: "not-found" });
  assert.deepEqual(await lone.syncer.listBackups(), { ok: false, error: "not-found" });
  await lone.storage.saveSyncState({ owner: "me", repo: "cards", token: "good-token", sha: null, lastSyncAt: null, lastError: null });
  assert.deepEqual(await lone.syncer.exportBackup(), { ok: false, error: "forbidden" });
  assert.deepEqual(await lone.syncer.readBackup("backups/missing.json"), { ok: false, error: "backup-missing" });
});

test("export to GitHub refuses a repository that became public", async () => {
  const gh = fakeGitHub();
  const clock = fakeClock();
  const d = await connected(gh, clock);
  const before = gh.puts();
  const pub = fakeGitHub({ isPrivate: false });
  pub.file = gh.file;
  const d2 = device(pub, clock);
  await d2.storage.saveSyncState(await d.storage.getSyncState());
  assert.deepEqual(await d2.syncer.exportBackup(), { ok: false, error: "public-repo" });
  assert.equal(pub.puts(), 0);
  assert.equal(gh.puts(), before);
});

test("backup errors on GitHub have their own text", async () => {
  const gh = fakeGitHub();
  const clock = fakeClock();
  const d = await connected(gh, clock);
  gh.failNext = { method: "PUT", status: 422, body: { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' } };
  assert.deepEqual(await d.syncer.exportBackup(), { ok: false, error: "backup-exists" });
  assert.deepEqual(await d.syncer.readBackup("backups/gone.json"), { ok: false, error: "backup-missing" });
  assert.match(syncErrorText("backup-exists"), /Export to GitHub again/);
  assert.match(syncErrorText("backup-missing"), /Choose a backup on GitHub again/);
});


// The extension's own rules --------------------------------------------------------

test("the token is never in a backup, and the connection isn't part of the data", async () => {
  const clock = fakeClock();
  const d = await connected(fakeGitHub(), clock);
  await d.storage.saveList(createList("Mine", "collection", clock));
  for (const out of [await d.storage.exportBackup(), await d.storage.exportAll(), await d.storage.collect()]) {
    assert.ok(!JSON.stringify(out).includes("good-token"));
  }
});

test("a sync file from Cascade keeps its presets and synced settings when the extension syncs", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const preset = {
    id: "preset-1", name: "My elves", builtIn: false, criteria: {},
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z",
  };
  const cascadeList = createList("From Cascade", "deck", clock);
  const cascade = syncFileFrom({
    lists: [cascadeList], presets: [preset], history: [], deletions: [],
    settings: { density: "nerd", discoverMode: "browse", browseSort: { order: "name", dir: "auto" }, syncSettingsAt: "2026-01-03T00:00:00.000Z" },
  }, clock.now());
  gh.put(syncFileText(cascade));

  const d = await connected(gh, clock);
  await d.storage.saveList(createList("From the extension", "collection", clock));
  await d.syncer.syncNow();
  const remote = gh.remote();
  assert.deepEqual(remote.lists.map((l) => l.name).sort(), ["From Cascade", "From the extension"]);
  assert.deepEqual(remote.presets.map((p) => p.name), ["My elves"]);
  assert.equal(remote.settings.density, "nerd");
  assert.equal(remote.settings.discoverMode, "browse");
});

test("history stays on the device", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = await connected(gh, clock);
  await d.storage.addHistory({ name: "Seen card" }, "q");
  await d.storage.saveList(createList("Mine", "collection", clock));
  await d.syncer.syncNow();
  assert.deepEqual(gh.remote().history, []);
});
