import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { DowntimeReasonFormModal } from './downtime-reasons/downtime-reason-form-modal';
import { DowntimeReasonsPage } from './downtime-reasons/downtime-reasons-page';
import { DowntimeEventFormModal } from './downtime-events/downtime-event-form-modal';
import { DowntimeEventsPage } from './downtime-events/downtime-events-page';
import { CompleteMaintenanceModal } from './maintenance-orders/complete-maintenance-modal';
import { MaintenanceOrderDetailsPage } from './maintenance-orders/maintenance-order-details-page';
import { MaintenanceOrderFormModal } from './maintenance-orders/maintenance-order-form-modal';
import { MaintenanceOrdersPage } from './maintenance-orders/maintenance-orders-page';
import { MaintenanceReportsPage } from './reports/maintenance-reports-page';
import {
  DowntimeEventRow,
  MaintenanceOrderRow,
  availabilityTone,
  durationMinutes,
  formatDuration,
  formatPercent,
  isOpen,
  maintenanceIsEditable,
  orderTotalCost,
} from './data-access/maintenance.models';

const bundle = (lang: 'ar' | 'en'): any => (lang === 'ar' ? arBundle : enBundle);

/**
 * The maintenance screens render, and the arithmetic they mirror is the
 * server's.
 *
 * The rendering half is not a formality: a screen that compiles is not a screen
 * that opens, and a bad `formControlName` or a missing template import throws
 * only when the component is instantiated. Every page and every modal is
 * exercised here.
 *
 * The arithmetic half guards what this area gets quietly wrong: a duration that
 * disagrees with the server, a percentage rendered from a null, and an order
 * whose editability the screen and the server judge differently.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function providers(extra: unknown[] = []) {
  return [
    provideZonelessChangeDetection(),
    ...provideSpaceUiTesting(),
    provideTransloco({
      config: {
        availableLangs: ['ar', 'en'],
        defaultLang: 'ar',
        reRenderOnLangChange: false,
      },
      loader: EchoLoader,
    }),
    provideHttpClient(),
    provideHttpClientTesting(),
    provideRouter([]),
    ...extra,
  ] as any[];
}

function openModal(modal: Type<unknown>, data: Record<string, unknown> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: providers([
      { provide: DIALOG_DATA, useValue: { value: 'new', ...data } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close: () => undefined,
          closed: EMPTY,
        },
      },
    ]),
  });
  const fixture = TestBed.createComponent(modal);
  fixture.detectChanges();
  return fixture;
}

function renderPage(page: Type<unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: providers() });
  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

describe('maintenance screens render', () => {
  it('renders the stoppage register', () => {
    expect(renderPage(DowntimeEventsPage)).toBeTruthy();
  });

  it('renders the work order board', () => {
    expect(renderPage(MaintenanceOrdersPage)).toBeTruthy();
  });

  /*
   * With NO request answered: the page must render while the order is still
   * loading, which is the state a fresh navigation is in and the one an
   * unguarded read of `row()` throws in.
   */
  it('renders one work order', () => {
    expect(renderPage(MaintenanceOrderDetailsPage)).toBeTruthy();
  });

  it('renders the reason catalogue', () => {
    expect(renderPage(DowntimeReasonsPage)).toBeTruthy();
  });

  it('renders the reports screen', () => {
    expect(renderPage(MaintenanceReportsPage)).toBeTruthy();
  });

  it('opens the reason form', () => {
    expect(openModal(DowntimeReasonFormModal)).toBeTruthy();
  });

  it('opens the stoppage form', () => {
    expect(openModal(DowntimeEventFormModal)).toBeTruthy();
  });

  it('opens the work order form', () => {
    expect(openModal(MaintenanceOrderFormModal)).toBeTruthy();
  });

  it('opens the completion dialog', () => {
    // This one takes an ORDER rather than an id — it is opened from a row, not
    // from a route, so its data shape is different from every other modal here.
    const order = {
      _id: 'o1',
      code: 'MO-00001',
      parts: [],
      labourHours: 4,
      labourRate: 50,
      externalCost: 300,
      partsCost: 0,
    } as unknown as MaintenanceOrderRow;
    expect(openModal(CompleteMaintenanceModal, { order })).toBeTruthy();
  });
});

describe('how long a stoppage lasted', () => {
  const at = (hours: number) => new Date(Date.UTC(2026, 0, 1, hours)).toISOString();

  it('is the difference between the two times', () => {
    expect(
      durationMinutes({ startedAt: at(4), endedAt: at(6) } as DowntimeEventRow),
    ).toBe(120);
  });

  /**
   * An open stoppage runs to NOW, and the caller passes the clock in.
   *
   * One clock for a whole render, so two rows on the same screen cannot
   * disagree by the milliseconds it took to draw them.
   */
  it('runs to the given clock when there is no end', () => {
    const asOf = new Date(Date.UTC(2026, 0, 1, 7));
    expect(
      durationMinutes({ startedAt: at(4), endedAt: null } as DowntimeEventRow, asOf),
    ).toBe(180);
  });

  it('is never negative', () => {
    expect(
      durationMinutes({ startedAt: at(9), endedAt: at(8) } as DowntimeEventRow),
    ).toBe(0);
  });

  /** There is no status column: open IS the absence of an end. */
  it('reads open as the absence of an end, not as a stored state', () => {
    expect(isOpen({ endedAt: null } as DowntimeEventRow)).toBe(true);
    expect(isOpen({ endedAt: undefined } as DowntimeEventRow)).toBe(true);
    expect(isOpen({ endedAt: at(6) } as DowntimeEventRow)).toBe(false);
  });
});

