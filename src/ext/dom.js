// Small DOM helpers. Text always goes in as text nodes, never as HTML, so
// card data from Scryfall can't add markup to a page.

/**
 * Makes an element.
 * @param {string} tag
 * @param {Record<string, any>} [attrs] "class", "for", "on:<event>", boolean and string attributes.
 * @param {...(Node|string|null|undefined|false)} children
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on:")) el.addEventListener(key.slice(3), value);
    else if (key === "class") el.className = value;
    else if (key === "value") el.value = value;
    else if (key === "checked") el.checked = Boolean(value);
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return el;
}

/**
 * Draws `root` again and keeps the keyboard focus. Before `draw` runs, it
 * notes the data-focus name of the focused element in `root`. After, it
 * focuses the new element with that name, so a person who pressed a
 * button or ticked a box doesn't lose their place.
 * @param {HTMLElement} root
 * @param {() => (void|Promise<void>)} draw
 */
export async function keepFocus(root, draw) {
  const active = document.activeElement;
  const key = active instanceof HTMLElement && root.contains(active) ? active.dataset.focus : undefined;
  await draw();
  if (!key) return;
  const next = [...root.querySelectorAll("[data-focus]")].find((el) => el.dataset.focus === key);
  if (next instanceof HTMLElement) next.focus();
}

/** Removes every child of an element. */
export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
}
