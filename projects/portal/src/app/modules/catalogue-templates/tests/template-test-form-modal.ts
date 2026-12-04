import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import {
  effect,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  WritableSignal,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormControl,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize, of, tap } from 'rxjs';
import {
  isLinked,
  moveItem,
  newSectionId,
  parameterFromTest,
  QuickParameterBlocker,
  QuickParameterPayload,
  quickParameterBlocker,
  sectionNameTaken,
  CLINICAL_QUESTIONS,
  ClinicalQuestionKey,
  TUBES,
  TubeCode,
} from '@lab-shared/catalogue';
import { ApiError } from '@space/core-http';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalService, ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Icon, Option, SaControl, Select, Selection, Tab, Tabs, TooltipDirective } from '@space/ui';
import {
  InterpretationRules,
  interpretationRuleGroup,
  interpretationRulesArray,
  interpretationRulesPayload,
  TestInterpretationRule,
} from '@lab-shared/reports';
import { LocalizedPipe } from '@space/core-translate';

import { LookupItem, LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { TemplateCategoriesApi, TemplateTestsApi } from '../data-access/catalogue-templates.api';
import {
  categoryOf,
  SAMPLE_TYPES,
  SampleType,
  TemplateMasterParameterRow,
  TemplateTestPayload,
  TemplateTestRow,
  TestSection,
} from '../data-access/catalogue-templates.models';
import { TemplateMasterParameterFormModal } from '../parameters/template-master-parameter-form-modal';
import { TemplateParametersModal } from './template-parameters-modal';

interface TestModalData {
  value: string;
}

/**
 * The test's sections, held OUTSIDE the form store: a FormArray filled after the
 * store captured its baseline reads as an unsaved change, and on an existing
 * test sections save on their own. `submit` reads this for a create.
 */
const TEMPLATE_TEST_SECTIONS = new InjectionToken<WritableSignal<TestSection[]>>(
  'TEMPLATE_TEST_SECTIONS',
);

/**
 * The test's interpretation rules, held outside the store for the same reason.
 * The editor writes the payload here as it is edited, and `submit` sends
 * whatever is here — null while nobody touched them, which leaves the rules the
 * test already has exactly as they are.
 */
const TEMPLATE_TEST_INTERPRETATIONS = new InjectionToken<
  WritableSignal<TestInterpretationRule[] | null>
>('TEMPLATE_TEST_INTERPRETATIONS');

/** One parameter row waiting for the test to be created. */
interface PendingRow {
  /** The master's id — null for a row still to be made from the test. */
  parameter: ObjectId | null;
  /** Set only for a row made from the test: sent by code, resolved server-side. */
  inline: QuickParameterPayload | null;
  name: string;
  code: string;
  required: boolean;
  visible: boolean;
  /** The section's `_id`, or `''` for none. */
  section: string;
}

interface TestFormValue {
  id: ObjectId | null;
  category: ObjectId;
  name: string;
  code: string;
  shortName: string;
  sampleType: SampleType;
  tubes: TubeCode[];
  clinicalQuestions: ClinicalQuestionKey[];
  sampleVolume: number | null;
  turnaroundTime: number | null;
  method: LocalizedText;
  description: LocalizedText;
  defaultPrice: number | null;
  order: number | null;
  reportComment: string;
  acceptsImages: boolean;
  isCulture: boolean;
  fullPage: boolean;
  isActive: boolean;
  parameters: PendingRow[];
}

/**
 * Create or edit a template test — and, on create, the parameters it links.
 *
 * On CREATE the form carries a parameters section with the same three ways to
 * add one a laboratory has on its own test form (both follow
 * `@lab-shared/catalogue`): link an existing master, define a new one, or
 * create one from this test. The rows ride along in the create body.
 *
 * On EDIT the parameters are no longer form data: `PATCH` on the test strips
 * them, deliberately, so an ordinary edit cannot replace a test's parameter
 * list wholesale. "Manage parameters" opens the link modal, where every change
 * saves as it happens.
 *
 * Sections — the headings a lab's report groups the parameters under — are
 * edited here on both paths. A new test sends them with the create, ids minted
 * here so each row can name its section; an existing test saves each change at
 * once, and the link modal places parameters under them.
 *
 * The category comes from `/lookup` rather than a full list: with the platform
 * catalogue loaded a plain fetch would be a thousand rows.
 */
@Component({
  selector: 'app-template-test-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Selection,
    Badge,
    Btn,
    Alert,
    LocalizedPipe,
    Tabs,
    Tab,
    Icon,
    TooltipDirective,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
    InterpretationRules,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="isNew ? t('portal.catalogue.tests.add') : t('portal.catalogue.tests.edit')"
        size="lg"
        variant="top"
      >
        <form appForm [formGroup]="form">
          <sa-tabs>
            <tab [label]="t('portal.catalogue.tests.tabs.details')">
              <div class="grid gap-4 pt-4">
                <div class="grid gap-4 sm:grid-cols-3">
                  <sa-control class="sm:col-span-2" formControlName="name" [required]="true"
                    [label]="t('portal.catalogue.fields.name')"></sa-control>
                  <!-- What a laboratory's tube label prints (CBC, CR, FBS); copied on import. -->
                  <sa-control formControlName="shortName" autocomplete="off"
                    [label]="t('portal.catalogue.tests.fields.shortName')"
                    [hint]="t('portal.catalogue.tests.fields.shortNameHint')"></sa-control>
                </div>

                <div class="grid gap-4 sm:grid-cols-2">
                  <sa-control formControlName="code" autocomplete="off" [required]="true"
                    [label]="t('portal.catalogue.fields.code')"
                    [hint]="t('portal.catalogue.fields.codeHint')"></sa-control>

                  <sa-select formControlName="category" [required]="true" [show_search]="true"
                    [label]="t('portal.catalogue.tests.fields.category')">
                    @for (category of categories(); track category._id) {
                      <sa-option [value]="category._id" [label]="category.label"></sa-option>
                    }
                  </sa-select>
                </div>

                @if (categoriesFailed()) {
                  <sa-alert color="error">{{ t('portal.catalogue.tests.categoriesFailed') }}</sa-alert>
                }

                <div class="grid gap-4 sm:grid-cols-2">
                  <sa-select formControlName="sampleType" [required]="true"
                    [label]="t('portal.catalogue.tests.fields.sampleType')">
                    @for (sample of sampleTypes; track sample) {
                      <sa-option [value]="sample" [label]="t('portal.catalogue.sampleType.' + sample)"></sa-option>
                    }
                  </sa-select>

                  <sa-select formControlName="tubes" [multiple]="true" [show_search]="true"
                    [label]="t('portal.catalogue.tests.fields.tubes')"
                    [hint]="t('portal.catalogue.tests.fields.tubesHint')">
                    @for (tube of tubes; track tube.code) {
                      <sa-option [value]="tube.code" [label]="tube.name | localized"></sa-option>
                    }
                  </sa-select>
                </div>

                <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <sa-control formControlName="defaultPrice" type="number" [min]="0"
                    [label]="t('portal.catalogue.tests.fields.defaultPrice')"></sa-control>
                  <sa-control formControlName="turnaroundTime" type="number" [min]="0"
                    [label]="t('portal.catalogue.tests.fields.turnaroundTime')"
                    [hint]="t('portal.catalogue.tests.fields.turnaroundHint')"></sa-control>
                  <sa-control formControlName="sampleVolume" type="number" [min]="0"
                    [label]="t('portal.catalogue.tests.fields.sampleVolume')"></sa-control>
                  <sa-control formControlName="order" type="number" [min]="0"
                    [label]="t('portal.catalogue.tests.fields.order')"
                    [hint]="t('portal.catalogue.tests.fields.orderHint')"></sa-control>
                </div>

                <!-- Copied to a laboratory on import: a urine sediment takes pictures with its result, a sugar does not. -->
                <div data-template-accepts-images>
                  <sa-selection type="switch" formControlName="acceptsImages">{{ t('portal.catalogue.tests.fields.acceptsImages') }}</sa-selection>
                  <p class="mt-1 text-xs text-ink-secondary">{{ t('portal.catalogue.tests.fields.acceptsImagesHint') }}</p>
                </div>

                <!-- Copied to a laboratory on import: a urine culture is entered and printed as one. -->
                <div data-template-is-culture>
                  <sa-selection type="switch" formControlName="isCulture">{{ t('portal.catalogue.tests.fields.isCulture') }}</sa-selection>
                  <p class="mt-1 text-xs text-ink-secondary">{{ t('portal.catalogue.tests.fields.isCultureHint') }}</p>
                </div>

                <!-- Copied to a laboratory on import: a blood count, a urine analysis prints on a page of its own. -->
                <div data-template-full-page>
                  <sa-selection type="switch" formControlName="fullPage">{{ t('portal.catalogue.tests.fields.fullPage') }}</sa-selection>
                  <p class="mt-1 text-xs text-ink-secondary">{{ t('portal.catalogue.tests.fields.fullPageHint') }}</p>
                </div>

                <!-- Copied to a laboratory on import: what its reception asks when the test is ordered. -->
                <sa-select formControlName="clinicalQuestions" [multiple]="true" [show_search]="true"
                  data-template-clinical-questions
                  [label]="t('portal.catalogue.tests.fields.clinicalQuestions')"
                  [hint]="t('portal.catalogue.tests.fields.clinicalQuestionsHint')">
                  @for (question of clinicalQuestions; track question.key) {
                    <sa-option [value]="question.key" [label]="question.label | localized"></sa-option>
                  }
                </sa-select>

                <div class="rounded-lg border border-edge p-3">
                  <sa-selection type="switch" formControlName="isActive">
                    <span class="text-sm text-ink">{{ t('portal.catalogue.fields.isActive') }}</span>
                  </sa-selection>
                  <p class="mt-1 text-xs text-ink-secondary">{{ t('portal.catalogue.fields.isActiveHint') }}</p>
                </div>

                @if (!isNew) {
                  <sa-alert color="neutral">{{ t('portal.catalogue.editNote') }}</sa-alert>
                }
              </div>
            </tab>

            <!-- What is said about the analysis: what it is, how it is run, the note it starts with. -->
            <tab [label]="t('portal.catalogue.tests.tabs.moreInfo')">
              <div class="grid gap-4 pt-4" data-template-more-info>
                <!-- What it measures and what it is for, in both languages; copied on import. -->
                <div formGroupName="description" class="grid gap-4 sm:grid-cols-2">
                  <sa-control type="textarea" [rows]="3" formControlName="ar" data-template-description-ar
                    [label]="t('portal.catalogue.tests.fields.descriptionAr')"></sa-control>
                  <sa-control type="textarea" [rows]="3" formControlName="en" data-template-description-en
                    [label]="t('portal.catalogue.tests.fields.descriptionEn')"></sa-control>
                </div>

                <div formGroupName="method" class="grid gap-4 sm:grid-cols-2">
                  <sa-control formControlName="ar" [label]="t('portal.catalogue.tests.fields.methodAr')"></sa-control>
                  <sa-control formControlName="en" [label]="t('portal.catalogue.tests.fields.methodEn')"></sa-control>
                </div>

                <!-- Copied to a laboratory on import, where result entry starts the note from it. -->
                <sa-control type="textarea" [rows]="3" formControlName="reportComment"
                  [label]="t('portal.catalogue.tests.fields.reportComment')"
                  [hint]="t('portal.catalogue.tests.fields.reportCommentHint')"></sa-control>
              </div>
            </tab>

            <!--
              What the analysis says of its own numbers, in a tab of its own —
              as on the laboratory's side. A screenful of rules has no business
              sitting between the price and the sections, and the badge says
              how many there are without opening it.
            -->
            <tab [label]="t('reportDesign.interpretations.title')" [badge]="interpretations.length">
              <div class="pt-4">
                <lab-interpretation-rules [rules]="interpretations" [codes]="interpretationCodes()"></lab-interpretation-rules>
              </div>
            </tab>

            <tab [label]="t('portal.catalogue.tests.tabs.parameters')">
              <div class="grid gap-4 pt-4">
                <!-- ----- sections: the headings a report groups the parameters under ----- -->
                <div class="grid gap-2 rounded-lg border border-edge p-3" data-test-sections>
                  <div>
                    <h4 class="text-sm font-medium text-ink">{{ t('portal.catalogue.tests.sections.title') }}</h4>
                    <p class="text-xs text-ink-secondary">{{ t('portal.catalogue.tests.sections.hint') }}</p>
                  </div>

                  <!--
                    Order is dragged. The handle is a real button and takes the
                    arrow keys too: a drag is the only thing a mouse can do, and
                    it must not become the only thing anyone can do. A section
                    being renamed or saved holds still.
                  -->
                  <div class="grid gap-2" cdkDropList (cdkDropListDropped)="dropSection($event)" data-section-list>
                    @for (section of sections(); track section._id; let s = $index) {
                      <!-- items-end: while renaming, the row holds a labelled field, and
                           buttons centred against it sit halfway up its label. -->
                      <div cdkDrag cdkDragLockAxis="y"
                        [cdkDragDisabled]="sectionsSaving() || renaming() === section._id"
                        class="flex flex-wrap items-end gap-2 rounded-lg bg-panel-secondary px-3 py-2">
                        @if (renaming() === section._id) {
                          <sa-control class="min-w-48 grow" [formControl]="renameTo"
                            [label]="t('portal.catalogue.tests.sections.name')"></sa-control>
                          <!-- Cancel first, then the one that commits. -->
                          <sa-btn [disabled]="sectionsSaving()" (clicked)="cancelRename()">{{ t('common.cancel') }}</sa-btn>
                          <sa-btn icon="check-mark" variant="primary" [loading]="sectionsSaving()"
                            (clicked)="rename(section)">{{ t('common.save') }}</sa-btn>
                        } @else {
                          <button type="button" cdkDragHandle data-section-handle
                            class="cursor-move rounded p-1 text-ink-secondary hover:bg-panel-secondary"
                            [disabled]="sectionsSaving()"
                            [saTooltip]="t('portal.catalogue.parameters.reorder')"
                            [attr.aria-label]="t('portal.catalogue.parameters.reorder')"
                            (keydown.arrowup)="moveSectionByKey(s, -1, $event)"
                            (keydown.arrowdown)="moveSectionByKey(s, 1, $event)">
                            <sa-icon icon="drag-drop-vertical" [size]="20"></sa-icon>
                          </button>
                          <span class="min-w-0 grow text-sm text-ink">{{ section.name }}</span>
                          <sa-btn variant="" icon="edit" [disabled]="sectionsSaving()"
                            [title]="t('portal.catalogue.tests.sections.rename')"
                            (clicked)="startRename(section)"></sa-btn>
                          <sa-btn variant="" color="error" icon="delete" [disabled]="sectionsSaving()"
                            [title]="t('portal.catalogue.tests.sections.remove')"
                            (clicked)="removeSection(section)"></sa-btn>
                        }
                      </div>
                    }
                  </div>

                  <div class="flex flex-wrap items-end gap-2">
                    <sa-control class="min-w-48 grow" [formControl]="newSection"
                      [label]="t('portal.catalogue.tests.sections.new')"
                      [placeholder]="t('portal.catalogue.tests.sections.placeholder')"></sa-control>
                    <sa-btn icon="plus" [disabled]="!newSection.value.trim()"
                      [loading]="sectionsSaving() && !renaming()" (clicked)="addSection()">
                      {{ t('portal.catalogue.tests.sections.add') }}
                    </sa-btn>
                  </div>

                  @if (sectionError(); as message) {
                    <sa-alert color="warning">{{ message }}</sa-alert>
                  }
                </div>

                <!-- ----- parameters ----- -->
                <div class="grid gap-3 rounded-lg border border-edge p-3">
                  <h4 class="text-sm font-medium text-ink">{{ t('portal.catalogue.tests.parametersTitle') }}</h4>

                  @if (isNew) {
                    <p class="text-xs text-ink-secondary">{{ t('portal.catalogue.tests.pendingHint') }}</p>

                    <!-- Link an existing master -->
                    <div class="flex flex-wrap items-end gap-2">
                      <!-- Searched on the SERVER: a lookup is capped at 50 rows
                           and the platform holds about a thousand masters. -->
                      <sa-select #picker api="catalogue-parameters" class="min-w-56 grow" [show_search]="true"
                        [server_search]="true"
                        [formControl]="pick" [label]="t('portal.catalogue.parameters.pickParameter')">
                        @for (option of picker.data(); track option._id) {
                          <sa-option [value]="option._id" [label]="option.label"></sa-option>
                        }
                      </sa-select>
                      <sa-btn variant="primary" color="success" icon="plus" [disabled]="!pick.value"
                        (clicked)="attach($any(picker.data()))">
                        {{ t('portal.catalogue.parameters.attach') }}
                      </sa-btn>
                      <sa-btn icon="plus" (clicked)="newMaster()">
                        {{ t('portal.catalogue.parameters.newParameter') }}
                      </sa-btn>
                    </div>

                    <!-- Create from this test -->
                    <div class="flex flex-wrap items-center gap-2 rounded-lg bg-panel-secondary px-3 py-2">
                      <sa-btn icon="flask" [disabled]="!!quickBlocker()" (clicked)="quickCreate()">
                        {{ t('portal.catalogue.parameters.quickCreate') }}
                      </sa-btn>
                      <span class="text-xs text-ink-secondary">
                        @switch (quickBlocker()) {
                          @case ('name') { {{ t('portal.catalogue.parameters.quickCreateNeedsName') }} }
                          @default { {{ t('portal.catalogue.parameters.quickCreateHint') }} }
                        }
                      </span>
                    </div>

                    @if (attachError(); as key) {
                      <sa-alert color="warning">{{ t(key) }}</sa-alert>
                    }

                    <div formArrayName="parameters" class="flex flex-col gap-2" cdkDropList
                      (cdkDropListDropped)="dropParameter($event)" data-parameter-list>
                      @for (group of parameters.controls; track group; let i = $index) {
                        <div [formGroupName]="i" cdkDrag cdkDragLockAxis="y"
                          class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-edge bg-panel px-3 py-2">
                          <button type="button" cdkDragHandle data-parameter-handle
                            class="cursor-move rounded p-1 text-ink-secondary hover:bg-panel-secondary"
                            [saTooltip]="t('portal.catalogue.parameters.reorder')"
                            [attr.aria-label]="t('portal.catalogue.parameters.reorder')"
                            (keydown.arrowup)="moveByKey(i, -1, $event)"
                            (keydown.arrowdown)="moveByKey(i, 1, $event)">
                            <sa-icon icon="drag-drop-vertical" [size]="20"></sa-icon>
                          </button>
                          <div class="min-w-0 grow">
                            <span class="block text-sm text-ink">{{ row(i).name | localized }}</span>
                            <span class="flex items-center gap-2 text-xs text-ink-secondary">
                              <span class="font-mono">{{ row(i).code }}</span>
                              @if (row(i).inline) {
                                <sa-badge color="primary">{{ t('portal.catalogue.parameters.pendingCreate') }}</sa-badge>
                              }
                            </span>
                          </div>
                          @if (sections().length) {
                            <sa-select class="w-48" formControlName="section"
                              [label]="t('portal.catalogue.tests.sections.pick')">
                              <sa-option value="" [label]="t('portal.catalogue.tests.sections.none')"></sa-option>
                              @for (section of sections(); track section._id) {
                                <sa-option [value]="section._id" [label]="section.name"></sa-option>
                              }
                            </sa-select>
                          }
                          <sa-selection type="switch" size="s" formControlName="required">
                            {{ t('portal.catalogue.parameters.required') }}
                          </sa-selection>
                          <sa-selection type="switch" size="s" formControlName="visible">
                            {{ t('portal.catalogue.parameters.visible') }}
                          </sa-selection>
                          <sa-btn variant="" color="error" icon="delete" (clicked)="remove(i)"></sa-btn>
                        </div>
                      } @empty {
                        <p class="text-xs text-ink-secondary">{{ t('portal.catalogue.parameters.empty') }}</p>
                      }
                    </div>
                  } @else {
                    <p class="text-xs text-ink-secondary">{{ t('portal.catalogue.tests.manageHint') }}</p>
                    <div>
                      <sa-btn icon="list" (clicked)="manageParameters()">
                        {{ t('portal.catalogue.tests.manageParameters') }}
                      </sa-btn>
                    </div>
                  }
                </div>
              </div>
            </tab>
          </sa-tabs>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    { provide: TEMPLATE_TEST_SECTIONS, useFactory: () => signal<TestSection[]>([]) },
    {
      provide: TEMPLATE_TEST_INTERPRETATIONS,
      useFactory: () => signal<TestInterpretationRule[] | null>(null),
    },
    provideFormStore<TemplateTestRow | null, TemplateTestRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          category: fb.control('', Validators.required),
          name: fb.control('', Validators.required),
          code: fb.control('', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]+$/)]),
          sampleType: fb.control<SampleType>('blood', Validators.required),
          tubes: fb.control<TubeCode[]>([]),
          clinicalQuestions: fb.control<ClinicalQuestionKey[]>([]),
          // What a laboratory's tube label prints; the server's limit is 16.
          shortName: fb.control('', Validators.maxLength(16)),
          sampleVolume: fb.control<number | null>(null),
          turnaroundTime: fb.control<number | null>(null),
          method: fb.group({ ar: fb.control(''), en: fb.control('') }),
          // What the analysis is and what it is for; copied to a laboratory on import.
          description: fb.group({ ar: fb.control(''), en: fb.control('') }),
          defaultPrice: fb.control<number | null>(null),
          order: fb.control<number | null>(0, Validators.min(0)),
          // Where result entry starts this test's note at an importing lab.
          reportComment: fb.control(''),
          // Its results take pictures at an importing lab (a urine sediment).
          acceptsImages: fb.control(false),
          isCulture: fb.control(false),
          fullPage: fb.control(false),
          isActive: fb.control(true),
          parameters: fb.array<FormGroup>([]),
        });
      },
      load: () => {
        const { value } = inject<TestModalData>(DIALOG_DATA);
        const sections = inject(TEMPLATE_TEST_SECTIONS);
        const rules = inject(TEMPLATE_TEST_INTERPRETATIONS);
        return value === 'new'
          ? of(null)
          : inject(TemplateTestsApi)
              .get(value)
              .pipe(
                tap((row) => {
                  sections.set(row?.sections ?? []);
                  rules.set(row?.interpretations ?? []);
                }),
              );
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              category: categoryOf(row.category)?._id ?? '',
              name: row.name,
              code: row.code,
              shortName: row.shortName ?? '',
              sampleType: row.sampleType,
              tubes: row.tubes ?? [],
              clinicalQuestions: row.clinicalQuestions ?? [],
              sampleVolume: row.sampleVolume ?? null,
              turnaroundTime: row.turnaroundTime ?? null,
              method: row.method ?? { ar: '', en: '' },
              description: { ar: row.description?.ar ?? '', en: row.description?.en ?? '' },
              defaultPrice: row.defaultPrice ?? null,
              order: row.order ?? 0,
              reportComment: row.reportComment ?? '',
              acceptsImages: row.acceptsImages === true,
              isCulture: row.isCulture === true,
              fullPage: row.fullPage === true,
              isActive: row.isActive !== false,
            }
          : {
              id: null,
              category: '',
              name: '',
              code: '',
              shortName: '',
              sampleType: 'blood',
              tubes: [],
              clinicalQuestions: [],
              sampleVolume: null,
              turnaroundTime: null,
              method: { ar: '', en: '' },
              description: { ar: '', en: '' },
              defaultPrice: null,
              order: 0,
              reportComment: '',
              acceptsImages: false,
              isCulture: false,
              fullPage: false,
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as TestFormValue;
        const api = inject(TemplateTestsApi);

        const blank = (x: unknown) => x === null || x === undefined || (x as string) === '';
        const num = (x: number | null) => (blank(x) ? undefined : Number(x));

        const body: TemplateTestPayload = {
          category: v.category,
          name: v.name,
          code: v.code.trim().toUpperCase(),
          // On every save: `''` is how one is cleared.
          shortName: (v.shortName ?? '').trim(),
          sampleType: v.sampleType,
          tubes: v.tubes ?? [],
          clinicalQuestions: v.clinicalQuestions ?? [],
          ...(num(v.sampleVolume) !== undefined ? { sampleVolume: num(v.sampleVolume) } : {}),
          ...(num(v.turnaroundTime) !== undefined ? { turnaroundTime: num(v.turnaroundTime) } : {}),
          ...(v.method?.ar || v.method?.en ? { method: v.method } : {}),
          // Both halves on every save: `''` is how one is cleared.
          description: { ar: (v.description?.ar ?? '').trim(), en: (v.description?.en ?? '').trim() },
          ...(num(v.defaultPrice) !== undefined ? { defaultPrice: num(v.defaultPrice) } : {}),
          order: num(v.order) ?? 0,
          reportComment: v.reportComment?.trim() ?? '',
          acceptsImages: v.acceptsImages === true,
          isCulture: v.isCulture === true,
          fullPage: v.fullPage === true,
          isActive: v.isActive,
        };

        // Only once the editor has produced rules: a save that never touched
        // them must not clear the ones the test already has.
        const rules = inject(TEMPLATE_TEST_INTERPRETATIONS)();
        if (rules) body.interpretations = rules;

        // Only a CREATE carries sections and parameters — PATCH strips the
        // parameters, and an existing test's sections saved as they changed.
        // Linked masters go by id, ones made from the test by code; order is the
        // order shown, each row under its section.
        if (!v.id) {
          const sections = inject(TEMPLATE_TEST_SECTIONS)();
          if (sections.length) body.sections = sections;
          if (v.parameters?.length) {
            body.parameters = v.parameters.map((row, order) => {
              const facts = {
                order,
                required: row.required,
                visible: row.visible,
                ...(row.section ? { section: row.section } : {}),
              };
              return row.parameter
                ? { parameter: row.parameter, ...facts }
                : { ...row.inline!, ...facts };
            });
          }
        }

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'portal.catalogue.tests.saved',
      embedded: true,
    }),
  ],
})
export class TemplateTestFormModal {
  /** The tube vocabulary, for the picker. */
  protected readonly tubes = TUBES;
  protected readonly clinicalQuestions = CLINICAL_QUESTIONS;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    TemplateTestRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<TestModalData>(DIALOG_DATA).value === 'new';
  protected readonly sampleTypes = SAMPLE_TYPES;

