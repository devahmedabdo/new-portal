import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Badge, Btn, Icon, Option, SaControl, Select } from '@space/ui';
import { catchError, map, of, switchMap } from 'rxjs';

import { InstrumentMessagesApi } from '../data-access/instruments.api';
import { InstrumentMessageRow } from '../data-access/instruments.models';
import { Reading, ReadingProtocol, ReadSettings } from './message-reading';

/** A change the preview suggests, applied to the form by a click. */
export type ReadingSuggestion = Partial<ReadSettings> & { protocol?: ReadingProtocol };

export interface ReadingHint {
  key: string;
  textKey: string;
  actionKey: string;
  params: Record<string, string>;
  apply: ReadingSuggestion;
}

/** How a code is compared with the code table — as the server compares it. */
export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, ' ');

const list = (codes: string[]) => {
  const unique = [...new Set(codes)];
  return unique.slice(0, 4).join('، ') + (unique.length > 4 ? '…' : '');
};

/**
 * What the reading of a real message says to change — each with the change
 * itself, one click away. Only what the message PROVES: a place that holds a
 * barcode when the chosen one is empty, a field that names the tests when
 * nothing was read.
 */
export function readingHints(
  protocol: ReadingProtocol,
  settings: ReadSettings,
  reading: Reading,
  mapped: ReadonlySet<string> = new Set(),
): ReadingHint[] {
  const hints: ReadingHint[] = [];
  if (!reading.detected || reading.detected !== protocol) return hints;

  if (protocol === 'hl7') {
    const current = settings.codeField === 'OBX.4' ? 'OBX.4' : 'OBX.3';
    const other = current === 'OBX.4' ? 'OBX.3' : 'OBX.4';
    const codes = reading.codeFieldCandidates[other] ?? [];
    const read = reading.samples.flatMap((s) => s.records.map((r) => r.code));
    const numeric = (code: string) => /^\d+$/.test(code);
    // Nothing read where the settings look, while the other field names tests…
    const nothingHere = !read.length && codes.length > 0;
    // …or only running numbers read from OBX-3 (`1`, `2`), none of them mapped,
    // while OBX-4 holds names (`PRL`). A Mindray maps its channel NUMBERS — mapped, so no hint.
    const numbersHere =
      current === 'OBX.3' &&
      read.length > 0 &&
      read.every(numeric) &&
      !read.some((code) => mapped.has(normalizeCode(code))) &&
      codes.some((code) => !numeric(code));
    if (nothingHere || numbersHere) {
      hints.push({
        key: 'codeField',
        textKey: numbersHere ? 'lis.instruments.reading.numbersIn' : 'lis.instruments.reading.codeIn',
        actionKey: 'lis.instruments.reading.readFrom',
        params: { field: other, current, codes: list(codes) },
        apply: { codeField: other },
      });
    }
  }

  const read = reading.samples.length > 0;
  if (read && reading.samples.every((s) => !s.sampleId)) {
    const found = Object.entries(reading.sampleIdCandidates).find(([field, value]) => field !== settings.sampleIdField && !!value);
    if (found) {
      hints.push({
        key: 'sampleIdField',
        textKey: 'lis.instruments.reading.sampleIn',
        actionKey: 'lis.instruments.reading.useField',
        params: { field: settings.sampleIdField, other: found[0], value: found[1] },
        apply: { sampleIdField: found[0] },
      });
    }
  }
  return hints;
}

/**
 * "Try the reading on a real message": the analyser form's reading tab shows,
 * live, what the connector will read out of a message this analyser really
 * sent — with the settings on screen, before they are saved. A wrong setting
 * is seen at once, and fixed with the click the hint offers; saving reaches
 * the connector within a heartbeat, with no new desktop app.
 *
 * The form owns the reading (it labels its pickers with it); this shows it,
 * and picks the message: the analyser's recent ones from the log — the one an
 * unread message linked to first — or one pasted, from anywhere, the capture
 * tool included.
 */
