import { NgClass } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewEncapsulation,
  computed,
  forwardRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

import { SA_EDITOR_I18N } from '../../i18n/tokens/editor';
import { Icon } from '../icon/icon';
import { ControlLabel } from '../sa-control/components/control-label/control-label';
import { ControlError } from '../sa-control/components/error/error';
import { SaControlInputs } from '../sa-control/control-inputs';
import { TooltipDirective } from '../tooltip/directive/tooltip.directive';
import {
  DEFAULT_EDITOR_TOOLBAR,
  EDITOR_CONFIG,
  EditorConfig,
  EditorTool,
  EditorToolbar,
} from './editor-config';
import { isHtmlEmpty, sanitizeHtml } from './sanitize-html';

/** How each tool presents itself, and what it runs. */
interface ToolSpec {
  /** A sprite icon, when one exists for the concept. */
  icon?: string;
  /** A typographic label, for the ones no icon says better than a letter does. */
  glyph?: string;
  /** Extra classes on the glyph, so B looks bold and I looks italic. */
  glyphClass?: string;
  /** `document.execCommand` name, when the tool is a plain command. */
  command?: string;
  value?: string;
  /** Highlighted while the caret sits inside this formatting. */
  stateOf?: string;
}

const TOOLS: Record<EditorTool, ToolSpec> = {
  bold: { glyph: 'B', glyphClass: 'font-bold', command: 'bold', stateOf: 'bold' },
  italic: { glyph: 'I', glyphClass: 'italic font-serif', command: 'italic', stateOf: 'italic' },
  underline: { glyph: 'U', glyphClass: 'underline', command: 'underline', stateOf: 'underline' },
  strike: { glyph: 'S', glyphClass: 'line-through', command: 'strikeThrough', stateOf: 'strikeThrough' },
  h1: { glyph: 'H1', glyphClass: 'font-bold text-xs', command: 'formatBlock', value: 'h1' },
  h2: { glyph: 'H2', glyphClass: 'font-bold text-xs', command: 'formatBlock', value: 'h2' },
  h3: { glyph: 'H3', glyphClass: 'font-bold text-xs', command: 'formatBlock', value: 'h3' },
  paragraph: { glyph: 'P', glyphClass: 'text-xs', command: 'formatBlock', value: 'p' },
  ul: { icon: 'list', command: 'insertUnorderedList', stateOf: 'insertUnorderedList' },
  ol: { icon: 'list-plus', command: 'insertOrderedList', stateOf: 'insertOrderedList' },
  quote: { glyph: '❝', command: 'formatBlock', value: 'blockquote' },
  link: { icon: 'link' },
  unlink: { icon: 'unlink', command: 'unlink' },
  undo: { icon: 'undo', command: 'undo' },
  redo: { icon: 'redo', command: 'redo' },
  clear: { icon: 'x', command: 'removeFormat' },
  source: { icon: 'eye' },
};

/**
 * A small rich-text editor.
 *
 * Built on `contenteditable` rather than a library because the command set is
 * short and fixed — release notes and email bodies, not a CMS. ProseMirror or
 * Lexical would be an order of magnitude more code and a dependency, for
 * capability this deliberately does not want.
 *
 * Two things are worth knowing before changing it:
 *
 * `document.execCommand` is deprecated. It is not going anywhere soon and it
 * is still the only one-line way to do this, but every call is funnelled
 * through `exec()` so replacing the engine later touches one method rather
 * than seventeen buttons.
 *
 * Sanitizing happens on PASTE and on BLUR, never on input. Rewriting the DOM
 * while someone types destroys the caret; paste is where foreign markup
 * actually enters, and blur is a natural moment to normalise what is left.
 */
@Component({
  selector: 'sa-editor',
  templateUrl: './editor.html',
  styleUrl: './editor.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [NgClass, Icon, ControlLabel, ControlError, TooltipDirective],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Editor),
      multi: true,
    },
  ],
})
export class Editor extends SaControlInputs implements ControlValueAccessor {
  private readonly _config = inject(EDITOR_CONFIG, { optional: true }) as EditorConfig | undefined;

  protected readonly lang = inject(SA_EDITOR_I18N);

  readonly toolbar = input<EditorToolbar>(this._config?.toolbar ?? DEFAULT_EDITOR_TOOLBAR);
  readonly classes = input<string>(this._config?.classes ?? '');
  readonly min_height = input<string>(this._config?.min_height ?? '12rem');
  readonly required = input<boolean>(false);
  readonly readonly = input<boolean>(false);
  readonly placeholder = input<string>('');
  /**
   * Writing direction of the surface. An input rather than a toolbar toggle:
   * a bilingual record has one field per language, so the direction is a
   * property of the field, not a choice the writer makes per paragraph.
   */
  readonly direction = input<'rtl' | 'ltr' | 'auto'>('auto');

  protected readonly surface = viewChild<ElementRef<HTMLElement>>('surface');
  protected readonly linkInput = viewChild<ElementRef<HTMLInputElement>>('linkInput');

  /** Which commands are active at the caret, refreshed on selection changes. */
  protected readonly active = signal<Record<string, boolean>>({});
  protected readonly showLinkBar = signal(false);
  protected readonly showSource = signal(false);
  protected readonly empty = signal(true);

  protected readonly tools = TOOLS;
  protected readonly disabledState = signal(false);

  /** The markup, kept here so the source view and the surface agree. */
  protected value = '';

  protected readonly isDisabled = computed(() => this.disabledState() || this.readonly());

  protected readonly hint_text = computed(() => this.placeholder() || this.lang.placeholder);

  // ----- ControlValueAccessor ------------------------------------------------------

