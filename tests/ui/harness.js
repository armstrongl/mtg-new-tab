// Runs the real unpacked extension in Chromium with Playwright, for UI tests.
//
// No request leaves the browser. Scryfall API requests get saved responses
// from tests/fixtures, card images get a plain placeholder image, and every
// other request to the internet is blocked and recorded, so a test can check
// that none were made. The service worker's requests are caught too, which
// needs PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS before Playwright loads.
//
// Playwright is a dev dependency, for these tests only. Run `npm install`,
// then `npx playwright install chromium`, then `npm run test:ui`.

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const ROOT = new URL("../../", import.meta.url).pathname;
export const fixture = (name) => JSON.parse(readFileSync(join(ROOT, "tests/fixtures", `${name}.json`), "utf8"));

/** A card-sized placeholder image, the size of Scryfall's "large" images. */
const CARD_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="672" height="936" viewBox="0 0 672 936"><rect width="672" height="936" rx="32" fill="#222"/><rect x="30" y="30" width="612" height="876" rx="18" fill="#8fb3d6"/></svg>`;

const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

/**
 * Starts Chromium with the extension.
 * @param {{cards?: any[], scryfall?: (url: URL) => any, github?: (route: any, url: URL) => any, colorScheme?: "light"|"dark", viewport?: {width: number, height: number}}} [opts]
 *   cards: what /cards/random gives, in turn. scryfall: answers any other
 *   API request. github: answers requests to api.github.com.
 */
export async function launch(opts = {}) {
  const cards = opts.cards ?? ["card-normal", "card-flyer", "card-legendary", "card-transform"].map(fixture);
  const userDataDir = mkdtempSync(join(tmpdir(), "mtg-new-tab-"));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    colorScheme: opts.colorScheme ?? "light",
    viewport: opts.viewport ?? { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`],
  });

  const log = { scryfall: [], github: [], blocked: [], errors: [] };
  let i = 0;

  // Routes run newest first, so this catch-all runs only for hosts without their own route.
  await ctx.route(/^https?:\/\//, (route) => {
    log.blocked.push(route.request().url());
    return route.abort("blockedbyclient");
  });
  await ctx.route("https://api.scryfall.com/**", (route) => {
    const url = new URL(route.request().url());
    log.scryfall.push({ url: url.toString(), accept: route.request().headers().accept });
    if (url.pathname === "/cards/random") return route.fulfill(json(cards[i++ % cards.length]));
    const answer = opts.scryfall?.(url);
    return route.fulfill(answer ?? json({ object: "error", code: "not_found", status: 404, details: "Not in the test fixtures." }, 404));
  });
  await ctx.route("https://cards.scryfall.io/**", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: CARD_SVG }));
  if (opts.github) {
    await ctx.route("https://api.github.com/**", (route) => {
      const url = new URL(route.request().url());
      log.github.push({ method: route.request().method(), url: url.toString(), headers: route.request().headers(), body: route.request().postData() });
      return opts.github(route, url);
    });
  }

  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  const id = new URL(sw.url()).host;

  /** Opens an extension page and records its errors. */
  async function open(path) {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => log.errors.push(`${path}: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") log.errors.push(`${path}: ${m.text()}`); });
    await page.goto(`chrome-extension://${id}/${path}`);
    return page;
  }

  return { ctx, id, sw, log, open, close: () => ctx.close() };
}
