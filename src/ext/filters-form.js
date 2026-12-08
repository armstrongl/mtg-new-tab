// The Filters form: format legality, game, colors, card types, mana value,
// rarity, and Scryfall search syntax. It edits a copy of the criteria and
// shows the query it makes. The page decides when to save.

import { CARD_TYPES, COLORS, COLOR_NAMES, FORMAT_KEYS, FORMAT_NAMES, RARITIES } from "../lib/config.js";
import { buildQuery, filterChips, nextColorMode, normalizeCriteria, scryfallSearchUrl, usesIdentity } from "../lib/query.js";
import { clear, h, keepFocus } from "./dom.js";
import { PRESETS, matchPreset } from "./presets.js";

const GAMES = [["", "Any game"], ["arena", "MTG Arena"], ["mtgo", "Magic Online"], ["paper", "Paper"]];
const COLOR_MODES = [["any", "Any color"], ["exactly", "Exactly these colors"], ["atLeast", "At least these colors"], ["atMost", "At most these colors"]];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const toNumber = (v) => (v === "" ? null : Number(v));

/** The text for a list of filter chips, or "Any card" when there are none. */
export function summary(criteria) {
  const chips = filterChips(criteria);
  return chips.length ? chips.map((c) => c.label).join(" · ") : "Any card";
}

/**
 * The changes when Use color identity turns on or off, by hand or with a
 * format. A color match that the form chose follows identity, as in
 * Cascade: At least without identity, At most with it.
 * @param {import("../lib/query.js").Criteria} c
 * @param {boolean} useIdentity
 * @param {boolean} auto True when the form chose the current color match.
 * @returns {{changes: Partial<import("../lib/query.js").Criteria>, auto: boolean}}
 */
export function identityChange(c, useIdentity, auto) {
  const next = nextColorMode({ mode: c.colorMode, anyColor: c.colors.length > 0, identity: useIdentity, auto });
  return { changes: { useIdentity, colorMode: next.mode }, auto: next.auto };
}

/**
 * Builds the form in `root`.
 * @param {HTMLElement} root
 * @param {import("../lib/query.js").Criteria} initial
 * @returns {{get: () => import("../lib/query.js").Criteria}}
 */
