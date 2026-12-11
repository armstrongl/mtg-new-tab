// Saved data for the extension: filters, lists, draw history, settings, and
// deletion markers. It keeps the data in a chrome.storage area. The area is
// passed in, so tests can use a fake one (see tests/ext/fake-chrome.js).
//
// The data has the same shape as Cascade's AppData, so backups move between
// the two apps (src/lib/export.js).

import { HISTORY_LIMIT } from "../lib/config.js";
import { defaultSettings, makeBackup, mergeData, replaceData } from "../lib/export.js";
import { defaultClock } from "../lib/lists.js";
import { emptyCriteria, normalizeCriteria } from "../lib/query.js";

/** Storage keys. Do not change them after release. */
export const KEYS = Object.freeze({
  criteria: "criteria",
  lists: "lists",
  history: "history",
  settings: "settings",
  deletions: "deletions",
  /** Cascade's custom presets. The extension doesn't use them, but keeps them for backups and sync. */
  presets: "presets",
  /** The GitHub sync connection, with its token. Never in a backup or a sync file. */
  sync: "sync",
  /** When the filters last changed on any device. Sync keeps the newer filters. */
  criteriaChangedAt: "criteriaChangedAt",
});

/**
 * @typedef {{get: (keys: string|string[]) => Promise<Record<string, any>>, set: (items: Record<string, any>) => Promise<void>, remove: (keys: string|string[]) => Promise<void>}} StorageArea
 * @typedef {import("../lib/lists.js").CardList} CardList
 * @typedef {import("../lib/export.js").HistoryItem} HistoryItem
 */

/**
 * @param {StorageArea} area For example chrome.storage.local.
 * @param {import("../lib/lists.js").Clock} [clock]
 */