@Component({
  selector: 'app-instrument-reading-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, Select, Option, SaControl, Alert, Badge, Btn, Icon],
  providers: [DatePipe],
  template: `
    <ng-container *transloco="let t">
      <section class="grid gap-3 rounded-lg border border-edge p-3" data-reading-preview>
        <div>
          <div class="flex items-center gap-2 text-sm font-medium">
            <sa-icon icon="search" [size]="16"></sa-icon>
            {{ t('lis.instruments.reading.title') }}
          </div>
          <p class="mt-1 text-xs text-ink-secondary">{{ t('lis.instruments.reading.hint') }}</p>
        </div>

        <sa-select [ngModel]="source()" (ngModelChange)="choose($event)" [label]="t('lis.instruments.reading.source')"
          data-reading-source>
          @for (m of messages(); track m._id) {
            <sa-option [value]="m._id" [label]="messageLabel(m)"></sa-option>
          }
          <sa-option value="paste" [label]="t('lis.instruments.reading.paste')"></sa-option>
        </sa-select>

        @if (source() === 'paste') {
          <sa-control type="textarea" [rows]="5" class="font-mono" [ngModel]="text()" (ngModelChange)="text.set($event ?? '')"
            [label]="t('lis.instruments.reading.pasteLabel')" [placeholder]="t('lis.instruments.reading.pastePlaceholder')"
            data-reading-paste></sa-control>
        }

        @if (!text().trim()) {
          <p class="text-sm text-ink-secondary" data-reading-empty>
            {{ instrumentId() && !messages().length ? t('lis.instruments.reading.noMessages') : t('lis.instruments.reading.empty') }}
          </p>
        } @else if (!reading().detected) {
          <sa-alert color="warning" icon="triangle-info" data-reading-unknown>{{ t('lis.instruments.reading.unknown') }}</sa-alert>
        } @else if (reading().detected !== protocol()) {
          <sa-alert color="warning" icon="triangle-info" data-reading-protocol>
            <div class="flex flex-wrap items-center gap-2">
              <span>{{ t('lis.instruments.reading.looksLike', { protocol: detectedName(), current: protocolName() }) }}</span>
              <sa-btn variant="edge" icon="check-mark" (clicked)="apply.emit({ protocol: reading().detected! })">
                {{ t('lis.instruments.reading.switchTo', { protocol: detectedName() }) }}
              </sa-btn>
            </div>
          </sa-alert>
        } @else {
          <div class="flex flex-wrap items-center gap-2 text-sm" data-reading-summary>
            @if (rows().length) {
              <sa-badge color="success" icon="circle-check">{{ t('lis.instruments.reading.read', { count: rows().length }) }}</sa-badge>
            } @else {
              <sa-badge color="warning" icon="triangle-info">{{ t('lis.instruments.reading.nothingRead') }}</sa-badge>
            }
            @for (s of reading().samples; track $index) {
              <span class="text-ink-secondary">
                {{ t('lis.instruments.reading.sample') }}:
                <bdi class="font-mono text-ink">{{ s.sampleId || t('lis.instruments.reading.none') }}</bdi>
              </span>
            }
          </div>

          @for (h of hints(); track h.key) {
            <sa-alert color="primary" icon="sparkles" [attr.data-reading-hint]="h.key">
              <div class="flex flex-wrap items-center gap-2">
                <span>{{ t(h.textKey, h.params) }}</span>
                <sa-btn variant="edge" icon="check-mark" (clicked)="apply.emit(h.apply)">{{ t(h.actionKey, h.params) }}</sa-btn>
              </div>
            </sa-alert>
          }

          @if (rows().length) {
            <div class="overflow-x-auto rounded-lg border border-edge">
              <table class="w-full text-sm" data-reading-records>
                <thead class="bg-panel-secondary text-xs text-ink-secondary">
                  <tr>
                    <th class="p-2 text-start">{{ t('lis.instruments.mapping.code') }}</th>
                    <th class="p-2 text-start">{{ t('lis.instruments.message.value') }}</th>
                    <th class="p-2 text-start">{{ t('lis.instruments.message.unit') }}</th>
                    <th class="p-2 text-start">{{ t('lis.instruments.message.flags') }}</th>
                    <th class="p-2 text-start">{{ t('lis.instruments.reading.mapping') }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of rows(); track $index) {
                    <tr class="border-t border-edge">
                      <td class="p-2 font-mono">{{ r.code }}</td>
                      <td class="p-2 font-mono">
                        {{ r.value }}
                        @for (other of r.alternatives || []; track $index) {
                          <div class="text-xs text-ink-secondary">{{ other.value }} {{ other.unit }}</div>
                        }
                      </td>
                      <td class="p-2 text-ink-secondary">{{ r.unit || '' }}</td>
                      <td class="p-2">{{ (r.flags || []).join(' ') }}</td>
                      <td class="p-2">
                        @if (r.mapped) {
                          <sa-badge color="success">{{ t('lis.instruments.reading.mapped') }}</sa-badge>
                        } @else {
                          <sa-badge color="neutral">{{ t('lis.instruments.reading.notMapped') }}</sa-badge>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (unmapped()) {
              <p class="text-xs text-ink-secondary">{{ t('lis.instruments.reading.mapAfter') }}</p>
            }
          }
          @if (reading().unread && rows().length) {
            <p class="text-xs text-warning-600">{{ t('lis.instruments.reading.someUnread', { count: reading().unread }) }}</p>
          }
        }
      </section>
    </ng-container>
  `,
})
export class InstrumentReadingPreview {
  /** The analyser — its recent messages are offered. Null for one not saved yet: paste only. */
  readonly instrumentId = input<string | null>(null);
  readonly protocol = input.required<ReadingProtocol>();
  readonly settings = input.required<ReadSettings>();
  readonly reading = input.required<Reading>();
  /** The codes the analyser's code table maps, normalized. */
  readonly mapped = input<ReadonlySet<string>>(new Set());
  /** A message to open on — the unread one a person came here from. */
  readonly preferred = input<string | null>(null);
  /** The message being read. */
  readonly text = model('');
  readonly apply = output<ReadingSuggestion>();

