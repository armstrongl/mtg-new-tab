// What an import will do, in plain words, before the person chooses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createList, renameList } from "../../src/lib/lists.js";
import { importSummary } from "../../src/ext/backup-info.js";
import { fakeClock } from "../lib/helpers.js";

const data = (lists, deletions = []) => ({ lists, presets: [], history: [], settings: {}, deletions });

test("Merge counts new lists, newer copies, and lists the file deleted", () => {
  const clock = fakeClock();
  const kept = createList("Kept", "collection", clock);
  const older = createList("Older here", "collection", clock);
  const gone = createList("Deleted in file", "collection", clock);
  const current = data([kept, older, gone]);
  const file = data(
    [kept, renameList(older, "Newer in file", clock), createList("New", "collection", clock)],
    [{ id: gone.id, kind: "list", deletedAt: clock.now() }],
  );
  assert.equal(importSummary(current, file),
    "Merge adds 1 list, updates 1 list, and removes 1 list. Replace keeps only the file's 3 lists and removes 1 of yours.");
});

test("a file with nothing new says so", () => {
  const clock = fakeClock();
  const l = createList("Same", "collection", clock);
  assert.equal(importSummary(data([l]), data([l])), "Merge changes none of your lists. Replace keeps only the file's 1 list.");
});

test("an empty device", () => {
  const clock = fakeClock();
  const file = data([createList("A", "collection", clock), createList("B", "collection", clock)]);
  assert.equal(importSummary(data([]), file), "Merge adds 2 lists. Replace keeps only the file's 2 lists.");
});
