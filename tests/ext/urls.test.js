// Card links and images come from Scryfall, but a backup or a sync file can
// carry any text in those fields. The Lists page uses only Scryfall's own
// https addresses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scryfallUrl } from "../../src/ext/urls.js";
import { makeSnapshot } from "../../src/lib/cards.js";
import { fixture } from "../lib/helpers.js";

test("a card's own Scryfall link and image pass", () => {
  const card = makeSnapshot(fixture("card-normal"), "2026-01-01T00:00:00.000Z");
  assert.equal(scryfallUrl(card.scryfallUri), card.scryfallUri);
  assert.equal(scryfallUrl(card.images[0].small), card.images[0].small);
});

test("links to other sites are dropped", () => {
  for (const bad of [
    "https://evil.example/scryfall.com",
    "https://scryfall.com.evil.example/card",
    "https://evilscryfall.com/card",
    "http://scryfall.com/card/abc",
    "javascript:alert(1)",
    "data:text/html,hi",
    "//scryfall.com/card",
    "https://user@evil.example",
    "not a url",
    "",
    null,
    undefined,
    42,
  ]) assert.equal(scryfallUrl(bad), null, String(bad));
});

test("images from other hosts are dropped", () => {
  for (const bad of [
    "https://tracker.example/pixel.png",
    "https://cards.scryfall.io.evil.example/a.jpg",
    "http://cards.scryfall.io/small/front/a.jpg",
    "data:image/svg+xml,<svg/>",
    "",
    null,
  ]) assert.equal(scryfallUrl(bad), null, String(bad));
});

test("Scryfall's other hosts pass", () => {
  assert.equal(scryfallUrl("https://www.scryfall.com/card/m21/1"), "https://www.scryfall.com/card/m21/1");
  assert.equal(scryfallUrl("https://c1.scryfall.com/file/a.jpg"), "https://c1.scryfall.com/file/a.jpg");
});
