import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Type, provideZonelessChangeDetection, signal } from '@angular/core';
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
import { NotificationCenterService } from '../../core/services/notification-center.service';
import { DeviceProfileFormModal } from './device-profiles/device-profile-form-modal';
import { DeviceProfilesPage } from './device-profiles/device-profiles-page';
import { DeviceDetailsPage } from './devices/device-details-page';
import { DeviceFormModal } from './devices/device-form-modal';
import { DevicesPage } from './devices/devices-page';
import { DeviceEventsTab } from './devices/tabs/device-events-tab';
import { DeviceLiveTab } from './devices/tabs/device-live-tab';
import { DeviceLogsTab } from './devices/tabs/device-logs-tab';
import { CancelTicketModal } from './weighbridge/cancel-ticket-modal';
import { WeighbridgePage } from './weighbridge/weighbridge-page';
import { WeighingCaptureModal } from './weighbridge/weighing-capture-modal';
import { WeighingTicketDetailsModal } from './weighbridge/weighing-ticket-details-modal';
import { WeighingTicketsPage } from './weighbridge/weighing-tickets-page';
import {
  DeviceRow,
  WeighingTicketRow,
  addressKindFor,
  deviceStatusTone,
  formatMinutes,
  grossFor,
  minutesSince,
  needsPollInterval,
  needsRequestCommand,
  needsHttpPath,
  previewNet,
  protocolIsDrivable,
  statusIsStale,
  tareFor,
  ticketIsOpen,
} from './data-access/devices.models';

const bundle = (lang: 'ar' | 'en'): any => (lang === 'ar' ? arBundle : enBundle);

/**
 * The device screens render, and the rules they mirror are the server's.
 *
 * The rendering half is not a formality: a screen that compiles is not a screen
 * that opens. A bad `formControlName`, a missing template import or a component
 * whose constructor throws all pass `ng build` and fail the moment somebody
 * clicks — which is exactly how a datepicker defaulting to a range shipped a
 * modal that was dead on arrival. Every page, every modal and every tab is
 * instantiated here.
 *
 * The arithmetic half guards what this area gets quietly wrong:
 *
 * - A net weight that disagrees with the server's by a rounding step, on the
 *   figure a supplier is paid.
 * - Three-valued stability collapsed to a boolean, so an indicator that never
 *   reports settling reads as settled.
 * - A cached `online` status believed after the gateway has stopped.
 * - A protocol that is declared shown as one that can be driven.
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

/** A tab takes a `deviceId` input, so it is set before the first render. */
function renderTab(tab: Type<unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: providers() });
  const fixture = TestBed.createComponent(tab);
  fixture.componentRef.setInput('deviceId', 'd1');
  fixture.detectChanges();
  return fixture;
}

const TICKET: WeighingTicketRow = {
  _id: 't1',
  status: 'active',
  code: 'WT-00001',
  ticketStatus: 'open',
  direction: 'inbound',
  vehiclePlate: 'AB-1234',
  firstWeight: {
    value: 35400,
    unit: 'KG',
    at: new Date().toISOString(),
    capturedManually: false,
    stable: true,
  },
} as unknown as WeighingTicketRow;

describe('device screens render', () => {
  it('renders the device register', () => {
    expect(renderPage(DevicesPage)).toBeTruthy();
  });

  it('renders the profile catalogue', () => {
    expect(renderPage(DeviceProfilesPage)).toBeTruthy();
  });

  it('renders the device details page', () => {
    // No `:id` in the test router, so `paramMap.get` returns null and the page
    // must render its empty state rather than throwing on an undefined id.
    expect(renderPage(DeviceDetailsPage)).toBeTruthy();
  });

  it('renders the gate screen', () => {
    expect(renderPage(WeighbridgePage)).toBeTruthy();
  });

  it('renders the weighing register', () => {
    expect(renderPage(WeighingTicketsPage)).toBeTruthy();
  });

  it('opens the device form', () => {
    expect(openModal(DeviceFormModal)).toBeTruthy();
  });

  it('opens the profile form', () => {
    expect(openModal(DeviceProfileFormModal)).toBeTruthy();
  });

  it('opens the capture modal for a first weight', () => {
    expect(
      openModal(WeighingCaptureModal, {
        mode: 'first',
        direction: 'inbound',
        plate: 'AB-1234',
      }),
    ).toBeTruthy();
  });

  it('opens the capture modal for a second weight', () => {
    // A different data shape from every other modal here: it takes the TICKET,
    // not an id, because it is opened from a row on the board.
    expect(
      openModal(WeighingCaptureModal, { mode: 'second', ticket: TICKET }),
    ).toBeTruthy();
  });

  it('opens the cancel modal', () => {
    expect(openModal(CancelTicketModal, { ticket: TICKET })).toBeTruthy();
  });
});

