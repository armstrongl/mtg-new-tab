// The new tab page: one random card that matches the saved filters, a
// button for another card, Save to list, and the Filters dialog.

import { FAN_CONTENT_NOTICE } from "../lib/config.js";
import { imageAlt, needsTextVersion, rarityName } from "../lib/cards.js";
import { addCard, createList } from "../lib/lists.js";
import { savedIn, savedIndex } from "../lib/saved.js";
import { legalityRows, releasedLabel, statLine } from "./card-details.js";
import { clear, h } from "./dom.js";
import { mountFiltersForm, summary } from "./filters-form.js";
import { guarded, SOMETHING_FAILED } from "./guard.js";
import { splitSymbols, symbolColors, symbolLabel } from "./mana.js";
import { MESSAGES, send } from "./messages.js";
import { createStore } from "./store.js";
import { tintFor } from "./tint.js";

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
  document.getElementById("announce").textContent = text;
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

const announce = document.getElementById("announce");

async function loadCard() {
  // "Another card" goes away while the next card loads. Put focus back on it after.
  const hadFocus = document.activeElement instanceof HTMLElement && document.activeElement.dataset.focus === "another";
  loading();
  /** @type {import("./card-source.js").NextResult} */
  let result;
  try {
    result = await send({ type: MESSAGES.next });
  } catch {
    result = { error: { kind: "extension", message: "The extension couldn't get a card. Reload the page and try again." }, query: "" };
  }
  // No answer at all means the service worker stopped before it replied.
  if (!result) result = { error: { kind: "extension", message: "The extension couldn't get a card. Reload the page and try again." }, query: "" };
  if ("error" in result) {
    current = null;
    status(result.error.message,
      h("p", { class: "actions" },
        h("button", { type: "button", "data-focus": "another", "on:click": loadCard }, "Try again"),
        h("button", { type: "button", "on:click": openFilters }, "Change filters")));
    if (hadFocus) area.querySelector('[data-focus="another"]')?.focus();
    return;
  }
  current = result.card;
  await renderCard(result.card);
  announce.textContent = `Showing ${result.card.name}.`;
  if (hadFocus) area.querySelector('[data-focus="another"]')?.focus();
}

/** A mana symbol as a pip in its colors, with words for a screen reader. */
function pip(sym) {
  const colors = symbolColors(sym).map((c) => `var(--pip-${c})`);
  const fill = colors.length === 0 ? "var(--pip-c)"
    : colors.length === 1 ? colors[0]
      : `linear-gradient(135deg, ${colors[0]} 50%, ${colors[1]} 50%)`;
  const glyph = sym === "T" ? "\u21B7" : sym === "Q" ? "\u21B6" : sym.includes("/") ? "" : sym;
  return h("span", { class: "pip", role: "img", "aria-label": symbolLabel(sym), style: `--pip-fill: ${fill}` }, glyph);
}

/** Text with its mana symbols as pips. */
const withPips = (text) => splitSymbols(text).map((part) => (typeof part === "string" ? part : pip(part.sym)));

/**
 * The card image, or a text version, in a frame with cards stacked behind
 * it. The stack is decoration: it sits behind the image and never covers it.
 */
function cardImage(card) {
  let face;
  if (needsTextVersion(card)) {
    face = h("div", { class: "text-card", role: "img", "aria-label": imageAlt(card) },
      h("p", { class: "text-name" }, card.name, card.manaCost ? ` ${card.manaCost}` : ""),
      h("p", {}, card.typeLine),
      h("p", { class: "oracle" }, card.oracleText));
  } else {
    face = h("img", { class: "card-image", src: src(card, 0), alt: imageAlt(card), width: "488", height: "680" });
  }
  const figure = h("figure", { class: "card-figure" },
    h("div", { class: "card-frame" }, h("div", { class: "card-stack", "aria-hidden": "true" }), face));
  if (face.tagName === "IMG" && card.images.length > 1) {
    let i = 0;
    figure.append(h("button", {
      type: "button", class: "flip",
      "on:click": () => {
        i = (i + 1) % card.images.length;
        face.src = src(card, i);
      },
    }, "Turn over"));
  }
  if (card.artist) figure.append(h("figcaption", {}, `Illustrated by ${card.artist}`));
  return figure;
}

