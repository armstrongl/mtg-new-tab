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
});

/**
 * @typedef {{get: (keys: string|string[]) => Promise<Record<string, any>>, set: (items: Record<string, any>) => Promise<void>}} StorageArea
 * @typedef {import("../lib/lists.js").CardList} CardList
 * @typedef {import("../lib/export.js").HistoryItem} HistoryItem
 */

/**
 * @param {StorageArea} area For example chrome.storage.local.
 * @param {import("../lib/lists.js").Clock} [clock]
 */
export function createStore(area, clock = defaultClock) {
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

  async function setCriteria(criteria) {
    await area.set({ [KEYS.criteria]: normalizeCriteria(criteria) });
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
  async function saveList(list) {
    const saved = { ...list, updatedAt: clock.now() };
    const lists = await getLists();
    const i = lists.findIndex((l) => l.id === list.id);
    const next = i >= 0 ? lists.map((l) => (l.id === list.id ? saved : l)) : [...lists, saved];
    const deletions = await read(KEYS.deletions, []);
    await area.set({ [KEYS.lists]: next, [KEYS.deletions]: deletions.filter((d) => d.id !== list.id) });
    await touchSettings({ lastUsedListId: list.id });
  }

  /** Removes the list and keeps a deletion marker, as Cascade does. */
  async function deleteList(id) {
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
  async function addHistory(card, query) {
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

  /** A backup that Cascade and this extension can both import. */
  async function exportBackup() {
    const now = clock.now();
    const backup = makeBackup(await getAll(), now);
    await area.set({ [KEYS.settings]: { ...(await getSettings()), lastBackupAt: now } });
    return backup;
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
    const data = mode === "replace" ? replaceData(backup) : mergeData(await getAll(), backup);
    const items = {
      [KEYS.lists]: data.lists,
      [KEYS.presets]: data.presets ?? [],
      [KEYS.history]: data.history,
      [KEYS.deletions]: data.deletions ?? [],
      [KEYS.settings]: { ...data.settings, lastChangeAt: clock.now() },
    };
    if (mode === "replace") items[KEYS.criteria] = normalizeCriteria(data.settings.lastCriteria);
    await area.set(items);
  }

  return {
    getCriteria, setCriteria, getLists, saveList, deleteList, getHistory, addHistory,
    getSettings, getAll, exportBackup, importBackup,
  };
}