  private readonly categoriesApi = inject(TemplateCategoriesApi);
  private readonly api = inject(TemplateTestsApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly modals = inject(ModalService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly transloco = inject(TranslocoService);

  protected readonly categories = signal<LookupItem[]>([]);
  protected readonly categoriesFailed = signal(false);

  /** The master picked in the "link" picker, before it is added. */
  protected readonly pick = new FormControl<ObjectId | null>(null);
  protected readonly attachError = signal<string | null>(null);

  /**
   * The test's interpretation rules, as the editor edits them — built from the
   * load, and written back into the holder on every change.
   */
  protected readonly interpretations = interpretationRulesArray(inject(NonNullableFormBuilder));

  /** The codes a condition may name: whatever this test measures. */
  protected interpretationCodes(): { code: string; name: string }[] {
    return this.parameters.controls
      .map((row) => row.value as { code?: string; name?: string })
      .map((row) => ({ code: row.code ?? '', name: row.name ?? '' }))
      .filter((option) => option.code);
  }

  /** The test's sections, in print order — shared with `submit` through the holder. */
  protected readonly sections = inject(TEMPLATE_TEST_SECTIONS);
  protected readonly newSection = new FormControl('', { nonNullable: true });
  protected readonly renaming = signal<ObjectId | null>(null);
  protected readonly renameTo = new FormControl('', { nonNullable: true });
  protected readonly sectionsSaving = signal(false);
  protected readonly sectionError = signal<string | null>(null);

  protected get parameters(): FormArray<FormGroup> {
    return this.form.get('parameters') as FormArray<FormGroup>;
  }

  constructor() {
    // Rebuilt rather than patched: `patchValue` cannot grow a FormArray.
    const loaded = inject(TEMPLATE_TEST_INTERPRETATIONS);
    effect(() => {
      const rules = loaded();
      if (!rules || this.interpretations.dirty) return;
      this.interpretations.clear({ emitEvent: false });
      for (const rule of rules) {
        this.interpretations.push(interpretationRuleGroup(this.fb, rule), { emitEvent: false });
      }
    });
    this.interpretations.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => loaded.set(interpretationRulesPayload(this.interpretations)));

    this.categoriesApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => this.categories.set(items),
        error: () => this.categoriesFailed.set(true),
      });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  protected row(index: number): PendingRow {
    return this.parameters.at(index).getRawValue() as PendingRow;
  }

