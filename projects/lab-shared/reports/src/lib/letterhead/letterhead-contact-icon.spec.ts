import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { LetterheadBlockView } from './letterhead-block';
import { LetterheadBlock, LetterheadElement, completeLetterhead } from '../report-design.models';
import { SAMPLE_LAB } from '../sample/report-sample';
import { provideSpaceUiTesting } from '@space/ui/testing';

/**
 * A contact line's icon — a telephone, a WhatsApp number, an email, an address,
 * a website — and the three columns of a letterhead row.
 */
function block(element: Partial<LetterheadElement>, row: Record<string, unknown> = {}): LetterheadBlock {
  const letterhead = completeLetterhead({
    header: {
      rows: [{ start: [{ type: 'labField', field: 'phone', ...element } as LetterheadElement], ...row }],
    },
  } as never);
  return letterhead.header;
}

function render(header: LetterheadBlock): HTMLElement {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), ...provideSpaceUiTesting()] as never[],
  });
  const fixture = TestBed.createComponent(LetterheadBlockView);
  fixture.componentRef.setInput('block', header);
  fixture.componentRef.setInput('lab', SAMPLE_LAB);
  fixture.componentRef.setInput('part', 'header');
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const line = (host: HTMLElement) => host.querySelector('p') as HTMLElement;
const chip = (host: HTMLElement) => line(host).querySelector('span.rounded-full') as HTMLElement;

describe('a contact line’s icon', () => {
  it('prints no icon unless one was asked for', () => {
    const host = render(block({}));
    expect(host.querySelector('sa-icon')).toBeNull();
    // And the line stays an ordinary paragraph, so nothing else moves.
    expect(line(host).className).not.toContain('flex');
  });

  it('sits before the text by default, on a line centred across', () => {
    const host = render(block({ icon: true }));
    const cells = Array.from(line(host).children);

    expect(line(host).className).toContain('items-center');
    expect(cells[0].querySelector('sa-icon')).not.toBeNull();
    expect(cells[1].textContent).toContain(SAMPLE_LAB.phone);
  });

  it('sits after the text when the letterhead says so', () => {
    const cells = Array.from(line(render(block({ icon: true, iconPlacement: 'after' }))).children);

    expect(cells[0].textContent).toContain(SAMPLE_LAB.phone);
    expect(cells[1].querySelector('sa-icon')).not.toBeNull();
  });

  it('becomes a round chip once it is given a background', () => {
    const host = render(block({ icon: true, iconBgColor: '#123456', iconSize: 20 }));
    const style = chip(host).getAttribute('style') ?? '';

    expect(style).toContain('rgb(18, 52, 86)');
    // Padding derived from the icon's own size, so it comes out round at any size.
    expect(style).toContain('padding: 9px');
  });

  it('prints on its own, with no padding, when no background is set', () => {
    const style = chip(render(block({ icon: true }))).getAttribute('style') ?? '';
    expect(style).not.toContain('background-color');
    expect(style).not.toContain('padding');
  });
});

describe('a letterhead row’s three columns', () => {
  const columns = (host: HTMLElement) =>
    Array.from(host.querySelectorAll('div.grid > div')).map((el) => el.className);

  it('holds each column to its own edge by default', () => {
    // Which is where the outer two were fixed before this was settable.
    const [start, , end] = columns(render(block({})));
    expect(start).toContain('items-start');
    expect(end).toContain('items-end');
  });

  it('lets the first column centre its lines', () => {
    const [start] = columns(render(block({}, { startAlign: 'center' })));
    expect(start).toContain('items-center');
  });

  it('lets the last column start-align its lines', () => {
    const [, , end] = columns(render(block({}, { endAlign: 'start' })));
    expect(end).toContain('items-start');
  });
});

/**
 * The centre column has to land in the MIDDLE of the paper, whatever is beside
 * it.
 *
 * The row used to be laid out `auto minmax(0, 1fr) auto`: the two side tracks
 * took their content's width and the centre took whatever was left, so a long
 * address on the left pushed the laboratory's name off to the right. A
 * letterhead that drifts depending on what is written beside it is not a
 * letterhead.
 */
describe('where a letterhead row puts its centre', () => {
  const tracks = (host: HTMLElement) =>
    (host.querySelector<HTMLElement>('div.grid')!.style.gridTemplateColumns ?? '').replace(/\s+/g, ' ');
  // The three tracks. `minmax(0, 1fr)` carries a space of its own, so close that
  // one up before splitting on the spaces BETWEEN tracks.
  const trackList = (host: HTMLElement) => tracks(host).replace(/,\s/g, ',').split(' ');

  it('gives the two side columns equal tracks', () => {
    // Equal sides are the only thing that puts the middle in the middle.
    const [start, centre, end] = trackList(render(block({})));
    expect(start).toBe(end);
    expect(centre).toBe('auto');
  });

  it('lets a side column shrink rather than widen its own track', () => {
    // `minmax(0, …)`: without the zero minimum a long line widens that side
    // alone, and the centre moves again.
    expect(tracks(render(block({})))).toContain('minmax(0, 1fr)');
    expect(tracks(render(block({})))).not.toMatch(/^auto/);
  });

  it('sizes the centre to what it holds, between them', () => {
    expect(tracks(render(block({})))).toBe('minmax(0, 1fr) auto minmax(0, 1fr)');
  });
});
