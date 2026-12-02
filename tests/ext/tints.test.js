// Identity tint: which palette a card or a list gets, and checks that every
// palette in tints.css is complete and readable in light and dark mode.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addCard, createList } from "../../src/lib/lists.js";
import { listTint, TINTS, tintFor, tintName } from "../../src/ext/tint.js";
import { fakeClock, snap } from "../lib/helpers.js";

test("a card's tint comes from its color identity", () => {
  assert.equal(tintFor({ colorIdentity: [] }), "c");
  assert.equal(tintFor({ colorIdentity: ["U"] }), "u");
  assert.equal(tintFor({ colorIdentity: ["G"] }), "g");
  assert.equal(tintFor({ colorIdentity: ["W", "U"] }), "m");
  assert.equal(tintFor({}), "c");
  assert.equal(tintFor(null), "c");
});

test("real cards get the tint of their identity", () => {
  for (const name of ["card-normal", "card-flyer", "card-legendary", "card-basic-land", "card-mdfc"]) {
    const card = snap(name);
    const want = card.colorIdentity.length === 0 ? "c" : card.colorIdentity.length > 1 ? "m" : card.colorIdentity[0].toLowerCase();
    assert.equal(tintFor(card), want, name);
  }
});

test("each tint has a plain name", () => {
  assert.deepEqual(TINTS.map(tintName), ["White", "Blue", "Black", "Red", "Green", "Multicolor", "Colorless"]);
});

test("a list's tint is its most common identity, counting copies", () => {
  const clock = fakeClock();
  let list = createList("Mixed", "collection", clock);
  assert.equal(listTint(list), "c");
  list = addCard(list, snap("card-normal", { colorIdentity: ["R"], scryfallId: "r1", oracleId: "r1" }), { quantity: 1 }, clock);
  list = addCard(list, snap("card-normal", { colorIdentity: ["G"], scryfallId: "g1", oracleId: "g1" }), { quantity: 3 }, clock);
  assert.equal(listTint(list), "g");
});

// The palettes in tints.css ----------------------------------------------------------

const css = readFileSync(new URL("../../tints.css", import.meta.url), "utf8");
const [lightPart, darkPart] = css.split("@media (prefers-color-scheme: dark)");

/** Tokens by tint key, from the rules in one part of tints.css. */
function palettes(part) {
  const out = {};
  for (const [, selector, body] of part.matchAll(/(:root[^{]*)\{([^}]*)\}/g)) {
    const key = /data-tint="(\w)"/.exec(selector)?.[1];
    out[key] = Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
  }
  return out;
}

const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const TOKENS = ["bg", "surface", "ink", "muted", "line", "accent", "on-accent", "glow"];
const TEXT_PAIRS = [["ink", "bg"], ["ink", "surface"], ["muted", "bg"], ["muted", "surface"], ["accent", "bg"], ["accent", "surface"], ["on-accent", "accent"]];

for (const [mode, part] of [["light", lightPart], ["dark", darkPart]]) {
  test(`every tint has every token in ${mode} mode, and the colorless tint is the default`, () => {
    const p = palettes(part);
    assert.deepEqual(Object.keys(p).sort(), [...TINTS].sort());
    for (const key of TINTS) assert.deepEqual(Object.keys(p[key]).sort(), [...TOKENS].sort(), key);
    assert.match(part, /:root, :root\[data-tint="c"\]/);
  });

  test(`text in every tint meets WCAG AA (4.5:1) in ${mode} mode`, () => {
    const p = palettes(part);
    for (const key of TINTS) {
      for (const [fg, bg] of TEXT_PAIRS) {
        const r = contrast(p[key][fg], p[key][bg]);
        assert.ok(r >= 4.5, `${key} ${mode}: ${fg} on ${bg} is ${r.toFixed(2)}:1`);
      }
    }
  });
}
