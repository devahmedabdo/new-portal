import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import {
  Letterhead,
  LetterheadElement,
  PartialTemplate,
  ReportLab,
  completeTemplate,
  defaultLetterhead,
  emptyLetterheadRow,
} from '../report-design.models';
import { letterheadPayload } from '../letterhead/letterhead-form';
import { PLATFORM_SAMPLE_LAB, sampleReport } from '../sample/report-sample';
import { ReportSheet, ReportSheetMode } from './report-sheet';

const LAB: ReportLab = {
  ...PLATFORM_SAMPLE_LAB,
  signatures: [
    { name: 'Dr. Mona Adel', title: 'Clinical Pathologist', mode: 'text', text: 'M. Adel' },
    { name: 'Dr. Karim Fawzy', title: 'Laboratory Director', mode: 'image', image: PLATFORM_SAMPLE_LAB.stamp },
  ],
};

/** The default letterhead with `elements` added to the end column of its footer. */
function footerWith(...elements: LetterheadElement[]): Letterhead {
  const letterhead = defaultLetterhead();
  letterhead.footer.rows = [{ ...letterhead.footer.rows[0], end: elements }];
  return letterhead;
}

function render(mode: ReportSheetMode, letterhead: Letterhead | null, template: PartialTemplate = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', sampleReport(LAB, letterhead));
  fixture.componentRef.setInput('mode', mode);
  fixture.componentRef.setInput(
    'chrome',
    completeTemplate({ ...template, body: { showSignatures: true, showStamp: true, ...template.body } }),
  );
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const footer = host.querySelector('[data-report-part="footer"]');
  const end = host.querySelector('[data-report-signatures]');
  return {
    footerSigners: [...(footer?.querySelectorAll('[data-letterhead-signature]') ?? [])].map((node) => node.textContent ?? ''),
    footerStamp: footer?.querySelector('[data-letterhead-stamp]') ?? null,
    end,
    endText: end?.textContent ?? '',
    endImages: end?.querySelectorAll('img').length ?? 0,
  };
}

/**
 * The signatures on EVERY page.
 *
 * They used to print once, after the last analysis: a long report was signed on
 * its last page only, and one whose results filled that page exactly printed a
 * page holding nothing but the signature. A letterhead now places them, and
 * placed in the footer they print inside it — which the browser repeats on
 * every printed sheet, and the PDF export captures once and draws on every
 * page — so they take no room the footer does not already take.
 */
describe('signatures and stamp in the letterhead', () => {
  const signed = footerWith({ type: 'signatures', height: 36, fontSize: 9 }, { type: 'stamp', height: 56 });

  for (const mode of ['print', 'pdf', 'screen'] as const) {
    it(`prints them in the footer, and not again after the last analysis (${mode})`, () => {
      const { footerSigners, footerStamp, end } = render(mode, signed);

      expect(footerSigners).toHaveLength(2);
      expect(footerSigners[0]).toContain('Dr. Mona Adel');
      expect(footerSigners[0]).toContain('Clinical Pathologist');
      expect(footerStamp).not.toBeNull();
      expect(end).toBeNull();
    });
  }

  it('says a typed signature that is the signer\'s name once', () => {
    const lab: ReportLab = {
      ...LAB,
      signatures: [{ name: 'Dr. Hany Mostafa', title: 'Consultant', mode: 'text', text: 'Dr. Hany Mostafa ' }],
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    fixture.componentRef.setInput('report', sampleReport(lab, signed));
    fixture.componentRef.setInput('mode', 'pdf');
    fixture.detectChanges();
    const signer = (fixture.nativeElement as HTMLElement).querySelector('[data-letterhead-signature]')!;

    expect(signer.querySelectorAll('p')).toHaveLength(2); // the signature, then the title
    expect(signer.textContent!.match(/Dr\. Hany Mostafa/g)).toHaveLength(1);
  });

  it('leaves after the last analysis only what the letterhead does not carry', () => {
    const { footerSigners, footerStamp, end, endText, endImages } = render(
      'print',
      footerWith({ type: 'signatures' }),
    );

    expect(footerSigners).toHaveLength(2);
    expect(footerStamp).toBeNull();
    // The stamp alone, under the results, as before.
    expect(end).not.toBeNull();
    expect(endText).not.toContain('Dr. Mona Adel');
    expect(endImages).toBe(1);
  });

  it('signs at the end again when the footer is not drawn — printing on letterhead paper', () => {
    const { footerSigners, endText } = render('print', signed, {
      print: { hideFooter: true, reserveFooterSpace: true },
    });

    expect(footerSigners).toHaveLength(0);
    expect(endText).toContain('Dr. Mona Adel');
    expect(endText).toContain('Dr. Karim Fawzy');
  });

  it('prints neither where the template turns them off', () => {
    const { footerSigners, footerStamp, end } = render('print', signed, {
      body: { showSignatures: false, showStamp: false },
    });

    expect(footerSigners).toHaveLength(0);
    expect(footerStamp).toBeNull();
    expect(end).toBeNull();
  });

  it('changes nothing for a letterhead without them', () => {
    const { footerSigners, endText } = render('print', defaultLetterhead());

    expect(footerSigners).toHaveLength(0);
    expect(endText).toContain('Dr. Mona Adel');
  });

  it('a header that carries them signs the report too', () => {
    const letterhead = defaultLetterhead();
    letterhead.header.rows = [...letterhead.header.rows, { ...emptyLetterheadRow(), end: [{ type: 'signatures' }] }];
    const { end } = render('pdf', letterhead, { body: { showStamp: false } });

    expect(end).toBeNull();
  });

  it('saves them with their size, and the stamp with no colour', () => {
    const payload = letterheadPayload({
      header: { rows: [] },
      footer: {
        rows: [
          {
            ...emptyLetterheadRow(),
            end: [
              { type: 'signatures', height: 36, fontSize: 9, bold: true, color: '#1e3a5f', image: 'x', field: 'name' },
              { type: 'stamp', height: 56, color: '#ff0000', fontSize: 12 },
            ],
          },
        ],
      },
    });

    expect(payload.footer.rows[0].end).toEqual([
      { type: 'signatures', height: 36, fontSize: 9, bold: true, color: '#1e3a5f' },
      { type: 'stamp', height: 56 },
    ]);
  });
});
