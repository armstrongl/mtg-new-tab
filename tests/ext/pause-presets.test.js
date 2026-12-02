// The 429 pause that outlives the service worker, and the built-in presets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RATE_LIMIT_PAUSE_MS } from "../../src/lib/config.js";
import { buildQuery, emptyCriteria } from "../../src/lib/query.js";
import { createPauseGuard, PAUSE_KEY } from "../../src/ext/pause.js";
import { matchPreset, PRESETS } from "../../src/ext/presets.js";
import { fakeArea } from "./fake-chrome.js";

test("a stored pause makes the next request wait until it ends", async () => {
  const area = fakeArea();
  let now = 1_000_000;
  const slept = [];
  const guard = createPauseGuard(area, { now: () => now, sleep: async (ms) => { slept.push(ms); } });
  await guard.wait();
  assert.deepEqual(slept, []);
  await guard.set(now + RATE_LIMIT_PAUSE_MS);
  now += 10_000;
  await guard.wait();
  assert.deepEqual(slept, [RATE_LIMIT_PAUSE_MS - 10_000]);
  await guard.set(null);
  assert.equal((await area.get(PAUSE_KEY))[PAUSE_KEY], 0);
});

test("a new guard on the same storage still waits (a restarted service worker)", async () => {
  const area = fakeArea();
  const slept = [];
  const clock = { now: () => 5000, sleep: async (ms) => { slept.push(ms); } };
  await createPauseGuard(area, clock).set(5000 + RATE_LIMIT_PAUSE_MS);
  await createPauseGuard(area, clock).wait();
  assert.deepEqual(slept, [RATE_LIMIT_PAUSE_MS]);
});

test("every preset builds a valid query and matches itself", () => {
  for (const p of PRESETS) {
    assert.equal(buildQuery(p.criteria).error ?? null, null, p.id);
    assert.equal(matchPreset(p.criteria)?.id, p.id);
  }
  assert.equal(matchPreset({ ...emptyCriteria(), format: "vintage" }), null);
});
