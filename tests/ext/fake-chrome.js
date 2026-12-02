// A fake chrome.storage area for tests. It copies values in and out as JSON,
// as Chrome does, so a test can't change stored data by changing an object
// it passed in.

/** @returns {import("../../src/ext/store.js").StorageArea & {data: Map<string, string>, writes: number}} */
export function fakeArea(initial = {}) {
  const data = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  const area = {
    data,
    writes: 0,
    async get(keys) {
      const list = keys === null || keys === undefined ? [...data.keys()] : Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (data.has(k)) out[k] = JSON.parse(data.get(k));
      return out;
    },
    async set(items) {
      area.writes++;
      for (const [k, v] of Object.entries(items)) {
        if (v === undefined) continue;
        data.set(k, JSON.stringify(v));
      }
    },
    async remove(keys) {
      area.writes++;
      for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k);
    },
  };
  return area;
}