describe('the lazy tabs render on their own', () => {
  it('renders the live tab', () => {
    expect(renderTab(DeviceLiveTab)).toBeTruthy();
  });

  it('renders the events tab', () => {
    expect(renderTab(DeviceEventsTab)).toBeTruthy();
  });

  it('renders the logs tab', () => {
    expect(renderTab(DeviceLogsTab)).toBeTruthy();
  });
});

describe('the net weight matches the server', () => {
  it('is the absolute difference, so the direction does not change it', () => {
    // `ErpWeighbridgeService.close` computes `abs(first - second)`. A preview
    // that dropped the `abs` would show a negative net on an outbound truck.
    expect(previewNet(35400, 12000)).toBe(23400);
    expect(previewNet(12000, 35400)).toBe(23400);
  });

  it('rounds to three places, the same as the server', () => {
    // The server does `Math.round(x * 1000) / 1000`. A preview that rounded
    // differently would disagree with the ticket somebody just watched being
    // made — by a gramme, on an invoice.
    expect(previewNet(35400.1235, 12000)).toBe(23400.124);
    expect(previewNet(0.3, 0.1)).toBe(0.2);
  });

  it('a zero net is possible to compute and is what the server refuses', () => {
    // The screen shows it and flags it rather than hiding it: the operator
    // needs to see that the two weights are identical.
    expect(previewNet(12000, 12000)).toBe(0);
  });
});

describe('gross and tare are derived from the direction', () => {
  it('an open ticket has no tare yet', () => {
    // One weight taken. Reporting a tare here would invent a number.
    expect(grossFor(TICKET)?.value).toBe(35400);
    expect(tareFor(TICKET)).toBeUndefined();
  });

  it('on an inbound truck the FIRST weight is the gross', () => {
    const closed = {
      ...TICKET,
      ticketStatus: 'closed',
      secondWeight: { value: 12000, unit: 'KG', at: '', capturedManually: false },
    } as unknown as WeighingTicketRow;

    expect(grossFor(closed)?.value).toBe(35400);
    expect(tareFor(closed)?.value).toBe(12000);
  });

  it('and on an outbound truck it is the second — the pair swaps', () => {
    // Storing gross/tare as their own columns would let them disagree with the
    // direction. Deriving them makes that impossible.
    const closed = {
      ...TICKET,
      direction: 'outbound',
      ticketStatus: 'closed',
      secondWeight: { value: 12000, unit: 'KG', at: '', capturedManually: false },
    } as unknown as WeighingTicketRow;

    expect(grossFor(closed)?.value).toBe(12000);
    expect(tareFor(closed)?.value).toBe(35400);
  });

  it('open means a truck is on site — there is no separate flag', () => {
    expect(ticketIsOpen(TICKET)).toBe(true);
    expect(ticketIsOpen({ ticketStatus: 'closed' })).toBe(false);
    expect(ticketIsOpen({ ticketStatus: 'cancelled' })).toBe(false);
  });
});

