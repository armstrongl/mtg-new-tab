// The "Sync with GitHub" section of the lists page: connect, Sync now,
// Export to GitHub, Choose a backup on GitHub, and Disconnect. The service
// worker does the work (src/ext/sync.js). The token goes from the form to
// the service worker and is never shown again.

import { parseRepo, syncErrorText, tokenUrl } from "../lib/sync.js";
import { clear, h } from "./dom.js";
import { askForGitHub } from "./github-permission.js";
import { guarded, SOMETHING_FAILED } from "./guard.js";
import { GITHUB_ORIGINS, MESSAGES, send } from "./messages.js";

/**
 * @param {{
 *   panel: HTMLElement,
 *   statusEl: HTMLElement,
 *   offerImport: (parsed: any, statusEl: HTMLElement) => void|Promise<void>,
 *   onListsChanged: () => void,
 * }} deps
 */
export function mountSyncPanel({ panel, statusEl, offerImport, onListsChanged }) {
  const say = (text) => { statusEl.textContent = text; };
  const failure = (r) => syncErrorText(r?.error ?? "server");
  // Each handler says when the service worker or Chrome fails.
  const safe = (fn) => guarded(fn, () => say(SOMETHING_FAILED));

  const render = safe(async () => {
    const status = await send({ type: MESSAGES.syncStatus });
    clear(panel);
    if (status?.connected) renderConnected(status);
    else renderConnectForm();
  });

  function renderConnected(status) {
    const where = `${status.owner}/${status.repo}`;
    const last = status.lastSyncAt ? ` Last sync: ${new Date(status.lastSyncAt).toLocaleString()}.` : "";
    const pickSlot = h("div", { class: "github-pick" });
    panel.append(
      h("p", {}, "Syncing with ", h("a", { href: `https://github.com/${where}`, target: "_blank", rel: "noopener" }, where), `.${last}`),
      status.lastError ? h("p", { class: "error" }, syncErrorText(status.lastError)) : null,
      h("p", { class: "actions" },
        h("button", { type: "button", "on:click": syncNow }, "Sync now"),
        h("button", { type: "button", "on:click": exportToGitHub }, "Export to GitHub"),
        h("button", { type: "button", "on:click": () => chooseBackup(pickSlot) }, "Choose a backup on GitHub"),
        h("button", { type: "button", class: "danger", "on:click": disconnect }, "Disconnect")),
      pickSlot,
    );
  }

  function renderConnectForm() {
    const repoInput = h("input", { type: "text", id: "sync-repo", placeholder: "account/name", autocomplete: "off", spellcheck: "false" });
    const tokenInput = h("input", { type: "password", id: "sync-token", autocomplete: "off" });
    const tokenLink = h("a", { href: tokenUrl(""), target: "_blank", rel: "noopener" }, "Create a token");
    repoInput.addEventListener("input", () => { tokenLink.href = tokenUrl(parseRepo(repoInput.value)?.owner ?? ""); });

    const connect = safe(async (e) => {
      e.preventDefault();
      const repo = parseRepo(repoInput.value);
      if (!repo) return say("Enter the repository as account/name, for example me/cards.");
      const token = tokenInput.value.trim();
      if (!token) return say("Paste a token. Select Create a token to make one.");
      // Chrome asks for GitHub here, from the click, and only the first time.
      // Nothing may await before this request (src/ext/github-permission.js).
      const granted = await askForGitHub();
      if (!granted) return say("Sync needs access to GitHub. Select Connect again, then select Allow.");
      say("Connecting…");
      const r = await send({ type: MESSAGES.syncConnect, ...repo, token });
      if (!r?.ok) return say(failure(r));
      tokenInput.value = "";
      say("Connected. Your lists and filters are synced.");
      await render();
      onListsChanged();
    });

    panel.append(
      h("p", {}, "Keep your lists and filters in a private GitHub repository, and use them on each computer. To see the same lists in Cascade, use the repository that Cascade syncs to."),
      h("form", { class: "sync-form", "on:submit": connect },
        h("label", { for: "sync-repo" }, "Repository"), repoInput,
        h("label", { for: "sync-token" }, "Token"), tokenInput,
        h("p", { class: "help" }, tokenLink, ": GitHub opens with the settings filled in. Under Repository access, choose only your repository."),
        h("button", { type: "submit", class: "primary" }, "Connect")),
    );
  }

  const syncNow = safe(async () => {
    say("Syncing…");
    const r = await send({ type: MESSAGES.syncNow });
    say(r?.ok ? "Synced." : failure(r));
    await render();
    onListsChanged();
  });

  const exportToGitHub = safe(async () => {
    say("Saving a backup to GitHub…");
    const r = await send({ type: MESSAGES.githubExport });
    say(r?.ok ? `Backup saved to GitHub as ${r.path}.` : failure(r));
  });

  /** Lists the backups in the repository, to choose one to import. */
  const chooseBackup = safe(async (slot) => {
    clear(slot);
    const r = await send({ type: MESSAGES.githubList });
    if (!r?.ok) return say(failure(r));
    if (r.files.length === 0) return say("The repository has no backups yet. Select Export to GitHub to save one.");
    const select = h("select", { id: "github-file" }, r.files.map((f) => h("option", { value: f.path }, f.name)));
    const open = safe(async () => {
      const got = await send({ type: MESSAGES.githubRead, path: select.value });
      if (!got?.ok) return say(failure(got));
      let parsed;
      try {
        parsed = JSON.parse(got.text);
      } catch {
        return say("That file isn't a backup.");
      }
      await offerImport(parsed, statusEl);
    });
    slot.append(
      h("label", { for: "github-file" }, "Backup on GitHub"), select,
      h("button", { type: "button", "on:click": open }, "Open backup"));
  });

  const disconnect = safe(async () => {
    const r = await send({ type: MESSAGES.syncDisconnect });
    // Keep the permission while the token may still be saved.
    if (!r?.ok) return say(failure(r));
    // Sync was the only reason for the GitHub permission.
    await chrome.permissions.remove({ origins: GITHUB_ORIGINS }).catch(() => {});
    say("Disconnected. Your lists stay on this computer and on GitHub.");
    await render();
  });

  render();
  return { render };
}
