import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DeviceReadingEvent,
  DeviceReadingsService,
} from './device-readings.service';
import { NotificationCenterService } from './notification-center.service';

/**
 * The live scale stream, and the two things about it that fail silently.
 *
 * ## Staleness
 *
 * A polled indicator sends about one reading a second. When they stop — the
 * cable is out, the gateway is restarting, the scale is switched off — the last
 * number would otherwise sit on the gate screen looking live indefinitely, and
 * an operator would press capture against a bridge that is not there. Nothing
 * errors: the figure is real, it is simply old.
 *
 * ## The subscription's lifetime
 *
 * The board and a capture modal opened on top of it both watch. If the count is
 * wrong in one direction closing the modal stops the board updating; in the
 * other the connection is never released. Neither shows up as an error.
 */

/** Stands in for the one socket. Lets a test push what the server would send. */
class FakeCenter {
  readonly live = signal(false);
  readonly joined: string[] = [];
  readonly left: string[] = [];
  private handlers = new Set<(payload: unknown) => void>();

  listen(_event: string, handler: (payload: unknown) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  started = 0;

  start(): void {
    this.started += 1;
  }

  join(joinEvent: string, leaveEvent: string): () => void {
    this.joined.push(joinEvent);
    return () => this.left.push(leaveEvent);
  }

  push(event: Partial<DeviceReadingEvent>): void {
    const payload = {
      deviceId: 'scale-1',
      deviceCode: 'SCALE-001',
      at: new Date().toISOString(),
      eventType: 'weight_reading',
      ...event,
    };
    for (const handler of this.handlers) handler(payload);
  }
}

function setup() {
  TestBed.resetTestingModule();
  const center = new FakeCenter();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: NotificationCenterService, useValue: center },
    ],
  });
  return { center, service: TestBed.inject(DeviceReadingsService) };
}

describe('the live reading stream', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /**
   * The connection is ensured, not assumed.
   *
   * Only the notification BELL calls `start()`, and it is a component in the
   * shell. A gate screen that relied on it would work by coincidence and go
   * silently dark the day the bell is hidden or this screen is rendered
   * outside the layout — with the socket never opened and nothing to see.
   */
  it('opens the connection itself rather than relying on the bell', () => {
    const { service, center } = setup();
    service.watch();
    expect(center.started).toBe(1);
  });

  it('has nothing before a reading arrives', () => {
    const { service } = setup();
    service.watch();
    expect(service.readingFor('scale-1')()).toBeNull();
  });

  it('carries the value, the unit and the stability', () => {
    const { service, center } = setup();
    service.watch();
    center.push({ payload: { value: 35400, unit: 'KG', stable: true } });

    expect(service.readingFor('scale-1')()).toMatchObject({
      value: 35400,
      unit: 'KG',
      stable: true,
    });
  });

  /**
   * Three-valued, all the way through.
   *
   * An indicator that never reports stability yields `undefined`, and the gate
   * screen renders that as "does not report" rather than as settled. Collapsing
   * it to a boolean anywhere in the chain is how silence becomes a weight
   * somebody is paid on — the same call the server makes when it refuses.
   */
  it('keeps unknown stability unknown', () => {
    const { service, center } = setup();
    service.watch();
    center.push({ payload: { value: 100, unit: 'KG' } });

    expect(service.readingFor('scale-1')()?.stable).toBeUndefined();
  });

  it('keeps two devices apart', () => {
    const { service, center } = setup();
    service.watch();
    center.push({ deviceId: 'scale-1', payload: { value: 10, unit: 'KG' } });
    center.push({ deviceId: 'scale-2', payload: { value: 20, unit: 'KG' } });

    expect(service.readingFor('scale-1')()?.value).toBe(10);
    expect(service.readingFor('scale-2')()?.value).toBe(20);
  });

  /**
   * THE silent one: a scale that went quiet must stop looking live.
   *
   * Four seconds is three missed readings. Rendering the last figure for ever
   * would have somebody capture against a bridge that has been off for an hour.
   */
  it('drops a reading nothing has refreshed', () => {
    const { service, center } = setup();
    service.watch();
    center.push({ payload: { value: 35400, unit: 'KG', stable: true } });
    expect(service.readingFor('scale-1')()).not.toBeNull();

    vi.advanceTimersByTime(5_000);
    expect(service.readingFor('scale-1')()).toBeNull();
  });

  it('stays live while the readings keep coming', () => {
    const { service, center } = setup();
    service.watch();

    for (let i = 0; i < 10; i++) {
      center.push({ payload: { value: 35400, unit: 'KG', stable: true } });
      vi.advanceTimersByTime(1_000);
    }

    expect(service.readingFor('scale-1')()).not.toBeNull();
  });

  /**
   * A seeded figure ages from the reading's OWN time, not from now.
   *
   * `GET /devices/:id/live` answers with whatever the scale last said, which on
   * a quiet bridge may be an hour old. Stamping it with the moment it was
   * fetched would make an hour-old number arrive looking fresh — the one thing
   * the staleness window exists to prevent, defeated by the call that fills it.
   */
  it('does not make a stale snapshot look fresh', () => {
    const { service } = setup();
    service.watch();

    service.seed('scale-1', {
      value: 35400,
      unit: 'KG',
      stable: true,
      at: Date.now() - 60_000,
    });

    expect(service.readingFor('scale-1')()).toBeNull();
  });

  it('shows a snapshot that is genuinely current', () => {
    const { service } = setup();
    service.watch();
    service.seed('scale-1', { value: 35400, unit: 'KG', stable: true, at: Date.now() });

    expect(service.readingFor('scale-1')()?.value).toBe(35400);
  });
});