describe('the cached status is not believed on its own', () => {
  it('an online device seen seconds ago is fine', () => {
    expect(
      statusIsStale({ deviceStatus: 'online', lastSeenAt: new Date().toISOString() }),
    ).toBe(false);
  });

  it('an online device not seen for an hour is STALE', () => {
    /*
     * The one failure a cached state cannot express: a gateway that stopped
     * leaves every row saying `online` for ever. Without this the table is
     * green and wrong, which is worse than red.
     */
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    expect(statusIsStale({ deviceStatus: 'online', lastSeenAt: hourAgo })).toBe(true);
  });

  it('online with NO last contact at all is stale, not fresh', () => {
    // A missing timestamp must not read as "just seen". This is the state a row
    // is in if the status was written and the timestamp was not.
    expect(statusIsStale({ deviceStatus: 'online' })).toBe(true);
  });

  it('an offline device is not "stale" — it is honestly offline', () => {
    // Staleness is specifically a claim of health contradicted by silence.
    // Marking an offline row stale would be noise on a row already telling the
    // truth.
    expect(statusIsStale({ deviceStatus: 'offline' })).toBe(false);
    expect(statusIsStale({ deviceStatus: 'error' })).toBe(false);
  });

  it('connecting is neutral, not a warning', () => {
    // It is the normal state for a second after a restart, and colouring it
    // amber makes a healthy gateway look like a fault every time it reconnects.
    expect(deviceStatusTone('connecting')).toBe('neutral');
    expect(deviceStatusTone('online')).toBe('success');
    expect(deviceStatusTone('error')).toBe('error');
    expect(deviceStatusTone('offline')).toBe('warning');
    expect(deviceStatusTone(undefined)).toBe('neutral');
  });
});

describe('a declared protocol is not a drivable one', () => {
  const implemented = ['generic_ascii', 'simulated', 'generic_json'] as any[];

  it('an implemented protocol is drivable', () => {
    expect(protocolIsDrivable('generic_ascii', implemented)).toBe(true);
  });

  it('a manufacturer protocol with no driver is NOT', () => {
    /*
     * The rule the whole platform rests on: it does not pretend a generic
     * adapter speaks ZKTeco. A screen that showed the two identically would
     * have somebody wire up a fingerprint reader and wait for punches that
     * cannot arrive.
     */
    expect(protocolIsDrivable('zkteco', implemented)).toBe(false);
    expect(protocolIsDrivable('modbus_tcp', implemented)).toBe(false);
  });

  it('and no protocol at all is not drivable either', () => {
    expect(protocolIsDrivable(undefined, implemented)).toBe(false);
  });
});

describe('the form asks only for what the connection needs', () => {
  it('a TCP device needs an address and a port', () => {
    expect(addressKindFor('tcp')).toBe('network');
    expect(addressKindFor('udp')).toBe('network');
  });

  it('a serial device needs a port name, not an IP', () => {
    // A TCP device with a baud rate and a serial device with an IP address are
    // both nonsense the server refuses, and a form offering every field always
    // invites both.
    expect(addressKindFor('rs232')).toBe('serial');
    expect(addressKindFor('serial')).toBe('serial');
    expect(addressKindFor('usb')).toBe('serial');
  });

  it('an HTTP device is a NETWORK address too, plus a path', () => {
    /*
     * There is deliberately no `url` column on a device: an address is
     * `ipAddress` + `port` throughout this platform, and a second addressing
     * field would be one more thing to keep in step with the first. What is
     * genuinely HTTP-specific is the PATH, which rides in `configuration`.
     *
     * This spec had it wrong first, and the wrongness was the silent kind: the
     * form sent a `url` that the Zod schema strips without complaining, so the
     * device would have saved with no endpoint and the field would have
     * redisplayed empty — reading as "nobody filled it in" rather than as an
     * error. Same class as `serialPort` for `serialPath` and
     * `pollIntervalSeconds` for `pollIntervalMs`, both found the same way.
     */
    expect(addressKindFor('http')).toBe('network');
    expect(addressKindFor('https')).toBe('network');
    expect(addressKindFor('websocket')).toBe('network');

    expect(needsHttpPath('http')).toBe(true);
    expect(needsHttpPath('https')).toBe(true);
    // A TCP scale has no path, and offering one would be a field the driver
    // never reads.
    expect(needsHttpPath('tcp')).toBe(false);
    expect(needsHttpPath('serial')).toBe(false);
  });

  it('and something unaddressable asks for nothing', () => {
    // The simulated scale, which is what lets a weighbridge be commissioned
    // before a real indicator is on site.
    expect(addressKindFor('other')).toBe('none');
    expect(addressKindFor(undefined)).toBe('none');
  });

  it('only polling has an interval to set', () => {
    expect(needsPollInterval('polling')).toBe(true);
    expect(needsPollInterval('push')).toBe(false);
    expect(needsPollInterval('event')).toBe(false);
    expect(needsPollInterval('manual')).toBe(false);
  });

  it('a request command is for the modes where WE ask', () => {
    // Push and event have nothing to send: the device speaks when it chooses.
    expect(needsRequestCommand('polling')).toBe(true);
    expect(needsRequestCommand('manual')).toBe(true);
    expect(needsRequestCommand('push')).toBe(false);
    expect(needsRequestCommand('event')).toBe(false);
  });
});

