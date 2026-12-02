// The Identity tint design, at phone and desktop widths, in light and dark
// mode: the card image is whole and nothing covers it, nothing scrolls
// sideways, the credits show, and the page takes the card's tint.
//
// Set SHOTS to a folder to save a screenshot of each page there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { makeSnapshot } from "../../src/lib/cards.js";
import { tintFor, tintName } from "../../src/ext/tint.js";
import { fixture, launch } from "./harness.js";

const SIZES = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];
const SCHEMES = ["light", "dark"];
const FIRST = fixture("card-normal");
const FIRST_TINT = tintFor(makeSnapshot(FIRST, "2026-01-01T00:00:00.000Z"));

const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`), fullPage: true });
};

/** Checks that the image is whole: not covered, cropped, stretched, or changed. */
async function assertWholeImage(page) {
  const img = page.locator("img.card-image");
  await img.waitFor();
  await page.waitForFunction(() => document.querySelector("img.card-image")?.complete);
  await img.scrollIntoViewIfNeeded();
  const r = await img.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const inset = 12;
    const points = [
      [box.left + box.width / 2, box.top + box.height / 2],
      [box.left + inset, box.top + inset], [box.right - inset, box.top + inset],
      [box.left + inset, box.bottom - inset], [box.right - inset, box.bottom - inset],
      [box.left + box.width / 2, box.bottom - inset], // the artist and copyright line
    ];
    return {
      covered: points.filter(([x, y]) => document.elementFromPoint(x, y) !== el).length,
      ratio: box.width / box.height,
      natural: el.naturalWidth / el.naturalHeight,
      transform: cs.transform, filter: cs.filter, clip: cs.clipPath, fit: cs.objectFit, opacity: cs.opacity,
      width: box.width,
    };
  });
  assert.equal(r.covered, 0, "something covers the card image");
  assert.ok(Math.abs(r.ratio - r.natural) < 0.01, "the image keeps its shape");
  assert.equal(r.transform, "none");
  assert.equal(r.filter, "none");
  assert.equal(r.clip, "none");
  assert.notEqual(r.fit, "cover");
  assert.equal(r.opacity, "1");
  assert.ok(r.width >= 240, `the card is big enough to read (${r.width}px)`);
}

/** The bundled fonts, at full size. Chrome's own style for extension pages must not win. */
async function assertFonts(page) {
  const f = await page.evaluate(async () => {
    await document.fonts.ready;
    const cs = (sel) => getComputedStyle(document.querySelector(sel));
    return {
      body: cs("body").fontFamily, size: cs("body").fontSize, button: cs("button").fontSize,
      loaded: [...document.fonts].filter((x) => x.status === "loaded").map((x) => x.family.replace(/"/g, "")).sort(),
    };
  });
  assert.match(f.body, /^"?Manrope/);
  assert.equal(f.size, "16px");
  assert.equal(f.button, "16px");
  assert.deepEqual(f.loaded, ["Bricolage Grotesque", "Manrope"]);
}

async function assertNoSideScroll(page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(over <= 0, `the page scrolls sideways by ${over}px`);
}

async function assertCredits(page) {
  const credit = page.locator(".credits");
  await credit.scrollIntoViewIfNeeded();
  assert.ok(await credit.getByRole("link", { name: "Scryfall" }).isVisible());
  assert.match(await page.locator("#fan-notice").innerText(), /unofficial Fan Content/);
}

for (const viewport of SIZES) {
  for (const colorScheme of SCHEMES) {
    const name = `${viewport.width}-${colorScheme}`;
    test(`new tab page, ${name}`, async () => {
      const app = await launch({ viewport, colorScheme });
      try {
        const page = await app.open("newtab.html");
        await assertWholeImage(page);
        assert.equal(await page.locator("html").getAttribute("data-tint"), FIRST_TINT);
        await page.getByText(`${tintName(FIRST_TINT)} card`).waitFor();
        await assertNoSideScroll(page);
        await assertCredits(page);
        await assertFonts(page);
        await shot(page, `newtab-${name}`);

        await page.getByRole("button", { name: "Filters" }).click();
        const dialog = page.getByRole("dialog", { name: "Filters for new tabs" });
        await dialog.waitFor();
        assert.equal(await dialog.locator("input[data-color]").count(), 6);
        const box = await dialog.boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= viewport.width, "the dialog fits the screen");
        await shot(page, `filters-${name}`);
        await dialog.getByRole("button", { name: "Cancel" }).click();

        await page.getByRole("textbox", { name: "New list name" }).fill("Blue things");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        const lists = await app.open("lists.html");
        await lists.getByRole("link", { name: FIRST.name }).waitFor();
        assert.equal(await lists.locator("html").getAttribute("data-tint"), FIRST_TINT);
        await assertNoSideScroll(lists);
        await assertFonts(lists);
        // On a phone, the chosen list comes before Backup and Sync.
        const [detailTop, backupTop] = await lists.evaluate(() => ["#list-detail", ".backup"].map((s) => document.querySelector(s).getBoundingClientRect().top));
        if (viewport.width < 760) assert.ok(detailTop < backupTop, "the list shows before Backup on a phone");
        await assertCredits(lists);
        await shot(lists, `lists-${name}`);
        assert.deepEqual(app.log.errors, []);
        assert.deepEqual(app.log.blocked, []);
      } finally {
        await app.close();
      }
    });
  }
}

test("while a card loads, the page shows a card-shaped placeholder", async () => {
  const app = await launch({ delayMs: 1500 });
  try {
    const page = await app.open("newtab.html");
    const skeleton = page.locator(".card-skeleton");
    await skeleton.waitFor();
    await page.getByText("Getting a card…").waitFor();
    assert.notEqual(await skeleton.evaluate((el) => getComputedStyle(el).animationName), "none");
    await shot(page, "loading");
    await page.locator("img.card-image").waitFor();
  } finally {
    await app.close();
  }
});

test("with reduced motion, the placeholder doesn't move", async () => {
  const app = await launch({ delayMs: 1500, reducedMotion: "reduce" });
  try {
    const page = await app.open("newtab.html");
    const skeleton = page.locator(".card-skeleton");
    await skeleton.waitFor();
    assert.equal(await skeleton.evaluate((el) => getComputedStyle(el).animationName), "none");
  } finally {
    await app.close();
  }
});

test("an empty list and no lists have their own empty states", async () => {
  const app = await launch();
  try {
    const page = await app.open("lists.html");
    await page.locator(".empty-state").waitFor();
    await page.getByText("You have no lists yet.").waitFor();
    await shot(page, "lists-empty");
    await page.getByLabel("New list").fill("Nothing yet");
    await page.getByRole("button", { name: "Add" }).click();
    await page.getByText("No cards yet.").waitFor();
    assert.equal(await page.locator(".empty-state").count(), 1);
  } finally {
    await app.close();
  }
});
