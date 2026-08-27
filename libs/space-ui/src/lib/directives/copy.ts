import { Directive, ElementRef, inject, input, output } from '@angular/core';

import { SA_GENERAL_I18N } from '../i18n/tokens/general';
import { ToastService } from '../components/toast/services/toast.service';

/**
 * Copy something to the clipboard on click, and say so.
 *
 *   <span [saCopy]="row.email">{{ row.email }}</span>
 *   <sa-btn icon="copy" [saCopy]="token" saCopyMessage="Token copied"></sa-btn>
 *
 * With no value it copies the element's own text, which covers the common case
 * of making a rendered id or phone number copyable without repeating it:
 *
 *   <code saCopy>{{ invoice.reference }}</code>
 *
 * The confirmation is a mini toast — the bottom-centre, one-line kind — because
 * copying is an aside to whatever the user is actually doing. A full toast in
 * the corner competes with the real notifications for the same space.
 *
 * Anything clickable should also be reachable, so the host takes a tabindex and
 * answers Enter and Space the same way it answers a click. `role` is left to
 * the caller: on a `<button>` it is already right, and forcing one on a `<span>`
 * that is only incidentally copyable would be worse than nothing.
 */
@Directive({
  selector: '[saCopy]',
  standalone: true,
  host: {
    '(click)': 'copy()',
    '(keydown.enter)': 'copy()',
    '(keydown.space)': 'onSpace($event)',
    '[attr.tabindex]': 'tabIndex()',
    class: 'cursor-pointer',
  },
})
export class CopyDirective {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly toaster = inject(ToastService);
  private readonly lang = inject(SA_GENERAL_I18N, { optional: true });

  /** What to copy. Empty means "whatever this element renders". */
  readonly saCopy = input<string | number | null | undefined>('');
  /** Overrides the toast text. */
  readonly saCopyMessage = input<string>('');
  /** Set to `false` on an element that is already focusable, like a button. */
  readonly saCopyFocusable = input<boolean>(true);

  /** Emits the text that reached the clipboard. */
  readonly copied = output<string>();

  protected tabIndex(): string | null {
    return this.saCopyFocusable() ? '0' : null;
  }

  /** Space scrolls the page unless it is claimed. */
  protected onSpace(event: Event): void {
    event.preventDefault();
    this.copy();
  }

  protected async copy(): Promise<void> {
    const text = this.text();
    // Nothing to copy is not a failure worth a toast — it is an empty cell.
    if (!text) return;

    if (!(await write(text))) return;

    this.toaster.show({
      message: this.saCopyMessage() || this.lang?.copied || 'Copied',
      icon: 'copy',
      type: 'success',
      mini: true,
      duration: 2000,
    });
    this.copied.emit(text);
  }

  private text(): string {
    const value = this.saCopy();
    const explicit = value === null || value === undefined ? '' : String(value);
    return (explicit || this.el.nativeElement.textContent || '').trim();
  }
}

/**
 * The async Clipboard API is only available over https (and on localhost), so
 * a LAN build served over plain http would silently copy nothing. The
 * execCommand path is the fallback for exactly that case — deprecated, but it
 * is the only thing that works there.
 */
async function write(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through: a rejected permission still has the legacy path left.
  }

  return legacyWrite(text);
}

function legacyWrite(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  // Off-screen rather than hidden: `display:none` cannot hold a selection.
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  area.style.pointerEvents = 'none';
  document.body.appendChild(area);

  try {
    area.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
