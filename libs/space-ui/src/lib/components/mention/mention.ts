import { CacheDataPayload, CacheService } from '@space-core-http';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { NgClass } from '@angular/common';
import {
  Component,
  ElementRef,
  forwardRef,
  input,
  viewChild,
  inject,
  ViewEncapsulation,
  output,
  AfterContentInit,
  computed,
  linkedSignal,
  signal,
  DestroyRef,
  effect,
  untracked,
} from '@angular/core';
import {
  ControlValueAccessor,
  NG_VALUE_ACCESSOR,
  FormsModule,
} from '@angular/forms';

import { Icon } from '../icon/icon';
import { ControlError } from '../sa-control/components/error/error';
import { Loading } from '../loading/loading';
import { ControlLabel } from '../sa-control/components/control-label/control-label';
import { SaControlInputs } from '../sa-control/control-inputs';
import {
  CdkConnectedOverlay,
  CdkOverlayOrigin,
} from '@angular/cdk/overlay';
import { OverlayService } from '../../services/overlay.service';
import { ArrowNavigationDirective } from '../../directives/navigation';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

export interface MentionItem {
  id: string | number;
  name: string;
}

export interface MentionToken {
  id: string | number;
  name: string;
  start: number;
  end: number;
}

import { finalize, Subscription } from 'rxjs';

