/**
 * An allowlist sanitizer for rich-text content.
 *
 * This exists because of paste. Operators paste from Word, Google Docs and old
 * email, and every one of those brings `<span style="mso-…">`, conditional
 * comments, `<o:p>` and megabyte base64 images along with the text. Left alone,
 * the stored markup is unreadable within a week and renders wrong wherever it
 * is shown.
 *
 * It is a QUALITY boundary, not a security one. It runs in the browser, so
 * anyone can skip it by posting to the API directly — the server has to
 * sanitize too. What it guarantees is that content produced by this editor is
 * limited to tags the consumers actually render.
 */

/** Tags that survive, mapped to the attributes each may keep. */
const ALLOWED: Record<string, readonly string[]> = {
  p: [],
  br: [],
  hr: [],
  strong: [],
  b: [],
  em: [],
  i: [],
  u: [],
  s: [],
  h1: [],
  h2: [],
  h3: [],
  ul: [],
  ol: [],
  li: [],
  blockquote: [],
  code: [],
  pre: [],
  a: ['href', 'title', 'target', 'rel'],
  img: ['src', 'alt', 'width', 'height'],
};

/**
 * Allowed on any element. `dir` earns its place because the content is
 * bilingual and a paragraph's direction is part of its meaning, not styling.
 */
const GLOBAL_ATTRS: readonly string[] = ['dir'];

/**
 * Dropped WITH their contents. Everything else that is not allowed is
 * unwrapped instead, because its children are usually the text you wanted.
 */
const STRIPPED = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'link',
  'meta',
  'title',
  'base',
  'noscript',
  'template',
  'svg',
  'math',
]);

/** Schemes a link or image may point at. */
const SAFE_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

export interface SanitizeOptions {
  /**
   * Extra tags to allow, each with the attributes it may keep. Merged over the
   * defaults, so `{ table: [] }` adds tables without restating the rest.
   */
  allow?: Record<string, readonly string[]>;
}

/**
 * Returns `html` reduced to the allowlist.
 *
 * Parsing happens in a detached document, which neither executes script nor
 * fetches anything — reading `src` off a parsed `<img>` does not hit the
 * network.
 */
export function sanitizeHtml(html: string, options: SanitizeOptions = {}): string {
  if (!html) return '';

  const allowed = options.allow ? { ...ALLOWED, ...options.allow } : ALLOWED;
  const doc = new DOMParser().parseFromString(html, 'text/html');

  clean(doc.body, allowed);

  return doc.body.innerHTML.trim();
}

/** Depth-first, children snapshotted because the walk rewrites the tree. */
function clean(parent: Element, allowed: Record<string, readonly string[]>): void {
  for (const node of [...parent.childNodes]) {
    // Word wraps whole blocks in conditional comments; none of it is content.
    if (node.nodeType === Node.COMMENT_NODE) {
      node.remove();
      continue;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) continue;

    const element = node as Element;
    const tag = element.tagName.toLowerCase();

    // A colon means a namespaced tag — `<o:p>`, `<w:sdt>` — which Word emits
    // by the dozen and no consumer renders. Never match it against the
    // allowlist by its suffix: `o:p` would resolve to `p` and survive under
    // its original name.
    if (tag.includes(':')) {
      clean(element, allowed);
      unwrap(element);
      continue;
    }

    if (STRIPPED.has(tag)) {
      element.remove();
      continue;
    }

    if (!(tag in allowed)) {
      // Recurse BEFORE unwrapping — once the children move up they would
      // otherwise be skipped by this loop's snapshot.
      clean(element, allowed);
      unwrap(element);
      continue;
    }

    stripAttributes(element, allowed[tag]);
    clean(element, allowed);
  }
}

function stripAttributes(element: Element, keep: readonly string[]): void {
  for (const attr of [...element.attributes]) {
    const name = attr.name.toLowerCase();

    if (!keep.includes(name) && !GLOBAL_ATTRS.includes(name)) {
      element.removeAttribute(attr.name);
      continue;
    }

    if ((name === 'href' || name === 'src') && !isSafeUrl(attr.value)) {
      element.removeAttribute(attr.name);
    }
  }

  // A new tab that can reach back into `window.opener` is a real hazard and
  // costs one attribute to close.
  if (element.tagName === 'A' && element.getAttribute('target') === '_blank') {
    element.setAttribute('rel', 'noopener noreferrer');
  }
}

/** Replaces an element with its children. */
function unwrap(element: Element): void {
  const parent = element.parentNode;
  if (!parent) return;
  while (element.firstChild) parent.insertBefore(element.firstChild, element);
  parent.removeChild(element);
}

/**
 * Whether a url is safe to keep.
 *
 * Control characters and whitespace are stripped first: browsers ignore them
 * when resolving a scheme, so `java\nscript:` runs while a naive `startsWith`
 * check waves it through.
 */
export function isSafeUrl(raw: string): boolean {
  const value = raw.replace(/[\u0000-\u0020\u00a0]/g, '').toLowerCase();
  if (!value) return false;

  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(value);
  // No scheme means relative or a fragment, both of which are fine.
  return scheme ? SAFE_SCHEMES.has(scheme[1]) : true;
}

/** Plain text of some html — used to decide whether the editor is empty. */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent ?? '').replace(/\u00a0/g, ' ').trim();
}

/**
 * Whether this html has nothing in it.
 *
 * A contenteditable that has been typed in and cleared still holds `<br>` or an
 * empty `<p>`, so a length check on the markup reports content that is not
 * there — and a `required` field would pass with a visibly empty box.
 */
export function isHtmlEmpty(html: string): boolean {
  if (!html) return true;
  if (htmlToText(html)) return false;
  // Text is empty, but an embedded image is still content.
  return !/<(img|hr)\b/i.test(html);
}
