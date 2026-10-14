/**
 * Hand a generated file to the browser.
 *
 * Object URLs are revoked on the next tick rather than immediately: Safari
 * cancels the download if the URL disappears before it has started reading it.
 */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Read a picked file as text; resolves with null if the user cancelled. */
export function readTextFile(input: HTMLInputElement): Promise<string | null> {
  const file = input.files?.[0];
  input.value = ''; // so picking the same file twice fires `change` again
  if (!file) return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
