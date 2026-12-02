// Gives each new tab a random card that matches the saved filters. Runs in
// the service worker, so every tab shares one Scryfall request queue.
//
// A few cards wait in a buffer, so a new tab can show a card at once. The
// buffer belongs to one query: when the filters change, the old cards are
// dropped. Draws prefer cards not shown recently for the same query
// (src/lib/draw.js).

import { cardKey, makeSnapshot } from "../lib/cards.js";
import { drawBatch, recentKeys } from "../lib/draw.js";
import { buildQuery } from "../lib/query.js";

/** How many cards wait in the buffer. Each refill is one or more requests. */
export const BUFFER_SIZE = 2;

export const BUFFER_KEY = "buffer";

/**
 * @typedef {import("../lib/cards.js").CardSnapshot} CardSnapshot
 * @typedef {{query: string, cards: CardSnapshot[]}} Buffer
 * @typedef {{card: CardSnapshot, query: string} | {error: {kind: string, message: string}, query: string}} NextResult
 */

/**
 * @param {Object} deps
 * @param {{random: (q: string, signal?: AbortSignal) => Promise<any>}} deps.client
 * @param {ReturnType<typeof import("./store.js").createStore>} deps.store
 * @param {import("./store.js").StorageArea} deps.area Holds the buffer.
 * @param {(err: any) => string} deps.errorMessage
 * @param {() => string} [deps.now]
 */
export function createCardSource({ client, store, area, errorMessage, now = () => new Date().toISOString() }) {
  // One step at a time, so two tabs never take the same buffered card.
  let chain = Promise.resolve();
  const serial = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };

  /** @returns {Promise<Buffer>} */
  async function getBuffer(query) {
    const got = (await area.get(BUFFER_KEY))[BUFFER_KEY];
    return got && got.query === query && Array.isArray(got.cards) ? got : { query, cards: [] };
  }

  const setBuffer = (buffer) => area.set({ [BUFFER_KEY]: buffer });

  /** Draws one card for the query. Throws a ScryfallError when none comes back. */
  async function drawOne(query, also = []) {
    const recent = recentKeys(await store.getHistory(), query);
    for (const c of also) recent.add(cardKey(c));
    const fetchedAt = now();
    const result = await drawBatch({
      client,
      query,
      count: 1,
      keyOf: (card) => cardKey(makeSnapshot(card, fetchedAt)),
      recent,
    });
    if (result.cards.length === 0) throw Object.assign(new Error("No card came back."), { kind: "server" });
    return makeSnapshot(result.cards[0], fetchedAt);
  }

  /** The query for the saved filters, or an error the user can fix. */
  async function currentQuery() {
    return buildQuery(await store.getCriteria());
  }

  /**
   * Fills the buffer for the query, one card per step, so a new tab never
   * waits for a whole refill. Stops if the filters change meanwhile.
   */
  async function refill(query) {
    try {
      for (let i = 0; i < BUFFER_SIZE; i++) {
        const full = await serial(async () => {
          if ((await currentQuery()).query !== query) return true;
          const buffer = await getBuffer(query);
          if (buffer.cards.length >= BUFFER_SIZE) return true;
          const card = await drawOne(query, buffer.cards);
          const latest = await getBuffer(query);
          await setBuffer({ query, cards: [...latest.cards, card] });
          return false;
        });
        if (full) return;
      }
    } catch {
      // A failed refill only means the next tab waits for its own request.
    }
  }

  /**
   * The card for a new tab. Takes one from the buffer when it can, and
   * starts a refill.
   * @returns {Promise<NextResult>}
   */
  async function next() {
    const built = await currentQuery();
    if (built.error) return { error: { kind: "badQuery", message: built.error }, query: built.query };
    const query = built.query;
    try {
      const card = await serial(async () => {
        const buffer = await getBuffer(query);
        if (buffer.cards.length > 0) {
          const [first, ...rest] = buffer.cards;
          await setBuffer({ query, cards: rest });
          return first;
        }
        return drawOne(query);
      });
      await store.addHistory(card, query);
      refill(query);
      return { card, query };
    } catch (e) {
      return { error: { kind: e?.kind ?? "server", message: errorMessage(e) }, query };
    }
  }

  /** Drops the buffer, for example after the filters change. */
  function clear() {
    return serial(() => setBuffer({ query: "", cards: [] }));
  }

  /** Starts filling the buffer for the saved filters, if they make a valid query. */
  async function warm() {
    const built = await currentQuery();
    if (!built.error) refill(built.query);
  }

  return { next, refill, clear, warm, getBuffer };
}