describe('how a duration is written', () => {
  /**
   * Hours and minutes, never a decimal.
   *
   * "3.42 hours" is a figure nobody on a factory floor can act on, and rounding
   * it to "3.4" quietly loses five minutes on every row of a Pareto.
   */
  it('is hours and minutes', () => {
    expect(formatDuration(205)).toBe('3h 25m');
  });

  it('drops the empty half', () => {
    expect(formatDuration(120)).toBe('2h');
    expect(formatDuration(45)).toBe('45m');
  });

  it('renders nothing as zero minutes rather than as blank', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(null)).toBe('0m');
  });
});

describe('percentages', () => {
  it('renders a 0-1 ratio as a percentage', () => {
    expect(formatPercent(0.5714)).toBe('57.1%');
    expect(formatPercent(1)).toBe('100%');
  });

  /**
   * Null is a DASH, not 0%.
   *
   * The server returns null when nothing was scheduled, and "0% available"
   * about a machine nobody rostered is a damning figure that means nothing.
   */
  it('renders null as a dash, never as zero', () => {
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(undefined)).toBe('—');
    expect(formatPercent(0)).toBe('0%');
  });
});

describe('the availability bands', () => {
  it('reads 85% and above as healthy', () => {
    expect(availabilityTone(0.9)).toBe('success');
    expect(availabilityTone(0.85)).toBe('success');
  });

  it('warns below 85 and fails below 70', () => {
    expect(availabilityTone(0.8)).toBe('warning');
    expect(availabilityTone(0.5)).toBe('error');
  });

  /** Nothing scheduled is neither good nor bad. */
  it('reads null as neutral', () => {
    expect(availabilityTone(null)).toBe('neutral');
  });
});

describe('a work order', () => {
  const order = (status: string) =>
    ({ maintenanceStatus: status }) as unknown as MaintenanceOrderRow;

  /**
   * The screen and the server must agree on this exactly.
   *
   * If the screen offered an edit the server refuses, the save fails; if it hid
   * one the server allows, the field is unreachable.
   */
  it('is editable only as a plan', () => {
    expect(maintenanceIsEditable(order('draft'))).toBe(true);
    expect(maintenanceIsEditable(order('scheduled'))).toBe(true);
    expect(maintenanceIsEditable(order('in_progress'))).toBe(true);
    expect(maintenanceIsEditable(order('completed'))).toBe(false);
    expect(maintenanceIsEditable(order('cancelled'))).toBe(false);
  });

  /** Three costs, summed for a total and shown apart everywhere else. */
  it('costs parts plus labour plus contractor', () => {
    expect(
      orderTotalCost({
        partsCost: 1200,
        labourHours: 4,
        labourRate: 50,
        externalCost: 300,
      }),
    ).toBe(1700);
  });

  it('costs nothing before it completes, because no parts have moved', () => {
    expect(
      orderTotalCost({ partsCost: 0, labourHours: 0, labourRate: 0, externalCost: 0 }),
    ).toBe(0);
  });
});

describe('the maintenance translation keys', () => {
  const BLOCKS = [
    'maintenance',
    'downtimeCategory',
    'maintenanceType',
    'maintenancePriority',
    'maintenanceStatus',
    'downtimeReasons',
    'downtimeEvents',
    'maintenanceOrders',
    'maintenanceReports',
  ];

  it.each(BLOCKS)('declares the %s block in both locales', (block) => {
    expect(bundle('ar').factory?.[block], `missing factory.${block} in ar`).toBeTruthy();
    expect(bundle('en').factory?.[block], `missing factory.${block} in en`).toBeTruthy();
  });

  /**
   * Half-translated is the failure mode that survives review, because the
   * reviewer reads one language.
   */
  it.each(BLOCKS)('declares the same %s keys in both locales', (block) => {
    const leaves = (obj: any, prefix = ''): string[] => {
      if (!obj || typeof obj !== 'object') return [prefix];
      return Object.entries(obj).flatMap(([key, value]) =>
        leaves(value, prefix ? `${prefix}.${key}` : key),
      );
    };
    expect(leaves(bundle('ar').factory[block]).sort()).toEqual(
      leaves(bundle('en').factory[block]).sort(),
    );
  });

  /** Every enum value the server can send needs a label, or the raw key shows. */
  it.each(['ar', 'en'] as const)('labels every maintenance status in %s', (lang) => {
    const labels = bundle(lang).factory.maintenanceStatus ?? {};
    const missing = [
      'draft',
      'scheduled',
      'in_progress',
      'completed',
      'cancelled',
    ].filter((s) => !labels[s]);
    expect(missing, `missing factory.maintenanceStatus.* in ${lang}`).toEqual([]);
  });

  it.each(['ar', 'en'] as const)('labels every downtime category in %s', (lang) => {
    const labels = bundle(lang).factory.downtimeCategory ?? {};
    const missing = [
      'mechanical',
      'electrical',
      'process',
      'material',
      'quality',
      'changeover',
      'utility',
      'planned_maintenance',
      'external',
      'other',
    ].filter((c) => !labels[c]);
    expect(missing, `missing factory.downtimeCategory.* in ${lang}`).toEqual([]);
  });

  it.each(['ar', 'en'] as const)('labels every maintenance type in %s', (lang) => {
    const labels = bundle(lang).factory.maintenanceType ?? {};
    const missing = ['preventive', 'corrective', 'predictive', 'inspection'].filter(
      (type) => !labels[type],
    );
    expect(missing, `missing factory.maintenanceType.* in ${lang}`).toEqual([]);
  });
});
