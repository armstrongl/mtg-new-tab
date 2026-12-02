// Message types between the extension's pages and its service worker.

export const MESSAGES = Object.freeze({
  /** Asks for the next card. The answer is a NextResult (src/ext/card-source.js). */
  next: "next",
  /** Says the saved filters changed, so the buffered cards are dropped. */
  filtersChanged: "filtersChanged",
});

/**
 * Sends a message to the service worker.
 * @param {{type: string}} message
 */
export function send(message) {
  return chrome.runtime.sendMessage(message);
}
