/**
 * A laboratory's WRITTEN report made safe to print, its own styling kept.
 *
 * The written layout (`layout: 'custom'`) is HTML a laboratory types or pastes,
 * and it used to go through Angular's sanitizer alone. That sanitizer keeps no
 * `style` attribute at all, so every inline style vanished on the way to the
 * page: a pasted form printed as bare text, the template's picture height
 * (`{{image}}`) and the culture table's own spacing (`{{culture}}`) were thrown
 * away, and nothing said so.
 *
 * So this is the sanitizer for that one place, and it is an ALLOW-list:
 *
 *  - elements: text, tables, lists, headings, pictures. A dangerous one —
 *    script, style, iframe, form, svg… — goes with everything inside it; any
 *    other unknown one is unwrapped, its text kept.
 *  - attributes: the table and font ones a printed form is built from (`align`,
 *    `width`, `border`, `colspan`, `bgcolor`, `color`…). Never an event handler.
 *    A picture's `src` only as `https:` or `data:image/`; a link only to
 *    `http(s):`, `mailto:` or `tel:`.
 *  - `style`: declaration by declaration, the properties that lay out and
 *    colour text and boxes. Never `position`, `transform` or `z-index` — a
 *    written report stays inside its own cell — and never a value that could
 *    fetch or run something (`url(`, `expression(`, `javascript:`, an escape, a
 *    comment).
 *
 * The result is bound with `bypassSecurityTrustHtml`, so THIS function is the
 * only guard: change it with a case in `report-html.spec.ts`.
 */

/** Removed with everything inside them. */
const DROPPED = new Set([
  'script', 'style', 'template', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
  'noscript', 'noembed', 'noframes', 'xmp', 'plaintext', 'textarea', 'select', 'option',
  'button', 'input', 'form', 'link', 'meta', 'base', 'title', 'head', 'svg', 'math',
  'video', 'audio', 'source', 'track', 'canvas', 'dialog', 'portal', 'slot', 'param',
]);

/** Kept, with their allowed attributes. Anything not here (nor dropped) is unwrapped. */
const ELEMENTS = new Set([
  'a', 'abbr', 'article', 'aside', 'b', 'bdi', 'bdo', 'big', 'blockquote', 'br', 'caption',
  'center', 'cite', 'code', 'col', 'colgroup', 'dd', 'del', 'dfn', 'div', 'dl', 'dt', 'em',
  'figcaption', 'figure', 'font', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr',
  'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small',
  'span', 'strike', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead',
  'time', 'tr', 'tt', 'u', 'ul', 'var', 'wbr',
]);

const ATTRIBUTES = new Set([
  'align', 'valign', 'width', 'height', 'border', 'cellpadding', 'cellspacing', 'bgcolor',
  'color', 'face', 'size', 'colspan', 'rowspan', 'span', 'dir', 'lang', 'title', 'alt',
  'start', 'reversed', 'nowrap', 'style', 'src', 'href',
]);

/** A picture's address: an embedded image, or one over https. */
const SAFE_SRC = /^(?:https:\/\/|data:image\/(?:png|jpe?g|gif|webp|bmp|avif|svg\+xml);base64,)/i;
const SAFE_HREF = /^(?:https?:\/\/|mailto:|tel:)/i;

/** Properties kept by name. */
const PROPERTIES = new Set([
  'color', 'background', 'background-color', 'opacity',
  'direction', 'unicode-bidi', 'vertical-align', 'line-height', 'letter-spacing', 'word-spacing',
  'white-space', 'word-break', 'overflow-wrap', 'hyphens', 'tab-size',
  'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height', 'box-sizing',
  'aspect-ratio', 'display', 'float', 'clear', 'overflow', 'overflow-x', 'overflow-y',
  'gap', 'row-gap', 'column-gap', 'order', 'justify-content', 'justify-items', 'justify-self',
  'align-items', 'align-content', 'align-self', 'place-items', 'place-content', 'place-self',
  'table-layout', 'caption-side', 'empty-cells', 'columns', 'column-count', 'column-width',
  'object-fit', 'object-position', 'outline', 'outline-color', 'outline-style', 'outline-width',
  'outline-offset', 'box-shadow', 'print-color-adjust', '-webkit-print-color-adjust',
]);

/** Families kept by prefix: `margin-top`, `border-bottom-color`, `font-weight`, `grid-column`… */
const PROPERTY_PREFIXES = [
  'margin', 'padding', 'border', 'font', 'text-', 'flex', 'grid', 'list-style', 'break-', 'page-break-',
];

/** A value that could fetch, run or hide something. */
const UNSAFE_VALUE = /url\s*\(|image-set\s*\(|image\s*\(|element\s*\(|expression|javascript:|vbscript:|\\|\/\*|<|>|@|behavior|binding/i;

function allowedProperty(name: string): boolean {
  return PROPERTIES.has(name) || PROPERTY_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/**
 * The declarations of a `style` attribute, one by one — split on the `;` that
 * end them, not on one inside brackets or quotes (`font-family: "A;B"`).
 */
function declarations(style: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (const char of style) {
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '(') {
      depth++;
    } else if (char === ')') {
      depth = Math.max(0, depth - 1);
    } else if (char === ';' && depth === 0) {
      out.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  out.push(current);
  return out;
}

/** What is left of a `style` attribute: only allowed properties with safe values. */
export function cleanStyle(style: string): string {
  const kept: string[] = [];
  for (const declaration of declarations(style)) {
    const colon = declaration.indexOf(':');
    if (colon < 1) continue;
    const name = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration.slice(colon + 1).trim();
    if (!value || !/^-?[a-z][a-z-]*$/.test(name)) continue;
    if (!allowedProperty(name) || UNSAFE_VALUE.test(value)) continue;
    kept.push(`${name}: ${value}`);
  }
  return kept.join('; ');
}

function cleanElement(element: Element): void {
  // Children first, from a copy: unwrapping and removing change the list.
  for (const child of [...element.childNodes]) cleanNode(child);

  for (const attribute of [...element.attributes]) {
    const name = attribute.name.toLowerCase();
    const value = attribute.value.trim();
    let keep = ATTRIBUTES.has(name);
    if (keep && name === 'src') keep = element.localName === 'img' && SAFE_SRC.test(value);
    if (keep && name === 'href') keep = element.localName === 'a' && SAFE_HREF.test(value);
    if (keep && name === 'style') {
      const style = cleanStyle(value);
      if (style) {
        element.setAttribute('style', style);
        continue;
      }
      keep = false;
    }
    if (!keep) element.removeAttribute(attribute.name);
  }
  // A link opens away from the report, never in its frame.
  if (element.localName === 'a' && element.hasAttribute('href')) {
    element.setAttribute('rel', 'noopener noreferrer');
    element.setAttribute('target', '_blank');
  }
}

function cleanNode(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) return;
  if (node.nodeType !== Node.ELEMENT_NODE) {
    node.parentNode?.removeChild(node); // comments, processing instructions
    return;
  }
  const element = node as Element;
  const name = element.localName.toLowerCase();
  // Only the HTML namespace: an element of another one re-parses differently.
  if (DROPPED.has(name) || element.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
    element.remove();
    return;
  }
  cleanElement(element);
  if (!ELEMENTS.has(name)) element.replaceWith(...element.childNodes);
}

/**
 * A written report's HTML with everything but the allowed elements, attributes
 * and styles taken out. Parsed in an inert document: nothing in it loads or
 * runs while it is being cleaned.
 */
export function cleanReportHtml(html: string): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html');
  for (const child of [...doc.body.childNodes]) cleanNode(child);
  return doc.body.innerHTML;
}
