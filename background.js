// Service worker. It owns the one Scryfall request queue for all tabs, so
// many open tabs still keep to Scryfall's rate limits. Pages ask it for
// cards with chrome.runtime.sendMessage (see src/ext/messages.js).

import { createClient, errorMessage } from "./src/lib/scryfall.js";
import { createCardSource } from "./src/ext/card-source.js";
import { MESSAGES } from "./src/ext/messages.js";
import { createStore } from "./src/ext/store.js";
import { createPauseGuard } from "./src/ext/pause.js";

const store = createStore(chrome.storage.local);

// Chrome stops an idle service worker, and the queue's own 429 pause is
// lost with it. The guard keeps the pause in session storage, so a new
// worker waits too.
const pause = createPauseGuard(chrome.storage.session);
const client = createClient({
  fetchImpl: async (...args) => {
    await pause.wait();
    return fetch(...args);
  },
  onPauseChange: (until) => pause.set(until),
});

const source = createCardSource({ client, store, area: chrome.storage.local, errorMessage });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only this extension's own pages send messages.
  if (sender.id !== chrome.runtime.id) return false;
  if (message?.type === MESSAGES.next) {
    source.next().then(sendResponse);
    return true;
  }
  if (message?.type === MESSAGES.filtersChanged) {
    source.clear().then(() => {
      sendResponse({ ok: true });
      source.warm();
    });
    return true;
  }
  return false;
});

// The toolbar button opens the Lists page.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("lists.html") });
});
