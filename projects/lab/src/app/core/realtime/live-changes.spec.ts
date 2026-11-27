import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { CLIENT_ID, LabArea, LabChange, isLabChange } from './lab-change';
import { onLabChanges } from './live-changes';
import { SocketService } from './socket.service';

const change = (area: LabChange['area'], visitId: string | null = null): LabChange => ({ area, visitId, by: 'other-tab', at: '2026-11-17T20:00:00Z' });

/** A screen following `areas`, over a stand-in socket. */
function screen(areas: LabArea[], quietMs = 50) {
  const changes = new Subject<LabChange>();
  const seen: LabChange[][] = [];
  @Component({ selector: 'app-live-probe', template: '' })
  class Probe {
    readonly live = onLabChanges(areas, (batch) => seen.push(batch), { quietMs });
  }
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: SocketService, useValue: { changes } }] });
  const fixture = TestBed.createComponent(Probe);
  return { changes, seen, fixture };
}

describe('live screens — onLabChanges', () => {
  it('a burst of changes in its areas is ONE refresh, with all of them; other areas are not its business', () => {
    vi.useFakeTimers();
    try {
      const { changes, seen } = screen(['visits', 'results']);
      changes.next(change('results', 'v1'));
      changes.next(change('alerts'));
      changes.next(change('visits', 'v2'));
      vi.advanceTimersByTime(20);
      changes.next(change('results', 'v1'));
      expect(seen).toHaveLength(0);
      vi.advanceTimersByTime(60);
      expect(seen).toHaveLength(1);
      expect(seen[0].map((c) => c.area)).toEqual(['results', 'visits', 'results']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('after a gap in the connection (`all`) every live screen looks again', () => {
    vi.useFakeTimers();
    try {
      const { changes, seen } = screen(['alerts']);
      changes.next(change('all'));
      vi.advanceTimersByTime(60);
      expect(seen).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops with the screen', () => {
    vi.useFakeTimers();
    try {
      const { changes, seen, fixture } = screen(['visits']);
      fixture.destroy();
      changes.next(change('visits'));
      vi.advanceTimersByTime(60);
      expect(seen).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('lab.changed — what the socket accepts', () => {
  it('only the areas the server sends; this tab has an id the server will echo back', () => {
    expect(isLabChange({ area: 'visits', visitId: null, by: null, at: '' })).toBe(true);
    expect(isLabChange({ area: 'catalogue' })).toBe(false);
    expect(isLabChange(null)).toBe(false);
    expect(CLIENT_ID).toMatch(/^[A-Za-z0-9._:-]{1,64}$/);
  });
});