describe('a settle is announced once', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /**
   * The stream and the edge are different events and only one is a document.
   *
   * `weight_reading` arrives about once a second and is never on its own a
   * capture. `weight_stable` is raised once, where the indicator settles, and
   * is where a real indicator's SEND lands. Treating a reading as a settle
   * would arm the gate screen every second the bridge sat empty.
   */
  it('ignores the ordinary stream', () => {
    const { service, center } = setup();
    service.watch();

    const settles: DeviceReadingEvent[] = [];
    service.settled$.subscribe((event) => settles.push(event));

    center.push({ eventType: 'weight_reading', payload: { value: 1, stable: true } });
    center.push({ eventType: 'weight_reading', payload: { value: 1, stable: true } });

    expect(settles).toHaveLength(0);
  });

  it('emits on the settle edge', () => {
    const { service, center } = setup();
    service.watch();

    const settles: DeviceReadingEvent[] = [];
    service.settled$.subscribe((event) => settles.push(event));

    center.push({ eventType: 'weight_stable', payload: { value: 35400, stable: true } });

    expect(settles).toHaveLength(1);
    expect(settles[0].payload?.['value']).toBe(35400);
  });

  /**
   * Not replayed, deliberately.
   *
   * A screen that opened after a truck settled must not act on that settle: the
   * weight it would capture is the one on the bridge NOW, and the server reads
   * it live. A replayed subject would send an operator to weigh a truck that
   * left ten minutes ago.
   */
  it('tells nobody who was not listening', () => {
    const { service, center } = setup();
    service.watch();
    center.push({ eventType: 'weight_stable', payload: { value: 35400, stable: true } });

    const late: DeviceReadingEvent[] = [];
    service.settled$.subscribe((event) => late.push(event));

    expect(late).toHaveLength(0);
  });
});

describe('the subscription is shared, not duplicated', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('joins the room once for two watchers', () => {
    const { service, center } = setup();
    service.watch();
    service.watch();

    expect(center.joined).toHaveLength(1);
  });

  /**
   * The modal opens ON TOP of the board and both watch.
   *
   * Releasing on the first close would stop the board behind it updating — a
   * gate screen that works until you use it, then quietly does not.
   */
  it('keeps receiving after one of two watchers lets go', () => {
    const { service, center } = setup();
    const releaseBoard = service.watch();
    const releaseModal = service.watch();

    releaseModal();
    expect(center.left).toHaveLength(0);

    center.push({ payload: { value: 42, unit: 'KG', stable: true } });
    expect(service.readingFor('scale-1')()?.value).toBe(42);

    releaseBoard();
    expect(center.left).toHaveLength(1);
  });

  it('ignores a release called twice', () => {
    const { service, center } = setup();
    service.watch();
    const release = service.watch();

    release();
    release();

    // The board is still watching; a double release must not close its stream.
    expect(center.left).toHaveLength(0);
  });
});
