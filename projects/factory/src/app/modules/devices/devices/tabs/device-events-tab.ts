import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Pagination as PageMeta } from '@space/core-http';
import {
  Badge,
  Btn,
  Card,
  Column,
  Option,
  Pagination,
  Popup,
  Select,
  Table,
  TooltipDirective,
} from '@space/ui';

import { DevicesApi } from '../../data-access/devices.api';
import { DeviceEventRow, DeviceEventType } from '../../data-access/devices.models';

/** The event types worth offering as a filter, in diagnostic order. */
const FILTERABLE: DeviceEventType[] = [
  'weight_reading',
  'weight_stable',
  'attendance',
  'tag_read',
  'barcode_scan',
  'sensor_reading',
  'machine_status',
  'production_count',
  'connection',
  'error',
  'command',
];

/**
 * The event trail — everything this device has said.
 *
 * ## Retention is a COLUMN here, because it explains the gaps
 *
 * A live reading is kept for an hour. Somebody looking at yesterday's traffic
 * will find connections and errors and no readings at all, and without the
 * retention column that reads as a device that was silent rather than as a TTL
 * doing its job. So each row says how long it lives, and a `retained` row says
 * which document consumed it.
 *
 * That column is also the answer to "why is the collection not enormous": a
 * polled scale emits a reading every few seconds, and keeping them for ever
 * would be millions of documents a month describing a bridge nobody stood on.
 *
 * ## Paged, at twenty-five
 *
 * It used to be a raw cap — "the last 50", or 500 while commissioning — on the
 * argument that a trail is abandoned after a screenful. That argument holds for
 * the first screenful and fails immediately after it: a scale talking every few
 * seconds fills one in a minute, so "the last 500" is a window that cannot be
 * returned to and a page number is the only way to say where you were. The
 * server pages it like every other list, and the page size is a control for the
 * cases (commissioning, a hunt for an intermittent fault) that want more at
 * once.
 *
 * The filter sits **in** the toolbar button rather than beside it: this tab is
 * one of four on a details page, and a row of loose controls above a table
 * competes with the page's own header for the same glance.
 */
@Component({
  selector: 'app-device-events-tab',
  templateUrl: './device-events-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // `FormsModule` because the filter binds through `ngModel` — `sa-select` is a
  // ControlValueAccessor and has no plain `value` input.
  imports: [
    TranslocoDirective,
    DatePipe,
    FormsModule,
    Card,
    Badge,
    Btn,
    Popup,
    Select,
    Option,
    Table,
    Column,
    Pagination,
    TooltipDirective,
  ],
})
export class DeviceEventsTab implements OnInit {
  readonly deviceId = input.required<string>();

  protected readonly FILTERABLE = FILTERABLE;

  private readonly api = inject(DevicesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly rows = signal<DeviceEventRow[]>([]);
  protected readonly meta = signal<PageMeta | null>(null);
  protected readonly loading = signal(false);
  protected readonly eventType = signal<string>('');
  protected readonly page = signal(1);
  protected readonly limit = signal(25);

  /** Colours the filter button while something is narrowing the list. */
  protected readonly filtered = computed(() => Boolean(this.eventType()));

  /**
   * The pager needs `total`; a plain list (no envelope) has none, and binding a
   * half-filled object would render "page 1 of NaN".
   */
  protected readonly pagination = computed(() => {
    const meta = this.meta();
    if (!meta || meta.mode !== 'full') return null;
    // Plain numbers, because that is what the pager's input accepts — the
    // envelope also carries `mode` and `path`, which are not page numbers.
    return { current: meta.current, per: meta.per, total: meta.total };
  });

  /** See the note on `DeviceLiveTab`: a required input is not readable yet
   *  in the constructor. */
  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .events(this.deviceId(), {
        eventType: (this.eventType() || undefined) as DeviceEventType | undefined,
        page: this.page(),
        limit: this.limit(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.rows.set(result?.items ?? []);
          this.meta.set(result?.pagination ?? null);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  /** A narrower list is a different list: it starts at its own first page. */
  protected onTypeChange(value: string): void {
    this.eventType.set(value ?? '');
    this.page.set(1);
    this.load();
  }

  protected onPageChange(page: number): void {
    this.page.set(Math.max(1, Number(page) || 1));
    this.load();
  }

  protected onLimitChange(limit: number): void {
    this.limit.set(Number(limit) || 25);
    this.page.set(1);
    this.load();
  }

  /**
   * The tone for a retention class.
   *
   * `retained` is the notable one — a measurement a document depends on, which
   * will never be deleted — so it is the only coloured value.
   */
  protected retentionTone(
    retention: string,
  ): 'primary' | 'neutral' | 'warning' {
    if (retention === 'retained') return 'primary';
    if (retention === 'live') return 'warning';
    return 'neutral';
  }

  /** The payload as one readable line, since the shape varies by device. */
  protected summarise(row: DeviceEventRow): string {
    const payload = row.payload ?? {};

    if (payload['value'] !== undefined) {
      const unit = payload['unit'] ? ` ${payload['unit']}` : '';
      return `${payload['value']}${unit}`;
    }
    if (row.message) return row.message;

    const entries = Object.entries(payload);
    if (!entries.length) return '—';
    return entries.map(([key, value]) => `${key}=${value}`).join(' ');
  }
}
