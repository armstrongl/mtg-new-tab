// Page handlers call the service worker and Chrome's storage, and either
// can fail: the worker can stop or not start, and storage can be full.
// A guarded handler says so on the page, instead of stopping with no
// message and an uncaught error.

/** What a page says when a handler fails. */
export const SOMETHING_FAILED = "Something went wrong. Reload the page and try again.";

/**
 * Wraps a handler. The handler starts at once, in the same call, so
 * preventDefault and Chrome's user gesture still work in it.
 * @template {any[]} A
 * @template R
 * @param {(...args: A) => R|Promise<R>} fn
 * @param {(err: unknown) => void} report Shows the failure on the page.
 * @returns {(...args: A) => Promise<R|undefined>}
 */
export function guarded(fn, report) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      console.error(err);
      report(err);
      return undefined;
    }
  };
}
