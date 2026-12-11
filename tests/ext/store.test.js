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

  // A newer local copy of the shared list, changed after the backup.
  const later = { ...shared, name: "Shared (newer)", updatedAt: "2030-01-01T00:00:00.000Z" };
  const b = setup({ [KEYS.criteria]: { ...emptyCriteria(), format: "pauper" }, [KEYS.lists]: [later] });
  await b.store.importBackup(backup, "merge");
  const names = (await b.store.getLists()).map((l) => l.name).sort();
  assert.deepEqual(names, ["Only in file", "Shared (newer)"]);
  assert.equal((await b.store.getCriteria()).format, "pauper");
});

// Cascade's data that the extension doesn't use must still go back out
// unchanged: in backups now, and in the shared sync file later.

/** A Cascade backup with a custom preset and Cascade's synced settings. */
async function cascadeBackup() {
  const a = setup();
  await a.store.saveList(createList("Cascade list", "collection", a.clock));
  const backup = JSON.parse(JSON.stringify(await a.store.exportBackup()));
  backup.presets = [{
    id: "preset-1", name: "My elves", builtIn: false,
    criteria: { ...emptyCriteria(), typeText: "elf" },
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z",
  }];
  Object.assign(backup.settings, { density: "nerd", discoverMode: "browse", syncSettingsAt: "2026-01-03T00:00:00.000Z" });
  return validateBackup(backup).backup;
}

for (const mode of ["merge", "replace"]) {
  test(`${mode} import keeps Cascade's custom presets, and the next backup has them`, async () => {
    const b = setup();
    await b.store.importBackup(await cascadeBackup(), mode);
    const out = await b.store.exportBackup();
    assert.deepEqual(out.presets.map((p) => p.name), ["My elves"]);
  });
}

test("replace import keeps Cascade's synced settings for the next backup", async () => {
  const b = setup();
  await b.store.importBackup(await cascadeBackup(), "replace");
  const s = (await b.store.exportBackup()).settings;
  assert.equal(s.density, "nerd");
  assert.equal(s.discoverMode, "browse");
  assert.equal(s.syncSettingsAt, "2026-01-03T00:00:00.000Z");
});

test("saving a list dates the change and removes its deletion marker, as Cascade does", async () => {
  const { store, clock, area } = setup();
  const list = createList("Back again", "collection", clock);
  await store.saveList(list);
  await store.deleteList(list.id);
  await store.saveList(list);
  assert.deepEqual((await area.get(KEYS.deletions))[KEYS.deletions], []);
  const [saved] = await store.getLists();
  assert.ok(saved.updatedAt > list.updatedAt);
});

test("quick quantity changes all count, because each one starts from the saved list", async () => {
  const { store, clock } = setup();
  const list = addCard(createList("Blue", "collection", clock), snap("card-normal"), {}, clock);
  await store.saveList(list);
  const entryId = list.entries[0].id;
  const plusOne = (l) => ({ ...l, entries: l.entries.map((e) => (e.id === entryId ? { ...e, quantity: e.quantity + 1 } : e)) });
  // Three clicks before any of them finishes.
  await Promise.all([store.changeList(list.id, plusOne), store.changeList(list.id, plusOne), store.changeList(list.id, plusOne)]);
  const [saved] = await store.getLists();
  assert.equal(saved.entries[0].quantity, list.entries[0].quantity + 3);
});

test("a change to a list doesn't drop a card that was saved after the page drew it", async () => {
  const { store, clock } = setup();
  const list = createList("Blue", "collection", clock);
  await store.saveList(addCard(list, snap("card-normal"), {}, clock));
  const drawn = (await store.getLists())[0];
  // Another tab saves a second card.
  await store.saveList(addCard(drawn, snap("card-flyer"), {}, clock));
  await store.changeList(list.id, (l) => ({ ...l, name: "Blues" }));
  const [saved] = await store.getLists();
  assert.equal(saved.name, "Blues");
  assert.equal(saved.entries.length, 2);
});

test("changing a list that was deleted does nothing", async () => {
  const { store, clock } = setup();
  const list = createList("Blue", "collection", clock);
  await store.saveList(list);
  await store.deleteList(list.id);
  assert.equal(await store.changeList(list.id, (l) => l), null);
  assert.deepEqual(await store.getLists(), []);
});

test("history items drawn at the same time are all kept", async () => {
  const { store } = setup();
  await Promise.all([store.addHistory(snap("card-normal"), "q"), store.addHistory(snap("card-flyer"), "q")]);
  assert.equal((await store.getHistory()).length, 2);
});
