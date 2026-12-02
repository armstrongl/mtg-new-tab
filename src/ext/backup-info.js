// What an import will do, in plain words, so the person can choose Merge or
// Replace knowing the result. Pure module.

import { mergeData } from "../lib/export.js";

const lists = (n) => `${n} ${n === 1 ? "list" : "lists"}`;

/** "a", "a and b", "a, b, and c" */
function joined(parts) {
  if (parts.length <= 1) return parts.join("");
  if (parts.length === 2) return parts.join(" and ");
  return `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}

/**
 * @param {import("../lib/export.js").AppData} current The data on this device.
 * @param {import("../lib/export.js").Backup} backup A backup that validateBackup accepted.
 */
export function importSummary(current, backup) {
  const before = new Map(current.lists.map((l) => [l.id, l]));
  const after = mergeData({ ...current, deletions: current.deletions ?? [] }, backup).lists;
  const afterIds = new Set(after.map((l) => l.id));
  const added = after.filter((l) => !before.has(l.id)).length;
  const updated = after.filter((l) => before.has(l.id) && before.get(l.id).updatedAt !== l.updatedAt).length;
  const removed = current.lists.filter((l) => !afterIds.has(l.id)).length;

  const changes = [];
  if (added) changes.push(`adds ${lists(added)}`);
  if (updated) changes.push(`updates ${lists(updated)}`);
  if (removed) changes.push(`removes ${lists(removed)}`);
  const merge = changes.length ? `Merge ${joined(changes)}.` : "Merge changes none of your lists.";

  const fileIds = new Set(backup.lists.map((l) => l.id));
  const lost = current.lists.filter((l) => !fileIds.has(l.id)).length;
  const replace = `Replace keeps only the file's ${lists(backup.lists.length)}${lost ? ` and removes ${lost} of yours` : ""}.`;
  return `${merge} ${replace}`;
}
