// The extension's saved data: filters, lists, history, settings, deletion
// markers, and backups that Cascade can read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { APP_ID, HISTORY_LIMIT } from "../../src/lib/config.js";
import { validateBackup } from "../../src/lib/export.js";
import { addCard, createList } from "../../src/lib/lists.js";
import { emptyCriteria } from "../../src/lib/query.js";
import { createStore, KEYS } from "../../src/ext/store.js";
import { fakeClock, snap } from "../lib/helpers.js";
import { fakeArea } from "./fake-chrome.js";

const setup = (initial) => {
  const clock = fakeClock();
  const area = fakeArea(initial);
  return { clock, area, store: createStore(area, clock) };
};

test("with nothing saved, the filters are empty and there are no lists", async () => {
  const { store } = setup();
  assert.deepEqual(await store.getCriteria(), emptyCriteria());
  assert.deepEqual(await store.getLists(), []);
  assert.deepEqual(await store.getHistory(), []);
});

test("filters are stored normalized", async () => {
  const { store } = setup();
  await store.setCriteria({ ...emptyCriteria(), format: "pioneer", junk: 1 });
  const c = await store.getCriteria();
  assert.equal(c.format, "pioneer");
  assert.equal("junk" in c, false);
});

test("saving a list adds it, saving it again replaces it, and it becomes the last used list", async () => {
  const { store, clock } = setup();
  const list = createList("Blue", "collection", clock);
  await store.saveList(list);
  await store.saveList(addCard(list, snap("card-normal"), {}, clock));
  const lists = await store.getLists();
  assert.equal(lists.length, 1);
  assert.equal(lists[0].entries.length, 1);
  assert.equal((await store.getSettings()).lastUsedListId, list.id);
});

test("deleting a list leaves a deletion marker and clears the last used list", async () => {
  const { store, clock, area } = setup();
  const list = createList("Gone", "collection", clock);
  await store.saveList(list);
  await store.deleteList(list.id);
  assert.deepEqual(await store.getLists(), []);
  const [mark] = (await area.get(KEYS.deletions))[KEYS.deletions];
  assert.equal(mark.id, list.id);
  assert.equal(mark.kind, "list");
  assert.equal((await store.getSettings()).lastUsedListId, null);
});

test("history keeps the newest HISTORY_LIMIT cards, newest first", async () => {
  const { store } = setup();
  for (let i = 0; i < HISTORY_LIMIT + 3; i++) await store.addHistory(snap("card-normal", { name: `C${i}` }), "q");
  const h = await store.getHistory();
  assert.equal(h.length, HISTORY_LIMIT);
  assert.equal(h[0].card.name, `C${HISTORY_LIMIT + 2}`);
});

test("a backup is valid for Cascade, uses Cascade's app ID, and holds the filters", async () => {
  const { store, clock } = setup();
  await store.setCriteria({ ...emptyCriteria(), format: "modern" });
  await store.saveList(createList("Mine", "collection", clock));
  const backup = JSON.parse(JSON.stringify(await store.exportBackup()));
  assert.equal(backup.app, APP_ID);
  const check = validateBackup(backup);
  assert.equal(check.ok, true, JSON.stringify(check));
  assert.equal(backup.settings.lastCriteria.format, "modern");
  assert.ok((await store.getSettings()).lastBackupAt);
});

test("Replace import takes the file's lists, history and filters", async () => {
  const a = setup();
  await a.store.setCriteria({ ...emptyCriteria(), format: "legacy" });
  await a.store.saveList(createList("From file", "collection", a.clock));
  const backup = validateBackup(JSON.parse(JSON.stringify(await a.store.exportBackup()))).backup;

  const b = setup();
  await b.store.saveList(createList("Will go", "collection", b.clock));
  await b.store.importBackup(backup, "replace");
  assert.deepEqual((await b.store.getLists()).map((l) => l.name), ["From file"]);
  assert.equal((await b.store.getCriteria()).format, "legacy");
});

test("Merge import adds lists, keeps the newer copy, and keeps the current filters", async () => {
  const a = setup();
  const shared = createList("Shared", "collection", a.clock);
  await a.store.saveList(shared);
  await a.store.saveList(createList("Only in file", "collection", a.clock));
  const backup = validateBackup(JSON.parse(JSON.stringify(await a.store.exportBackup()))).backup;

  const b = setup({ [KEYS.criteria]: { ...emptyCriteria(), format: "pauper" } });
  // A newer local copy of the shared list, made after the backup.
  const later = { ...shared, name: "Shared (newer)", updatedAt: "2030-01-01T00:00:00.000Z" };
  await b.store.saveList(later);
  await b.store.importBackup(backup, "merge");
  const names = (await b.store.getLists()).map((l) => l.name).sort();
  assert.deepEqual(names, ["Only in file", "Shared (newer)"]);
  assert.equal((await b.store.getCriteria()).format, "pauper");
});
