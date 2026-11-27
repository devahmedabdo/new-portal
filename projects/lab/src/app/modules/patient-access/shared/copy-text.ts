/**
 * Copies text, answering whether it worked.
 *
 * `navigator.clipboard` exists only in a secure context, and the lab app is
 * also opened over plain HTTP on the laboratory's network (a PC reaching a
 * colleague's dev server, a LAN host) — where it is simply undefined. There
 * the old `execCommand('copy')` on a selected, off-screen field still works.
 */
export async function copyText(text: string, doc: Document = document): Promise<boolean> {
  try {
    if (doc.defaultView?.navigator.clipboard && doc.defaultView.isSecureContext) {
      await doc.defaultView.navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* refused: try the old way */
  }
  const field = doc.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0';
  doc.body.appendChild(field);
  try {
    field.select();
    return doc.execCommand?.('copy') ?? false;
  } catch {
    return false;
  } finally {
    field.remove();
  }
}
