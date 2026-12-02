// The new tab page and the lists page, in the real extension.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./harness.js";

let app;
before(async () => { app = await launch(); });
after(async () => {
  await app.close();
  assert.deepEqual(app.log.blocked, [], "no request may leave the browser");
});

test("a new tab shows a full card image, its name, and the credits", async () => {
  const page = await app.open("newtab.html");
  const img = page.locator("img.card-image");
  await img.waitFor();
  assert.match(await img.getAttribute("alt"), /\S/);
  assert.ok(await page.getByRole("heading", { level: 1 }).isVisible());
  await assert.doesNotReject(page.getByRole("link", { name: "Scryfall" }).first().waitFor());
  assert.match(await page.locator("#fan-notice").innerText(), /unofficial Fan Content/);
  await page.close();
});

test("every Scryfall request sends an Accept header", async () => {
  assert.ok(app.log.scryfall.length > 0);
  for (const r of app.log.scryfall) assert.match(r.accept ?? "", /application\/json/, r.url);
});

test("saving a card to a new list shows it on the lists page", async () => {
  const page = await app.open("newtab.html");
  await page.locator("img.card-image").waitFor();
  const name = await page.getByRole("heading", { level: 1 }).innerText();
  await page.getByRole("textbox", { name: "New list name" }).fill("Test list");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText(/Saved (to|in) Test list\./).waitFor();

  const lists = await app.open("lists.html");
  await lists.getByRole("button", { name: /Test list/ }).waitFor();
  await lists.getByRole("link", { name }).waitFor();
  await page.close();
  await lists.close();
});

test("the pages log no errors", () => {
  assert.deepEqual(app.log.errors, []);
});
