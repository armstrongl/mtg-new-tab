// The saved-index and browse tests from Cascade's tests/overhaul.test.js
// (commit 83102c5). The deck stats and link tests stay in Cascade, because
// the extension doesn't have those modules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addCard, createList } from "../../src/lib/lists.js";
import { savedIndex, savedIn } from "../../src/lib/saved.js";
import { SORT_OPTIONS, browseParams, mergePage, emptyBrowse } from "../../src/lib/browse.js";
import { fakeClock, fixture, snap } from "./helpers.js";

// Saved index -------------------------------------------------------------------
test("saved index finds a card in every list that has it, by oracle ID", () => {
  const clock = fakeClock();
  const elves = snap("card-normal");
  const otherPrinting = { ...elves, scryfallId: "another-printing" };
  let a = addCard(createList("Elf deck", "deck", clock), elves, { quantity: 4 }, clock);
  a = addCard(a, otherPrinting, { quantity: 1, section: "sideboard" }, clock);
  const b = addCard(createList("Wishlist", "collection", clock), elves, {}, clock);
  const c = addCard(createList("Other", "collection", clock), snap("card-flyer"), {}, clock);
  const index = savedIndex([a, b, c]);
  const found = savedIn(index, snap("card-normal"));
  assert.deepEqual(found.map((x) => x.listName).sort(), ["Elf deck", "Wishlist"]);
  assert.equal(found.find((x) => x.listName === "Elf deck").quantity, 5);
  assert.deepEqual(savedIn(index, snap("card-landfall")), []);
});

// Deck stats --------------------------------------------------------------------

// Browse ------------------------------------------------------------------------
test("sort options use Scryfall order values", () => {
  const values = SORT_OPTIONS.map((o) => o.value);
  for (const v of ["name", "cmc", "released", "rarity", "color", "edhrec", "usd", "power", "set"]) assert.ok(values.includes(v), v);
  assert.ok(SORT_OPTIONS.every((o) => typeof o.label === "string" && o.label));
});

test("browse params: order, direction, page, and unique cards", () => {
  assert.deepEqual(browseParams({ order: "cmc", dir: "desc" }, 2), { unique: "cards", order: "cmc", dir: "desc", page: 2 });
  assert.deepEqual(browseParams({ order: "nonsense", dir: "sideways" }, 1), { unique: "cards", order: "name", dir: "auto", page: 1 });
});

test("merge page: adds cards, keeps total, knows when there are more", () => {
  const page = fixture("search-page");
  const s1 = mergePage(emptyBrowse("t:goblin"), page);
  assert.equal(s1.cards.length, page.data.length);
  assert.equal(s1.total, page.total_cards);
  assert.equal(s1.hasMore, true);
  assert.equal(s1.nextPage, 2);
  // A repeated card ID (Scryfall can shift results between pages) is not added twice.
  const s2 = mergePage(s1, { ...page, has_more: false, data: page.data.slice(0, 3) });
  assert.equal(s2.cards.length, page.data.length);
  assert.equal(s2.hasMore, false);
});

// Links -------------------------------------------------------------------------

test("browse state keeps the sort it started with", async () => {
  const { emptyBrowse: eb, mergePage: mp } = await import("../../src/lib/browse.js");
  const s = eb("t:goblin", { order: "cmc", dir: "desc" });
  assert.deepEqual(s.sort, { order: "cmc", dir: "desc" });
  assert.deepEqual(mp(s, fixture("search-page")).sort, { order: "cmc", dir: "desc" });
  assert.deepEqual(eb("q").sort, { order: "name", dir: "auto" });
});