export function createStore(area, clock = defaultClock) {
  // Changes that read, change and write the same key run one at a time, so
  // two quick changes in one page or worker can't overwrite each other.
  let chain = Promise.resolve();
  const serial = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };

  async function read(key, fallback) {
    const got = await area.get(key);
    return got[key] === undefined ? fallback : got[key];
  }

  async function touchSettings(changes = {}) {
    const settings = { ...(await getSettings()), ...changes, lastChangeAt: clock.now() };
    await area.set({ [KEYS.settings]: settings });
    return settings;
  }

  /**
   * The filters for new tabs. With nothing saved, any card can come up,
   * like the extension's first run.
   * @returns {Promise<import("../lib/query.js").Criteria>}
   */
  async function getCriteria() {
    const stored = await read(KEYS.criteria, null);
    return stored ? normalizeCriteria(stored) : emptyCriteria();
  }

  /**
   * @param {any} criteria
   * @param {string} [changedAt] When they changed. Now, unless sync brings
   *   in filters that changed on another device.
   */
  async function setCriteria(criteria, changedAt = clock.now()) {
    await area.set({ [KEYS.criteria]: normalizeCriteria(criteria), [KEYS.criteriaChangedAt]: changedAt });
  }

  /** @returns {Promise<string|null>} */
  async function getCriteriaChangedAt() {
    return read(KEYS.criteriaChangedAt, null);
  }

  /** Dates the last backup, for a backup made outside exportBackup. */
  async function markBackedUp(at) {
    await area.set({ [KEYS.settings]: { ...(await getSettings()), lastBackupAt: at } });
  }

  /** @returns {Promise<CardList[]>} */
  async function getLists() {
    const lists = await read(KEYS.lists, []);
    return Array.isArray(lists) ? lists : [];
  }

  /**
   * Adds the list, or replaces the list with the same ID, and dates the
   * change. Saving a deleted list again undoes the delete, as in Cascade.
   */
  function saveList(list) {
    return serial(() => writeList(list));
  }

  async function writeList(list) {
    const saved = { ...list, updatedAt: clock.now() };
    const lists = await getLists();
    const i = lists.findIndex((l) => l.id === list.id);
    const next = i >= 0 ? lists.map((l) => (l.id === list.id ? saved : l)) : [...lists, saved];
    const deletions = await read(KEYS.deletions, []);
    await area.set({ [KEYS.lists]: next, [KEYS.deletions]: deletions.filter((d) => d.id !== list.id) });
    await touchSettings({ lastUsedListId: list.id });
  }

  /**
   * Reads the stored list again, changes it with `change`, and saves it.
   * Use this for edits from a page, so that the edit starts from the saved
   * list and not from the copy that the page drew.
   * @param {string} id
   * @param {(list: CardList) => CardList} change
   * @returns {Promise<CardList|null>} The saved list, or null if it is gone.
   */
  function changeList(id, change) {
    return serial(async () => {
      const list = (await getLists()).find((l) => l.id === id);
      if (!list) return null;
      const next = change(list);
      await writeList(next);
      return next;
    });
  }

  /** Removes the list and keeps a deletion marker, as Cascade does. */
  function deleteList(id) {
    return serial(() => removeList(id));
  }

  async function removeList(id) {
    const lists = await getLists();
    const deletions = await read(KEYS.deletions, []);
    const settings = await getSettings();
    await area.set({
      [KEYS.lists]: lists.filter((l) => l.id !== id),
      [KEYS.deletions]: [...deletions.filter((d) => d.id !== id), { id, kind: "list", deletedAt: clock.now() }],
    });
    await touchSettings({ lastUsedListId: settings.lastUsedListId === id ? null : settings.lastUsedListId });
  }

  /** @returns {Promise<HistoryItem[]>} Newest first. */
  async function getHistory() {
    const history = await read(KEYS.history, []);
    return Array.isArray(history) ? history : [];
  }

  /** Adds a drawn card to the history and keeps the newest HISTORY_LIMIT items. */
  function addHistory(card, query) {
    return serial(() => writeHistory(card, query));
  }

  async function writeHistory(card, query) {
    const item = { id: clock.makeId(), card, query, drawnAt: clock.now() };
    const history = [item, ...(await getHistory())].slice(0, HISTORY_LIMIT);
    await area.set({ [KEYS.history]: history });
    return item;
  }

  /** @returns {Promise<import("../lib/export.js").Settings>} */
  async function getSettings() {
    return { ...defaultSettings(), ...(await read(KEYS.settings, {})) };
  }

  /** Everything, in Cascade's AppData shape. */
  async function getAll() {
    const settings = { ...(await getSettings()), lastCriteria: await getCriteria() };
    return {
      lists: await getLists(),
      presets: await read(KEYS.presets, []),
      history: await getHistory(),
      settings,
      deletions: await read(KEYS.deletions, []),
    };
  }

  /** A backup that Cascade and this extension can both import. Changes nothing. */
  async function exportAll() {
    return makeBackup(await getAll(), clock.now());
  }

  /** A backup for the user to keep. It dates the last backup. */
  async function exportBackup() {
    const backup = await exportAll();
    await markBackedUp(backup.exportedAt);
    return backup;
  }

  /**
   * While sync is on, Replace must win over the copy on GitHub: every item
   * it removes gets a deletion marker, and every item it brings in counts as
   * changed now. The same rule as Cascade's src/storage/index.js.
   * @param {import("../lib/export.js").AppData} next
   * @param {import("../lib/export.js").AppData} current
   */
  function replaceForSync(next, current) {
    const now = clock.now();
    const keep = new Set([...next.lists, ...next.presets].map((x) => x.id));
    const marks = new Map((next.deletions ?? []).filter((d) => !keep.has(d.id)).map((d) => [d.id, d]));
    for (const l of current.lists) if (!keep.has(l.id)) marks.set(l.id, { id: l.id, kind: "list", deletedAt: now });
    for (const p of current.presets) if (!keep.has(p.id)) marks.set(p.id, { id: p.id, kind: "preset", deletedAt: now });
    return {
      ...next,
      lists: next.lists.map((l) => ({ ...l, updatedAt: now })),
      presets: next.presets.map((p) => ({ ...p, updatedAt: now })),
      deletions: [...marks.values()],
    };
  }

  /**
   * Imports a backup that validateBackup accepted. Merge keeps the newer copy
   * of each list and the current filters. Replace makes the file's data all
   * of the data, its filters included. Cascade's presets are kept, though
   * the extension doesn't use them, so they go back out in the next backup.
   * @param {import("../lib/export.js").Backup} backup
   * @param {"merge"|"replace"} mode
   */
  async function importBackup(backup, mode) {
    const current = await getAll();
    let data = mode === "replace" ? replaceData(backup) : mergeData(current, backup);
    if (mode === "replace" && (await getSyncState())) data = replaceForSync(data, current);
    const items = {
      [KEYS.lists]: data.lists,
      [KEYS.presets]: data.presets ?? [],
      [KEYS.history]: data.history,
      [KEYS.deletions]: data.deletions ?? [],
      [KEYS.settings]: { ...withoutCriteria(data.settings), lastChangeAt: clock.now() },
    };
    if (mode === "replace") {
      items[KEYS.criteria] = normalizeCriteria(data.settings.lastCriteria);
      items[KEYS.criteriaChangedAt] = clock.now();
    }
    await area.set(items);
  }

  // The filters have their own key, so settings never keep a second copy.
  const withoutCriteria = ({ lastCriteria, ...rest }) => rest;

  /**
   * Replaces the synced data with the result of a sync merge: lists,
   * presets, deletion markers, and settings. History, the filters, and the
   * connection stay as they are.
   * @param {import("../lib/export.js").AppData} data
   */
  async function writeSynced(data) {
    await area.set({
      [KEYS.lists]: data.lists,
      [KEYS.presets]: data.presets ?? [],
      [KEYS.deletions]: data.deletions ?? [],
      [KEYS.settings]: withoutCriteria(data.settings),
    });
  }

  /** @returns {Promise<{owner: string, repo: string, token: string, sha: string|null, lastSyncAt: string|null, lastError: string|null}|null>} */
  async function getSyncState() {
    return read(KEYS.sync, null);
  }

  async function saveSyncState(state) {
    await area.set({ [KEYS.sync]: state });
  }

  /** Removes the connection and its token. The data stays. */
  async function clearSyncState() {
    await area.remove(KEYS.sync);
  }

  return {
    getCriteria, setCriteria, getCriteriaChangedAt, markBackedUp, getLists, saveList, changeList, deleteList, getHistory, addHistory,
    getSettings, getAll, exportAll, exportBackup, importBackup,
    // For the sync cycle in src/lib/sync-cycle.js, with the names it uses.
    collect: getAll, writeSynced, getSyncState, saveSyncState, clearSyncState,
  };
}
