import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup, NonNullableFormBuilder } from '@angular/forms';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { reportSettingsControls, reportSettingsPayload, reportSettingsValue } from './report-settings-form';
import { ReportSettings } from './report-settings';

class EchoLoader implements TranslocoLoader {
  getTranslation() {
    return of({} as Translation);
  }
}

function render() {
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
  const group = TestBed.runInInjectionContext(() =>
    TestBed.inject(NonNullableFormBuilder).group(reportSettingsControls(TestBed.inject(NonNullableFormBuilder))),
  );
  const fixture = TestBed.createComponent(ReportSettings);
  fixture.componentRef.setInput('group', group);
  fixture.componentRef.setInput('section', 'body');
  fixture.detectChanges();
  return { fixture, group, host: fixture.nativeElement as HTMLElement };
}

/**
 * The written report's editor keeps a laid-out form.
 *
 * It cleaned with the editor's default allowlist — text, lists and links — so
 * a urine form pasted into its source view came back as bare lines of text,
 * every table, box and style gone, before it ever reached the print.
 */
describe('the written report editor', () => {
  const FORM =
    '<div dir="ltr" style="font-size: 14px"><table style="width: 100%"><tbody><tr>' +
    '<td style="font-weight: bold">Colour</td>' +
    '<td><div style="border: 1px solid #777; text-align: center">{{U-COL}}</div></td>' +
    '</tr></tbody></table></div>';

  function written() {
    const rendered = render();
    rendered.group.get('body.layout')!.setValue('custom');
    rendered.group.get('body.customContent')!.setValue(FORM);
    rendered.fixture.detectChanges();
    const surface = rendered.host.querySelector('[data-custom-content] .sa-editor-surface') as HTMLElement;
    return { ...rendered, surface };
  }

  it('draws the form with its tables and styles', () => {
    const { surface } = written();
    expect(surface.innerHTML).toBe(FORM);
  });

  it('hands it back unchanged when the writer leaves the editor', () => {
    const { group, surface } = written();
    surface.dispatchEvent(new Event('blur'));
    expect(group.get('body.customContent')!.value).toBe(FORM);
  });

  it('still takes out a script and an event handler', () => {
    const { group, surface } = written();
    surface.innerHTML = '<p onclick="x()">ok</p><script>alert(1)</script>';
    surface.dispatchEvent(new Event('blur'));
    expect(group.get('body.customContent')!.value).toBe('<p>ok</p>');
  });
});

