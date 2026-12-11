// Checks on the manifest, the pages, and the rules from README.md: minimal
// permissions, one place that calls Scryfall, and the credits on every page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../../", import.meta.url).pathname;
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const manifest = JSON.parse(read("manifest.json"));

function jsFiles(dir) {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const p = join(dir, name);
    return statSync(join(ROOT, p)).isDirectory() ? jsFiles(p) : p.endsWith(".js") ? [p] : [];
  });
}
const CODE = ["background.js", ...jsFiles("src")];

test("the manifest asks only for storage and Scryfall, and GitHub only as an option", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.deepEqual(manifest.host_permissions, ["https://api.scryfall.com/*"]);
  // Chrome asks for GitHub only when the person selects Connect.
  assert.deepEqual(manifest.optional_host_permissions, ["https://api.github.com/*"]);
  assert.equal(manifest.optional_permissions, undefined);
});

test("only src/lib/github.js sends requests to GitHub", () => {
  for (const f of CODE) {
    if (f === "src/lib/github.js") continue;
    assert.doesNotMatch(read(f), /\bfetch\(.*GITHUB_API|api\.github\.com\/(repos|user)/, f);
  }
});

test("only src/lib/scryfall.js names the Scryfall API", () => {
  for (const f of CODE) {
    if (f === "src/lib/scryfall.js" || f === "src/lib/config.js") continue;
    assert.doesNotMatch(read(f), /api\.scryfall\.com/, f);
  }
});

test("no code sets User-Agent", () => {
  // A header key, or a Headers set or append call. Comments may name it.
  for (const f of CODE) assert.doesNotMatch(read(f), /["']User-Agent["']\s*[:,]/i, f);
});

test("every relative import points to a file that exists", () => {
  for (const f of CODE) {
    for (const [, spec] of read(f).matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)) {
      const target = new URL(spec, `file://${join(ROOT, f)}`).pathname;
      assert.doesNotThrow(() => statSync(target), `${f} imports ${spec}`);
    }
  }
});

for (const page of ["newtab.html", "lists.html"]) {
  test(`${page} credits Scryfall, has the Fan Content notice, and loads one module script`, () => {
    const html = read(page);
    assert.match(html, /href="https:\/\/scryfall\.com"/);
    assert.match(html, /id="fan-notice"/);
    assert.equal([...html.matchAll(/<script /g)].length, 1);
    assert.match(html, /<script type="module" src="src\/ext\/[a-z-]+\.js"><\/script>/);
  });
}

test("each file in src/lib names its Cascade source in its first line", () => {
  for (const f of jsFiles("src/lib")) assert.match(read(f).split("\n")[0], /^\/\/ Copied from Cascade/, f);
});

test("Enter in the Filters dialog saves, because Save is the dialog's first submit button", () => {
  // A form submits with its first submit button when you press Enter in a text field.
  const html = read("newtab.html");
  const dialog = html.slice(html.indexOf('<dialog id="filters-dialog"'), html.indexOf("</dialog>"));
  const firstSubmit = dialog.match(/<button[^>]*type="submit"[^>]*>/);
  assert.ok(firstSubmit, "the Filters dialog has a submit button");
  assert.match(firstSubmit[0], /value="save"/);
});

test("the pages announce short updates, not the whole card or list", () => {
  for (const page of ["newtab.html", "lists.html"]) {
    const html = read(page);
    assert.doesNotMatch(html, /<main[^>]*aria-live/, page);
    assert.match(html, /<p id="announce" class="visually-hidden" role="status">/, page);
  }
});

test("Import backup is a button, so the keyboard can reach it", () => {
  assert.match(read("lists.html"), /<button type="button" id="import-backup">Import backup<\/button>/);
});
