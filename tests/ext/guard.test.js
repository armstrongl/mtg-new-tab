// Page handlers say when something fails, instead of stopping with no
// message (src/ext/guard.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { guarded, SOMETHING_FAILED } from "../../src/ext/guard.js";

const quiet = (t) => t.mock.method(console, "error", () => {});

test("a handler that works returns its value and reports nothing", async () => {
  const reports = [];
  const run = guarded(async (a, b) => a + b, (e) => reports.push(e));
  assert.equal(await run(2, 3), 5);
  assert.deepEqual(reports, []);
});

test("a handler that rejects is reported, and the call doesn't reject", async (t) => {
  quiet(t);
  const reports = [];
  const err = new Error("Could not establish connection. Receiving end does not exist.");
  const run = guarded(async () => { throw err; }, (e) => reports.push(e));
  assert.equal(await run(), undefined);
  assert.deepEqual(reports, [err]);
});

test("a handler that throws at once is reported too", async (t) => {
  quiet(t);
  const reports = [];
  const run = guarded(() => { throw new Error("quota"); }, (e) => reports.push(e.message));
  await run();
  assert.deepEqual(reports, ["quota"]);
});

test("the handler starts at once, so preventDefault and Chrome's user gesture still work", () => {
  let started = false;
  const run = guarded(async () => { started = true; }, () => {});
  const done = run();
  assert.equal(started, true);
  return done;
});

test("the message says what to do", () => {
  assert.match(SOMETHING_FAILED, /try again/i);
});
