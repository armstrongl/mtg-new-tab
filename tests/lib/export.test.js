// Cascade's tests/export.test.js (commit 5f462da), without the test that
// needs Cascade's storage. tests/ext/store.test.js covers the extension's.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  arenaText, backupFileName, defaultSettings, makeBackup, mergeData, needsBackupReminder,
  replaceData, validateBackup,
} from "../../src/lib/export.js";
import { addCard, createList } from "../../src/lib/lists.js";
import { defaultCriteria } from "../../src/lib/query.js";
import { fakeClock, snap } from "./helpers.js";

function sampleDeck(clock = fakeClock()) {
  let list = createList("Deck", "deck", clock);
  list = addCard(list, snap("card-normal"), { quantity: 4 }, clock);
  list = addCard(list, snap("card-transform"), { quantity: 2 }, clock);
  list = addCard(list, snap("card-split"), { quantity: 1, section: "sideboard" }, clock);
  list = addCard(list, snap("card-mdfc"), { quantity: 3, section: "sideboard" }, clock);
  list = addCard(list, snap("card-basic-land"), { quantity: 9, section: "maybe" }, clock);
  return list;
}

// The About block with a Name line is the deck name form in the MTG Arena
// announcement of 19 February 2024:
// https://magic.wizards.com/en/news/mtg-arena/mtg-arena-announcements-february-19-2024
test("Arena text: the name in an About block, then Deck, then Sideboard, without maybe", () => {
  assert.equal(
    arenaText(sampleDeck()),
    "About\nName Deck\n\nDeck\n4 Llanowar Elves\n2 Delver of Secrets\n\nSideboard\n1 Fire\n3 Shatterskull Smashing",
  );
});

test("Arena text with no sideboard has no Sideboard line", () => {
  const clock = fakeClock();
  const list = addCard(createList("D", "deck", clock), snap("card-normal"), { quantity: 4 }, clock);
  assert.equal(arenaText(list), "About\nName D\n\nDeck\n4 Llanowar Elves");
});

test("Arena text keeps the list name on one line", () => {
  const clock = fakeClock();
  const list = addCard(createList("Mono-Red\n  Aggro\t2", "deck", clock), snap("card-normal"), { quantity: 4 }, clock);
  assert.equal(arenaText(list), "About\nName Mono-Red Aggro 2\n\nDeck\n4 Llanowar Elves");
});

test("Arena text adds up two printings of one card in a deck section to one line", () => {
  const clock = fakeClock();
  let list = createList("D", "deck", clock);
  list = addCard(list, snap("card-normal"), { quantity: 2 }, clock);
  list = addCard(list, snap("card-normal", { scryfallId: "another-printing" }), { quantity: 2 }, clock);
  assert.equal(list.entries.length, 2);
  assert.equal(arenaText(list), "About\nName D\n\nDeck\n4 Llanowar Elves");
});

test("Arena text for a collection: every card except maybe as main deck lines, added up by name", () => {
  const clock = fakeClock();
  let list = createList("Binder", "collection", clock, "brawl");
  list = addCard(list, snap("card-legendary"), { section: "commander" }, clock);
  list = addCard(list, snap("card-normal"), { quantity: 2 }, clock);
  list = addCard(list, snap("card-normal"), { quantity: 1, section: "sideboard" }, clock);
  list = addCard(list, snap("card-flyer"), { section: "sideboard" }, clock);
  list = addCard(list, snap("card-basic-land"), { quantity: 9, section: "maybe" }, clock);
  assert.equal(arenaText(list), "About\nName Binder\n\nDeck\n1 Krenko, Mob Boss\n3 Llanowar Elves\n1 Serra Angel");
});

test("backup file name", () => {
  assert.equal(backupFileName("2026-03-09T12:00:00.000Z"), "card-discovery-backup-2026-03-09.json");
});

