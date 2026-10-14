/**
 * A `blob:` address — `blob:https://site.example/1a49…` — is not a video
 * anyone else can open. A site's player makes it inside the viewer's own tab
 * (`URL.createObjectURL`) to feed the video it is streaming; it lives in that
 * tab's memory and dies with it. No other page, device or server can fetch
 * it — ours included — so it can never be what a room plays.
 *
 * What CAN be played is the stream the player is reading from, usually an
 * `.m3u8`. The room recognises a blob address and says how to find that one.
 *
 * Returns the site that made it (`site.example`), '' when it does not say,
 * or null when the text is not a blob address at all.
 */
export function blobSite(text: string): string | null {
  const trimmed = text.trim();
  if (!/^blob:/i.test(trimmed)) return null;
  try {
    return new URL(trimmed.slice(5)).host;
  } catch {
    return '';
  }
}
