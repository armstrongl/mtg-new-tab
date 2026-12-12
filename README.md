# MTG New Tab

MTG New Tab is a Chrome extension that shows a random Magic: The Gathering card each time you open a new tab. You can set filters for the cards that it shows, and you can save cards to your own lists. It gets card data and images from the [Scryfall API](https://scryfall.com/docs/api). It has no server and no accounts. Your lists stay on your computer, unless you turn on sync with a private GitHub repository that you own.

## Install the extension

The extension is not in the Chrome Web Store. You load it from this folder.

1. Download or clone this repository.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** in the top-right corner.
4. Select **Load unpacked**, then select the repository folder (the folder that has `manifest.json`).
5. Open a new tab.

Chrome can ask if you want to keep the changed new tab page. Select **Keep it** to use the extension.

To get a new version, pull the changes, then select the reload button on the extension's card in `chrome://extensions`.

## Use the extension

### See a random card

Each new tab shows one card that matches your filters. With no filters, any card can come up. The card sits on the left, with the artist's name under it. A panel on the right shows the card's set and rarity, its name and mana cost, its type line, rules text, flavor text, and power and toughness (or loyalty or defense). Under those, **Formats** shows where the card is legal: a green dot for legal, amber for restricted, and red for banned or not legal. The formats where you can play the card (legal or restricted) come first. The panel ends with the card's release date.

The page takes a soft color from the card's color identity: white, blue, black, red, green, gold for multicolor cards, or gray for colorless cards. The color comes from the card data, and nothing covers the card image. To see a different card without a new tab, select **Another card**. For a card with two faces, select **Turn over** to see the back. Select the card name to open the card on Scryfall.

If the extension can't get a card, the page says why. Select **Try again** to ask for a card again, or select **Change filters** to open the Filters dialog.

You can use the pages with a keyboard and a screen reader. Mana symbols and format statuses have text for screen readers, and a status line says which card shows. After you select **Another card**, the keyboard focus stays on that button.

### Set the filters

1. Select **Filters** at the top of the new tab page.
2. Choose a **Preset** (**Any card**, **Arena Standard**, **Arena Brawl**, or **Commander**), or set the filters yourself:
   - **Legal in**: a format, such as Standard, Pioneer, or Commander.
   - **Game**: MTG Arena, Magic Online, or paper.
   - **Colors** and **Color match**: the match can be **Any color**, **Exactly these colors**, **At least these colors**, or **At most these colors**. When you tick a color, the match changes to **At least these colors**, or to **At most these colors** when you use color identity. You can change it. **Any color** with no colors ticked shows cards of every color, colorless cards included. Tick **Colorless** to show only colorless cards.
   - **Use color identity**: count the colors in the rules text too, as Commander and Brawl do. Formats that use color identity turn this on for you.
   - **Card types**, **Type line contains**, **Mana value**, and **Rarity**.
   - **Scryfall search**: any [Scryfall search syntax](https://scryfall.com/docs/syntax). It is added to the other filters.
   - **Leave out rebalanced Alchemy cards**: do not show the Alchemy versions of cards that Wizards of the Coast rebalanced for MTG Arena. The **Arena Standard** preset turns this on.
3. Read **Cards shown** to check the filters. Select **Open on Scryfall** to see every card that matches.
4. Select **Save filters**, or press Enter in a box where you type.

The text at the top of the new tab page shows your filters in plain words.

### Save cards to lists

1. Under the card, choose a list in **Save to**. To make a list, choose **New list…** and type a name.
2. Select **Save**.

If the card is already in a list, the page says which list.

### Manage your lists

Select **Lists** on the new tab page, or select the extension's button in the Chrome toolbar. On the **Your lists** page you can:

- Add, rename, and delete lists. Before the page deletes a list, it asks you to confirm.
- Change the number of copies of a card with **−** and **+**, or remove a card.
- Select **Copy for Arena** to copy the list as MTG Arena import text. In MTG Arena, go to **Decks**, then select **Import**. The deck gets the list's name. A collection exports too, with all its cards in the main deck. The maybe section is never exported. If Chrome can't copy the text, the page shows it so that you can copy it yourself.

Each list in the column of lists shows its number of cards and a colored dot. The dot and the page color come from the color identity that most cards in the list have.

If a change fails, for example because Chrome's storage is full or the extension stopped, the page says "Something went wrong. Reload the page and try again."

### Back up your lists

Lists are kept in Chrome's storage for this extension on this computer. If you remove the extension, Chrome deletes them. To keep a copy, select **Download backup** on the **Your lists** page, or turn on sync (see the next section). The **Backup** section shows the date of your last backup. It reminds you when your lists changed and your last backup is more than 14 days old.

To restore a backup, select **Import backup**, or drop the backup file on the **Your lists** page. Before anything changes, the page says what each choice will do, for example "Merge adds 2 lists and updates 1 list."

- **Merge** adds the file's lists and history. If a list is in both places, the newer copy stays. If a list was deleted on this computer or in the file, and nobody changed it after the delete, it stays deleted. Your filters stay as they are.
- **Replace** deletes your lists and history and uses the data in the file, filters included. When sync is on, the file's data also replaces the data on GitHub: the lists that Replace removes are deleted on each computer that syncs.

The backup file has the same format as a [Cascade](https://github.com/armstrongl/scryfall-app) backup. Cascade is now named Deckseed. Its repository, sync file and backup format did not change, so everything in this file that says Cascade is true for Deckseed too. You can import an extension backup into Cascade, and a Cascade backup into the extension. The extension does not use Cascade's presets, but it keeps them, so they are in the next backup too.

### Sync with GitHub

Sync keeps your lists and filters in a private GitHub repository that you own, so you can use them in Chrome on more than one computer. Sync is off until you turn it on.

1. On GitHub, [create a repository](https://github.com/new). Make it **Private**. To see the same lists in Cascade, use the repository that Cascade already syncs to instead.
2. On the **Your lists** page, under **Sync with GitHub**, enter the repository as account/name.
3. Select **Create a token**. GitHub opens with a [fine-grained token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) filled in. Under **Repository access**, choose only your repository, then select **Generate token**.
4. Paste the token into **Token**, then select **Connect**.
5. Chrome asks if the extension can read and change your data on `api.github.com`. Select **Allow**. If the extension already has this access, Chrome does not ask again. If you select **Deny**, the extension does not connect: select **Connect** again, then select **Allow**.

How sync works:

- The extension syncs when you connect, a few seconds after you change a list or your filters, when you open a new tab (at most once a minute), and when you select **Sync now**.
- Lists use Cascade's sync file, `card-discovery-sync.json`. Each list syncs as a whole: when the same list changed on two devices between syncs, the copy that changed last wins. A deleted list is deleted on every device.
- Your filters go in a second file, `mtg-new-tab-settings.json`, because Cascade's file has no place for them. The newer filters win.
- History stays on each computer.
- The token stays in this Chrome profile only. It is never in a backup or in a file on GitHub. **Disconnect** deletes the token and gives back the GitHub permission. Your lists stay on the computer and on GitHub.
- **Export to GitHub** saves a full backup, with your history, as a new file in the repository's `backups` folder. **Choose a backup on GitHub** opens one of those files, with the same **Merge** and **Replace** choices as a file from your computer.

If you remove the extension, Chrome deletes the data on this computer, but the files in your GitHub repository stay. Install the extension again and connect to the same repository to get your lists back.

## Privacy

The extension sends Scryfall your filters as a search query, to get random cards. It sends Scryfall nothing else. Your lists, filters, and history stay in Chrome's storage on your computer.

If you turn on sync, the extension sends your lists, Cascade's presets, and your filters to your own private repository on [GitHub](https://github.com). When you select **Export to GitHub**, it also sends a full backup there, with your history. It sends GitHub nothing else.

The extension asks Chrome for two permissions: `storage`, and access to `https://api.scryfall.com`. Access to `https://api.github.com` is optional: Chrome asks for it only when you select **Connect**, and **Disconnect** gives it back.

A card in an imported backup or in a sync file can hold any text in its link and image fields. So the **Your lists** page shows a card's link and image only when the address uses `https` and is on `scryfall.com`, `scryfall.io`, or one of their subdomains.

## How it works

- **New tab page** (`newtab.html`, `src/ext/newtab.js`): shows the card, the details panel, the Save form, and the Filters dialog. `src/ext/card-details.js` turns legalities, the release date, and stats into words, and `src/ext/mana.js` reads mana symbols such as `{G}` and `{T}` so the page can draw them as pips. `src/ext/filters-form.js` is the Filters dialog, and `src/ext/presets.js` has its presets.
- **Lists page** (`lists.html`, `src/ext/lists-page.js`): lists, Arena text, and backups. `src/ext/backup-info.js` says what Merge and Replace will do, and `src/ext/urls.js` accepts only Scryfall addresses for card links and images.
- **Service worker** (`background.js`, `src/ext/card-source.js`): gets the cards. All tabs share its one request queue, so the extension keeps to Scryfall's rate limits when many tabs open. It keeps two cards ready for the current filters, so a new tab shows a card at once. When the filters change, it drops those cards. `src/ext/pause.js` keeps Scryfall's 429 pause in session storage.
- **Saved data** (`src/ext/store.js`): filters, lists, history, settings, and the sync connection in `chrome.storage.local`.
- **Sync** (`src/ext/sync.js`): runs in the service worker. Lists sync with Cascade's sync cycle (`src/lib/sync-cycle.js`); filters sync in their own file. `src/ext/sync-panel.js` is the **Sync with GitHub** section of the Lists page, and `src/ext/github-permission.js` asks Chrome for access to GitHub.
- **Page helpers**: `src/ext/messages.js` names the messages between the pages and the service worker. `src/ext/dom.js` makes page elements and always adds card data as text, never as HTML. `src/ext/guard.js` shows a message on the page when a handler fails.
- **Design** (`tints.css`, `styles.css`, `src/ext/tint.js`): seven color palettes, one for each color identity, in light and dark mode. The fonts in `fonts/` are [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) and [Manrope](https://github.com/sharanda/manrope), under the SIL Open Font License.

### Scryfall rules that the code follows

From [Scryfall's API documentation](https://scryfall.com/docs/api) and [rate limits](https://scryfall.com/docs/api/rate-limits):

- Every API request goes through the queue in `src/lib/scryfall.js`. It sends one request at a time, at least 500 ms apart, which is the limit for `/cards/random` and `/cards/search`.
- After an HTTP 429 response, all requests stop for 30 seconds. The extension keeps this pause in session storage, so the pause continues if Chrome restarts the service worker.
- Every request sends an `Accept` header. Browser code does not set `User-Agent`, so the browser sends its own.
- Card images show in full. The page does not crop them or cover the artist name or copyright.
- The pages show Scryfall as the source of the data and the Wizards of the Coast Fan Content notice.

### Code shared with Cascade

The files in `src/lib/` are copies of modules from [Cascade](https://github.com/armstrongl/scryfall-app) (commit `83102c5`): the query builder, the Scryfall request queue, random draws, card snapshots, lists, and backups. Each file names its source in its first line. The two apps do not share code automatically. When you fix a bug in one copy, copy the fix to the other app too. Keep changes to `src/lib/` small, so that the copies stay easy to compare.

`src/lib/export.js` and `src/lib/browse.js` come from a later commit, `5f462da` (Deckseed main on 10 December 2026), which has [PR #95](https://github.com/armstrongl/scryfall-app/pull/95) (the list name in the Arena text) and [PR #96](https://github.com/armstrongl/scryfall-app/pull/96) (`loadMessage()`, which the extension does not use). The other files in `src/lib/` are the same at both commits, except `APP_NAME`.

`src/lib/config.js` has two changes from Cascade: `APP_NAME` is the extension's name, and a comment says why `APP_ID` stays `card-discovery` (backups must move between the two apps).

The GitHub sync files come from the same Cascade commit. `src/lib/github.js` and `src/lib/sync.js` have no changes. `src/lib/sync-cycle.js` is Cascade's `src/storage/sync.js`; it sits in `src/lib` here, so its three imports start with `./` instead of `../`. The extension's store (`src/ext/store.js`) gives the sync cycle the same functions as Cascade's storage, so the cycle runs unchanged.

## Develop

The extension has no build step and no dependencies. You need [Node.js](https://nodejs.org) 22 or later to run the tests.

```sh
npm test
```

The tests in `tests/lib/` are Cascade's tests for the copied modules, from Cascade commit `83102c5` (`tests/lib/export.test.js` and `tests/lib/browse.test.js` from `5f462da`), with only the import paths changed. The tests that need Cascade's own storage, stats, or links modules stay in Cascade. The tests in `tests/ext/` cover the extension: saved data, the card buffer, the 429 pause, presets, sync, the color palettes, mana symbols, the details panel, the Filters form, the import summary, the GitHub permission request, the failure message, the Scryfall address check, and checks on the manifest and the pages. The saved Scryfall and GitHub responses in `tests/fixtures/` come from Cascade.

The browser tests in `tests/ui/` load the unpacked extension in Chromium with [Playwright](https://playwright.dev), which is a dev dependency for these tests only. They answer Scryfall and GitHub requests with saved responses, and they fail if any request leaves the browser, so they send nothing to Scryfall or GitHub.

```sh
npm install
npx playwright install chromium
npm run test:ui
```

To save a screenshot of each page from the design tests, set `SHOTS` to a folder, for example `SHOTS=/tmp/shots npm run test:ui`.

Chrome can't show its permission prompt in an automated browser, so the sync tests load a copy of the extension where GitHub access is already granted.

GitHub Actions runs `npm test` and `npm run test:ui` on each pull request (`.github/workflows/tests.yml`). The UI tests use Chromium's new headless mode, so the runner needs no display.

To change the icons, edit `scripts/make-icons.py`, then run it from the repository root. It needs [Pillow](https://pypi.org/project/pillow/). The script that made the first icons was not committed, so this script draws the same design from shapes measured from those icons. Its output is very close to the committed icons but not identical. To compare the two without writing any files, use `--check`.

```sh
python3 scripts/make-icons.py
python3 scripts/make-icons.py --check
```

To change the extension's name, change `APP_NAME` in `src/lib/config.js`, `name` and `short_name` in `manifest.json`, the title in `lists.html`, and the heading of this file.

## Credits

Card data and images are from [Scryfall](https://scryfall.com). This project is not made by or endorsed by Scryfall.

The fonts are [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) and [Manrope](https://github.com/sharanda/manrope), under the [SIL Open Font License](https://openfontlicense.org). Their license files are in `fonts/`.

MTG New Tab is unofficial Fan Content permitted under the [Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy). Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