  private rows(): PendingRow[] {
    return this.parameters.controls.map((control) => control.getRawValue() as PendingRow);
  }

  private pushRow(row: PendingRow): void {
    this.attachError.set(null);
    // The shared duplicate rule: by id, or by code for a row not created yet.
    if (isLinked(this.rows(), { id: row.parameter, code: row.code }, (r) => ({ id: r.parameter, code: r.code }))) {
      this.attachError.set('portal.catalogue.parameters.alreadyAttached');
      return;
    }
    this.parameters.push(
      this.fb.group({
        parameter: this.fb.control<ObjectId | null>(row.parameter),
        inline: this.fb.control<QuickParameterPayload | null>(row.inline),
        name: this.fb.control<string>(row.name),
        code: this.fb.control(row.code),
        required: this.fb.control(row.required),
        visible: this.fb.control(row.visible),
        section: this.fb.control<string>(row.section),
      }),
    );
    this.parameters.markAsDirty();
  }

  protected attach(options: LookupItem[]): void {
    const id = this.pick.value;
    if (!id) return;
    const option = options.find((candidate) => candidate._id === id) as
      | (LookupItem & { name?: string; code?: string })
      | undefined;
    this.pushRow({
      parameter: id,
      inline: null,
      name: option?.name ?? option?.label ?? '',
      code: option?.code ?? '',
      required: false,
      visible: true,
      section: '',
    });
    this.pick.setValue(null);
  }

