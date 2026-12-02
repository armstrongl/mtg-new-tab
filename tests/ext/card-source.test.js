// The card buffer in the service worker.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyCriteria } from "../../src/lib/query.js";
import { BUFFER_SIZE, createCardSource } from "../../src/ext/card-source.js";
import { createStore, KEYS } from "../../src/ext/store.js";
import { fakeClock, fixture } from "../lib/helpers.js";
import { fakeArea } from "./fake-chrome.js";

const CARDS = ["card-normal", "card-flyer", "card-legendary", "card-landfall", "card-split", "card-mdfc"].map(fixture);

/** A fake Scryfall client that gives the fixture cards in turn. */
function fakeClient({ fail = false } = {}) {
  const c = { calls: [], i: 0 };
  c.random = async (q) => {
    c.calls.push(q);
    if (fail) throw Object.assign(new Error("No cards found"), { kind: "notFound" });
    return CARDS[c.i++ % CARDS.length];
  };
  return c;
}

const settle = () => new Promise((r) => setTimeout(r, 20));

function setup(opts) {
  const area = fakeArea();
  const store = createStore(area, fakeClock());
  const client = fakeClient(opts);
  const source = createCardSource({ client, store, area, errorMessage: (e) => e.message, now: () => "2026-01-01T00:00:00.000Z" });
  return { area, store, client, source };
}

test("the first card comes from Scryfall, then the buffer fills up", async () => {
  const { source, client, store } = setup();
  const r = await source.next();
  assert.ok("card" in r);
  await settle();
  assert.equal((await source.getBuffer(r.query)).cards.length, BUFFER_SIZE);
  assert.equal(client.calls.length, 1 + BUFFER_SIZE);
  assert.equal((await store.getHistory()).length, 1);
});

test("the next card comes from the buffer at once", async () => {
  const { source, client } = setup();
  const first = await source.next();
  await settle();
  const before = client.calls.length;
  const buffered = (await source.getBuffer(first.query)).cards[0];
  const second = await source.next();
  assert.equal(second.card.scryfallId, buffered.scryfallId);
  // The refill after it is the only new request.
  await settle();
  assert.equal(client.calls.length, before + 1);
});

test("changing the filters drops the buffered cards", async () => {
  const { source, store, area } = setup();
  await source.next();
  await settle();
  await store.setCriteria({ ...emptyCriteria(), format: "modern" });
  await source.clear();
  assert.deepEqual((await area.get("buffer")).buffer.cards, []);
  const r = await source.next();
  assert.match(r.query, /modern/);
});

test("a failed draw gives an error the page can show", async () => {
  const { source } = setup({ fail: true });
  const r = await source.next();
  assert.equal(r.error.kind, "notFound");
  assert.equal(r.error.message, "No cards found");
});

test("filters that can't make a query give a badQuery error and no request", async () => {
  const { source, client, area } = setup();
  // Scryfall accepts at most MAX_QUERY_LENGTH characters.
  await area.set({ [KEYS.criteria]: { ...emptyCriteria(), rawQuery: "x".repeat(1200) } });
  const r = await source.next();
  assert.equal(r.error.kind, "badQuery");
  assert.match(r.error.message, /at most 1000/);
  assert.equal(client.calls.length, 0);
});
