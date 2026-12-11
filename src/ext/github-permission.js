// Asks Chrome for access to the GitHub API, for sync.
//
// Chrome allows permissions.request only during a user gesture, such as
// the click on Connect. An await before the request can end the gesture,
// so the request is the first thing this does. When the access is already
// granted, Chrome answers true and shows no prompt.

import { GITHUB_ORIGINS } from "./messages.js";

/**
 * @param {Pick<typeof chrome.permissions, "request">} [permissions]
 * @returns {Promise<boolean>} True when the extension has the access.
 */
export function askForGitHub(permissions = chrome.permissions) {
  return permissions.request({ origins: GITHUB_ORIGINS }).catch(() => false);
}
