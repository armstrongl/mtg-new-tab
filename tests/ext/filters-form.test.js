// The Filters form's color match follows Use color identity, as README.md says.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyCriteria } from "../../src/lib/query.js";
import { identityChange } from "../../src/ext/filters-form.js";

const green = (colorMode) => ({ ...emptyCriteria(), colors: ["G"], colorMode });

test("a color match the form chose changes to At most when identity turns on", () => {
  const fit = identityChange(green("atLeast"), true, true);
  assert.deepEqual(fit.changes, { useIdentity: true, colorMode: "atMost" });
  assert.equal(fit.auto, true);
});

test("and back to At least when identity turns off", () => {
  assert.equal(identityChange(green("atMost"), false, true).changes.colorMode, "atLeast");
});

test("a color match chosen by hand stays", () => {
  const fit = identityChange(green("exactly"), true, false);
  assert.equal(fit.changes.colorMode, "exactly");
  assert.equal(fit.auto, false);
});

test("with no colors ticked, the match stays Any", () => {
  assert.equal(identityChange({ ...emptyCriteria(), colorMode: "any" }, true, false).changes.colorMode, "any");
});

test("ticked colors with the match on Any get At most when identity turns on", () => {
  assert.equal(identityChange(green("any"), true, false).changes.colorMode, "atMost");
});
