import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { TooltipDirective } from '@space-ui/ui';

import { MentionHintService } from './mention-hint.service';

/** One piece of a comment body: literal text, or a mention of a user. */
export type MentionToken =
  | { kind: 'text'; value: string }
  | { kind: 'mention'; id: number | null; name: string };

/**
 * `<b i='12'>@Ahmed</b>` — how the API embeds a mention inside a comment body.
 * Tolerates single or double quotes, extra attributes and a missing `@`.
 */
const MENTION_RE = /<b\b[^>]*\bi\s*=\s*["']?(\d+)["']?[^>]*>\s*@?([^<]*)<\/b>/gi;

/**
 * Split a comment body into renderable tokens.
 *
 * The point is that the API's mention markup never reaches the DOM as HTML.
 * The legacy client regex-split it the same way, but everything else in that
 * area rendered server strings through `innerHTML`; keeping the tokens means a
 * comment containing `<script>` is just text.
 */
export function parseMentions(body: string | null | undefined): MentionToken[] {
  if (!body) return [];

  const tokens: MentionToken[] = [];
  let cursor = 0;

  // A fresh regex per call — a module-level /g/ RegExp carries lastIndex.
  const re = new RegExp(MENTION_RE.source, MENTION_RE.flags);
  let match: RegExpExecArray | null;

  while ((match = re.exec(body)) !== null) {
    if (match.index > cursor) {
      tokens.push({ kind: 'text', value: body.slice(cursor, match.index) });
    }
    tokens.push({
      kind: 'mention',
      id: Number(match[1]) || null,
      name: match[2].trim(),
    });
    cursor = match.index + match[0].length;
  }

  if (cursor < body.length) tokens.push({ kind: 'text', value: body.slice(cursor) });

  return tokens;
}

/**
 * Renders a comment body, showing mentions as chips with a hover card.
 *
 * The card is a `saTooltipTemplate`, and each chip declares its own template
 * inside the loop so the template closes over that iteration's token — one
 * shared template would need a context object threaded through the directive
 * for no gain.
 *
 * The lookup fires on hover, not on render: a timeline of thirty comments
 * would otherwise issue thirty requests for faces nobody looked at.
 */
@Component({
  selector: 'app-mention-text',
  imports: [TooltipDirective, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    <ng-container *transloco="let t">
      @for (token of tokens(); track $index) {
        @if (token.kind === 'mention') {
          <ng-template #card>
            @if (hints.hint(token.id ?? 0)(); as hint) {
              <div class="flex items-center gap-2 p-2">
                @if (hint.profile) {
                  <img [src]="hint.profile" [attr.alt]="hint.name" class="size-9 rounded-full object-cover" />
                }
                <div class="min-w-0">
                  <span class="block truncate text-sm font-medium">{{ hint.name }}</span>
                  @if (hint.email) {
                    <span class="block truncate text-xs opacity-70">{{ hint.email }}</span>
                  }
                </div>
              </div>
            } @else {
              <div class="p-2 text-xs">
                {{ hints.hint(token.id ?? 0)() === null ? token.name : t('common.loading') }}
              </div>
            }
          </ng-template>

          <span
            class="mx-0.5 cursor-pointer rounded bg-success-50 px-1 font-medium text-success-700 dark:bg-success-950 dark:text-success-200"
            [attr.data-user-id]="token.id"
            [saTooltipTemplate]="card"
            saTooltipPosition="c"
            [saTooltipDelay]="200"
            [saTooltipSkip]="!token.id"
            (mouseenter)="hints.load(token.id)"
            >&#64;{{ token.name }}</span
          >
        } @else {
          <span class="whitespace-pre-wrap">{{ token.value }}</span>
        }
      }
    </ng-container>
  `,
})
export class MentionText {
  readonly body = input<string | null | undefined>();

  protected readonly hints = inject(MentionHintService);

  protected readonly tokens = computed(() => parseMentions(this.body()));
}
