// One tiny helper for building page elements. Text is always set as text, never as HTML,
// because names and notes can come from another organization's requires.json.

/**
 * @param {string} tag The tag name.
 * @param {string} text The element's text.
 * @param {object} props Properties to set, such as className or type.
 * @param {Node[]} children Elements to append after the text.
 * @return {HTMLElement} The element.
 */
export function el(tag, text = "", props = {}, children = []) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  Object.assign(element, props);
  element.append(...children);
  return element;
}
