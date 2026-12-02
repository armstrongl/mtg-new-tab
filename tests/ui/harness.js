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
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
 * @param {{cards?: any[], scryfall?: (url: URL) => any, github?: {fetch: (url: string, init: any) => Promise<Response>}, colorScheme?: "light"|"dark", reducedMotion?: "reduce"|"no-preference", viewport?: {width: number, height: number}, delayMs?: number}} [opts]
 *   cards: what /cards/random gives, in turn. scryfall: answers any other
 *   API request. github: a fake GitHub (tests/lib/fake-github.js) that
 *   answers requests to api.github.com. delayMs: how long /cards/random
 *   waits before it answers, to see the loading state.
 */
export async function launch(opts = {}) {
  const cards = opts.cards ?? ["card-normal", "card-flyer", "card-legendary", "card-transform"].map(fixture);
  const userDataDir = mkdtempSync(join(tmpdir(), "mtg-new-tab-"));
  const extDir = opts.github ? withGitHubGranted() : ROOT;
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    colorScheme: opts.colorScheme ?? "light",
    reducedMotion: opts.reducedMotion ?? "no-preference",
    viewport: opts.viewport ?? { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  });

  const log = { scryfall: [], github: [], blocked: [], errors: [] };
  let i = 0;

  // Routes run newest first, so this catch-all runs only for hosts without their own route.
  await ctx.route(/^https?:\/\//, (route) => {
    log.blocked.push(route.request().url());
    return route.abort("blockedbyclient");
  });
  await ctx.route("https://api.scryfall.com/**", async (route) => {
    const url = new URL(route.request().url());
    log.scryfall.push({ url: url.toString(), accept: route.request().headers().accept });
    if (url.pathname === "/cards/random") {
      const card = cards[i++ % cards.length];
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      return route.fulfill(json(card));
    }
    const answer = opts.scryfall?.(url);
    return route.fulfill(answer ?? json({ object: "error", code: "not_found", status: 404, details: "Not in the test fixtures." }, 404));
  });
  await ctx.route("https://cards.scryfall.io/**", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: CARD_SVG }));
  if (opts.github) {
    await ctx.route("https://api.github.com/**", async (route) => {
      const req = route.request();
      log.github.push({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
      const res = await opts.github.fetch(req.url(), { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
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

/**
 * A copy of the extension where GitHub is a granted host permission, not an
 * optional one. Chrome's permission prompt can't be answered in automated
 * tests, so sync tests use this copy. Everything else is the same files.
 */
function withGitHubGranted() {
  const dir = mkdtempSync(join(tmpdir(), "mtg-new-tab-ext-"));
  cpSync(ROOT, dir, { recursive: true, filter: (src) => !/\/(\.git|node_modules|tests)(\/|$)/.test(src.slice(ROOT.length - 1)) });
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  manifest.host_permissions = [...manifest.host_permissions, ...manifest.optional_host_permissions];
  delete manifest.optional_host_permissions;
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  return dir;
}
