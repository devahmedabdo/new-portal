import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ClinicalAnswer, questionsAsked } from '@space/core-lab-catalogue';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { ClinicalQuestions } from './clinical-questions';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

@Component({
  imports: [ReactiveFormsModule, ClinicalQuestions],
  template: `<app-clinical-questions [formControl]="control" [questions]="questions()"></app-clinical-questions>`,
})
class Host {
  readonly control = new FormControl<ClinicalAnswer[]>([], { nonNullable: true });
  readonly questions = signal(questionsAsked([['fasting', 'anticoagulant', 'biotin', 'lastDoseHours']]));
}

async function render() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
    ] as never[],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();

  const host = fixture.nativeElement as HTMLElement;
  const row = (key: string) => host.querySelector<HTMLElement>(`[data-clinical-question="${key}"]`);
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { fixture, host, row, settle, control: fixture.componentInstance.control };
}

/** The clinical card: a switch per question, its follow-up once it is yes, and the answers as the control's value. */
describe('the clinical questions card', () => {
  it('draws a switch per yes/no question, a number field for a number, and no follow-up yet', async () => {
    const { host, row } = await render();

    expect([...host.querySelectorAll('[data-clinical-question]')].map((el) => el.getAttribute('data-clinical-question'))).toEqual([
      'fasting',
      'anticoagulant',
      'biotin',
      'lastDoseHours',
    ]);
    expect(row('fasting')?.querySelector('sa-selection')).not.toBeNull();
    expect(row('lastDoseHours')?.querySelector('sa-control')).not.toBeNull();
    expect(host.querySelector('[data-clinical-detail]')).toBeNull();
  });

  it('shows what was written into it — the follow-up of a yes included', async () => {
    const { control, row, settle } = await render();

    control.setValue([
      { key: 'fasting', value: true, detail: 10 },
      { key: 'anticoagulant', value: true, detail: 'warfarin' },
    ]);
    await settle();

    expect(row('fasting')?.querySelector('sa-control[data-clinical-detail]')).not.toBeNull();
    expect(row('anticoagulant')?.querySelector('sa-select[data-clinical-detail]')).not.toBeNull();
    expect(row('biotin')?.querySelector('[data-clinical-detail]')).toBeNull();
    // Writing in is not an edit.
    expect(control.dirty).toBe(false);
  });

  it('reports a switch turned on as a yes, and keeps an answer while its question is not shown', async () => {
    const { fixture, control, row, settle } = await render();

    row('biotin')!.querySelector<HTMLInputElement>('input')!.click();
    await settle();
    expect(control.value).toEqual([{ key: 'biotin', value: true }]);
    expect(control.dirty).toBe(true);

    // Its test taken off, then put back: the answer is still there.
    fixture.componentInstance.questions.set(questionsAsked([['fasting']]));
    await settle();
    expect(row('biotin')).toBeNull();
    fixture.componentInstance.questions.set(questionsAsked([['fasting', 'biotin']]));
    await settle();
    expect(row('biotin')!.querySelector<HTMLInputElement>('input')!.checked).toBe(true);
  });

  it('follows the control being disabled', async () => {
    const { control, row, settle } = await render();
    control.disable();
    await settle();
    expect(row('fasting')!.querySelector<HTMLInputElement>('input')!.disabled).toBe(true);
  });
});
