// Mana symbols, such as {G}, {2/W}, and {T}, in mana costs and rules text.
// The page draws each symbol as a pip in its colors. Pure module.

const COLOR_WORDS = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
const OTHER_WORDS = { C: "colorless mana", T: "tap", Q: "untap", S: "snow mana", E: "energy" };

/**
 * Splits text into plain text and symbols.
 * @param {string|null|undefined} text
 * @returns {(string|{sym: string})[]}
 */
export function splitSymbols(text) {
  const parts = [];
  let last = 0;
  for (const m of String(text ?? "").matchAll(/\{([^{}]+)\}/g)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push({ sym: m[1] });
    last = m.index + m[0].length;
  }
  if (last < String(text ?? "").length) parts.push(text.slice(last));
  return parts;
}

/**
 * The colors of a symbol, as keys in COLORS: none for generic mana and
 * other symbols, two for a two-color hybrid.
 * @param {string} sym The symbol without braces, such as "W/U".
 */
export function symbolColors(sym) {
  return sym.split("/").filter((p) => p in COLOR_WORDS).map((p) => p.toLowerCase());
}

/**
 * Words for a symbol, for a screen reader.
 * @param {string} sym The symbol without braces.
 */
export function symbolLabel(sym) {
  const parts = sym.split("/");
  if (parts.length === 2 && parts[1] === "P" && parts[0] in COLOR_WORDS) return `Phyrexian ${COLOR_WORDS[parts[0]]} mana`;
  if (parts.length === 2) {
    const words = parts.map((p) => COLOR_WORDS[p] ?? (/^\d+$/.test(p) ? `${p} generic` : p));
    return `${words.join(" or ")} mana`;
  }
  if (sym in COLOR_WORDS) return `${COLOR_WORDS[sym]} mana`;
  if (sym in OTHER_WORDS) return OTHER_WORDS[sym];
  if (/^(\d+|X|Y|Z)$/.test(sym)) return `${sym} generic mana`;
  return sym;
}