function sampleData(clock) {
  return {
    lists: [sampleDeck(clock)],
    presets: [{ id: "p1", name: "Red", builtIn: false, criteria: { ...defaultCriteria(), colors: ["r"], colorMode: "atLeast" }, createdAt: clock.now(), updatedAt: clock.now() }],
    history: [{ id: "h1", card: snap("card-normal"), query: "f:standard", drawnAt: clock.now() }],
    settings: { ...defaultSettings(), lastUsedListId: "x", lastChangeAt: clock.now() },
  };
}

test("Merge keeps the item with the later updatedAt, skips known history, keeps settings", () => {
  const current = {
    lists: [
      { id: "L1", name: "Mine newer", updatedAt: "2026-05-01T00:00:00.000Z" },
      { id: "L2", name: "Mine older", updatedAt: "2026-01-01T00:00:00.000Z" },
    ],
    presets: [],
    history: [{ id: "H1", query: "mine", drawnAt: "2026-01-01T00:00:00.000Z" }],
    settings: { ...defaultSettings(), lastUsedListId: "L1" },
  };
  const backup = {
    lists: [
      { id: "L1", name: "Theirs older", updatedAt: "2026-02-01T00:00:00.000Z" },
      { id: "L2", name: "Theirs newer", updatedAt: "2026-06-01T00:00:00.000Z" },
      { id: "L3", name: "New", updatedAt: "2026-01-01T00:00:00.000Z" },
    ],
    presets: [{ id: "P1", name: "New preset", builtIn: false, criteria: {}, updatedAt: "2026-01-01T00:00:00.000Z" }],
    history: [
      { id: "H1", query: "theirs", drawnAt: "2026-09-01T00:00:00.000Z" },
      { id: "H2", query: "new", drawnAt: "2026-02-01T00:00:00.000Z" },
    ],
    settings: { ...defaultSettings(), lastUsedListId: "L3" },
  };
  const out = mergeData(current, backup);
  const names = Object.fromEntries(out.lists.map((l) => [l.id, l.name]));
  assert.deepEqual(names, { L1: "Mine newer", L2: "Theirs newer", L3: "New" });
  assert.equal(out.presets.length, 1);
  assert.deepEqual(out.history.map((h) => h.query), ["new", "mine"]);
  assert.equal(out.settings.lastUsedListId, "L1");
});

test("Replace takes the file's settings", () => {
  const clock = fakeClock();
  const backup = makeBackup(sampleData(clock), clock.now());
  assert.equal(replaceData(backup).settings.lastUsedListId, "x");
});

test("a wrong schemaVersion is rejected", () => {
  const clock = fakeClock();
  const backup = { ...makeBackup(sampleData(clock), clock.now()), schemaVersion: 4 };
  const r = validateBackup(backup);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /schema version 4\. This app reads versions 1, 2, and 3 only\./);
});

test("backups are schema version 3, and version 1 and 2 backups still import", () => {
  const clock = fakeClock();
  const backup = makeBackup(sampleData(clock), clock.now());
  assert.equal(backup.schemaVersion, 3);
  const { deletions, ...older } = structuredClone(backup);
  assert.deepEqual(deletions, []);
  assert.equal(validateBackup({ ...older, schemaVersion: 1 }).ok, true);
  assert.equal(validateBackup({ ...older, schemaVersion: 2 }).ok, true);
});

test("a commander section and a Brawl format pass the backup checks", () => {
  const clock = fakeClock();
  let list = createList("Brawl", "deck", clock, "brawl");
  list = addCard(list, snap("card-legendary"), { section: "commander" }, clock);
  const data = { ...sampleData(clock), lists: [list] };
  assert.equal(validateBackup(makeBackup(data, clock.now())).ok, true);
  const bad = structuredClone(makeBackup(data, clock.now()));
  bad.lists[0].format = "vintage-cube";
  assert.equal(validateBackup(bad).ok, false);
});

