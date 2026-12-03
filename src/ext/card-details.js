// What the details panel on the new tab page says about a card: where it is
// legal, when it came out, and its stats. Pure module.

import { FORMAT_KEYS, FORMAT_NAMES } from "../lib/config.js";

const STATUS_NAMES = { legal: "Legal", restricted: "Restricted", banned: "Banned", not_legal: "Not legal" };
const PLAYABLE = new Set(["legal", "restricted"]);

/**
 * One row for each format in the card data: the formats where the card can
 * be played first, then the others. Each group keeps the order of FORMAT_KEYS.
 * @param {Record<string, string>|undefined} legalities
 * @returns {{key: string, name: string, status: string, statusName: string}[]}
 */
export function legalityRows(legalities) {
  const rows = FORMAT_KEYS
    .filter((key) => typeof legalities?.[key] === "string")
    .map((key) => ({
      key,
      name: FORMAT_NAMES[key] ?? key,
      status: legalities[key],
      statusName: STATUS_NAMES[legalities[key]] ?? legalities[key],
    }));
  return [...rows.filter((r) => PLAYABLE.has(r.status)), ...rows.filter((r) => !PLAYABLE.has(r.status))];
}

/**
 * A release date in words, such as "May 6, 2015". Empty when there is no date.
 * @param {string|null|undefined} date YYYY-MM-DD.
 */
export function releasedLabel(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

/**
 * Power and toughness, loyalty, or defense. Empty when the card has none.
 * @param {{power?: string|null, toughness?: string|null, loyalty?: string|null, defense?: string|null}} card
 */
export function statLine(card) {
  if (card.power != null && card.toughness != null) return `${card.power}/${card.toughness}`;
  if (card.loyalty != null) return `Loyalty ${card.loyalty}`;
  if (card.defense != null) return `Defense ${card.defense}`;
  return "";
}
