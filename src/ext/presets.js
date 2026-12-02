// Built-in filter presets for the Filters dialog. Pure module.

import { emptyCriteria, normalizeCriteria } from "../lib/query.js";

/** @type {{id: string, name: string, criteria: import("../lib/query.js").Criteria}[]} */
export const PRESETS = Object.freeze([
  { id: "any", name: "Any card", criteria: emptyCriteria() },
  {
    id: "arena-standard",
    name: "Arena Standard",
    criteria: { ...emptyCriteria(), format: "standard", game: "arena", excludeRebalanced: true },
  },
  {
    id: "arena-brawl",
    name: "Arena Brawl",
    criteria: { ...emptyCriteria(), format: "brawl", game: "arena", useIdentity: true },
  },
  {
    id: "commander",
    name: "Commander",
    criteria: { ...emptyCriteria(), format: "commander", useIdentity: true },
  },
]);

/**
 * The preset whose criteria are the same as these, or null for custom filters.
 * @param {any} criteria
 */
export function matchPreset(criteria) {
  const c = JSON.stringify(normalizeCriteria(criteria));
  return PRESETS.find((p) => JSON.stringify(normalizeCriteria(p.criteria)) === c) ?? null;
}
