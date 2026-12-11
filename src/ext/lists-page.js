// The Lists page: make, rename and delete lists, change quantities, export
// Arena text, download or import a backup that Cascade also reads, and
// GitHub sync (src/ext/sync-panel.js).

import { BACKUP_REMINDER_DAYS, FAN_CONTENT_NOTICE } from "../lib/config.js";
import { arenaText, backupFileName, needsBackupReminder, validateBackup } from "../lib/export.js";
import { importSummary } from "./backup-info.js";
import { createList, removeEntry, renameList, sortEntries, totalQuantity, updateEntry } from "../lib/lists.js";
import { clear, h, keepFocus } from "./dom.js";
import { MESSAGES, send } from "./messages.js";
import { createStore, KEYS } from "./store.js";
import { listTint } from "./tint.js";
import { mountSyncPanel } from "./sync-panel.js";
import { scryfallUrl } from "./urls.js";
import { guarded, SOMETHING_FAILED } from "./guard.js";

const store = createStore(chrome.storage.local);
const index = document.getElementById("list-index");
const detail = document.getElementById("list-detail");
const backupStatus = document.getElementById("backup-status");
const importDialog = /** @type {HTMLDialogElement} */ (document.getElementById("import-dialog"));

document.getElementById("fan-notice").textContent = FAN_CONTENT_NOTICE;

/** @type {string|null} */
let selectedId = new URLSearchParams(location.search).get("list");

/** The last backup date, and a reminder when the lists changed long after it. */
async function renderBackupWhen() {
  const el = document.getElementById("backup-when");
  const settings = await store.getSettings();
  const remind = needsBackupReminder(settings, Date.now(), BACKUP_REMINDER_DAYS);
  el.className = remind ? "remind" : "";
  if (!settings.lastBackupAt) {
    el.textContent = remind ? "You have no backup yet. Download one, or turn on sync, to keep your lists safe." : "No backup yet.";
  } else {
    const when = new Date(settings.lastBackupAt).toLocaleDateString();
    el.textContent = remind
      ? `Last backup: ${when}. Your lists changed since then. Download a new backup.`
      : `Last backup: ${when}.`;
  }
}

const announce = document.getElementById("announce");

/** Says on the page that a change or a redraw failed. The next draw removes it. */
function failed() {
  detail.querySelector(".page-error")?.remove();
  detail.prepend(h("p", { class: "error page-error", role: "alert" }, SOMETHING_FAILED));
}

/** A list handler that says when storage or the service worker fails. */
const safe = (fn) => guarded(fn, failed);
/** A backup handler, which says so in the Backup section. */
const safeBackup = (fn) => guarded(fn, () => { backupStatus.textContent = SOMETHING_FAILED; });

/** Draws the page again, and keeps the keyboard focus where it was. */
const render = safe(() => keepFocus(document.body, drawPage));

async function drawPage() {
  renderBackupWhen();
  const lists = [...(await store.getLists())].sort((a, b) => a.name.localeCompare(b.name));
  if (!lists.some((l) => l.id === selectedId)) selectedId = lists[0]?.id ?? null;

  clear(index);
  for (const list of lists) {
    index.append(h("li", {},
      h("button", {
        type: "button", class: list.id === selectedId ? "selected" : "", "data-focus": `list:${list.id}`,
        "aria-current": list.id === selectedId ? "true" : null,
        "on:click": () => {
          selectedId = list.id;
          render();
        },
      },
      h("span", { class: "dot", "data-tint": listTint(list), "aria-hidden": "true" }),
      h("span", { class: "list-name" }, list.name),
      h("span", { class: "count" }, String(totalQuantity(list.entries))))));
  }

  clear(detail);
  const list = lists.find((l) => l.id === selectedId);
  document.documentElement.dataset.tint = list ? listTint(list) : "c";
  if (!list) {
    detail.append(emptyState("You have no lists yet.", "Save a card from a new tab, or add a list here."));
    return;
  }
  renderList(list);
}

/** An outlined card slot, a short title, and what to do next. */
function emptyState(title, next) {
  return h("div", { class: "empty-state" },
    h("div", { class: "empty-slot", "aria-hidden": "true" }),
    h("p", {}, h("strong", {}, title), " ", next));
}