  /** Define a master; it joins the list as soon as it saves. */
  protected newMaster(): void {
    const ref = this.modals.open(TemplateMasterParameterFormModal, { data: { value: 'new' } }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      const row = saved as TemplateMasterParameterRow | undefined;
      if (!row?._id) return;
      this.pushRow({
        parameter: row._id,
        inline: null,
        name: row.name,
        code: row.code,
        required: false,
        visible: true,
        section: '',
      });
    });
  }

  /** What the test still needs before a master can be made from it. */
  protected quickBlocker(): QuickParameterBlocker | null {
    const { code, name } = this.form.getRawValue() as { code: string; name: string };
    return quickParameterBlocker({ code, name });
  }

  /** A master named after the test, taking its code — sent by code on create. */
  protected quickCreate(): void {
    const { code, name } = this.form.getRawValue() as { code: string; name: string };
    const payload = parameterFromTest({ code, name });
    if (!payload) return;
    this.pushRow({
      parameter: null,
      inline: payload,
      name: payload.name,
      code: payload.code,
      required: true,
      visible: true,
      section: '',
    });
  }

  /** Dragged somewhere new. A drop onto its own place is not a change. */
  protected dropParameter(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.move(event.previousIndex, event.currentIndex - event.previousIndex);
  }

  /** The arrow keys on a focused handle, for whoever is not using a mouse. */
  protected moveByKey(index: number, delta: -1 | 1, event: Event): void {
    event.preventDefault();
    this.move(index, delta);
  }

  protected move(index: number, delta: number): void {
    const reordered = moveItem(this.parameters.controls, index, delta);
    if (!reordered) return;
    this.parameters.clear({ emitEvent: false });
    for (const control of reordered) this.parameters.push(control, { emitEvent: false });
    this.parameters.markAsDirty();
  }

  protected remove(index: number): void {
    this.parameters.removeAt(index);
    this.parameters.markAsDirty();
  }

  // ----- sections -----------------------------------------------------------------

  protected addSection(): void {
    const name = this.newSection.value.trim();
    if (!name) return;
    if (sectionNameTaken(this.sections(), name)) {
      this.sectionError.set(this.transloco.translate('portal.catalogue.tests.sections.nameTaken'));
      return;
    }
    this.commitSections([...this.sections(), { _id: newSectionId(), name }], () =>
      this.newSection.setValue(''),
    );
  }

  protected startRename(section: TestSection): void {
    this.sectionError.set(null);
    this.renameTo.setValue(section.name);
    this.renaming.set(section._id);
  }

  protected cancelRename(): void {
    this.renaming.set(null);
  }

  protected rename(section: TestSection): void {
    const name = this.renameTo.value.trim();
    if (!name || name === section.name) {
      this.renaming.set(null);
      return;
    }
    if (sectionNameTaken(this.sections(), name, section._id)) {
      this.sectionError.set(this.transloco.translate('portal.catalogue.tests.sections.nameTaken'));
      return;
    }
    this.commitSections(
      this.sections().map((candidate) =>
        candidate._id === section._id ? { ...candidate, name } : candidate,
      ),
      () => this.renaming.set(null),
    );
  }

  protected moveSection(index: number, delta: number): void {
    const moved = moveItem(this.sections(), index, delta);
    if (moved) this.commitSections(moved);
  }

  /** Dragged somewhere new. A drop onto its own place is not a change. */
  protected dropSection(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.moveSection(event.previousIndex, event.currentIndex - event.previousIndex);
  }

  /** The arrow keys on a focused handle — a drag is the only thing a mouse can do. */
  protected moveSectionByKey(index: number, delta: -1 | 1, event: Event): void {
    // Or the modal itself scrolls under the press.
    event.preventDefault();
    if (this.sectionsSaving()) return;
    this.moveSection(index, delta);
  }

  /** Its parameters are ungrouped, not removed — the server does the same to links. */
  protected removeSection(section: TestSection): void {
    this.commitSections(
      this.sections().filter((candidate) => candidate._id !== section._id),
      () => {
        for (const control of this.parameters.controls) {
          if (control.get('section')?.value === section._id) {
            control.get('section')?.setValue('');
          }
        }
      },
    );
  }

  /** A new test keeps them for the create; an existing one saves them now. */
  private commitSections(next: TestSection[], done?: () => void): void {
    this.sectionError.set(null);
    const testId = (this.form.get('id')?.value as ObjectId | null) ?? null;
    if (!testId) {
      this.sections.set(next);
      done?.();
      return;
    }

    this.sectionsSaving.set(true);
    this.api
      .update(testId, { sections: next })
      .pipe(
        finalize(() => this.sectionsSaving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (row) => {
          this.sections.set(row?.sections ?? next);
          done?.();
        },
        error: (error: unknown) =>
          this.sectionError.set(
            error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
          ),
      });
  }

  /** On an existing test the links are edited live, in their own modal. */
  protected manageParameters(): void {
    const { id, name, code } = this.form.getRawValue() as {
      id: ObjectId | null;
      name: string;
      code: string;
    };
    if (!id) return;
    this.modals.open(TemplateParametersModal, { data: { testId: id, testName: name, testCode: code } }, 'top');
  }
}