describe('the age helpers', () => {
  it('reports minutes since a timestamp', () => {
    const tenMinutesAgo = new Date(Date.now() - 600_000).toISOString();
    expect(minutesSince(tenMinutesAgo)).toBe(10);
  });

  it('returns null rather than zero for no timestamp', () => {
    // Zero would render as "seen just now" on a device never heard from, which
    // is the wrong direction to be wrong in.
    expect(minutesSince(undefined)).toBeNull();
    expect(minutesSince(null)).toBeNull();
  });

  it('formats a duration the way the maintenance module does', () => {
    expect(formatMinutes(0)).toBe('0m');
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(60)).toBe('1h');
    expect(formatMinutes(80)).toBe('1h 20m');
    expect(formatMinutes(null)).toBe('—');
  });
});

describe('the translations exist in both languages', () => {
  /*
   * A missing key renders as the RAW KEY — `factory.devices.testOk` in the
   * middle of a toast — which is ugly and, on a gate screen somebody reads at
   * speed, unreadable. Both bundles are checked rather than English alone,
   * because this product is Arabic-first and the Arabic one is what the factory
   * actually sees.
   */
  const REQUIRED = [
    'devices.title',
    'devices.test',
    'devices.stale',
    'devices.staleHint',
    'devices.secretsSet',
    'devices.tab.live',
    'devices.fields.ipAddress',
    'deviceProfiles.title',
    'deviceProfiles.noDriverAlert',
    'deviceProfiles.fields.responsePatternHint',
    'weighbridge.title',
    'weighbridge.gateTitle',
    'weighbridge.netInvalid',
    'weighbridge.waitingForStable',
    'weighbridge.manualAlert',
    'weighbridge.fields.netWeight',
  ];

  const dig = (root: any, path: string) =>
    path.split('.').reduce((node, key) => node?.[key], root);

  for (const lang of ['ar', 'en'] as const) {
    it(`${lang} carries every key the screens ask for`, () => {
      const missing = REQUIRED.filter(
        (path) => typeof dig(bundle(lang).factory, path) !== 'string',
      );
      expect(missing).toEqual([]);
    });

    it(`${lang} names every device type, status and protocol`, () => {
      // These are rendered as `t('factory.deviceType.' + row.deviceType)`, so a
      // missing enum member is a raw key in a table cell — and enums are
      // exactly what gets forgotten when the server adds one.
      const groups: Record<string, string[]> = {
        deviceType: ['scale', 'biometric', 'plc', 'printer', 'other'],
        deviceStatus: ['online', 'offline', 'connecting', 'error', 'disabled'],
        deviceProtocol: ['generic_ascii', 'simulated', 'zkteco', 'modbus_tcp'],
        deviceMode: ['polling', 'push', 'event', 'manual'],
        deviceRetention: ['live', 'event', 'audit', 'retained'],
        weighingTicketStatus: ['open', 'closed', 'cancelled'],
      };

      const missing: string[] = [];
      for (const [group, keys] of Object.entries(groups)) {
        for (const key of keys) {
          if (typeof dig(bundle(lang).factory, `${group}.${key}`) !== 'string') {
            missing.push(`${group}.${key}`);
          }
        }
      }
      expect(missing).toEqual([]);
    });
  }

  it('the sidebar section is named in both languages', () => {
    expect(typeof (enBundle as any).sidebar.sections.devices).toBe('string');
    expect(typeof (arBundle as any).sidebar.sections.devices).toBe('string');
  });
});

/**
 * The gate screen ARMS on a settle, and disarms the moment it stops being true.
 *
 * This is the rule the whole live path exists to serve, and it is not obvious:
 * a settled weight is NOT banked and sent later. `ErpWeighbridgeService`
 * re-reads a readable indicator at capture time, on purpose — a polled scale
 * deposits a stable event for every truck, for the empty bridge and for a
 * connection test, and trusting a stored one would put another load's weight on
 * this ticket as a plausible figure with nothing reading as an error.
 *
 * So the prompt is offered only while the LIVE reading still agrees with the
 * settle that raised it, which is exactly the condition under which pressing
 * the button will succeed. Every test below is one way that agreement ends.
 */
