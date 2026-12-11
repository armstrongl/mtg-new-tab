// The Backup section of the lists page: the last backup date, the reminder,
// a summary before an import, and dropping a file on the page.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fixture, launch } from "./harness.js";

let app;
let page;
before(async () => {
  app = await launch();
  page = await app.open("lists.html");
});
after(async () => {
  await app.close();
  assert.deepEqual(app.log.blocked, []);
  assert.deepEqual(app.log.errors, []);
});

const backupText = () => page.locator("#backup-when").innerText();

test("with changed lists and no backup, the page reminds you", async () => {
  await page.getByLabel("New list").fill("Needs a backup");
  await page.getByRole("button", { name: "Add" }).click();
  await page.locator("#backup-when.remind").waitFor();
  assert.match(await backupText(), /no backup/i);
});

test("after Download backup, the page shows the date and stops reminding", async () => {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  await download;
  await page.getByText(/^Last backup:/).waitFor();
  assert.equal(await page.locator("#backup-when.remind").count(), 0);
});

test("dropping a backup file on the page shows what Merge and Replace will do", async () => {
  const backup = await page.evaluate(async () => {
    const { createStore } = await import("./src/ext/store.js");
    const b = await createStore(chrome.storage.local).exportAll();
    b.lists.push({ ...b.lists[0], id: "dropped-list", name: "Dropped list" });
    return JSON.stringify(b);
  });
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], "backup.json", { type: "application/json" }));
    document.body.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
    document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, backup);
  const dialog = page.getByRole("dialog", { name: "Import backup" });
  await dialog.waitFor();
  await dialog.getByText("Merge adds 1 list. Replace keeps only the file's 2 lists.").waitFor();
  await dialog.getByRole("button", { name: "Merge" }).click();
  await page.getByRole("button", { name: /Dropped list/ }).waitFor();
});

test("a backup's card links and images to other sites don't show", async () => {
  const backup = await page.evaluate(async (raw) => {
    const { createStore } = await import("./src/ext/store.js");
    const { makeSnapshot } = await import("./src/lib/cards.js");
    const { addCard, createList } = await import("./src/lib/lists.js");
    const card = makeSnapshot(raw, new Date().toISOString());
    card.scryfallUri = "https://evil.example/card";
    card.images = [{ small: "https://tracker.example/pixel.png", normal: null, large: null }];
    const b = await createStore(chrome.storage.local).exportAll();
    b.lists.push(addCard(createList("Crafted list"), card));
    return { text: JSON.stringify(b), name: card.name };
  }, fixture("card-normal"));
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], "backup.json", { type: "application/json" }));
    document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, backup.text);
  await page.getByRole("dialog", { name: "Import backup" }).getByRole("button", { name: "Merge" }).click();
  await page.getByRole("button", { name: /Crafted list/ }).click();
  const row = page.locator(".entry", { hasText: backup.name });
  await row.waitFor();
  assert.equal(await row.getByRole("link").count(), 0, "no link to another site");
  assert.equal(await row.locator("img").count(), 0, "no image from another host");
  // after() also checks that the page made no request to tracker.example.
});

test("when saving fails, the page says so instead of doing nothing", async () => {
  await page.evaluate(() => {
    chrome.storage.local.set = () => Promise.reject(new Error("QUOTA_BYTES quota exceeded"));
  });
  await page.getByLabel("New list").fill("Won't save");
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByRole("alert").getByText("Something went wrong. Reload the page and try again.").waitFor();
  // The page logs the failure on purpose. Only that error may be in the log.
  assert.ok(app.log.errors.length > 0 && app.log.errors.every((e) => /QUOTA_BYTES/.test(e)), app.log.errors.join("\n"));
  app.log.errors.length = 0;
});
