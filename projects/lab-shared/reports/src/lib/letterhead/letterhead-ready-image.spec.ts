import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NonNullableFormBuilder } from '@angular/forms';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { LetterheadBlockView } from './letterhead-block';
import { LetterheadDesigner } from './letterhead-designer';
import { letterheadGroup, letterheadPayload, setLetterhead } from './letterhead-form';
import { letterheadPreset } from './letterhead-presets';
import { Letterhead, completeLetterhead, completeTemplate, signingElementsOf } from '../report-design.models';
import { SAMPLE_LAB, sampleReport } from '../sample/report-sample';
import { ReportSheet } from '../sheet/report-sheet';

/**
 * A READY letterhead as one picture (the owner, 2026-12-12): a lab whose header
 * was designed elsewhere uploads it whole, and the block prints that picture
 * across the page in place of its rows — which stay, for when it is removed.
 */

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

class EchoLoader implements TranslocoLoader {
  getTranslation() {
    return of({} as Translation);
  }
}

/** The classic letterhead, its header replaced by a picture and its footer signing every page. */
function withPicture(): Letterhead {
  const base = letterheadPreset('classic');
  return {
    header: { ...base.header, image: PNG },
    footer: {
      ...base.footer,
      rows: [
        {
          start: [],
          center: [],
          end: [{ type: 'stamp', height: 56 }],
          startAlign: 'start',
          centerAlign: 'center',
          endAlign: 'end',
          divider: false,
        },
      ],
    },
  };
}

const fb = () => TestBed.inject(NonNullableFormBuilder);

describe('a ready letterhead picture', () => {
  describe('in the form', () => {
    it('travels with its block, and the rows under it are kept', () => {
      const letterhead = withPicture();
      const group = letterheadGroup(fb(), letterhead);
      const payload = letterheadPayload(group.getRawValue());

      expect(payload.header.image).toBe(PNG);
      expect(payload.header.rows).toEqual(completeLetterhead(letterhead).header.rows);
      expect(payload.header.rows.length).toBeGreaterThan(0);
      // No picture, no key at all: the save replaces the block, and so takes an old one away.
      expect('image' in payload.footer).toBe(false);
    });

    it('counts as none while a picked file is still being read', () => {
      const group = letterheadGroup(fb(), letterheadPreset('classic'));
      group.get(['header', 'image'])!.setValue(new File(['x'], 'letterhead.png', { type: 'image/png' }));
      expect('image' in letterheadPayload(group.getRawValue()).header).toBe(false);
    });

    it('goes when a layout without one is loaded: a layout is a whole letterhead', () => {
      const group = letterheadGroup(fb(), withPicture());
      setLetterhead(group, fb(), letterheadPreset('band'));
      expect(group.get(['header', 'image'])!.value).toBe('');
      expect(letterheadPayload(group.getRawValue())).toEqual(completeLetterhead(letterheadPreset('band')));

      // And one that has a picture brings it.
      setLetterhead(group, fb(), withPicture());
      expect(group.get(['header', 'image'])!.value).toBe(PNG);
    });
  });

  it('stands in for whatever its rows place: a stamp under it does not sign', () => {
    const footer = withPicture().footer;
    expect([...signingElementsOf(completeLetterhead({ footer }).footer)]).toEqual(['stamp']);
    expect(signingElementsOf(completeLetterhead({ footer: { ...footer, image: PNG } }).footer).size).toBe(0);
  });

  it('is all the block draws: across the width, without its rows, background or padding', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ...provideSpaceUiTesting()] as never[],
    });
    const fixture = TestBed.createComponent(LetterheadBlockView);
    fixture.componentRef.setInput('block', completeLetterhead(withPicture()).header);
    fixture.componentRef.setInput('lab', SAMPLE_LAB);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const images = host.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute('src')).toBe(PNG);
    expect(images[0].classList).toContain('w-full');
    expect(host.textContent).not.toContain(SAMPLE_LAB.name);
    expect(host.querySelector('[style*="padding"]')).toBeNull();
  });

  it('keeps its own height blank when printing on letterhead paper', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    fixture.componentRef.setInput('report', sampleReport());
    fixture.componentRef.setInput('letterhead', withPicture());
    fixture.componentRef.setInput(
      'chrome',
      completeTemplate({ print: { hideHeader: true, hideFooter: false, reserveFooterSpace: false } }),
    );
    fixture.componentRef.setInput('mode', 'print');
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const space = host.querySelector<HTMLElement>('[data-report-part="header-space"]')!;
    expect(host.querySelector('[data-report-part="header"]')).toBeNull();
    // The picture itself, invisible — not the block's `minHeight`, which the picture does not use.
    expect(space.classList).toContain('invisible');
    expect(space.style.height).toBe('');
    expect(space.querySelector('img')?.getAttribute('src')).toBe(PNG);
  });

  describe('in the designer', () => {
    function render(letterhead: Letterhead) {
      TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          ...provideSpaceUiTesting(),
          provideTransloco({
            config: { availableLangs: ['ar', 'en'], defaultLang: 'en', reRenderOnLangChange: false },
            loader: EchoLoader,
          }),
        ] as never[],
      });
      const group = letterheadGroup(fb(), letterhead);
      const fixture = TestBed.createComponent(LetterheadDesigner);
      fixture.componentRef.setInput('group', group);
      fixture.detectChanges();
      const part = (name: 'header' | 'footer') =>
        (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`[data-letterhead-part="${name}"]`)!;
      return { fixture, group, part };
    }

    it('offers one for the header and one for the footer, closed while there is none', () => {
      const { part } = render(letterheadPreset('classic'));
      for (const name of ['header', 'footer'] as const) {
        const section = part(name).querySelector<HTMLDetailsElement>('[data-letterhead-ready-image]')!;
        expect(section).not.toBeNull();
        expect(section.open).toBe(false);
        expect(section.querySelector('sa-uploader')).not.toBeNull();
        expect(part(name).querySelector<HTMLElement>('[data-letterhead-drawn]')!.style.display).toBe('');
      }
    });

    it('with one, hides what it stands in for and says the rows are kept — and brings them back once removed', () => {
      const { fixture, group, part } = render(withPicture());
      const header = part('header');
      const section = header.querySelector<HTMLDetailsElement>('[data-letterhead-ready-image]')!;

      expect(section.open).toBe(true);
      expect(header.querySelector('[data-ready-image-kept]')).not.toBeNull();
      expect(header.querySelector<HTMLElement>('[data-letterhead-drawn]')!.style.display).toBe('none');
      // Hidden, not torn down: the rows are still there to come back.
      expect(header.querySelectorAll('[data-letterhead-row]').length).toBeGreaterThan(0);
      // The footer has none, and draws its rows.
      expect(part('footer').querySelector<HTMLElement>('[data-letterhead-drawn]')!.style.display).toBe('');

      group.get(['header', 'image'])!.setValue('');
      fixture.detectChanges();
      expect(header.querySelector('[data-ready-image-kept]')).toBeNull();
      expect(header.querySelector<HTMLElement>('[data-letterhead-drawn]')!.style.display).toBe('');
    });
  });
});