describe('a settled weight arms the gate screen', () => {
  class FakeCenter {
    readonly live = signal(false);
    private handlers = new Set<(payload: unknown) => void>();

    /** The gate screen opens the connection itself. */
    start(): void {}

    listen(_event: string, handler: (payload: unknown) => void): () => void {
      this.handlers.add(handler);
      return () => this.handlers.delete(handler);
    }

    join(): () => void {
      return () => undefined;
    }

    push(
      eventType: string,
      value: number,
      stable: boolean | undefined,
      deviceId = 'scale-1',
    ): void {
      const payload = {
        deviceId,
        deviceCode: deviceId.toUpperCase(),
        at: new Date().toISOString(),
        eventType,
        payload: { value, unit: 'KG', stable },
      };
      for (const handler of this.handlers) handler(payload);
    }
  }

  function gate() {
    TestBed.resetTestingModule();
    const center = new FakeCenter();
    TestBed.configureTestingModule({
      providers: providers([
        { provide: NotificationCenterService, useValue: center },
      ]),
    });

    const fixture = TestBed.createComponent(WeighbridgePage);
    fixture.detectChanges();

    const page = fixture.componentInstance as any;
    // The scale picker is fed by a request nothing answers here, so the device
    // is chosen directly — which is what one-scale pre-selection does anyway.
    page.selectScale('scale-1');

    return { fixture, page, center };
  }

  it('is not armed by the ordinary stream, however settled it says it is', () => {
    const { page, center } = gate();
    center.push('weight_reading', 35400, true);

    // Otherwise the prompt would appear every second the bridge sat empty and
    // stable at zero, and stop meaning anything.
    expect(page.armed()).toBeNull();
  });

  it('arms on the settle edge', () => {
    const { page, center } = gate();
    center.push('weight_reading', 35400, true);
    center.push('weight_stable', 35400, true);

    expect(page.armed()?.value).toBe(35400);
  });

  /** The truck moved. The weight the server would read is no longer this one. */
  it('disarms when the reading moves off the settled weight', () => {
    const { page, center } = gate();
    center.push('weight_stable', 35400, true);
    center.push('weight_reading', 35100, true);

    expect(page.armed()).toBeNull();
  });

  it('disarms when the bridge starts moving again', () => {
    const { page, center } = gate();
    center.push('weight_stable', 35400, true);
    center.push('weight_reading', 35400, false);

    expect(page.armed()).toBeNull();
  });

  /**
   * Silence is not settled.
   *
   * An indicator that stops reporting stability is refused by the server for
   * the same reason, so a screen that stayed armed would send somebody to a
   * capture that cannot succeed.
   */
  it('disarms when the indicator stops saying whether it has settled', () => {
    const { page, center } = gate();
    center.push('weight_stable', 35400, true);
    center.push('weight_reading', 35400, undefined);

    expect(page.armed()).toBeNull();
  });

  /**
   * A settle from the OTHER bridge must not arm this one.
   *
   * Two weighbridges on one site is ordinary, and the readings share a room:
   * every screen watching gets every device's events, and filtering to the
   * chosen scale is what stops the far gate arming the near gate's button.
   */
  it('ignores a settle from a different scale', () => {
    const { page, center } = gate();
    center.push('weight_stable', 35400, true);
    expect(page.armed()?.value).toBe(35400);

    center.push('weight_stable', 12000, true, 'scale-2');

    // Still the near bridge's figure, not the far one's.
    expect(page.armed()?.value).toBe(35400);
  });

  /**
   * The settle is spent once it has sent somebody to weigh.
   *
   * The truck has not moved, so the bridge is still reporting the same settled
   * figure — and re-arming on it would offer to weigh a load that has just been
   * weighed.
   */
  it('disarms once a capture has been opened for it', () => {
    const { page, center } = gate();
    center.push('weight_stable', 35400, true);
    expect(page.armed()).not.toBeNull();

    page.weighOut(TICKET);

    expect(page.armed()).toBeNull();
  });
});

