// The extension's sync: Cascade's cycle for lists, plus the filters in their
// own file (Cascade's sync file has no place for them), and when to sync.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SYNC_FILE_NAME, SYNC_ON_SHOW_MS } from "../../src/lib/config.js";
import { createGitHub } from "../../src/lib/github.js";
import { createList } from "../../src/lib/lists.js";
import { emptyCriteria } from "../../src/lib/query.js";
import { createExtSync, SETTINGS_FILE_NAME } from "../../src/ext/sync.js";
import { createStore } from "../../src/ext/store.js";
import { fakeClock } from "../lib/helpers.js";
import { fakeGitHub } from "../lib/fake-github.js";
import { fakeArea } from "./fake-chrome.js";

const CONN = { owner: "me", repo: "cards", token: "good-token" };

function device(gh, clock, { now } = {}) {
  const store = createStore(fakeArea(), clock);
  const events = { filters: 0, local: 0 };
  let ms = 1_000_000;
  const sync = createExtSync({
    store,
    clock,
    makeClient: (token) => createGitHub({ token, fetchImpl: (u, i) => gh.fetch(u, i) }),
    onLocalChange: () => { events.local++; },
    onFiltersChange: () => { events.filters++; },
    nowMs: now ?? (() => ms),
  });
  return { store, sync, events, tick: (n) => { ms += n; } };
}

const settingsFile = (gh) => {
  const f = gh.files.get(SETTINGS_FILE_NAME);
  return f ? JSON.parse(f.text) : null;
};

test("connect syncs the lists and the filters", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = device(gh, clock);
  await d.store.setCriteria({ ...emptyCriteria(), format: "pioneer" });
  await d.store.saveList(createList("Mine", "collection", clock));
  const r = await d.sync.connect(CONN);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(gh.remote().lists.map((l) => l.name), ["Mine"]);
  const s = settingsFile(gh);
  assert.equal(s.app, "mtg-new-tab");
  assert.equal(s.criteria.format, "pioneer");
  assert.ok(s.criteriaChangedAt);
  assert.ok(!gh.files.get(SETTINGS_FILE_NAME).text.includes("good-token"));
});

test("filters that were never changed don't make a settings file", async () => {
  const gh = fakeGitHub();
  const d = device(gh, fakeClock());
  await d.sync.connect(CONN);
  assert.equal(settingsFile(gh), null);
});

test("the newer filters win on both devices, and the device hears about the change", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const a = device(gh, clock);
  const b = device(gh, clock);
  await b.store.setCriteria({ ...emptyCriteria(), format: "legacy" }); // older
  await a.store.setCriteria({ ...emptyCriteria(), format: "modern" }); // newer
  await a.sync.connect(CONN);
  await b.sync.connect(CONN);
  assert.equal((await b.store.getCriteria()).format, "modern");
  assert.equal(b.events.filters, 1);
  assert.equal(settingsFile(gh).criteria.format, "modern");

  await b.store.setCriteria({ ...emptyCriteria(), format: "pauper" });
  await b.sync.syncNow();
  await a.sync.syncNow();
  assert.equal((await a.store.getCriteria()).format, "pauper");
  assert.equal(a.events.filters, 1);
});

test("a sync with no changes writes nothing", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = device(gh, clock);
  await d.store.setCriteria({ ...emptyCriteria(), format: "modern" });
  await d.sync.connect(CONN);
  const before = gh.requests.filter((r) => r.method === "PUT").length;
  const r = await d.sync.syncNow();
  assert.equal(r.ok, true);
  assert.equal(gh.requests.filter((r) => r.method === "PUT").length, before);
});

test("a settings file that isn't valid stops with an error and changes nothing", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  gh.files.set(SETTINGS_FILE_NAME, { text: "{ broken", sha: "sha-x" });
  const d = device(gh, clock);
  await d.store.setCriteria({ ...emptyCriteria(), format: "modern" });
  const r = await d.sync.connect(CONN);
  assert.deepEqual(r, { ok: false, error: "bad-file" });
  assert.equal((await d.store.getCriteria()).format, "modern");
  assert.equal(gh.files.get(SETTINGS_FILE_NAME).text, "{ broken");
});

