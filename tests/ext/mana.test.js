// Mana symbols in mana costs and rules text: which symbol, its colors, and
// what a screen reader says for it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitSymbols, symbolColors, symbolLabel } from "../../src/ext/mana.js";

test("text splits into plain text and symbols", () => {
  assert.deepEqual(splitSymbols("{T}: Add {G}."), [{ sym: "T" }, ": Add ", { sym: "G" }, "."]);
  assert.deepEqual(splitSymbols("{3}{W}{W}"), [{ sym: "3" }, { sym: "W" }, { sym: "W" }]);
  assert.deepEqual(splitSymbols("Flying"), ["Flying"]);
  assert.deepEqual(splitSymbols(""), []);
  assert.deepEqual(splitSymbols(undefined), []);
});

test("braces that are not a symbol stay as text", () => {
  assert.deepEqual(splitSymbols("a {} b"), ["a {} b"]);
});

test("each symbol has its colors, for the pip", () => {
  assert.deepEqual(symbolColors("W"), ["w"]);
  assert.deepEqual(symbolColors("G"), ["g"]);
  assert.deepEqual(symbolColors("W/U"), ["w", "u"]);
  assert.deepEqual(symbolColors("B/P"), ["b"]);
  assert.deepEqual(symbolColors("2/R"), ["r"]);
  assert.deepEqual(symbolColors("3"), []);
  assert.deepEqual(symbolColors("X"), []);
  assert.deepEqual(symbolColors("C"), []);
  assert.deepEqual(symbolColors("T"), []);
});

test("each symbol has words for a screen reader", () => {
  assert.equal(symbolLabel("W"), "white mana");
  assert.equal(symbolLabel("U"), "blue mana");
  assert.equal(symbolLabel("C"), "colorless mana");
  assert.equal(symbolLabel("3"), "3 generic mana");
  assert.equal(symbolLabel("X"), "X generic mana");
  assert.equal(symbolLabel("T"), "tap");
  assert.equal(symbolLabel("Q"), "untap");
  assert.equal(symbolLabel("W/U"), "white or blue mana");
  assert.equal(symbolLabel("2/R"), "2 generic or red mana");
  assert.equal(symbolLabel("B/P"), "Phyrexian black mana");
  assert.equal(symbolLabel("S"), "snow mana");
  assert.equal(symbolLabel("E"), "energy");
  assert.equal(symbolLabel("CHAOS"), "CHAOS");
});
