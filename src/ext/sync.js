// The extension's GitHub sync. It runs in the service worker.
//
// Lists, Cascade's presets, and deletion markers sync with Cascade's own
// cycle (src/lib/sync-cycle.js) and Cascade's sync file, so a person who
// connects Cascade and the extension to the same repository sees the same
// lists in both. Cascade's sync file has no place for the extension's
// filters, so they go in a second, small file. The newer filters win.
// History stays on each device.

import { APP_NAME, SYNC_MAX_TRIES, SYNC_ON_SHOW_MS } from "../lib/config.js";
import { defaultClock } from "../lib/lists.js";
import { isEmptyCriteria, normalizeCriteria } from "../lib/query.js";
import { createSyncer } from "../lib/sync-cycle.js";

/** The file for the filters, next to Cascade's sync file. Don't change it after release. */
export const SETTINGS_FILE_NAME = "mtg-new-tab-settings.json";
const SETTINGS_APP = "mtg-new-tab";
const SETTINGS_VERSION = 1;

const fail = (code) => Object.assign(new Error(code), { name: "GitHubError", code });
const codeOf = (e) => (e?.name === "GitHubError" ? e.code : "server");

/** @param {string} text @returns {{criteria: any, criteriaChangedAt: string} | null} */
function parseSettingsFile(text) {
  try {
    const f = JSON.parse(text);
    if (f?.app !== SETTINGS_APP || f.version !== SETTINGS_VERSION || typeof f.criteriaChangedAt !== "string" || typeof f.criteria !== "object") return null;
    return { criteria: normalizeCriteria(f.criteria), criteriaChangedAt: f.criteriaChangedAt };
  } catch {
    return null;
  }
}

const settingsFileText = (criteria, criteriaChangedAt) =>
  `${JSON.stringify({ app: SETTINGS_APP, version: SETTINGS_VERSION, criteriaChangedAt, criteria }, null, 2)}\n`;

/**
 * @param {{
 *   store: ReturnType<typeof import("./store.js").createStore>,
 *   makeClient: (token: string) => ReturnType<typeof import("../lib/github.js").createGitHub>,
 *   clock?: import("../lib/lists.js").Clock,
 *   onLocalChange?: () => (void|Promise<void>),
 *   onFiltersChange?: () => (void|Promise<void>),
 *   nowMs?: () => number,
 *   attempts?: {get: () => Promise<number>, set: (ms: number) => Promise<void>},
 * }} deps
 *   onLocalChange runs when a sync changed lists on this device.
 *   onFiltersChange runs when a sync brought in newer filters.
 *   attempts keeps the time of the last sync. Give it session storage in
 *   the service worker, because Chrome stops an idle worker and its memory
 *   is lost.
 */
export function createExtSync({ store, makeClient, clock = defaultClock, onLocalChange = () => {}, onFiltersChange = () => {}, nowMs = () => Date.now(), attempts = memoryAttempts() }) {
  const syncer = createSyncer({ storage: { ...store, importAll: store.importBackup }, makeClient, clock, onLocalChange });

  /** Pulls and pushes the filters. Returns true when newer filters came in. */
  async function syncFilters() {
    const state = await store.getSyncState();
    if (!state) return false;
    const client = makeClient(state.token);
    for (let attempt = 1; ; attempt++) {
      const remote = await client.readFile(state.owner, state.repo, SETTINGS_FILE_NAME);
      const theirs = remote ? parseSettingsFile(remote.text) : null;
      if (remote && !theirs) throw fail("bad-file");
      let changedAt = await store.getCriteriaChangedAt();
      // Filters saved before sync existed have no date. Share them if GitHub has none.
      if (!changedAt && !theirs && !isEmptyCriteria(await store.getCriteria())) {
        changedAt = clock.now();
        await store.setCriteria(await store.getCriteria(), changedAt);
      }
      if (theirs && theirs.criteriaChangedAt > (changedAt ?? "")) {
        await store.setCriteria(theirs.criteria, theirs.criteriaChangedAt);
        await onFiltersChange();
        return true;
      }
      // Nothing to share, or GitHub already has these filters.
      if (!changedAt || theirs?.criteriaChangedAt === changedAt) return false;
      try {
        const text = settingsFileText(await store.getCriteria(), changedAt);
        await client.writeFile(state.owner, state.repo, SETTINGS_FILE_NAME, text, remote?.sha ?? null, `Sync ${APP_NAME} filters`);
        return false;
      } catch (e) {
        if (codeOf(e) !== "conflict" || attempt >= SYNC_MAX_TRIES) throw e;
      }
    }
  }

  /** Syncs the filters, and keeps the error on the connection if that fails. */
  async function filtersStep(lists) {
    try {
      return { ...lists, filtersChanged: await syncFilters() };
    } catch (e) {
      const error = codeOf(e);
      const state = await store.getSyncState();
      if (state) await store.saveSyncState({ ...state, lastError: error });
      return { ok: false, error };
    }
  }

  /** The lists first, with Cascade's cycle, then the filters. */
  async function cycle() {
    await attempts.set(nowMs());
    const lists = await syncer.syncNow();
    return lists.ok ? filtersStep(lists) : lists;
  }

  // One sync at a time, as in Cascade's cycle: a sync asked for during a
  // sync runs once after it, so two syncs never write the filters file at
  // the same time.
  let running = null;
  let queued = null;
  function syncNow() {
    if (!running) {
      running = cycle()
        .catch(() => ({ ok: false, error: "server" }))
        .finally(() => { running = null; });
      return running;
    }
    if (!queued) {
      queued = running.then(() => {
        queued = null;
        return syncNow();
      });
    }
    return queued;
  }

  return {
    syncNow,

    /** For a new tab: syncs if connected and the last sync started over a minute ago. */
    async syncOnOpen() {
      if (!(await store.getSyncState()) || nowMs() - (await attempts.get()) < SYNC_ON_SHOW_MS) return null;
      return syncNow();
    },

    /** Checks the repository and the token, then syncs. Keeps nothing if that fails. */
    async connect(conn) {
      await attempts.set(nowMs());
      // Cascade's connect already syncs the lists, so only the filters are left.
      const r = await syncer.connect(conn);
      if (!r.ok) return r;
      const all = await filtersStep(r);
      if (!all.ok && all.error === "bad-file") await syncer.disconnect();
      return all;
    },

    disconnect: () => syncer.disconnect(),

    /** The connection, without the token. */
    async status() {
      const s = await store.getSyncState();
      if (!s) return { connected: false };
      return { connected: true, owner: s.owner, repo: s.repo, lastSyncAt: s.lastSyncAt, lastError: s.lastError };
    },

    /** Export to GitHub: a full backup in the backups folder. It dates the last backup. */
    async exportBackup() {
      const r = await syncer.exportBackup();
      if (r.ok) await store.markBackedUp(r.exportedAt);
      return r;
    },
    listBackups: () => syncer.listBackups(),
    readBackup: (path) => syncer.readBackup(path),
  };
}

/** Keeps the time of the last sync in memory, for tests and pages. */
function memoryAttempts() {
  let last = 0;
  return { get: async () => last, set: async (ms) => { last = ms; } };
}
