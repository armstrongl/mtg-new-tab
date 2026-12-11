// Card links and images on the pages. They come from Scryfall's card data,
// but a card in an imported backup or a sync file can carry any text in
// those fields. So a page uses one only when it is a Scryfall https address.

const HOSTS = ["scryfall.com", "scryfall.io"];

/**
 * The address, when it is https on scryfall.com, scryfall.io, or one of
 * their subdomains (such as cards.scryfall.io for images). Otherwise null.
 * @param {unknown} value
 * @returns {string|null}
 */
export function scryfallUrl(value) {
  if (typeof value !== "string") return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname;
  return HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? value : null;
}
