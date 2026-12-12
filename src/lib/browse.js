// Copied from Cascade (github.com/armstrongl/scryfall-app), src/browse.js at commit 5f462da.
// Keep changes here small, so fixes can move between the two apps. See README.md.
// "Browse all": every card that matches a query, page by page, in the
// order the user picks. Pure module. Scryfall sends up to 175 cards a page.

/** Sort orders. Values are Scryfall `order` values (https://scryfall.com/docs/api/cards/search). */
export const SORT_OPTIONS = Object.freeze([
  { value: "name", label: "Name" },
  { value: "cmc", label: "Mana value" },
  { value: "released", label: "Release date" },
  { value: "rarity", label: "Rarity" },
  { value: "color", label: "Color" },
  { value: "set", label: "Set" },
  { value: "edhrec", label: "Popularity (EDHREC rank)" },
  { value: "usd", label: "Price (USD)" },
  { value: "power", label: "Power" },
  { value: "toughness", label: "Toughness" },
  { value: "artist", label: "Artist" },
]);

export const SORT_DIRECTIONS = Object.freeze([
  { value: "auto", label: "Default" },
  { value: "asc", label: "Ascending" },
  { value: "desc", label: "Descending" },
]);

/**
 * @typedef {{order: string, dir: string}} BrowseSort
 * @typedef {Object} BrowseState
 * @property {string} query
 * @property {BrowseSort} sort The order every page of this state uses.
 * @property {any[]} cards Scryfall Card objects, in order.
 * @property {number|null} total
 * @property {boolean} hasMore
 * @property {number} nextPage
 */

/** @param {any} sort @returns {BrowseSort} */
export function normalizeSort(sort) {
  const order = SORT_OPTIONS.some((o) => o.value === sort?.order) ? sort.order : "name";
  const dir = SORT_DIRECTIONS.some((d) => d.value === sort?.dir) ? sort.dir : "auto";
  return { order, dir };
}

/**
 * Parameters for client.search.
 * @param {any} sort
 * @param {number} page
 */
export function browseParams(sort, page) {
  const s = normalizeSort(sort);
  return { unique: "cards", order: s.order, dir: s.dir, page };
}

/**
 * @param {string} query
 * @param {any} [sort] Every page of this state uses this sort.
 * @returns {BrowseState}
 */
export function emptyBrowse(query, sort) {
  return { query, sort: normalizeSort(sort), cards: [], total: null, hasMore: false, nextPage: 1 };
}

/**
 * Adds one page of results. Cards already in the state are not added again.
 * @param {BrowseState} state
 * @param {any} list A Scryfall List object.
 * @returns {BrowseState}
 */
export function mergePage(state, list) {
  const seen = new Set(state.cards.map((c) => c.id));
  const added = (list.data ?? []).filter((c) => !seen.has(c.id));
  return {
    query: state.query,
    sort: state.sort,
    cards: [...state.cards, ...added],
    total: typeof list.total_cards === "number" ? list.total_cards : state.total,
    hasMore: list.has_more === true,
    nextPage: state.nextPage + 1,
  };
}

/**
 * The one message a screen reader hears when a Browse load ends. A first
 * page says how many cards show. Load more says how many cards came.
 * @param {{before: number, shown: number, total: number|null}} counts
 *   before: cards shown before the load. shown: cards shown after it.
 */
export function loadMessage({ before, shown, total }) {
  const n = (x) => new Intl.NumberFormat().format(x);
  const of = typeof total === "number" ? ` of ${n(total)}` : "";
  if (before === 0) {
    const count = typeof total === "number" ? total : shown;
    return `Showing ${n(shown)}${of} ${count === 1 ? "card" : "cards"}.`;
  }
  const added = shown - before;
  return `Loaded ${n(added)} more ${added === 1 ? "card" : "cards"}, ${n(shown)}${of} shown.`;
}
