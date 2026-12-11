// Service worker. It owns the one Scryfall request queue for all tabs, so
// many open tabs still keep to Scryfall's rate limits. Pages ask it for
// cards with chrome.runtime.sendMessage (see src/ext/messages.js). It also
// runs GitHub sync, when the person has turned it on.

import { SYNC_DEBOUNCE_MS } from "./src/lib/config.js";
import { createGitHub } from "./src/lib/github.js";
import { createClient, errorMessage } from "./src/lib/scryfall.js";
import { createCardSource } from "./src/ext/card-source.js";
import { MESSAGES } from "./src/ext/messages.js";
import { createStore, KEYS } from "./src/ext/store.js";
import { createPauseGuard } from "./src/ext/pause.js";
import { createExtSync } from "./src/ext/sync.js";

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

// The time of the last sync, kept in session storage so that the
// once-a-minute limit for new tabs holds after Chrome restarts the worker.
const SYNC_ATTEMPT_KEY = "lastSyncAttemptMs";
const attempts = {
  get: async () => (await chrome.storage.session.get(SYNC_ATTEMPT_KEY))[SYNC_ATTEMPT_KEY] ?? 0,
  set: (ms) => chrome.storage.session.set({ [SYNC_ATTEMPT_KEY]: ms }),
};

const sync = createExtSync({
  store,
  attempts,
  makeClient: (token) => createGitHub({ token }),
  // Filters from another device: the buffered cards are for the old filters.
  onFiltersChange: async () => {
    await source.clear();
    source.warm();
  },
});

// Sync a few seconds after a change to synced data. A sync's own writes
// change these keys too, so a debounced sync first checks that the data
// is different from what the last sync saw.
const SYNCED_KEYS = [KEYS.lists, KEYS.presets, KEYS.deletions, KEYS.criteria];
let timer = null;
let lastSeen = "";
const syncedData = async () => JSON.stringify(await chrome.storage.local.get(SYNCED_KEYS));

async function syncAndRemember() {
  const result = await sync.syncNow();
  if (result.ok) lastSeen = await syncedData();
  return result;
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !SYNCED_KEYS.some((k) => k in changes)) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (!(await store.getSyncState()) || (await syncedData()) === lastSeen) return;
    await syncAndRemember();
  }, SYNC_DEBOUNCE_MS);
});

/** Answers for the sync messages from the lists page. */
const SYNC_HANDLERS = {
  [MESSAGES.syncStatus]: () => sync.status(),
  [MESSAGES.syncConnect]: async (m) => {
    const r = await sync.connect({ owner: m.owner, repo: m.repo, token: m.token });
    if (r.ok) lastSeen = await syncedData();
    return r;
  },
  [MESSAGES.syncNow]: () => syncAndRemember(),
  [MESSAGES.syncDisconnect]: async () => {
    await sync.disconnect();
    return { ok: true };
  },
  [MESSAGES.githubExport]: () => sync.exportBackup(),
  [MESSAGES.githubList]: () => sync.listBackups(),
  [MESSAGES.githubRead]: (m) => sync.readBackup(String(m.path ?? "")),
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only this extension's own pages send messages.
  if (sender.id !== chrome.runtime.id) return false;
  if (message?.type === MESSAGES.next) {
    source.next().then(sendResponse);
    // A new tab is also a time to sync, at most once a minute. Remember
    // what it synced, so the change timer doesn't sync the same data again.
    sync.syncOnOpen()
      .then(async (r) => { if (r?.ok) lastSeen = await syncedData(); })
      .catch(() => {});
    return true;
  }
  if (message?.type === MESSAGES.filtersChanged) {
    source.clear().then(() => {
      sendResponse({ ok: true });
      source.warm();
    });
    return true;
  }
  const handler = SYNC_HANDLERS[message?.type];
  if (handler) {
    Promise.resolve(handler(message))
      .catch(() => ({ ok: false, error: "server" }))
      .then(sendResponse);
    return true;
  }
  return false;
});

// The toolbar button opens the Lists page.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("lists.html") });
});
