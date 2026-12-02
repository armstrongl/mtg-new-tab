// Identity tint: the page takes a soft color from the card's color
// identity, from the card data, never from the image. The palettes are in
// tints.css. Pure module.

/** Tint keys: the five colors, multicolor, and colorless. */
export const TINTS = Object.freeze(["w", "u", "b", "r", "g", "m", "c"]);

const NAMES = { w: "White", u: "Blue", b: "Black", r: "Red", g: "Green", m: "Multicolor", c: "Colorless" };

/** @param {string} key A key in TINTS. */
export function tintName(key) {
  return NAMES[key] ?? NAMES.c;
}

/**
 * @param {{colorIdentity?: string[]}|null|undefined} card A CardSnapshot.
 * @returns {string} A key in TINTS.
 */
export function tintFor(card) {
  const identity = Array.isArray(card?.colorIdentity) ? card.colorIdentity : [];
  if (identity.length === 0) return "c";
  if (identity.length > 1) return "m";
  const key = String(identity[0]).toLowerCase();
  return TINTS.includes(key) ? key : "c";
}

/**
 * The most common tint in a list, counting copies. An empty list is
 * colorless. A tie goes to the tint that comes first in the list.
 * @param {import("../lib/lists.js").CardList} list
 */
export function listTint(list) {
  const counts = new Map();
  for (const e of list?.entries ?? []) {
    const key = tintFor(e.card);
    counts.set(key, (counts.get(key) ?? 0) + (e.quantity ?? 1));
  }
  let best = "c";
  let most = 0;
  for (const [key, n] of counts) {
    if (n > most) {
      best = key;
      most = n;
    }
  }
  return best;
}
