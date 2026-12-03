// The Identity tint design, at phone and desktop widths, in light and dark
// mode: the card image is whole and nothing covers it, nothing scrolls
// sideways, the credits show, and the page takes the card's tint.
//
// Set SHOTS to a folder to save a screenshot of each page there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { makeSnapshot } from "../../src/lib/cards.js";
import { legalityRows } from "../../src/ext/card-details.js";
import { tintFor } from "../../src/ext/tint.js";
import { fixture, launch } from "./harness.js";

const SIZES = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];
const SCHEMES = ["light", "dark"];
const FIRST = fixture("card-normal");
const FIRST_SNAP = makeSnapshot(FIRST, "2026-01-01T00:00:00.000Z");
const FIRST_TINT = tintFor(FIRST_SNAP);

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

/** On a wide screen the details panel sits beside the card; on a phone, under it. */
async function assertPanelFits(page, viewport) {
  const [img, panel] = await page.evaluate(() => [".card-figure", ".card-panel"].map((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }));
  if (viewport.width >= 1000) assert.ok(panel.left >= img.right, "the panel is beside the card");
  else assert.ok(panel.top >= img.bottom, "the panel is under the card");
  assert.ok(panel.right <= viewport.width, "the panel fits the screen");
}

test("the new tab page shows the card's details in a panel beside it", async () => {
  const app = await launch();
  try {
    const page = await app.open("newtab.html");
    await page.locator("img.card-image").waitFor();
    const panel = page.locator(".card-panel");

    // The name, with the mana cost as pips that a screen reader can name.
    assert.equal(await panel.getByRole("heading", { level: 1 }).innerText(), FIRST.name.toUpperCase());
    assert.equal(await panel.locator(".mana-cost").getByRole("img", { name: "green mana" }).count(), 1);

    await panel.getByText(FIRST.set_name, { exact: true }).waitFor();
    await panel.getByText(FIRST.type_line, { exact: true }).waitFor();

    // Rules text keeps its symbols as pips, and the words between them.
    const rules = panel.locator(".rules");
    assert.equal(await rules.getByRole("img", { name: "tap" }).count(), 1);
    assert.equal(await rules.getByRole("img", { name: "green mana" }).count(), 1);
    assert.match(await rules.innerText(), /: Add/);

    assert.equal(await panel.locator(".flavor").innerText(), FIRST.flavor_text);
    await panel.getByText(`${FIRST.power}/${FIRST.toughness}`, { exact: true }).waitFor();

    // Legalities: legal formats first, and the status is in words, not only a color.
    const formats = panel.getByRole("list", { name: "Formats" }).getByRole("listitem");
    const items = await formats.allInnerTexts();
    assert.equal(items.length, legalityRows(FIRST_SNAP.legalities).length);
    const legalNames = await formats.filter({ has: page.locator(".legality-dot.legal") }).allInnerTexts();
    assert.ok(legalNames.length > 0);
    assert.deepEqual(items.slice(0, legalNames.length), legalNames, "legal formats come first");
    assert.match(await formats.first().getAttribute("aria-label") ?? "", /: Legal$/);

    await panel.getByText("Released November 15, 2024").waitFor();

    // The artist credit is under the card, not on it.
    const caption = page.locator(".card-figure figcaption");
    assert.equal(await caption.innerText(), `Illustrated by ${FIRST.artist}`);
    const [imgBottom, capTop] = await page.evaluate(() => [
      document.querySelector("img.card-image").getBoundingClientRect().bottom,
      document.querySelector(".card-figure figcaption").getBoundingClientRect().top,
    ]);
    assert.ok(capTop >= imgBottom, "the credit is below the image");

    // Cards stacked behind the card are decoration only, and stay behind it.
    await assertWholeImage(page);
    assert.equal(await page.locator(".card-stack").getAttribute("aria-hidden"), "true");

    // The name of the extension is in the middle of the top bar.
    const brand = await page.locator(".brand").boundingBox();
    assert.ok(Math.abs(brand.x + brand.width / 2 - 640) < 4, "the name is centered");

    await shot(page, "newtab-panel");
    assert.deepEqual(app.log.errors, []);
    assert.deepEqual(app.log.blocked, []);
  } finally {
    await app.close();
  }
});

for (const viewport of SIZES) {
  for (const colorScheme of SCHEMES) {
    const name = `${viewport.width}-${colorScheme}`;
    test(`new tab page, ${name}`, async () => {
      const app = await launch({ viewport, colorScheme });
      try {
        const page = await app.open("newtab.html");
        await assertWholeImage(page);
        assert.equal(await page.locator("html").getAttribute("data-tint"), FIRST_TINT);
        await assertNoSideScroll(page);
        await assertPanelFits(page, viewport);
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