/**
 * The ticket details modal renders, in every state a ticket can be in.
 *
 * Rendering is the only check that catches this class of bug: a bad
 * `formControlName`, a missing template import, a nested read on a capture that
 * is not there. All three pass `ng build` and fail the moment somebody clicks —
 * and an OPEN ticket, which has no second weight at all, is exactly the shape
 * an unguarded read blows up on.
 */
describe('the ticket details modal opens', () => {
  const base: any = {
    _id: 't9',
    status: 'active',
    code: 'WT-00009',
    direction: 'inbound',
    vehiclePlate: 'AB-1234',
    driverName: 'Driver',
    weightUnit: 'KG',
    createdAt: new Date().toISOString(),
    firstWeight: {
      value: 24690,
      unit: 'KG',
      at: new Date().toISOString(),
      capturedManually: false,
      stable: true,
    },
  };

  const open = (ticket: any) =>
    openModal(WeighingTicketDetailsModal, { ticket });

  /** The truck is still on the bridge: there IS no second weight. */
  it('renders an open ticket with only one weighing', () => {
    const fixture = open({ ...base, ticketStatus: 'open' });
    expect(fixture.nativeElement.textContent).toContain('AB-1234');
  });

  it('renders a closed ticket with both weighings and a net', () => {
    const fixture = open({
      ...base,
      ticketStatus: 'closed',
      netWeight: 24490,
      secondWeight: {
        value: 200,
        unit: 'KG',
        at: new Date().toISOString(),
        capturedManually: false,
        stable: true,
      },
    });
    expect(fixture.nativeElement.textContent).toContain('24490');
  });

  it('renders a cancelled ticket, reason and all', () => {
    const fixture = open({
      ...base,
      ticketStatus: 'cancelled',
      cancelReason: 'the driver left',
    });
    expect(fixture.nativeElement.textContent).toContain('the driver left');
  });

  /** A hand-typed weight is flagged wherever it is shown. */
  it('renders a manual capture', () => {
    const fixture = open({
      ...base,
      ticketStatus: 'open',
      firstWeight: {
        ...base.firstWeight,
        capturedManually: true,
        stable: undefined,
        notes: 'indicator failed',
      },
    });
    expect(fixture).toBeTruthy();
  });

  it('renders a ticket already consumed by a receipt', () => {
    const fixture = open({
      ...base,
      ticketStatus: 'closed',
      netWeight: 24490,
      goodsReceiptId: 'gr1',
      secondWeight: { ...base.firstWeight, value: 200 },
    });
    expect(fixture).toBeTruthy();
  });

  /**
   * Gross and tare follow the DIRECTION, not the order of the two weighings.
   *
   * An inbound truck arrives loaded, so its FIRST weight is the gross; an
   * outbound one leaves loaded, so its SECOND is. Getting this backwards puts
   * the wrong label on the figure a supplier is paid on, and the modal is where
   * somebody reads it.
   */
  it('labels gross and tare by direction', () => {
    const inbound: any = {
      ...base,
      ticketStatus: 'closed',
      direction: 'inbound',
      netWeight: 24490,
      secondWeight: { ...base.firstWeight, value: 200 },
    };
    const fixture = open(inbound);
    const modal = fixture.componentInstance as any;

    expect(modal.gross()?.value).toBe(24690);
    expect(modal.tare()?.value).toBe(200);

    const outbound = { ...inbound, direction: 'outbound' };
    const second = open(outbound).componentInstance as any;

    // The same two numbers, the opposite roles.
    expect(second.gross()?.value).toBe(200);
    expect(second.tare()?.value).toBe(24690);
  });

  /** No photograph is the ordinary case, and must render as such. */
  it('says so when there is no photograph', () => {
    const fixture = open({ ...base, ticketStatus: 'open' });
    const modal = fixture.componentInstance as any;

    expect(modal.hasPhoto('first')).toBe(false);
    expect(modal.hasPhoto('second')).toBe(false);
  });

  it('knows when there is one', () => {
    const fixture = open({
      ...base,
      ticketStatus: 'open',
      firstWeight: { ...base.firstWeight, imageKey: 'device-captures/x.png' },
    });
    expect((fixture.componentInstance as any).hasPhoto('first')).toBe(true);
  });
});