function renderList(list) {
  const nameInput = h("input", { type: "text", value: list.name, "aria-label": "List name" });
  const arena = h("textarea", { readonly: true, rows: "8", "aria-label": "Arena text", hidden: true });
  const copyStatus = h("span", { role: "status" });

  detail.append(
    h("form", {
      class: "inline-form",
      "on:submit": safe(async (e) => {
        e.preventDefault();
        if (!nameInput.value.trim()) return;
        await store.changeList(list.id, (l) => renameList(l, nameInput.value));
        render();
      }),
    }, nameInput, h("button", { type: "submit" }, "Rename")),
    h("p", { class: "actions" },
      h("button", {
        type: "button",
        "on:click": async () => {
          arena.value = arenaText(list);
          arena.hidden = false;
          try {
            await navigator.clipboard.writeText(arena.value);
            copyStatus.textContent = "Copied. Paste it in MTG Arena under Decks, Import.";
          } catch {
            copyStatus.textContent = "Select the text below and copy it.";
          }
        },
      }, "Copy for Arena"),
      h("button", {
        type: "button", class: "danger",
        "on:click": safe(async () => {
          if (!confirm(`Delete the list "${list.name}"? Its cards are removed too.`)) return;
          await store.deleteList(list.id);
          selectedId = null;
          render();
        }),
      }, "Delete list"),
      copyStatus),
    arena,
  );

  if (list.entries.length === 0) {
    detail.append(emptyState("No cards yet.", "Open a new tab and select Save."));
    return;
  }

  const rows = sortEntries(list.entries, "name").map((entry) => {
    // Each change starts from the saved list, so quick clicks all count.
    const change = safe(async (by) => {
      const next = await store.changeList(list.id, (l) => {
        const saved = l.entries.find((e) => e.id === entry.id);
        return saved ? updateEntry(l, entry.id, { quantity: Math.max(1, saved.quantity + by) }) : l;
      });
      const now = next?.entries.find((e) => e.id === entry.id);
      if (now) announce.textContent = `${now.quantity} ${now.quantity === 1 ? "copy" : "copies"} of ${entry.card.name}.`;
      render();
    });
    // A card from a backup or a sync file can carry any address. Use only Scryfall's.
    const thumb = scryfallUrl(entry.card.images?.[0]?.small);
    const link = scryfallUrl(entry.card.scryfallUri);
    return h("li", { class: "entry" },
      thumb ? h("img", { src: thumb, alt: "", width: "73", height: "102", loading: "lazy" }) : h("span", { class: "thumb-empty" }),
      h("span", { class: "entry-name" },
        link ? h("a", { href: link, target: "_blank", rel: "noopener" }, entry.card.name) : h("span", {}, entry.card.name),
        h("span", { class: "meta" }, entry.card.typeLine)),
      h("span", { class: "qty" },
        h("button", {
          type: "button", "aria-label": `One less ${entry.card.name}`, disabled: entry.quantity <= 1,
          "data-focus": `less:${entry.id}`,
          "on:click": () => change(-1),
        }, "−"),
        h("span", {}, String(entry.quantity)),
        h("button", {
          type: "button", "aria-label": `One more ${entry.card.name}`,
          "data-focus": `more:${entry.id}`,
          "on:click": () => change(1),
        }, "+")),
      h("button", {
        type: "button", class: "link",
        "on:click": safe(async () => {
          await store.changeList(list.id, (l) => removeEntry(l, entry.id));
          announce.textContent = `Removed ${entry.card.name}.`;
          render();
        }),
      }, "Remove"));
  });
  detail.append(h("ul", { class: "entries" }, rows));
}

document.getElementById("new-list-form").addEventListener("submit", safe(async (e) => {
  e.preventDefault();
  const input = /** @type {HTMLInputElement} */ (document.getElementById("new-list-input"));
  if (!input.value.trim()) return;
  const list = createList(input.value);
  await store.saveList(list);
  input.value = "";
  selectedId = list.id;
  render();
}));

document.getElementById("export-backup").addEventListener("click", safeBackup(async () => {
  const backup = await store.exportBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  h("a", { href: url, download: backupFileName(backup.exportedAt) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  backupStatus.textContent = "Backup downloaded.";
  renderBackupWhen();
}));

/** @type {import("../lib/export.js").Backup|null} */
let pending = null;

/**
 * Checks a parsed backup, then asks Merge or Replace.
 * @param {any} parsed
 * @param {HTMLElement} statusEl Where to say what is wrong with the file.
 */
async function offerImport(parsed, statusEl) {
  const check = validateBackup(parsed);
  if (!check.ok) {
    statusEl.textContent = check.errors.join(" ");
    return;
  }
  pending = check.backup;
  document.getElementById("import-summary").textContent = importSummary(await store.getAll(), check.backup);
  importDialog.returnValue = "";
  importDialog.showModal();
}

document.getElementById("import-backup").addEventListener("click", () => document.getElementById("import-file").click());
document.getElementById("import-file").addEventListener("change", async (e) => {
  const input = /** @type {HTMLInputElement} */ (e.target);
  const file = input.files?.[0];
  input.value = "";
  if (file) importFile(file);
});

importDialog.addEventListener("close", safeBackup(async () => {
  const mode = importDialog.returnValue;
  if (!pending || (mode !== "merge" && mode !== "replace")) return;
  await store.importBackup(pending, mode);
  pending = null;
  if (mode === "replace") await send({ type: MESSAGES.filtersChanged });
  backupStatus.textContent = mode === "replace" ? "Backup imported. Your data is now the file's data." : "Backup merged.";
  render();
}));

/** Reads a backup file from the computer, then asks Merge or Replace. */
const importFile = safeBackup(async (file) => {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    backupStatus.textContent = "That file isn't a backup. Choose a .json backup from this extension or Cascade.";
    return;
  }
  await offerImport(parsed, backupStatus);
});

// A backup file dropped anywhere on the page.
document.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  document.body.classList.add("dropping");
});
document.addEventListener("dragleave", (e) => {
  if (e.relatedTarget === null) document.body.classList.remove("dropping");
});
document.addEventListener("drop", (e) => {
  const file = e.dataTransfer?.files?.[0];
  document.body.classList.remove("dropping");
  if (!file) return;
  e.preventDefault();
  importFile(file);
});

// Sync can change the lists from the service worker. Show the new lists.
let redraw = null;
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !(KEYS.lists in changes)) return;
  clearTimeout(redraw);
  redraw = setTimeout(function drawWhenFree() {
    // Don't wipe a list name that the person is typing. Try again later.
    const typing = document.activeElement instanceof HTMLInputElement && document.activeElement.type === "text";
    redraw = typing ? setTimeout(drawWhenFree, 1000) : (render(), null);
  }, 100);
});

mountSyncPanel({
  panel: document.getElementById("sync-panel"),
  statusEl: document.getElementById("sync-status"),
  offerImport,
  onListsChanged: render,
});

render();
