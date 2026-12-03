// The details panel on the new tab page: legalities, release date, and stats.
import { test } from "node:test";
import assert from "node:assert/strict";
import { legalityRows, releasedLabel, statLine } from "../../src/ext/card-details.js";
import { snap } from "../lib/helpers.js";

test("legal formats come first, then the rest, each in the usual format order", () => {
  const rows = legalityRows({ standard: "not_legal", modern: "legal", legacy: "banned", vintage: "restricted", commander: "legal" });
  assert.deepEqual(rows.map((r) => [r.key, r.status]), [
    ["modern", "legal"], ["vintage", "restricted"], ["commander", "legal"],
    ["standard", "not_legal"], ["legacy", "banned"],
  ]);
});

test("each row has a readable format name and status", () => {
  const [row] = legalityRows({ penny: "legal" });
  assert.deepEqual(row, { key: "penny", name: "Penny Dreadful", status: "legal", statusName: "Legal" });
  assert.equal(legalityRows({ legacy: "banned" })[0].statusName, "Banned");
  assert.equal(legalityRows({ vintage: "restricted" })[0].statusName, "Restricted");
  assert.equal(legalityRows({ modern: "not_legal" })[0].statusName, "Not legal");
});

test("a format without a known name shows its key, and keys outside the format list are left out", () => {
  assert.equal(legalityRows({ tlr: "legal" })[0].name, "tlr");
  assert.deepEqual(legalityRows({ madeup: "legal" }), []);
});

test("old snapshots without legalities have no rows", () => {
  assert.deepEqual(legalityRows(undefined), []);
});

test("a real card has a row for every format in its data", () => {
  const card = snap("card-normal");
  assert.equal(legalityRows(card.legalities).length, Object.keys(card.legalities).length);
});

test("the release date is in words", () => {
  assert.equal(releasedLabel("2015-05-06"), "May 6, 2015");
  assert.equal(releasedLabel("2024-11-15"), "November 15, 2024");
  assert.equal(releasedLabel(null), "");
  assert.equal(releasedLabel("not a date"), "");
});

test("the stat line is power and toughness, loyalty, or defense", () => {
  assert.equal(statLine({ power: "1", toughness: "1" }), "1/1");
  assert.equal(statLine({ power: "*", toughness: "1+*" }), "*/1+*");
  assert.equal(statLine({ loyalty: "4" }), "Loyalty 4");
  assert.equal(statLine({ defense: "5" }), "Defense 5");
  assert.equal(statLine({}), "");
});