  private readonly api = inject(InstrumentMessagesApi);
  private readonly date = inject(DatePipe);
  private readonly transloco = inject(TranslocoService);

  /** The analyser's recent result messages, newest first, that carry their text. */
  protected readonly messages = toSignal(
    toObservable(this.instrumentId).pipe(
      switchMap((id) =>
        id
          ? this.api.list({ limit: 20, columns: { instrument: id, kind: 'result' } }).pipe(
              map((page) =>
                (page.items ?? [])
                  .filter((m) => !!m.raw)
                  .sort((a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt))),
              ),
              catchError(() => of([] as InstrumentMessageRow[])),
            )
          : of([] as InstrumentMessageRow[]),
      ),
    ),
    { initialValue: [] as InstrumentMessageRow[] },
  );

  /** A message id, or `paste`. */
  protected readonly source = signal<string>('paste');
  private chosenByPerson = false;

  protected readonly rows = computed(() => {
    const mapped = this.mapped();
    return this.reading().samples.flatMap((s) => s.records.map((r) => ({ ...r, mapped: mapped.has(normalizeCode(r.code)) })));
  });
  protected readonly unmapped = computed(() => this.rows().some((r) => !r.mapped));
  protected readonly hints = computed(() => readingHints(this.protocol(), this.settings(), this.reading(), this.mapped()));
  protected readonly detectedName = computed(() => (this.reading().detected ?? '').toUpperCase());
  protected readonly protocolName = computed(() => this.protocol().toUpperCase());

  constructor() {
    // Open on the message a person came from, else the newest — once, until they choose.
    effect(() => {
      const messages = this.messages();
      const preferred = this.preferred();
      if (this.chosenByPerson || !messages.length) return;
      const pick = messages.find((m) => m._id === preferred) ?? messages[0];
      untracked(() => this.show(pick));
    });
  }

  protected choose(value: string): void {
    this.chosenByPerson = true;
    if (value === 'paste') {
      this.source.set('paste');
      this.text.set('');
      return;
    }
    const message = this.messages().find((m) => m._id === value);
    if (message) this.show(message);
  }

  private show(message: InstrumentMessageRow): void {
    this.source.set(message._id);
    this.text.set(message.raw ?? '');
  }

  protected messageLabel(m: InstrumentMessageRow): string {
    const when = this.date.transform(m.receivedAt, 'short') ?? '';
    const status = this.transloco.translate(`lis.instruments.status.${m.status}`);
    return [when, status, m.sampleId].filter(Boolean).join(' · ');
  }
}