function src(card, i) {
  return card.images[i].large ?? card.images[i].normal ?? card.images[i].small;
}

/** Where the card can be played, legal formats first. Each status is in words too. */
function legalities(card) {
  const rows = legalityRows(card.legalities);
  if (rows.length === 0) return null;
  return h("div", { class: "legalities" },
    h("h2", { id: "formats-title" }, "Formats"),
    h("ul", { "aria-labelledby": "formats-title" },
      rows.map((r) => h("li", { class: r.status, "aria-label": `${r.name}: ${r.statusName}`, title: r.statusName },
        h("span", { class: `legality-dot ${r.status}`, "aria-hidden": "true" }),
        r.name))));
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

  const save = guarded(async (e) => {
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
      await store.saveList(addCard(list, card));
    } else {
      list = await store.changeList(listSelect.value, (l) => addCard(l, card));
      if (!list) {
        saveStatus.textContent = "That list is gone. Choose another list.";
        return;
      }
    }
    saveStatus.textContent = `Saved to ${list.name}.`;
    if (listSelect.value === NEW_LIST) await renderCard(card);
  }, () => { saveStatus.textContent = "The card couldn't be saved. Reload the page and try again."; });

  const tint = tintFor(card);
  document.documentElement.dataset.tint = tint;
  const stats = statLine(card);
  const released = releasedLabel(card.releasedAt);
  clear(area);
  area.append(
    cardImage(card),
    h("section", { class: "card-panel", "aria-labelledby": "card-name" },
      h("p", { class: "set-line" },
        h("span", { class: "set-code" }, card.set.toUpperCase()),
        h("span", {}, card.setName),
        h("span", { class: "rarity" }, rarityName(card.rarity))),
      h("div", { class: "name-row" },
        h("h1", { id: "card-name" }, h("a", { href: card.scryfallUri, target: "_blank", rel: "noopener" }, card.name)),
        card.manaCost ? h("span", { class: "mana-cost" }, withPips(card.manaCost)) : null),
      h("p", { class: "type-line" }, card.typeLine),
      card.oracleText
        ? h("div", { class: "rules" }, card.oracleText.split("\n").filter(Boolean).map((line) => h("p", {}, withPips(line))))
        : null,
      card.flavorText ? h("p", { class: "flavor" }, card.flavorText) : null,
      stats ? h("p", { class: "stats" }, stats) : null,
      legalities(card),
      released ? h("p", { class: "released" }, `Released ${released}`) : null,
      h("div", { class: "panel-actions" },
        h("button", { type: "button", class: "primary", "data-focus": "another", "on:click": loadCard }, "Another card"),
        h("form", { class: "save", "on:submit": save },
          h("label", { for: "list-select" }, "Save to"),
          listSelect, nameInput,
          h("button", { type: "submit" }, "Save")),
        saveStatus)),
  );
}

let form = null;
async function openFilters() {
  form = mountFiltersForm(document.getElementById("filters-form"), await store.getCriteria());
  dialog.returnValue = "";
  dialog.showModal();
}

dialog.addEventListener("close", guarded(async () => {
  if (dialog.returnValue !== "save" || !form) return;
  await store.setCriteria(form.get());
  await send({ type: MESSAGES.filtersChanged });
  await showSummary();
  await loadCard();
}, () => status(SOMETHING_FAILED)));

document.getElementById("filters-button").addEventListener("click", guarded(openFilters, () => status(SOMETHING_FAILED)));
// Cancel is not a submit button, so that Enter in a text field saves the filters.
document.getElementById("filters-cancel").addEventListener("click", () => dialog.close("cancel"));

showSummary();
loadCard();