/** The body settings: the row line and the space under the header. */
describe('the report body settings', () => {
  it('offers the value box’s style and colour only once the box is on', () => {
    const { fixture, group, host } = render();
    expect(host.querySelector('[data-value-border]')).not.toBeNull();
    expect(host.querySelector('[data-value-border-options]')).toBeNull();

    group.get('body.valueBorder')!.setValue(true);
    fixture.detectChanges();
    expect(host.querySelector('[data-value-border-options]')).not.toBeNull();
  });

  it('offers the line’s style and colour only once the line is on', () => {
    const { fixture, group, host } = render();
    expect(host.querySelector('[data-row-border]')).not.toBeNull();
    expect(host.querySelector('[data-row-border-options]')).toBeNull();

    group.get('body.rowBorder')!.setValue(true);
    fixture.detectChanges();
    expect(host.querySelector('[data-row-border-options]')).not.toBeNull();
  });

  it('starts from the defaults: no line, 8px under the header', () => {
    const { group } = render();
    expect(group.get('body')!.value).toMatchObject({
      headerGap: 8,
      rowBorder: false,
      rowBorderStyle: 'solid',
      rowBorderColor: '#d1d5db',
    });
  });

  it('refuses a space outside 0–40 and a colour that is not #rrggbb', () => {
    const { group } = render();
    group.get('body.headerGap')!.setValue(41);
    group.get('body.rowBorderColor')!.setValue('red');
    expect(group.get('body.headerGap')!.valid).toBe(false);
    expect(group.get('body.rowBorderColor')!.valid).toBe(false);
  });

  it('offers the note switch, on by default', () => {
    const { group, host } = render();
    expect(host.querySelector('[data-show-comment]')).not.toBeNull();
    expect(group.get('body.showComment')!.value).toBe(true);
  });

  it('offers a section heading’s line style and colour only while the line has a width', () => {
    const { fixture, group, host } = render();
    expect(host.querySelector('[data-section-settings]')).not.toBeNull();
    // The default heading is lined, as it always printed.
    expect(host.querySelector('[data-section-border-options]')).not.toBeNull();

    // A typed number arrives as a string.
    group.get('body.sectionBorderWidth')!.setValue('0' as unknown as number);
    fixture.detectChanges();
    expect(host.querySelector('[data-section-border-options]')).toBeNull();

    group.get('body.sectionBorderWidth')!.setValue('3' as unknown as number);
    fixture.detectChanges();
    expect(host.querySelector('[data-section-border-options]')).not.toBeNull();
  });

  it('refuses a section heading the API would: size outside 0–24, line outside 0–6, a colour not #rrggbb', () => {
    const { group } = render();
    const invalid = (name: string, value: number | string) => {
      const control = (group.get('body') as FormGroup).controls[name];
      control.setValue(value);
      return control.invalid;
    };
    expect(invalid('sectionFontSize', 25)).toBe(true);
    expect(invalid('sectionFontSize', -1)).toBe(true);
    expect(invalid('sectionFontSize', 0)).toBe(false);
    expect(invalid('sectionBorderWidth', 7)).toBe(true);
    expect(invalid('sectionBorderWidth', 6)).toBe(false);
    expect(invalid('sectionColor', 'navy')).toBe(true);
    expect(invalid('sectionBorderColor', '#abc')).toBe(true);
  });

  it('sends the section heading’s numbers as numbers, and loads an older template with the look it always had', () => {
    const { body } = reportSettingsPayload({
      body: { sectionFontSize: '14' as unknown as number, sectionBorderWidth: '2' as unknown as number },
    });
    expect(body).toEqual({ sectionFontSize: 14, sectionBorderWidth: 2 });
    expect(reportSettingsValue({ body: { fontSize: 11 } }).body).toMatchObject({
      sectionFontSize: 0,
      sectionColor: '#000000',
      sectionBorderWidth: 1,
      sectionBorderStyle: 'solid',
      sectionBorderColor: '#cccccc',
    });
  });

  it('sends the space as a number, and loads a template saved before these settings with their defaults', () => {
    expect(reportSettingsPayload({ body: { headerGap: '12' as unknown as number } }).body.headerGap).toBe(12);
    expect(reportSettingsValue({ body: { fontSize: 11 } }).body).toMatchObject({
      fontSize: 11,
      headerGap: 8,
      rowBorder: false,
    });
  });
});

/**
 * The body settings, as cards.
 *
 * Twenty-odd settings under one another read as one wall, and the three
 * headings a report carries now each take italics and an underline of their
 * own — so each group gets a card, and the category's colour moves in beside
 * the rest of that same heading's styling.
 */
