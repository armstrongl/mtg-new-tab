// Keeps Scryfall's 429 pause in a storage area, so it outlives the service
// worker. Scryfall limits a client for 30 seconds after a 429 and does not
// allow clients to ignore it: https://scryfall.com/docs/api/rate-limits

export const PAUSE_KEY = "pausedUntil";

/**
 * @param {import("./store.js").StorageArea} area For example chrome.storage.session.
 * @param {{now: () => number, sleep: (ms: number) => Promise<void>}} [clock]
 */
export function createPauseGuard(area, clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  return {
    /** Waits until a stored pause ends. */
    async wait() {
      const until = (await area.get(PAUSE_KEY))[PAUSE_KEY];
      const ms = typeof until === "number" ? until - clock.now() : 0;
      if (ms > 0) await clock.sleep(ms);
    },
    /** @param {number|null} until The end of the pause, or null when it ends. */
    set(until) {
      return area.set({ [PAUSE_KEY]: typeof until === "number" ? until : 0 });
    },
  };
}
