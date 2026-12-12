// Deckseed's tests/browse.test.js (commit 5f462da), without the test that reads
// Deckseed's src/ui/discover.js. The extension has no Browse page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadMessage } from "../../src/lib/browse.js";

const n = (x) => new Intl.NumberFormat().format(x);

test("loadMessage: the first page says how many cards show of the total", () => {
  assert.equal(loadMessage({ before: 0, shown: 175, total: 600 }), "Showing 175 of 600 cards.");
  assert.equal(loadMessage({ before: 0, shown: 1, total: 1 }), "Showing 1 of 1 card.");
});

test("loadMessage: a first page with no total says how many cards show", () => {
  assert.equal(loadMessage({ before: 0, shown: 40, total: null }), "Showing 40 cards.");
});

test("loadMessage: Load more says how many cards came and how many show", () => {
  assert.equal(loadMessage({ before: 175, shown: 350, total: 600 }), "Loaded 175 more cards, 350 of 600 shown.");
  assert.equal(loadMessage({ before: 350, shown: 351, total: 351 }), "Loaded 1 more card, 351 of 351 shown.");
  assert.equal(loadMessage({ before: 175, shown: 350, total: null }), "Loaded 175 more cards, 350 shown.");
});

test("loadMessage: numbers use the same format as the status line", () => {
  assert.equal(loadMessage({ before: 175, shown: 350, total: 12345 }), `Loaded 175 more cards, 350 of ${n(12345)} shown.`);
});
