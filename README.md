# MTG New Tab

MTG New Tab is a Chrome extension that shows a random Magic: The Gathering card each time you open a new tab. You can set filters for the cards that it shows, and you can save cards to your own lists. It gets card data and images from the [Scryfall API](https://scryfall.com/docs/api). It has no server and no accounts, and your lists stay on your computer.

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

Each new tab shows one card that matches your filters. With no filters, any card can come up. To see a different card without a new tab, select **Another card**. For a card with two faces, select **Turn over** to see the back. Select the card name to open the card on Scryfall.

### Set the filters

1. Select **Filters** at the top of the new tab page.
2. Choose a **Preset**, or set the filters yourself:
   - **Legal in**: a format, such as Standard, Pioneer, or Commander.
   - **Game**: MTG Arena, Magic Online, or paper.
   - **Colors** and **Color match**: when you tick a color, the match changes to **At least these colors**, or to **At most these colors** when you use color identity. You can change it. **Any color** with no colors ticked shows cards of every color, colorless cards included.
   - **Use color identity**: count the colors in the rules text too, as Commander and Brawl do. Formats that use color identity turn this on for you.
   - **Card types**, **Type line contains**, **Mana value**, and **Rarity**.
   - **Scryfall search**: any [Scryfall search syntax](https://scryfall.com/docs/syntax). It is added to the other filters.
3. Read **Cards shown** to check the filters. Select **Open on Scryfall** to see every card that matches.
4. Select **Save filters**.

The text at the top of the new tab page shows your filters in plain words.

### Save cards to lists

1. Under the card, choose a list in **Save to**. To make a list, choose **New list…** and type a name.
2. Select **Save**.

If the card is already in a list, the page says which list.

### Manage your lists

Select **Lists** on the new tab page, or select the extension's button in the Chrome toolbar. On the **Your lists** page you can:

- Add, rename, and delete lists.
- Change the number of copies of a card with **−** and **+**, or remove a card.
- Select **Copy for Arena** to copy the list as MTG Arena import text. In MTG Arena, go to **Decks**, then select **Import**.

### Back up your lists

Lists are kept in Chrome's storage for this extension on this computer. If you remove the extension, Chrome deletes them. To keep a copy, select **Download backup** on the **Your lists** page.

To restore a backup, select **Import backup**:

- **Merge** adds the file's lists. If a list is in both places, the newer copy stays. Your filters stay as they are.
- **Replace** deletes your lists and history and uses the data in the file, filters included.

The backup file has the same format as a [Cascade](https://github.com/armstrongl/scryfall-app) backup. You can import an extension backup into Cascade, and a Cascade backup into the extension. The extension does not use Cascade's presets, but it keeps them, so they are in the next backup too.

## Privacy

The extension sends Scryfall your filters as a search query, to get random cards. It sends nothing else. Your lists, filters, and history stay in Chrome's storage on your computer. The extension asks Chrome for two permissions only: `storage`, and access to `https://api.scryfall.com`.

## How it works

- **New tab page** (`newtab.html`, `src/ext/newtab.js`): shows the card, the Save form, and the Filters dialog.
- **Lists page** (`lists.html`, `src/ext/lists-page.js`): lists, Arena text, and backups.
- **Service worker** (`background.js`, `src/ext/card-source.js`): gets the cards. All tabs share its one request queue, so the extension keeps to Scryfall's rate limits when many tabs open. It keeps two cards ready for the current filters, so a new tab shows a card at once. When the filters change, it drops those cards.
- **Saved data** (`src/ext/store.js`): filters, lists, history, and settings in `chrome.storage.local`.

### Scryfall rules that the code follows

From [Scryfall's API documentation](https://scryfall.com/docs/api) and [rate limits](https://scryfall.com/docs/api/rate-limits):

- Every API request goes through the queue in `src/lib/scryfall.js`. It sends one request at a time, at least 500 ms apart, which is the limit for `/cards/random` and `/cards/search`.
- After an HTTP 429 response, all requests stop for 30 seconds. The extension keeps this pause in session storage, so the pause continues if Chrome restarts the service worker.
- Every request sends an `Accept` header. Browser code does not set `User-Agent`, so the browser sends its own.
- Card images show in full. The page does not crop them or cover the artist name or copyright.
- The pages show Scryfall as the source of the data and the Wizards of the Coast Fan Content notice.

### Code shared with Cascade

The files in `src/lib/` are copies of modules from [Cascade](https://github.com/armstrongl/scryfall-app) (commit `83102c5`): the query builder, the Scryfall request queue, random draws, card snapshots, lists, and backups. Each file names its source in its first line. The two apps do not share code automatically. When you fix a bug in one copy, copy the fix to the other app too. Keep changes to `src/lib/` small, so that the copies stay easy to compare.

`src/lib/config.js` has two changes from Cascade: `APP_NAME` is the extension's name, and a comment says why `APP_ID` stays `card-discovery` (backups must move between the two apps).

## Develop

The extension has no build step and no dependencies. You need [Node.js](https://nodejs.org) 22 or later to run the tests.

```sh
npm test
```

The tests in `tests/lib/` are Cascade's tests for the copied modules. The tests in `tests/ext/` cover the extension: saved data, the card buffer, the 429 pause, presets, and checks on the manifest and the pages.

To change the icons, edit `scripts/make-icons.py`, then run it from the repository root. It needs [Pillow](https://pypi.org/project/pillow/).

```sh
python3 scripts/make-icons.py
```

To change the extension's name, change `APP_NAME` in `src/lib/config.js`, `name` and `short_name` in `manifest.json`, the title in `lists.html`, and the heading of this file.

## Credits

Card data and images are from [Scryfall](https://scryfall.com). This project is not made by or endorsed by Scryfall.

MTG New Tab is unofficial Fan Content permitted under the [Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy). Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