@Component({
  selector: 'sa-mention',
  templateUrl: './mention.html',
  styleUrls: [
    './mention.scss',
    '../../animations/css/dropdown.css',
    '../../animations/css/scale.css',
  ],
  encapsulation: ViewEncapsulation.None,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Mention),
      multi: true,
    },
  ],
  standalone: true,
  imports: [
    NgClass,
    ControlLabel,
    ArrowNavigationDirective,
    ControlError,
    CdkOverlayOrigin,
    CdkConnectedOverlay,
    Icon,
    FormsModule,
    Loading,
  ],
})
export class Mention
  extends SaControlInputs
  implements ControlValueAccessor, AfterContentInit {
  readonly cache_s = inject(CacheService);
  readonly overlay_s = inject(OverlayService);
  readonly destroy_ref = inject(DestroyRef);

  readonly input = viewChild<ElementRef<HTMLTextAreaElement>>('input_ref');
  readonly dropdown = viewChild<ElementRef>('dropdown');

  readonly icon = input<string>();
  readonly allow_clear = input(true);
  readonly hug_height = input(false);
  readonly placeholder = input('');
  readonly required = input(false);
  readonly classes = input('');
  readonly api = input('');
  readonly input_classes = input('');
  readonly server_search_key = input('search');
  readonly server_search = input(false);
  readonly trigger = input('@');
  transformer = input<(value: any) => string>();

  readonly local_options = input<MentionItem[]>([], {
    alias: 'options',
  });

  readonly focus = output<Event>();
  readonly fetch_failed = output<any>();
  readonly get_value = output<any>();

  value = '';
  disabled = false;

  // Cursor split signals — used by the mirror div to position the CDK anchor
  beforeCursor = signal('');
  afterCursor = signal('');

  loading = signal(false);
  opened = signal(false);

  /** Which suggestion the arrows have landed on. */
  readonly active_index = signal(0);
  position = signal('bottom');
  input_value = signal('');
  data_fetched = signal(false);

  // Full highlighted HTML for the mirror div, recomputed whenever
  // `value` or `mentions` change. We expose it as a signal so Angular
  // change detection picks it up without needing manual DOM writes.
  highlighted_before = signal('');
  highlighted_after = signal('');

  private debounceTimer?: ReturnType<typeof setTimeout>;
  private data_sub?: Subscription;

  readonly positions: ConnectedPosition[] = [
    {
      originX: 'start',
      originY: 'bottom',
      overlayX: 'start',
      overlayY: 'top',
      offsetY: 10,
    },
    {
      originX: 'start',
      originY: 'bottom',
      overlayX: 'start',
      overlayY: 'bottom',
      offsetY: -10,
    },
  ];

  /**
   * Ordered list of resolved mention tokens.
   * Multiple entries with the same id are allowed (same person mentioned twice).
   * Each entry represents one individual occurrence in the textarea value.
   */
  mentions: MentionToken[] = [];

  readonly options = linkedSignal<MentionItem[]>(() => this.local_options());

  readonly filtered_options = computed(() => {
    const search = this.input_value().trim().toLowerCase();
    if (!search) return this.options();
    return this.options().filter(o => o.name.toLowerCase().includes(search));
  });

  /**
   * The highlight goes back to the top whenever the list changes underneath
   * it. Typing another letter reorders what is on offer, and leaving the
   * index where it was would point it at a different person than the one the
   * user was looking at.
   */
  private readonly resetActive = effect(() => {
    this.filtered_options();
    untracked(() => this.active_index.set(0));
  });

  readonly show_options = computed(
    () => this.opened() && this.filtered_options().length > 0
  );

  /**
   * Regex that matches the trigger character followed by an in-progress search
   * term at the end of the string before the cursor, e.g. `/@([^\s@]*)$/`
   * Built dynamically from the `trigger` input so any character works.
   */
  private get triggerRegex(): RegExp {
    const escaped = this.trigger().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`${escaped}([^\\s${escaped}]*)$`);
  }

  // ── ControlValueAccessor ──────────────────────────────────────────────────

  writeValue(value: string | null): void {
    this.value = value ?? '';
    const el = this.input()?.nativeElement;
    if (el) el.value = this.value;
  }

  registerOnChange(fn: (value: string) => void): void {
    this.changed = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.touched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled = isDisabled;
  }

  public changed: (value: string) => void = () => { };
  public touched: () => void = () => { };


  // ── Event handlers ────────────────────────────────────────────────────────

  input_focus(event: Event): void {
    this.focus.emit(event);
    if (!this.data_fetched()) this.get_data();
  }

  blur(): void {
    setTimeout(() => this.touched(), 100);
  }

  close(): void {
    this.opened.set(false);
  }

  clearValue(): void {
    this.value = '';
    this.mentions = [];
    this.changed('');
    this.input_value.set('');
    this.opened.set(false);
    this.beforeCursor.set('');
    this.afterCursor.set('');
    this.highlighted_before.set('');
    this.highlighted_after.set('');

    const el = this.input()?.nativeElement;
    if (el) el.value = '';
  }

  onInput(event: Event): void {
    const textarea = event.target as HTMLTextAreaElement;
    const value = textarea.value;

    this.value = value;

    // Drop tokens that no longer exist in the text.
    // We count occurrences so that if the same person is mentioned twice
    // and one is deleted, only one token is removed.
    this.syncMentionsToValue(value);

    // Emit the formatted output (plain text with mention tags) after tokens are synced
    this.changed(this.buildOutputValue());

    const cursor = textarea.selectionStart;
    const beforeCursor = value.slice(0, cursor);
    const match = beforeCursor.match(this.triggerRegex);

    this.updateMirror(value, cursor);

    if (!match) {
      this.input_value.set('');
      this.opened.set(false);
      return;
    }

    this.input_value.set(match[1]);
    this.opened.set(true);
    this.search_server();
  }

  /**
   * Keys typed in the textarea, while the suggestion list is open.
   *
   * The list carries `saArrowNavigation`, but that listens on the list and
   * focus never leaves the textarea while you are typing — so the arrows
   * reached the textarea and did nothing. Moving a highlight from here keeps
   * the caret where it is, which is the point: you can keep narrowing the
   * search after arrowing down.
   */
  onKeyDown(event: KeyboardEvent): void {
    const options = this.filtered_options();

    if (event.key === 'Escape') {
      this.opened.set(false);
      return;
    }

    if (!options.length) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      // Otherwise the caret jumps a line in the textarea underneath.
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // Wraps, so holding one arrow cycles rather than sticking at an end.
      const next = (this.active_index() + step + options.length) % options.length;
      this.active_index.set(next);
      this.scrollActiveIntoView();
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      this.selectMention(options[this.active_index()] ?? options[0]);
    }
  }

  /** Keeps the highlighted option visible when the list is taller than its box. */
  private scrollActiveIntoView(): void {
    // `viewChild<ElementRef>` gives an untyped element, and querySelectorAll
    // refuses a type argument on `any`.
    const list = this.dropdown()?.nativeElement as HTMLElement | undefined;
    const item = list?.querySelectorAll<HTMLElement>('[data-nav-item]')[this.active_index()];
    // Optional-called: not every environment implements it, and failing to
    // scroll must never break the key handling that called it.
    item?.scrollIntoView?.({ block: 'nearest' });
  }

  selectMention(user: MentionItem): void {
    const textarea = this.input()?.nativeElement;
    if (!textarea) return;

    const cursor = textarea.selectionStart;
    const before = this.value.slice(0, cursor);
    const after = this.value.slice(cursor);

    const match = before.match(this.triggerRegex);
    if (!match) return;

    const mentionStart = cursor - match[0].length;
    const mentionText = `${this.trigger()}${user.name}`;

    // Replace the partial trigger+search with the full mention + trailing space
    const updated = before.replace(this.triggerRegex, `${mentionText} `) + after;

    this.value = updated;

    // Push the new token BEFORE recalculating so the recalc can place it
    this.mentions.push({
      id: user.id,
      name: user.name,
      start: mentionStart,
      end: mentionStart + mentionText.length,
    });

    // Recalculate all offsets against the new string
    this.recalculateMentionOffsets(updated);

    // Emit formatted output — plain text with <br sa_id="...">name<br> for each mention
    this.changed(this.buildOutputValue());
    textarea.value = updated;
    this.opened.set(false);

    queueMicrotask(() => {
      // Cursor lands right after the trailing space
      const position = mentionStart + mentionText.length + 1;
      textarea.focus();
      textarea.setSelectionRange(position, position);
      this.updateMirror(updated, position);
    });
  }

  // ── Server search ─────────────────────────────────────────────────────────

  search_server(): void {
    if (!this.server_search()) return;

    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      const search = this.input_value().trim();
      this.get_data(
        search
          ? `?${this.server_search_key()}=${encodeURIComponent(search)}`
          : undefined
      );
    }, 500);
  }

  get_data(search?: string): void {
    this.data_sub?.unsubscribe();
    if (!this.api()) return;

    this.loading.set(true);

    const payload: CacheDataPayload = {
      name: this.api()!,
      params: search ?? '',
      get_cache: !search,
    };

    this.data_sub = this.cache_s
      .get_data(payload)
      .pipe(
        takeUntilDestroyed(this.destroy_ref),
        finalize(() => {
          this.loading.set(false);
          this.data_fetched.set(true);
        })
      )
      .subscribe({
        next: (data: MentionItem[]) => {
          this.get_value.emit(data);
          this.options.set(data);
        },
        error: error => {
          this.fetch_failed.emit(error);
        },
      });
  }

  // ── Mirror / highlight helpers ────────────────────────────────────────────

  /**
   * Builds the highlighted HTML for the mirror div and updates the
   * beforeCursor / afterCursor signals used by the CDK overlay anchor.
   *
   * Strategy: walk through `value` character by character. When we hit the
   * start offset of a known mention token, emit a <mark> span that covers
   * its full length, then skip past it. Everything else is escaped plain text.
   *
   * We split the result at `cursor` into two halves so the CDK overlay anchor
   * (the `|` character in the template) sits precisely at the caret position.
   */
  private updateMirror(value: string, cursor: number): void {
    // Build a sorted, deduplicated (by position) list of active mention ranges
    const ranges = [...this.mentions]
      .sort((a, b) => a.start - b.start)
      .filter((m, i, arr) => i === 0 || m.start !== arr[i - 1].start);

    // Split at the cursor position by re-building both halves directly from
    // the source string — no HTML parsing needed.
    const beforeHtml = this.buildHighlightedHtml(
      value.slice(0, cursor),
      ranges
        .filter(r => r.start < cursor)
        .map(r => ({
          ...r,
          end: Math.min(r.end, cursor),
        }))
    );

    const afterHtml = this.buildHighlightedHtml(
      value.slice(cursor),
      ranges
        .filter(r => r.end > cursor)
        .map(r => ({
          ...r,
          start: Math.max(r.start - cursor, 0),
          end: r.end - cursor,
        }))
    );

    this.beforeCursor.set(beforeHtml);
    this.afterCursor.set(afterHtml);
  }

  /**
   * Converts a plain-text `str` into an HTML string where each segment
   * covered by a range in `ranges` is wrapped in a `<mark>` span.
   * Ranges must be sorted by `start` and must not overlap.
   * Characters outside ranges are HTML-escaped.
   */
  private buildHighlightedHtml(
    str: string,
    ranges: { start: number; end: number }[]
  ): string {
    let html = '';
    let cursor = 0;

    for (const range of ranges) {
      if (range.start > cursor) {
        html += this.escapeHtml(str.slice(cursor, range.start));
      }
      if (range.end > range.start) {
        html += `<mark class="mention-highlight">${this.escapeHtml(
          str.slice(range.start, range.end)
        )}</mark>`;
      }
      cursor = range.end;
    }

    if (cursor < str.length) {
      html += this.escapeHtml(str.slice(cursor));
    }

    return html;
  }

  /** Minimal HTML escaping for text injected via innerHTML. */
  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ── Token management ──────────────────────────────────────────────────────

  /**
   * After every keystroke, re-sync the mentions array to what actually exists
   * in `currentValue`.
   *
   * Algorithm:
   * 1. Count how many times each unique name appears in the new value.
   * 2. For each unique name, keep at most that many tokens (oldest first).
   * 3. Recalculate offsets for the survivors.
   *
   * This correctly handles:
   *  - Deleting one of two occurrences of the same person  → one token kept
   *  - Deleting the only occurrence                        → token removed
   *  - Same person mentioned multiple times                → all tokens kept
   */
  private syncMentionsToValue(currentValue: string): void {
    // Count actual occurrences of each mention name in the string
    const occurrenceCount = new Map<string, number>();

    for (const mention of this.mentions) {
      const tag = `${this.trigger()}${mention.name}`;
      const count = this.countOccurrences(currentValue, tag);
      occurrenceCount.set(mention.name, count);
    }

    // Keep only as many tokens per name as there are occurrences
    const kept = new Map<string, number>(); // name → how many we've kept so far
    this.mentions = this.mentions.filter(mention => {
      const allowed = occurrenceCount.get(mention.name) ?? 0;
      const soFar = kept.get(mention.name) ?? 0;
      if (soFar < allowed) {
        kept.set(mention.name, soFar + 1);
        return true;
      }
      return false;
    });

    this.recalculateMentionOffsets(currentValue);
  }

  /**
   * Counts non-overlapping occurrences of `needle` in `haystack`.
   */
  private countOccurrences(haystack: string, needle: string): number {
    let count = 0;
    let pos = 0;
    while ((pos = haystack.indexOf(needle, pos)) !== -1) {
      count++;
      pos += needle.length; // non-overlapping: advance past this match
    }
    return count;
  }

  /**
   * Recalculates `start` / `end` for every token by scanning for the
   * nth occurrence of `@name` in `currentValue`.
   *
   * We process tokens in document order (sorted by their previous `start`).
   * For each unique name we maintain a "next search position" so that the
   * k-th token correctly lands on the k-th occurrence even when multiple
   * occurrences of the same name exist.
   */
  private recalculateMentionOffsets(currentValue: string): void {
    // Sort existing tokens by their last known start so we process them
    // in document order — this ensures the "first occurrence → first token"
    // mapping stays stable when the same person is mentioned multiple times.
    this.mentions.sort((a, b) => a.start - b.start);

    // Per-name search cursor: where in the string to start looking next
    const searchFrom = new Map<string, number>();

    this.mentions = this.mentions
      .map(mention => {
        const tag = `${this.trigger()}${mention.name}`;
        const fromPos = searchFrom.get(mention.name) ?? 0;
        const idx = currentValue.indexOf(tag, fromPos);

        if (idx === -1) {
          // This occurrence was deleted — drop the token
          return null;
        }

        // Advance the per-name cursor past this occurrence
        searchFrom.set(mention.name, idx + tag.length);

        return {
          ...mention,
          start: idx,
          end: idx + tag.length,
        };
      })
      .filter((m): m is MentionToken => m !== null);
  }

  // ── Output value builder ──────────────────────────────────────────────────

  /**
   * Converts the plain-text textarea value into the formatted output string
   * that is emitted via `changed()`.
   *
   * Each `@name` span that corresponds to a resolved mention token is replaced
   * with:   <br sa_id="ID">name<br>
   *
   * Text segments between mentions are emitted as-is.
   *
   * Example — textarea contains:  "hello @Alice Chen how are you @Bob Smith today"
   * Output:  "hello <br sa_id="1">Alice Chen<br> how are you <br sa_id="2">Bob Smith<br> today"
   */
  private buildOutputValue(): string {
    // Work from a sorted, position-deduplicated copy so we never double-process
    const tokens = [...this.mentions].sort((a, b) => a.start - b.start);

    let result = '';
    let cursor = 0;

    for (const token of tokens) {
      // Append plain text before this mention
      if (token.start > cursor) {
        result += this.value.slice(cursor, token.start);
      }
      const transform = this.transformer();
      // Append the mention tag: <br sa_id="ID">name<br>
      result += transform ? transform(token) : `<br sa_id="${token.id}">${token.name}<br>`;

      cursor = token.end;
    }

    // Append any remaining plain text after the last mention
    if (cursor < this.value.length) {
      result += this.value.slice(cursor);
    }


    return result;

  }
}