test("a new tab syncs only when connected, and at most once a minute", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = device(gh, clock);
  assert.equal(await d.sync.syncOnOpen(), null);
  assert.equal(gh.requests.length, 0);
  await d.sync.connect(CONN);
  const reads = () => gh.requests.filter((r) => r.method === "GET" && r.path.endsWith(SYNC_FILE_NAME)).length;
  const before = reads();
  assert.equal(await d.sync.syncOnOpen(), null);
  assert.equal(reads(), before);
  d.tick(SYNC_ON_SHOW_MS + 1);
  assert.equal((await d.sync.syncOnOpen()).ok, true);
  assert.equal(reads(), before + 1);
});

test("status shows the connection without the token, and Disconnect removes it", async () => {
  const gh = fakeGitHub();
  const d = device(gh, fakeClock());
  assert.deepEqual(await d.sync.status(), { connected: false });
  await d.sync.connect(CONN);
  const s = await d.sync.status();
  assert.equal(s.connected, true);
  assert.equal(s.owner, "me");
  assert.equal(s.repo, "cards");
  assert.ok(s.lastSyncAt);
  assert.ok(!JSON.stringify(s).includes("good-token"));
  await d.sync.disconnect();
  assert.deepEqual(await d.sync.status(), { connected: false });
  assert.deepEqual(gh.remote().lists, []);
});

test("Export to GitHub writes a backup with the filters, and it can be read back", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = device(gh, clock);
  await d.store.setCriteria({ ...emptyCriteria(), format: "modern" });
  await d.sync.connect(CONN);
  const r = await d.sync.exportBackup();
  assert.equal(r.ok, true, JSON.stringify(r));
  const list = await d.sync.listBackups();
  assert.deepEqual(list.files.map((f) => f.path), [r.path]);
  const read = await d.sync.readBackup(r.path);
  assert.equal(JSON.parse(read.text).settings.lastCriteria.format, "modern");
  assert.ok((await d.store.getSettings()).lastBackupAt);
});

test("filters saved before this version, with no change date, still sync to an empty repository", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const area = fakeArea({ criteria: { ...emptyCriteria(), format: "vintage" } });
  const store = createStore(area, clock);
  const sync = createExtSync({ store, clock, makeClient: (t) => createGitHub({ token: t, fetchImpl: (u, i) => gh.fetch(u, i) }) });
  assert.equal(await store.getCriteriaChangedAt(), null);
  await sync.connect(CONN);
  assert.equal(settingsFile(gh).criteria.format, "vintage");
});

test("a new service worker still waits a minute before it syncs for a new tab", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const area = fakeArea();
  const store = createStore(area, clock);
  const session = new Map();
  const attempts = { get: async () => session.get("t") ?? 0, set: async (ms) => { session.set("t", ms); } };
  const make = () => createExtSync({ store, clock, attempts, nowMs: () => 5_000_000,
    makeClient: (token) => createGitHub({ token, fetchImpl: (u, i) => gh.fetch(u, i) }) });
  await make().connect(CONN);
  const before = gh.requests.length;
  // Chrome stopped the worker, and a new one starts with nothing in memory.
  assert.equal(await make().syncOnOpen(), null);
  assert.equal(gh.requests.length, before);
});

test("two syncs at the same time run one after the other, with no conflict on the filters file", async () => {
  const clock = fakeClock();
  const gh = fakeGitHub();
  const d = device(gh, clock);
  await d.sync.connect(CONN);
  await d.store.setCriteria({ ...emptyCriteria(), format: "modern" });
  const [a, b] = await Promise.all([d.sync.syncNow(), d.sync.syncNow()]);
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(b.ok, true, JSON.stringify(b));
  assert.equal(settingsFile(gh).criteria.format, "modern");
  assert.equal((await d.sync.status()).lastError ?? null, null);
});

test("connect reads the sync file once", async () => {
  const gh = fakeGitHub();
  const d = device(gh, fakeClock());
  await d.sync.connect(CONN);
  const reads = gh.requests.filter((r) => r.method === "GET" && r.path.endsWith(SYNC_FILE_NAME)).length;
  assert.equal(reads, 1);
});
