import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { RESULT_ENTRY_BACKEND, ResultEntryItem, ResultEntryModal } from '@lab-shared/results';
import { LocalizedPipe } from '@space/core-translate';
import { ModalService, ModalShell } from '@space/ui-modal';
import { Btn, Option, SaControl, Select, Selection, StatusChanger, Statuses } from '@space/ui';

import { TemplateTestsApi } from '../../data-access/catalogue-templates.api';
import { TemplateTestRow } from '../../data-access/catalogue-templates.models';
import {
  DEFAULT_SAMPLE_PATIENT,
  SAMPLE_AGE_UNITS,
  SampleAgeUnit,
  SamplePatient,
  trialEntryBackend,
} from './sample-patient';

export interface TryEntryData {
  test: Pick<TemplateTestRow, '_id' | 'name' | 'code'>;
}

/**
 * Try an analysis's result entry form, as a laboratory will see it.
 *
 * The operator picks a SAMPLE patient — a woman of 30, a newborn, a pregnancy in
 * its second trimester — and opens the laboratory's own form
 * (`ResultEntryModal`, `@lab-shared/results`) over the catalogue: the columns as
 * a laboratory composes them, the interval the laboratory's rule picks for that
 * patient, every flag, formula and entry check previewed as it is typed. Nothing
 * is saved; the form says so, and has no Save.
 *
 * This modal stays open under the form, so a second patient is one change and
 * one press away — which is the point: an interval written for women only shows
 * its gap when a man is tried.
 */
@Component({
  selector: 'app-try-entry-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Select,
    Option,
    Selection,
    StatusChanger,
    Btn,
    LocalizedPipe,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell size="md" [title]="t('portal.catalogue.tryEntry.title')"
        [subtitle]="test.name | localized">
        <p class="mb-4 text-sm text-ink-secondary">{{ t('portal.catalogue.tryEntry.hint') }}</p>

        <div class="grid gap-4">
          <status-changer [statuses]="genders()" [ngModel]="gender()" [ngModelOptions]="{ standalone: true }"
            (ngModelChange)="gender.set($event)" [label]="t('portal.catalogue.tryEntry.gender')"
            data-sample-gender></status-changer>

          <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
            <sa-control type="number" [ngModel]="age()" [ngModelOptions]="{ standalone: true }"
              (ngModelChange)="age.set(+$event || 0)" autocomplete="off"
              [label]="t('portal.catalogue.tryEntry.age')" data-sample-age></sa-control>
            <sa-select [ngModel]="ageUnit()" [ngModelOptions]="{ standalone: true }"
              (ngModelChange)="ageUnit.set($event)" [label]="t('portal.catalogue.tryEntry.unit')"
              data-sample-age-unit>
              @for (unit of units; track unit) {
                <sa-option [value]="unit" [label]="t('portal.catalogue.tryEntry.units.' + unit)"></sa-option>
              }
            </sa-select>
          </div>

          @if (gender() === 'female') {
            <sa-selection type="switch" [ngModel]="pregnant()" [ngModelOptions]="{ standalone: true }"
              (ngModelChange)="pregnant.set(!!$event)" data-sample-pregnant>
              {{ t('portal.catalogue.tryEntry.pregnant') }}
            </sa-selection>
            @if (pregnant()) {
              <sa-select [ngModel]="trimester()" [ngModelOptions]="{ standalone: true }"
                (ngModelChange)="trimester.set($event || null)" [label]="t('portal.catalogue.tryEntry.trimester')"
                data-sample-trimester>
                <sa-option [value]="null" [label]="t('portal.catalogue.tryEntry.trimesterAny')"></sa-option>
                @for (n of trimesters; track n) {
                  <sa-option [value]="n" [label]="t('portal.catalogue.tryEntry.trimesterN', { n })"></sa-option>
                }
              </sa-select>
            }
          }
        </div>

        <div modalFooter class="flex flex-wrap justify-end gap-2">
          <sa-btn variant="primary" icon="play" (clicked)="open()" data-try-entry-open>
            {{ t('portal.catalogue.tryEntry.open') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class TryEntryModal {
  private readonly modals = inject(ModalService);
  private readonly api = inject(TemplateTestsApi);
  private readonly transloco = inject(TranslocoService);

  protected readonly test = inject<TryEntryData>(DIALOG_DATA).test;
  protected readonly units = SAMPLE_AGE_UNITS;
  protected readonly trimesters = [1, 2, 3] as const;

  protected readonly gender = signal<SamplePatient['gender']>(DEFAULT_SAMPLE_PATIENT.gender);
  protected readonly age = signal(DEFAULT_SAMPLE_PATIENT.age);
  protected readonly ageUnit = signal<SampleAgeUnit>(DEFAULT_SAMPLE_PATIENT.ageUnit);
  protected readonly pregnant = signal(DEFAULT_SAMPLE_PATIENT.pregnant);
  protected readonly trimester = signal<SamplePatient['trimester']>(DEFAULT_SAMPLE_PATIENT.trimester);

  /** Built once: an input array made afresh on every pass repaints the buttons forever (zoneless). */
  protected readonly genders = computed<Statuses[]>(() => [
    { id: 'female', name: this.transloco.translate('portal.catalogue.tryEntry.female'), class: 'primary' },
    { id: 'male', name: this.transloco.translate('portal.catalogue.tryEntry.male'), class: 'primary' },
  ]);

  /** The patient as it stands — a man's pregnancy dropped, a trimester only with one. */
  protected readonly sample = computed<SamplePatient>(() => {
    const pregnant = this.gender() === 'female' && this.pregnant();
    return {
      gender: this.gender(),
      age: this.age(),
      ageUnit: this.ageUnit(),
      pregnant,
      trimester: pregnant ? this.trimester() : null,
    };
  });

  /** The laboratory's form over the catalogue, for this patient — on top of this one. */
  protected open(): void {
    const item: ResultEntryItem = { _id: this.test._id, test: { name: this.test.name } };
    this.modals.open(
      ResultEntryModal,
      {
        data: { item },
        providers: [{ provide: RESULT_ENTRY_BACKEND, useValue: trialEntryBackend(this.api, this.sample()) }],
      },
      'top',
    );
  }
}