  writeValue(obj: unknown): void {
    const html = sanitizeHtml(typeof obj === 'string' ? obj : '');
    this.value = html;
    this.empty.set(isHtmlEmpty(html));

    const el = this.surface()?.nativeElement;
    // Only touch the DOM when it actually differs. A blind assignment during
    // typing would move the caret to the start on every keystroke.
    if (el && el.innerHTML !== html) el.innerHTML = html;
  }

  registerOnChange(fn: (value: unknown) => void): void {
    this.onChangeFn = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouchedFn = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabledState.set(isDisabled);
  }

  private onChangeFn: (value: unknown) => void = () => {};
  private onTouchedFn: () => void = () => {};

  // ----- editing -------------------------------------------------------------------

  /** Typing, and the result of every command. */
  protected onInput(): void {
    const el = this.surface()?.nativeElement;
    if (!el) return;

    this.value = el.innerHTML;
    this.empty.set(isHtmlEmpty(this.value));
    this.removeError();
    // Emit '' rather than '<br>' so `Validators.required` agrees with what the
    // box looks like.
    this.onChangeFn(this.empty() ? '' : this.value);
    this.syncActive();
  }

  /**
   * Paste is where foreign markup gets in, so it is intercepted rather than
   * cleaned up afterwards: take the html flavour, run it through the
   * allowlist, and insert the result.
   */
  protected onPaste(event: ClipboardEvent): void {
    const data = event.clipboardData;
    if (!data) return;

    event.preventDefault();

    const html = data.getData('text/html');
    const clean = html
      ? sanitizeHtml(html)
      : escapeText(data.getData('text/plain'));

    this.exec('insertHTML', clean);
  }

  /** Normalise once, when the writer has stopped. */
  protected onBlur(): void {
    const el = this.surface()?.nativeElement;
    if (el) {
      const clean = sanitizeHtml(el.innerHTML);
      if (clean !== el.innerHTML) {
        el.innerHTML = clean;
        this.value = clean;
        this.empty.set(isHtmlEmpty(clean));
        this.onChangeFn(this.empty() ? '' : clean);
      }
    }
    this.onTouchedFn();
  }

  protected onToolClick(tool: EditorTool): void {
    if (this.isDisabled()) return;

    if (tool === 'link') return this.openLinkBar();
    if (tool === 'source') return this.toggleSource();

    const spec = TOOLS[tool];
    if (spec.command) this.exec(spec.command, spec.value);
  }

  protected syncActive(): void {
    const state: Record<string, boolean> = {};
    for (const spec of Object.values(TOOLS)) {
      if (!spec.stateOf) continue;
      try {
        state[spec.stateOf] = document.queryCommandState(spec.stateOf);
      } catch {
        // Firefox throws for a command it does not recognise; an unknown state
        // is simply "not active".
        state[spec.stateOf] = false;
      }
    }
    this.active.set(state);
  }

  protected isActive(tool: EditorTool): boolean {
    const key = TOOLS[tool].stateOf;
    return key ? !!this.active()[key] : false;
  }

  // ----- link bar --------------------------------------------------------------------

  /**
   * The selection is lost the moment focus moves to the url input, so it is
   * captured here and restored before the command runs.
   */
  private savedRange: Range | null = null;

  protected openLinkBar(): void {
    this.savedRange = currentRange();
    this.showLinkBar.set(true);
    queueMicrotask(() => this.linkInput()?.nativeElement.focus());
  }

  protected applyLink(url: string): void {
    this.showLinkBar.set(false);
    const trimmed = url.trim();
    if (!trimmed) return;

    restoreRange(this.savedRange);
    // `createLink` on a collapsed caret silently does nothing, so the url
    // doubles as the visible text when nothing is selected.
    if (this.savedRange?.collapsed) {
      this.exec('insertHTML', `<a href="${escapeAttr(trimmed)}">${escapeText(trimmed)}</a>`);
    } else {
      this.exec('createLink', trimmed);
    }
  }

  protected cancelLink(): void {
    this.showLinkBar.set(false);
    restoreRange(this.savedRange);
  }

  // ----- source view -----------------------------------------------------------------

  protected toggleSource(): void {
    if (this.showSource()) {
      // Coming back: whatever was typed as markup goes through the allowlist
      // before it becomes the document again.
      const clean = sanitizeHtml(this.value);
      this.value = clean;
      this.empty.set(isHtmlEmpty(clean));
      this.onChangeFn(this.empty() ? '' : clean);
      this.showSource.set(false);
      queueMicrotask(() => {
        const el = this.surface()?.nativeElement;
        if (el) el.innerHTML = clean;
      });
      return;
    }

    this.value = this.surface()?.nativeElement.innerHTML ?? this.value;
    this.showSource.set(true);
  }

  protected onSourceInput(raw: string): void {
    this.value = raw;
    this.empty.set(isHtmlEmpty(raw));
  }

  /**
   * The single point where the deprecated API is called.
   *
   * `styleWithCSS` is forced off so bold produces `<b>` rather than
   * `<span style="font-weight:bold">` — the latter is stripped by the
   * sanitizer, which would look like the button did nothing.
   */
  private exec(command: string, value?: string): void {
    const el = this.surface()?.nativeElement;
    el?.focus();

    try {
      document.execCommand('styleWithCSS', false, 'false');
      document.execCommand(command, false, value);
    } catch {
      // A command the browser refuses is a no-op, not a crash.
    }

    this.onInput();
  }
}

function currentRange(): Range | null {
  const selection = document.getSelection();
  return selection && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
}

function restoreRange(range: Range | null): void {
  if (!range) return;
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;');
}
