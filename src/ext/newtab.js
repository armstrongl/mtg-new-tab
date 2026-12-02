// The new tab page: one random card that matches the saved filters, a
// button for another card, Save to list, and the Filters dialog.

import { FAN_CONTENT_NOTICE } from "../lib/config.js";
import { imageAlt, needsTextVersion, rarityName } from "../lib/cards.js";
import { addCard, createList } from "../lib/lists.js";
import { savedIn, savedIndex } from "../lib/saved.js";
import { clear, h } from "./dom.js";
import { mountFiltersForm, summary } from "./filters-form.js";
import { MESSAGES, send } from "./messages.js";
import { createStore } from "./store.js";
import { tintFor, tintName } from "./tint.js";

const store = createStore(chrome.storage.local);
const area = document.getElementById("card-area");
const summaryEl = document.getElementById("summary");
const dialog = /** @type {HTMLDialogElement} */ (document.getElementById("filters-dialog"));
const NEW_LIST = "__new__";

document.getElementById("fan-notice").textContent = FAN_CONTENT_NOTICE;

/** @type {import("../lib/cards.js").CardSnapshot|null} */
let current = null;

async function showSummary() {
  summaryEl.textContent = summary(await store.getCriteria());
}

function status(text, ...extra) {
  clear(area);
  area.append(h("div", { class: "status" }, h("p", {}, text), ...extra));
}

/** A card-shaped placeholder while the card loads. */
function loading() {
  clear(area);
  area.append(h("div", { class: "loading" },
    h("div", { class: "card-skeleton", "aria-hidden": "true" }),
    h("p", { class: "status" }, "Getting a card…")));
}

async function loadCard() {
  loading();
  /** @type {import("./card-source.js").NextResult} */
  let result;
  try {
    result = await send({ type: MESSAGES.next });
  } catch {
    result = { error: { kind: "extension", message: "The extension couldn't get a card. Reload the page and try again." }, query: "" };
  }
  if ("error" in result) {
    current = null;
    status(result.error.message,
      h("p", { class: "actions" },
        h("button", { type: "button", "on:click": loadCard }, "Try again"),
        h("button", { type: "button", "on:click": openFilters }, "Change filters")));
    return;
  }
  current = result.card;
  await renderCard(result.card);
}

function cardImage(card) {
  if (needsTextVersion(card)) {
    return h("div", { class: "text-card", role: "img", "aria-label": imageAlt(card) },
      h("p", { class: "text-name" }, card.name, card.manaCost ? ` ${card.manaCost}` : ""),
      h("p", {}, card.typeLine),
      h("p", { class: "oracle" }, card.oracleText));
  }
  let face = 0;
  const src = (i) => card.images[i].large ?? card.images[i].normal ?? card.images[i].small;
  const img = h("img", { class: "card-image", src: src(0), alt: imageAlt(card), width: "488", height: "680" });
  const figure = h("figure", { class: "card-figure" }, img);
  if (card.images.length > 1) {
    figure.append(h("button", {
      type: "button", class: "flip",
      "on:click": () => {
        face = (face + 1) % card.images.length;
        img.src = src(face);
      },
    }, "Turn over"));
  }
  return figure;
}

async function renderCard(card) {
  const lists = await store.getLists();
  const settings = await store.getSettings();
  const places = savedIn(savedIndex(lists), card);

  const listSelect = h("select", { id: "list-select", "aria-label": "List" },
    lists.map((l) => h("option", { value: l.id, selected: l.id === settings.lastUsedListId }, l.name)),
    h("option", { value: NEW_LIST, selected: lists.length === 0 }, "New list…"));
  const nameInput = h("input", { type: "text", id: "new-list-name", placeholder: "List name", "aria-label": "New list name", hidden: lists.length > 0 });
  listSelect.addEventListener("change", () => {
    nameInput.hidden = listSelect.value !== NEW_LIST;
    if (!nameInput.hidden) nameInput.focus();
  });
  const saveStatus = h("p", { class: "save-status", role: "status" },
    places.length ? `Saved in ${places.map((p) => p.listName).join(", ")}.` : "");

  async function save(e) {
    e.preventDefault();
    let list;
    if (listSelect.value === NEW_LIST) {
      const name = nameInput.value.trim();
      if (!name) {
        saveStatus.textContent = "Type a name for the new list.";
        nameInput.focus();
        return;
      }
      list = createList(name);
    } else {
      list = (await store.getLists()).find((l) => l.id === listSelect.value);
      if (!list) {
        saveStatus.textContent = "That list is gone. Choose another list.";
        return;
      }
    }
    await store.saveList(addCard(list, card));
    saveStatus.textContent = `Saved to ${list.name}.`;
    if (listSelect.value === NEW_LIST) await renderCard(card);
  }

  const tint = tintFor(card);
  document.documentElement.dataset.tint = tint;
  clear(area);
  area.append(
    cardImage(card),
    h("section", { class: "card-info" },
      h("p", { class: "identity" }, h("span", { class: "dot", "aria-hidden": "true" }), `${tintName(tint)} card`),
      h("h1", {}, h("a", { href: card.scryfallUri, target: "_blank", rel: "noopener" }, card.name)),
      h("p", { class: "meta" }, `${card.setName} · ${rarityName(card.rarity)}`, card.artist ? ` · Illustrated by ${card.artist}` : ""),
      h("p", { class: "actions" },
        h("button", { type: "button", class: "primary", "on:click": loadCard }, "Another card")),
      h("form", { class: "save", "on:submit": save },
        h("label", { for: "list-select" }, "Save to"),
        listSelect, nameInput,
        h("button", { type: "submit" }, "Save")),
      saveStatus),
  );
}

let form = null;
async function openFilters() {
  form = mountFiltersForm(document.getElementById("filters-form"), await store.getCriteria());
  dialog.returnValue = "";
  dialog.showModal();
}

dialog.addEventListener("close", async () => {
  if (dialog.returnValue !== "save" || !form) return;
  await store.setCriteria(form.get());
  await send({ type: MESSAGES.filtersChanged });
  await showSummary();
  await loadCard();
});

document.getElementById("filters-button").addEventListener("click", openFilters);

showSummary();
loadCard();
