import { HttpResponse } from '@angular/common/http';

/**
 * Hand a downloaded blob to the browser as a file.
 *
 * The filename comes from `Content-Disposition` when the server sent one, which
 * is why the caller passes the whole response rather than just the body; the
 * fallback is only for a server that did not.
 *
 * The object URL is revoked immediately after the click — the download is
 * already committed by then, and leaving it alive holds the whole file in memory
 * for the life of the tab.
 */
export function saveBlob(response: HttpResponse<Blob>, fallbackName: string): void {
  const body = response.body;
  if (!body) return;

  saveBlobAs(body, filenameOf(response) || fallbackName);
}

/**
 * The same save, for bytes that are already in hand.
 *
 * The document viewer fetches a scan to display it and then offers to save the
 * copy it is already holding — asking the server for the same file a second time
 * only to read a header off it would be the wrong trade.
 */
export function saveBlobAs(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Read the filename out of `Content-Disposition`.
 *
 * `filename*` (RFC 5987, percent-encoded UTF-8) is preferred over plain
 * `filename`, because an Arabic document name arrives only in that form — the
 * plain parameter cannot carry non-ASCII.
 */
function filenameOf(response: HttpResponse<Blob>): string {
  const header = response.headers.get('Content-Disposition');
  if (!header) return '';

  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      // A malformed header is not worth failing a download over.
    }
  }

  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() ?? '';
}
