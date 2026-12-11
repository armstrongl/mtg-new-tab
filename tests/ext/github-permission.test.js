// Connect asks Chrome for GitHub access. Chrome allows the request only
// during the click, so the request must come before any await.
import { test } from "node:test";
import assert from "node:assert/strict";
import { askForGitHub } from "../../src/ext/github-permission.js";
import { GITHUB_ORIGINS } from "../../src/ext/messages.js";

/** A fake chrome.permissions that records its calls. */
function fakePermissions({ answer = true, fail = false } = {}) {
  const calls = [];
  return {
    calls,
    async contains(p) { calls.push(["contains", p]); return false; },
    request(p) {
      calls.push(["request", p]);
      return fail ? Promise.reject(new Error("This function must be called during a user gesture")) : Promise.resolve(answer);
    },
  };
}

test("the request goes to Chrome at once, before any await", () => {
  const permissions = fakePermissions();
  const asked = askForGitHub(permissions);
  // Nothing has awaited yet: the request must already be made.
  assert.deepEqual(permissions.calls, [["request", { origins: GITHUB_ORIGINS }]]);
  return asked;
});

test("the answer is Chrome's answer", async () => {
  assert.equal(await askForGitHub(fakePermissions({ answer: true })), true);
  assert.equal(await askForGitHub(fakePermissions({ answer: false })), false);
});

test("a refused request counts as no, so Connect can say what to do", async () => {
  assert.equal(await askForGitHub(fakePermissions({ fail: true })), false);
});