describe('the body settings panel', () => {
  const cards = (host: HTMLElement) =>
    Array.from(host.querySelectorAll('[data-card]')).map((card) => card.getAttribute('data-card'));

  it('lays the groups out as cards, one per thing on the page, in the order it prints', () => {
    const { host } = render();

    expect(cards(host)).toEqual([
      'table',
      'category',
      'subcategories',
      'test',
      'sections',
      'parameters',
      'signatures',
    ]);
    // The rules those cards replace are gone.
    expect(host.querySelector('hr')).toBeNull();
  });

  it('offers italics and an underline for each of the three headings, off by default', () => {
    const { group, host } = render();

    for (const field of [
      'testNameItalic',
      'testNameUnderline',
      'categoryNameItalic',
      'categoryNameUnderline',
      'sectionItalic',
      'sectionUnderline',
    ]) {
      expect(host.querySelector(`[formControlName="${field}"]`)).not.toBeNull();
      expect(group.get(`body.${field}`)!.value).toBe(false);
    }
  });

  it('keeps everything about the category in the category card', () => {
    const { host } = render();
    const card = (selector: string) => host.querySelector(selector)?.closest('[data-card]')?.getAttribute('data-card');

    for (const field of ['tableHeading', 'categoryNameColor', 'categoryNameItalic', 'categoryNameUnderline']) {
      expect(card('[formControlName="' + field + '"]')).toBe('category');
    }
    // …and each colour with the thing it paints.
    expect(card('[formControlName="headerBgColor"]')).toBe('table');
    expect(card('[formControlName="altRowColor"]')).toBe('parameters');
    expect(card('[formControlName="testNameFontSize"]')).toBe('test');
  });

  it('sends the new switches, and loads a template saved before them as plain headings', () => {
    expect(reportSettingsPayload({ body: { testNameItalic: true, sectionUnderline: true } }).body).toEqual({
      testNameItalic: true,
      sectionUnderline: true,
    });
    expect(reportSettingsValue({ body: { fontSize: 11 } }).body).toMatchObject({
      testNameItalic: false,
      testNameUnderline: false,
      categoryNameItalic: false,
      categoryNameUnderline: false,
      sectionItalic: false,
      sectionUnderline: false,
    });
  });
});

/** The patient section: its language, its frame, and where the barcode goes. */
describe('the patient block settings', () => {
  function renderPatient() {
    const rendered = render();
    rendered.fixture.componentRef.setInput('section', 'patient');
    rendered.fixture.detectChanges();
    return rendered;
  }

  it('starts from 12px, bold values, framed, the barcode in the visit number line', () => {
    const { group } = renderPatient();
    expect(group.get('body')!.value).toMatchObject({
      patientLabelFontSize: 12,
      patientValueFontSize: 12,
      patientValueBold: true,
      patientLanguage: 'report',
      patientBarcode: true,
      patientBarcodePlacement: 'value',
      patientBorder: true,
      patientBorderStyle: 'solid',
      patientBorderColor: '#d1d5db',
    });
  });

  it('offers the language, and the barcode’s place only while the barcode prints', () => {
    const { fixture, group, host } = renderPatient();
    expect(host.querySelector('[data-patient-language]')).not.toBeNull();
    expect(host.querySelector('[data-patient-barcode-placement]')).not.toBeNull();

    group.get('body.patientBarcode')!.setValue(false);
    fixture.detectChanges();
    expect(host.querySelector('[data-patient-barcode-placement]')).toBeNull();
  });

  it('offers the borders’ style and colour only once they are on — and the row line only without them', () => {
    const { fixture, group, host } = renderPatient();
    expect(host.querySelector('[data-patient-border]')).not.toBeNull();
    group.get('body.patientBorder')!.setValue(false);
    fixture.detectChanges();
    expect(host.querySelector('[data-patient-border-options]')).toBeNull();
    expect(host.querySelector('[data-patient-row-border]')).not.toBeNull();

    group.get('body.patientBorder')!.setValue(true);
    fixture.detectChanges();
    expect(host.querySelector('[data-patient-border-options]')).not.toBeNull();
    // A line under each row means nothing inside a bordered table: not offered with one.
    expect(host.querySelector('[data-patient-row-border]')).toBeNull();

    group.get('body.patientBorderColor')!.setValue('red');
    expect(group.get('body.patientBorderColor')!.valid).toBe(false);
  });

  it('fills a template saved without these settings from the defaults', () => {
    const value = reportSettingsValue({ body: { patientBarcode: true } } as never);
    expect(value.body).toMatchObject({ patientLanguage: 'report', patientBarcodePlacement: 'value', patientBorder: true });
  });

  it('keeps what a template chose over the defaults', () => {
    const value = reportSettingsValue({
      body: { patientBarcodePlacement: 'side', patientBorder: false, patientValueBold: false, patientValueFontSize: 0 },
    } as never);
    expect(value.body).toMatchObject({
      patientBarcodePlacement: 'side',
      patientBorder: false,
      patientValueBold: false,
      patientValueFontSize: 0,
    });
  });
});
