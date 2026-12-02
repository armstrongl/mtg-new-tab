// Message types between the extension's pages and its service worker.

export const MESSAGES = Object.freeze({
  /** Asks for the next card. The answer is a NextResult (src/ext/card-source.js). */
  next: "next",
  /** Says the saved filters changed, so the buffered cards are dropped. */
  filtersChanged: "filtersChanged",
  /** GitHub sync (src/ext/sync.js). Each answer is {ok: true, ...} or {ok: false, error}. */
  syncStatus: "syncStatus",
  syncConnect: "syncConnect",
  syncNow: "syncNow",
  syncDisconnect: "syncDisconnect",
  githubExport: "githubExport",
  githubList: "githubList",
  githubRead: "githubRead",
});

/** The host that GitHub sync needs. Chrome asks the person for it when they connect. */
export const GITHUB_ORIGINS = ["https://api.github.com/*"];

/**
 * Sends a message to the service worker.
 * @param {{type: string}} message
 */
export function send(message) {
  return chrome.runtime.sendMessage(message);
}
