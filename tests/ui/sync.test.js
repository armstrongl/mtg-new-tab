// GitHub sync and backups on GitHub, on the lists page of the real
// extension. GitHub is the fake from tests/lib/fake-github.js: no request
// reaches GitHub.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { SYNC_DEBOUNCE_MS } from "../../src/lib/config.js";
import { fakeGitHub } from "../lib/fake-github.js";
import { launch } from "./harness.js";

let app;
let gh;
let page;
before(async () => {
  gh = fakeGitHub();
  app = await launch({ github: gh });
  page = await app.open("lists.html");
});
after(async () => {
  await app.close();
  assert.deepEqual(app.log.blocked, [], "no request may leave the browser");
  assert.deepEqual(app.log.errors, []);
});

/** Waits until check() is true, or fails after ms. */
async function until(check, ms = 5000, what = "condition") {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) assert.fail(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

test("a public repository is refused, and nothing is saved", async () => {
  const pub = fakeGitHub({ isPrivate: false });
  const real = gh.fetch;
  gh.fetch = (u, i) => pub.fetch(u, i);
  await page.getByLabel("Repository").fill("me/cards");
  await page.getByLabel("Token").fill("good-token");
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByText(/repository is public/).waitFor();
  gh.fetch = real;
  assert.equal(gh.puts(), 0);
});

test("Connect syncs the lists and clears the token from the page", async () => {
  await page.getByLabel("New list").fill("Synced list");
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByLabel("Token").fill("good-token");
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByText(/Syncing with me\/cards/).waitFor();
  assert.deepEqual(gh.remote().lists.map((l) => l.name), ["Synced list"]);
  assert.equal(await page.getByLabel("Token").count(), 0);
  assert.ok(!(await page.content()).includes("good-token"));
});

test("a change syncs by itself a few seconds later", async () => {
  await page.getByLabel("New list").fill("Second list");
  await page.getByRole("button", { name: "Add" }).click();
  await until(() => (gh.remote()?.lists ?? []).some((l) => l.name === "Second list"), SYNC_DEBOUNCE_MS + 5000, "the change on GitHub");
});

test("a list from another device appears after Sync now", async () => {
  const remote = gh.remote();
  remote.lists.push({ ...remote.lists[0], id: "from-cascade", name: "From Cascade", updatedAt: new Date().toISOString() });
  gh.put(JSON.stringify(remote));
  await page.getByRole("button", { name: "Sync now" }).click();
  await page.getByRole("button", { name: /From Cascade/ }).waitFor();
});

test("Export to GitHub saves a backup, and Choose a backup on GitHub opens it for import", async () => {
  await page.getByRole("button", { name: "Export to GitHub" }).click();
  await page.getByText(/Backup saved to GitHub/).waitFor();
  const paths = [...gh.files.keys()].filter((p) => p.startsWith("backups/"));
  assert.equal(paths.length, 1);
  assert.ok(!gh.files.get(paths[0]).text.includes("good-token"));

  await page.getByRole("button", { name: "Choose a backup on GitHub" }).click();
  await page.getByRole("button", { name: "Open backup" }).click();
  const dialog = page.getByRole("dialog", { name: "Import backup" });
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
});

test("Disconnect removes the connection and keeps the lists", async () => {
  await page.getByRole("button", { name: "Disconnect" }).click();
  await page.getByLabel("Repository").waitFor();
  await page.getByRole("button", { name: /Synced list/ }).waitFor();
});