test("Arena text for Brawl: Commander block, then Deck", () => {
  const clock = fakeClock();
  let list = createList("Brawl", "deck", clock, "brawl");
  list = addCard(list, snap("card-legendary"), { section: "commander" }, clock);
  list = addCard(list, snap("card-normal"), {}, clock);
  list = addCard(list, snap("card-basic-land"), { quantity: 98 }, clock);
  assert.equal(arenaText(list), "About\nName Brawl\n\nCommander\n1 Krenko, Mob Boss\n\nDeck\n1 Llanowar Elves\n98 Forest");
});

test("other bad files are rejected with reasons", () => {
  assert.equal(validateBackup(null).ok, false);
  assert.equal(validateBackup({ app: "other", schemaVersion: 1 }).ok, false);
  const clock = fakeClock();
  const backup = makeBackup(sampleData(clock), clock.now());
  const broken = structuredClone(backup);
  broken.lists[0].entries[0].quantity = 0;
  delete broken.history[0].card.scryfallId;
  const r = validateBackup(broken);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /quantity/.test(e)));
  assert.ok(r.errors.some((e) => /scryfallId/.test(e)));
});

test("backup has custom presets only", () => {
  const clock = fakeClock();
  const data = sampleData(clock);
  data.presets.push({ ...data.presets[0], id: "b", builtIn: true });
  assert.equal(makeBackup(data, clock.now()).presets.length, 1);
});

test("backup reminder rule", () => {
  const now = Date.parse("2026-03-20T00:00:00.000Z");
  const s = defaultSettings();
  assert.equal(needsBackupReminder(s, now, 14), false); // Nothing changed yet.
  assert.equal(needsBackupReminder({ ...s, lastChangeAt: "2026-03-01T00:00:00.000Z" }, now, 14), true);
  assert.equal(needsBackupReminder({ ...s, lastChangeAt: "2026-03-10T00:00:00.000Z", lastBackupAt: "2026-03-01T00:00:00.000Z" }, now, 14), true);
  assert.equal(needsBackupReminder({ ...s, lastChangeAt: "2026-03-10T00:00:00.000Z", lastBackupAt: "2026-03-15T00:00:00.000Z" }, now, 14), false);
  assert.equal(needsBackupReminder({ ...s, lastChangeAt: "2026-03-01T00:00:00.000Z", lastBackupAt: "2026-02-01T00:00:00.000Z" }, now, 14), true);
  assert.equal(needsBackupReminder({ ...s, lastChangeAt: "2026-01-01T00:00:00.000Z", lastBackupAt: "2026-02-01T00:00:00.000Z" }, now, 14), false);
});

test("settings: nerd mode, Discover mode, and browse sort have safe defaults", () => {
  const d = defaultSettings();
  assert.equal(d.density, "comfortable");
  assert.equal(d.discoverMode, "draw");
  assert.deepEqual(d.browseSort, { order: "name", dir: "auto" });
  const clock = fakeClock();
  const backup = makeBackup({ ...sampleData(clock), settings: { ...d, density: "nerd", discoverMode: "browse", browseSort: { order: "cmc", dir: "desc" } } }, clock.now());
  const s = replaceData(backup).settings;
  assert.equal(s.density, "nerd");
  assert.equal(s.discoverMode, "browse");
  assert.deepEqual(s.browseSort, { order: "cmc", dir: "desc" });
  const bad = replaceData({ ...backup, settings: { density: "huge", discoverMode: "x", browseSort: { order: "nope" } } }).settings;
  assert.equal(bad.density, "comfortable");
  assert.equal(bad.discoverMode, "draw");
  assert.deepEqual(bad.browseSort, { order: "name", dir: "auto" });
});

test("a Standard deck exports in Standard shape even with a leftover commander entry", () => {
  const clock = fakeClock();
  let list = createList("D", "deck", clock, "standard");
  list = addCard(list, snap("card-legendary"), { section: "commander" }, clock);
  list = addCard(list, snap("card-normal"), { quantity: 4 }, clock);
  list = addCard(list, snap("card-flyer"), { section: "sideboard" }, clock);
  assert.equal(arenaText(list), "About\nName D\n\nDeck\n4 Llanowar Elves\n\nSideboard\n1 Serra Angel");
});