export function mountFiltersForm(root, initial) {
  let c = normalizeCriteria(initial);
  // True when the app chose the color mode, so it can follow the colors.
  let autoMode = false;

  const ids = { n: 0 };
  const id = (name) => `f-${name}-${++ids.n}`;

  function field(label, control, help) {
    const cid = control.id || (control.id = id("field"));
    control.dataset.focus ??= `field:${label}`;
    return h("div", { class: "field" }, h("label", { for: cid }, label), control, help ? h("p", { class: "help" }, help) : null);
  }

  /** @param {{colors?: boolean}} [opts] colors: draw each box as a color pip. */
  function checkboxes(name, options, selected, onChange, { colors = false } = {}) {
    return h("fieldset", { class: colors ? "checks colors" : "checks" },
      h("legend", {}, name),
      options.map(([value, label]) => {
        const cid = id(value);
        return h("span", { class: "check" },
          h("input", {
            type: "checkbox", id: cid, value, checked: selected.includes(value), "data-focus": `${name}:${value}`,
            "data-color": colors ? value : null,
            "on:change": (e) => onChange(value, e.target.checked),
          }),
          h("label", { for: cid }, label));
      }));
  }

  function select(options, value, onChange) {
    return h("select", { "on:change": (e) => onChange(e.target.value) },
      options.map(([v, label]) => h("option", { value: v, selected: v === value }, label)));
  }

  function numberInput(value, onChange) {
    return h("input", {
      type: "number", min: "0", step: "1", inputmode: "numeric", value: value ?? "",
      "on:input": (e) => onChange(toNumber(e.target.value)),
    });
  }

  function update(changes, { rerender = false } = {}) {
    c = normalizeCriteria({ ...c, ...changes });
    // Drawing the form again keeps the focus on the control that changed it.
    if (rerender) keepFocus(root, render);
    else renderPreview();
  }

  const preview = h("div", { class: "preview", "aria-live": "polite" });

  function renderPreview() {
    clear(preview);
    const built = buildQuery(c);
    preview.append(h("p", {}, h("strong", {}, "Cards shown: "), summary(c)));
    for (const hint of built.hints) preview.append(h("p", { class: "hint" }, hint.message));
    if (built.error) preview.append(h("p", { class: "error" }, built.error));
    preview.append(h("p", { class: "query" },
      h("code", {}, built.query || "(no filters)"), " ",
      h("a", { href: scryfallSearchUrl(built.query || "*"), target: "_blank", rel: "noopener" }, "Open on Scryfall")));
  }

  function setColors(color, on) {
    const colors = on ? [...c.colors, color] : c.colors.filter((x) => x !== color);
    const next = nextColorMode({ mode: c.colorMode, anyColor: colors.length > 0, identity: c.useIdentity, auto: autoMode });
    autoMode = next.auto;
    update({ colors, colorMode: next.mode, colorless: false }, { rerender: true });
  }

  function render() {
    clear(root);
    const preset = matchPreset(c);
    root.append(
      field("Preset", select(
        [...PRESETS.map((p) => [p.id, p.name]), ...(preset ? [] : [["custom", "Custom filters"]])],
        preset?.id ?? "custom",
        (v) => {
          const p = PRESETS.find((x) => x.id === v);
          if (p) {
            autoMode = false;
            update(p.criteria, { rerender: true });
          }
        })),
      h("div", { class: "row" },
        field("Legal in", select(
          [["", "Any format"], ...FORMAT_KEYS.filter((k) => FORMAT_NAMES[k]).map((k) => [k, FORMAT_NAMES[k]])],
          c.format ?? "",
          (v) => {
            const fit = identityChange(c, usesIdentity(v) ? true : c.useIdentity, autoMode);
            autoMode = fit.auto;
            update({ format: v || null, ...fit.changes }, { rerender: true });
          })),
        field("Game", select(GAMES, c.game ?? "", (v) => update({ game: v || null }, { rerender: true })))),
      checkboxes("Colors",
        [...COLORS.map((x) => [x, COLOR_NAMES[x]]), ["colorless", "Colorless"]],
        c.colorless ? ["colorless"] : c.colors,
        (value, on) => {
          if (value === "colorless") {
            autoMode = false;
            update({ colorless: on, colors: [], colorMode: "any" }, { rerender: true });
          } else setColors(value, on);
        },
        { colors: true }),
      h("div", { class: "row" },
        field("Color match", select(COLOR_MODES, c.colorMode, (v) => {
          autoMode = false;
          update({ colorMode: v }, { rerender: true });
        })),
        h("span", { class: "check" },
          h("input", {
            type: "checkbox", id: "f-identity", checked: c.useIdentity, "data-focus": "identity",
            "on:change": (e) => {
              const fit = identityChange(c, e.target.checked, autoMode);
              autoMode = fit.auto;
              update(fit.changes, { rerender: true });
            },
          }),
          h("label", { for: "f-identity" }, "Use color identity (Commander and Brawl)"))),
      checkboxes("Card types", CARD_TYPES.map((t) => [t, cap(t)]), c.types,
        (value, on) => update({ types: on ? [...c.types, value] : c.types.filter((t) => t !== value) })),
      field("Type line contains", h("input", {
        type: "text", value: c.typeText, placeholder: "For example: Elf, Equipment, Legendary",
        "on:input": (e) => update({ typeText: e.target.value }),
      })),
      h("div", { class: "row" },
        field("Mana value from", numberInput(c.mvMin, (v) => update({ mvMin: v }))),
        field("to", numberInput(c.mvMax, (v) => update({ mvMax: v })))),
      checkboxes("Rarity", RARITIES.map((r) => [r, cap(r)]), c.rarities,
        (value, on) => update({ rarities: on ? [...c.rarities, value] : c.rarities.filter((r) => r !== value) })),
      field("Scryfall search", h("input", {
        type: "text", value: c.rawQuery, placeholder: "For example: o:draw pow>=3",
        "on:input": (e) => update({ rawQuery: e.target.value, rawLabel: "" }),
      }), h("span", {}, "Any ", h("a", { href: "https://scryfall.com/docs/syntax", target: "_blank", rel: "noopener" }, "Scryfall search syntax"), ". It's added to the filters above.")),
      h("label", { class: "check" },
        h("input", {
          type: "checkbox", checked: c.excludeRebalanced,
          "on:change": (e) => update({ excludeRebalanced: e.target.checked }),
        }),
        " Leave out rebalanced Alchemy cards"),
      preview,
    );
    renderPreview();
  }

  render();
  return { get: () => normalizeCriteria(c) };
}
