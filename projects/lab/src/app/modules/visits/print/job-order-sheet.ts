import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { tube as tubeByCode } from '@lab-shared/catalogue';
import { doctorTitle } from '@lab-shared/models';
import { code128Bars } from '@space/core-print';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';

import { LocalizedText } from '../../../core/models/lis.models';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { clinicalLines, recordedAnswers } from '../clinical-questions/clinical-summary';
import { patientAgeParts } from '../data-access/patient-age';
import { sampleGroups } from '../data-access/sample-groups';
import { VisitItem, VisitRow, isHeldForLater, visitPatient } from '../data-access/visits.models';
import { PrintLab } from './print-lab';

/** A name as the API populates it — `{ ar, en }` or a plain string. */
type Name = string | LocalizedText;
type Named = { name?: Name | null } | string | null | undefined;

const nameOf = (value: Named): Name | null => (value && typeof value === 'object' ? (value.name ?? null) : null);

/** Hours after `from`, as an ISO instant; null without both. */
function dueAt(from: string | undefined, hours: number | null | undefined): string | null {
  if (!from || !hours || hours <= 0) return null;
  const start = new Date(from).getTime();
  return Number.isNaN(start) ? null : new Date(start + hours * 3_600_000).toISOString();
}

/**
 * A visit's JOB ORDER — the sampling sheet that goes to the chair and the bench
 * with its tubes (the owner, 2026-12-02, after the sheet his previous system
 * printed: "one like that, with an enhanced UI").
 *
 *  - the laboratory (its name and logo — no number: the owner, 2026-12-03),
 *    the title, and the visit's barcode;
 *  - the visit and the patient: visit and patient numbers, name, contract,
 *    doctor, sex, date, age in years/months/days, birth date, phone, and what
 *    is still owed (to whoever handles money);
 *  - every test with its section and when its result is due, under the tube it
 *    is drawn into, with that tube's sample ID — the tube and its ID span the
 *    tests drawn into it;
 *  - the tubes each section needs, by cap colour — and beside them the samples
 *    POSTPONED (held at the save, drawn later), which have no tube today; with
 *    none postponed the sections take the whole width (the owner, 2026-12-03);
 *  - the visit's notes and what reception was told (the clinical questions);
 *  - who collected the samples, and lines to sign and date.
 *
 * No test codes (the owner: "no need for code in job order"). Printed on the
 * report's printer, on A4, with "page n of m" in the bottom margin.
 */
@Component({
  selector: 'app-job-order-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, LocalizedPipe, DatePipe, MoneyPipe],
  template: `
    <ng-container *transloco="let t">
      <article class="job" data-job-order>
        <!-- The laboratory · the title · the visit's barcode -->
        <header class="job__head">
          <div class="job__lab">
            @if (lab().logo; as logo) {
              <img [src]="logo" alt="" class="job__logo" />
            }
            <div class="job__lab-name">{{ lab().name }}</div>
          </div>
          <div class="job__title">
            <h1>{{ t('lis.visitPrint.jobOrder.title') }}</h1>
            @if (urgent()) {
              <span class="job__urgent" data-job-order-priority>{{ t('lis.priority.' + visit().priority) }}</span>
            }
          </div>
          <div class="job__ticket">
            @if (bars(); as symbol) {
              <svg class="job__barcode" [attr.viewBox]="'0 0 ' + symbol.width + ' 100'" preserveAspectRatio="none"
                shape-rendering="crispEdges" role="img" [attr.aria-label]="visit().code">
                @for (bar of symbol.bars; track $index) {
                  <rect [attr.x]="bar.x" y="0" [attr.width]="bar.width" height="100" fill="#000" />
                }
              </svg>
            }
            <div class="job__code" dir="ltr" data-job-order-code>{{ visit().code }}</div>
          </div>
        </header>

        <!-- The visit and the patient: label and value, two columns, as the sheet has always read. -->
        <section class="job__info" data-job-order-patient>
          <dl>
            <div><dt>{{ t('lis.visitPrint.jobOrder.visitNo') }}</dt><dd dir="ltr" class="job__start">{{ visit().code }}</dd></div>
            <div><dt>{{ t('lis.visitPrint.jobOrder.patientNo') }}</dt><dd dir="ltr" class="job__start">{{ patient()?.code || '—' }}</dd></div>
            <div><dt>{{ t('lis.visitPrint.jobOrder.patientName') }}</dt><dd class="job__name">{{ patient()?.name }}</dd></div>
            <div><dt>{{ t('lis.visitPrint.jobOrder.contract') }}</dt><dd>{{ (contract() | localized) || '—' }}</dd></div>
            <div><dt>{{ t('lis.visits.fields.doctor') }}</dt><dd>{{ doctor() || '—' }}</dd></div>
            <div><dt>{{ t('lis.visitPrint.jobOrder.sex') }}</dt><dd>{{ patient()?.gender ? t('lis.results.context.' + patient()!.gender) : '—' }}</dd></div>
          </dl>
          <dl>
            <div><dt>{{ t('lis.visitPrint.jobOrder.date') }}</dt><dd dir="ltr" class="job__start">{{ visit().createdAt | date: 'dd-MM-yyyy HH:mm' }}</dd></div>
            <div>
              <dt>{{ t('lis.visitPrint.jobOrder.age') }}</dt>
              <dd>
                @if (age(); as a) {
                  {{ t('lis.visitPrint.jobOrder.ageYmd', { y: a.y, m: a.m, d: a.d }) }}
                } @else { — }
              </dd>
            </div>
            <div><dt>{{ t('lis.visitPrint.jobOrder.birthDate') }}</dt><dd dir="ltr" class="job__start">{{ (patient()?.dateOfBirth | date: 'dd-MM-yyyy') || '—' }}</dd></div>
            <div><dt>{{ t('lis.visitPrint.phone') }}</dt><dd dir="ltr" class="job__start">{{ patient()?.phone || '—' }}</dd></div>
            @if (remaining() !== null) {
              <div>
                <dt>{{ t('lis.visitPrint.jobOrder.remaining') }}</dt>
                <dd [class.job__owed]="remaining()! > 0" data-job-order-remaining>{{ remaining() | money }}</dd>
              </div>
            }
            @if (branch(); as name) {
              <div><dt>{{ t('lis.visits.fields.branch') }}</dt><dd>{{ name | localized }}</dd></div>
            }
          </dl>
        </section>

        <!-- Every test, under the tube it is drawn into; the tube and its ID span its tests. -->
        <table class="job__tests">
          <colgroup>
            <col class="job__col-test" />
            <col class="job__col-group" />
            <col class="job__col-due" />
            <col class="job__col-tube" />
            <col class="job__col-id" />
          </colgroup>
          <thead>
            <tr>
              <th>{{ t('lis.visits.fields.test') }}</th>
              <th>{{ t('lis.visitPrint.jobOrder.group') }}</th>
              <th>{{ t('lis.visitPrint.jobOrder.resultDate') }}</th>
              <th>{{ t('lis.visitPrint.jobOrder.sample') }}</th>
              <th>{{ t('lis.visitPrint.jobOrder.sampleId') }}</th>
            </tr>
          </thead>
          @for (group of groups(); track group.key) {
            <tbody class="job__group-body">
              @for (row of group.rows; track row.item._id; let first = $first) {
                <tr data-job-order-test>
                  <td class="job__test-name">
                    {{ row.item.test.name | localized }}
                    <!-- What its tube's label calls it, where that is not the name. -->
                    @if (row.item.test.shortName && row.item.test.shortName !== row.item.test.name) {
                      <span dir="ltr" data-job-order-short>({{ row.item.test.shortName }})</span>
                    }
                  </td>
                  <td>{{ (row.category | localized) || '—' }}</td>
                  <td dir="ltr" class="job__start job__nowrap">{{ (row.due | date: 'dd-MM-yyyy HH:mm') || '—' }}</td>
                  @if (first) {
                    <td class="job__tube-cell" [attr.rowspan]="group.rows.length" data-job-order-tube>
                      <span class="job__cap" [style.background-color]="group.color" aria-hidden="true"></span>
                      @if (group.tubeName; as name) {
                        {{ name | localized }}
                      } @else {
                        {{ t('lis.sampleType.' + group.sampleType) }}
                      }
                    </td>
                    <td class="job__id-cell" [attr.rowspan]="group.rows.length" data-job-order-sample-id>
                      @if (group.idBars; as symbol) {
                        <svg class="job__id-bars" [attr.viewBox]="'0 0 ' + symbol.width + ' 100'" preserveAspectRatio="none"
                          shape-rendering="crispEdges" aria-hidden="true">
                          @for (bar of symbol.bars; track $index) {
                            <rect [attr.x]="bar.x" y="0" [attr.width]="bar.width" height="100" fill="#000" />
                          }
                        </svg>
                      }
                      <span dir="ltr" class="job__mono">{{ group.sampleId }}</span>
                    </td>
                  }
                </tr>
              }
            </tbody>
          }
        </table>

        <!-- What each section draws, by cap colour — and the postponed samples beside it, when there are any. -->
        <div class="job__below" [class.job__below--split]="held().length > 0" data-job-order-below>
        <table class="job__sections" data-job-order-sections>
          <thead>
            <tr>
              <th>{{ t('lis.visitPrint.jobOrder.group') }}</th>
              <th>{{ t('lis.visitPrint.jobOrder.tubes') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (section of sections(); track section.key) {
              <tr>
                <td class="job__section-name">{{ (section.name | localized) || t('lis.visitPrint.jobOrder.noGroup') }}</td>
                <td>
                  <span class="job__chips">
                    @for (tube of section.tubes; track tube.key) {
                      <span class="job__chip" data-job-order-section-tube>
                        <span class="job__cap" [style.background-color]="tube.color" aria-hidden="true"></span>
                        @if (tube.name; as name) {
                          {{ name | localized }}
                        } @else {
                          {{ t('lis.sampleType.' + tube.sampleType) }}
                        }
                      </span>
                    }
                  </span>
                </td>
              </tr>
            }
          </tbody>
        </table>

        @if (held().length) {
          <table class="job__held" data-job-order-held>
            <thead>
              <tr>
                <th>{{ t('lis.visitPrint.jobOrder.held') }}</th>
                <th>{{ t('lis.visitPrint.jobOrder.sample') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (row of held(); track row.item._id) {
                <tr data-job-order-held-test>
                  <td class="job__test-name">
                    {{ row.item.test.name | localized }}
                    @if (row.item.test.shortName && row.item.test.shortName !== row.item.test.name) {
                      <span dir="ltr">({{ row.item.test.shortName }})</span>
                    }
                  </td>
                  <td>
                    <span class="job__cap" [style.background-color]="row.color" aria-hidden="true"></span>
                    @if (row.tubeName; as name) {
                      {{ name | localized }}
                    } @else {
                      {{ t('lis.sampleType.' + row.sampleType) }}
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
        </div>

        @if (visit().notes || clinical().length) {
          <section class="job__comments" data-job-order-comments>
            <div class="job__label">{{ t('lis.visitPrint.jobOrder.comments') }}</div>
            @if (visit().notes; as notes) {
              <p class="job__notes">{{ notes }}</p>
            }
            @if (clinical().length) {
              <div class="job__answers" data-job-order-clinical>
                @for (line of clinical(); track line.key) {
                  <div class="job__answer">
                    <span>{{ line.question | localized }}</span>
                    <strong>
                      @if (line.answer) { {{ t('form.' + line.answer) }} }
                      @if (line.detail; as detail) { {{ detail | localized }} }
                    </strong>
                  </div>
                }
              </div>
            }
          </section>
        }

        @if (collected().by || visit().homeCollection) {
          <p class="job__collected" data-job-order-collected>
            @if (collected().by; as name) {
              {{ t('lis.visitPrint.jobOrder.collectedByName', { name: name }) }}
            }
            @if (visit().homeCollection) {
              <span class="job__home">{{ t('lis.visitPrint.jobOrder.homeVisit') }}</span>
            }
          </p>
        }

        <!-- Signed and dated by hand; the date is filled where the samples were already drawn. -->
        <section class="job__signatures">
          <div class="job__sign">
            <span>{{ t('lis.visitPrint.jobOrder.collectedReviewedBy') }}</span>
            <span class="job__sign-line"></span>
          </div>
          <div class="job__sign">
            <span>{{ t('lis.visitPrint.jobOrder.collectedDate') }}</span>
            <span class="job__sign-line" dir="ltr">{{ collected().at | date: 'dd-MM-yyyy HH:mm' }}</span>
          </div>
        </section>

        <footer class="job__foot">
          <span>
            {{ t('lis.visitPrint.jobOrder.printedBy') }}
            <strong>{{ printedBy() || '—' }}</strong>
          </span>
          <span>{{ t('lis.visitPrint.testsCount', { count: items().length }) }}</span>
          <span>
            {{ t('lis.visitPrint.jobOrder.printedDate') }}
            <strong dir="ltr">{{ printedAt | date: 'dd-MM-yyyy HH:mm' }}</strong>
          </span>
        </footer>
      </article>
    </ng-container>
  `,
  styles: `
    /* Kept tight (the owner, 2026-12-03): a visit's sheet should fit one page. */
    .job { color: #000; font-size: 9.5pt; line-height: 1.25; display: grid; gap: 2.2mm; }
    .job__start { text-align: start; }
    .job__nowrap { white-space: nowrap; }
    .job__mono { font-family: ui-monospace, monospace; font-weight: 700; letter-spacing: 0.3mm; }

    .job__head { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 3mm; padding-bottom: 1.8mm; border-bottom: 0.5mm solid #000; }
    .job__lab { display: flex; align-items: center; gap: 3mm; min-width: 0; }
    .job__logo { max-height: 12mm; max-width: 24mm; object-fit: contain; }
    .job__lab-name { font-size: 12pt; font-weight: 800; line-height: 1.15; }
    .job__title { display: grid; justify-items: center; gap: 0.6mm; }
    .job__title h1 { margin: 0; font-size: 14pt; font-weight: 800; letter-spacing: 0.4mm; padding: 0.4mm 5mm; border-block: 0.45mm solid #000; }
    .job__urgent { background: #000; color: #fff; border-radius: 10mm; padding: 0.2mm 3mm; font-size: 8.5pt; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .job__ticket { justify-self: end; display: grid; justify-items: center; gap: 0.4mm; }
    .job__barcode { display: block; width: 45mm; height: 9mm; }
    .job__code { font-family: ui-monospace, monospace; font-size: 10pt; font-weight: 700; letter-spacing: 0.6mm; }

    .job__info { display: grid; grid-template-columns: 1fr 1fr; gap: 0 6mm; border: 0.3mm solid #000; border-radius: 1.5mm; padding: 1.4mm 3mm; }
    .job__info dl { margin: 0; display: grid; gap: 0.4mm; }
    .job__info dl div { display: grid; grid-template-columns: 24mm 1fr; align-items: baseline; gap: 1.5mm; }
    .job__info dt { color: #444; font-size: 8.5pt; }
    .job__info dt::after { content: ':'; margin-inline-start: 0.5mm; }
    .job__info dd { margin: 0; font-weight: 700; min-width: 0; overflow-wrap: anywhere; }
    .job__info .job__name { font-size: 10.5pt; }
    .job__owed { text-decoration: underline; }

    .job__tests, .job__sections, .job__held { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .job__col-test { width: 32%; }
    .job__col-group { width: 15%; }
    .job__col-due { width: 18%; }
    .job__col-tube { width: 17%; }
    .job__tests th, .job__sections th, .job__held th { background: #e6e6e6; border: 0.3mm solid #555; text-align: start; padding: 0.8mm 1.6mm; font-size: 9pt; font-weight: 800; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .job__tests td, .job__sections td, .job__held td { border: 0.25mm solid #777; padding: 0.5mm 1.6mm; vertical-align: middle; }
    .job__group-body { break-inside: avoid-page; }
    .job__group-body tr:first-child td { border-top: 0.4mm solid #000; }
    .job__test-name { font-weight: 600; overflow-wrap: anywhere; }
    .job__tube-cell { font-weight: 700; vertical-align: top !important; }
    .job__id-cell { vertical-align: top !important; }
    .job__id-bars { display: block; width: 100%; max-width: 32mm; height: 5mm; margin-bottom: 0.3mm; }
    .job__cap { display: inline-block; width: 2.6mm; height: 2.6mm; border-radius: 50%; border: 0.25mm solid #000; margin-inline-end: 1.5mm; vertical-align: -0.3mm; -webkit-print-color-adjust: exact; print-color-adjust: exact; }

    .job__below { display: grid; gap: 3mm; align-items: start; break-inside: avoid; }
    .job__below--split { grid-template-columns: 1fr 1fr; }
    .job__sections .job__section-name { width: 30%; font-weight: 700; }
    .job__held td:last-child { width: 40%; }
    .job__chips { display: flex; flex-wrap: wrap; gap: 0.5mm 3mm; }
    .job__chip { white-space: nowrap; }

    .job__label { font-size: 9.5pt; font-weight: 800; }
    .job__comments { display: grid; gap: 0.8mm; border-top: 0.3mm solid #000; padding-top: 1.2mm; }
    .job__notes { margin: 0; white-space: pre-line; }
    .job__answers { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5mm 6mm; }
    .job__answer { display: flex; justify-content: space-between; gap: 3mm; border-bottom: 0.2mm dotted #888; padding-bottom: 0.3mm; font-size: 9pt; }

    .job__collected { margin: 0; font-size: 9.5pt; display: flex; flex-wrap: wrap; align-items: center; gap: 3mm; }
    .job__home { border: 0.3mm solid #000; border-radius: 10mm; padding: 0.3mm 3mm; font-size: 9pt; font-weight: 700; }

    .job__signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; padding-top: 1.5mm; break-inside: avoid; }
    .job__sign { display: flex; align-items: flex-end; gap: 2mm; font-weight: 700; }
    .job__sign-line { flex: 1; border-bottom: 0.3mm dotted #000; min-height: 5mm; font-weight: 400; text-align: center; }

    .job__foot { display: flex; justify-content: space-between; gap: 4mm; font-size: 8.5pt; border-top: 0.5mm solid #000; padding-top: 1.2mm; }
  `,
})
export class JobOrderSheet {
  readonly visit = input.required<VisitRow>();
  readonly items = input.required<readonly VisitItem[]>();
  readonly lab = input.required<PrintLab>();
  /** The signed-in person's name — "printed by". */
  readonly printedBy = input<string | null>(null);
  /** Whether "remaining" prints: only for whoever may see the money. */
  readonly showMoney = input(false);
  /** The laboratory draws one tube per main section (`tubePerSection`). */
  readonly bySection = input(false);

  private readonly langService = inject(LangService);

  protected readonly printedAt = new Date();
  protected readonly patient = computed(() => visitPatient(this.visit()));
  protected readonly age = computed(() => patientAgeParts(this.patient()?.dateOfBirth));
  protected readonly bars = computed(() => code128Bars(this.visit().code));
  protected readonly clinical = computed(() => clinicalLines(recordedAnswers(this.visit())));
  protected readonly urgent = computed(() => this.visit().priority !== 'normal');

  /** The insurance company the visit is billed to, else its price list. */
  protected readonly contract = computed(() => {
    const visit = this.visit() as VisitRow & { priceList?: Named };
    return nameOf(visit.insuranceCompany as Named) ?? nameOf(visit.priceList) ?? null;
  });

  protected readonly remaining = computed(() => {
    const invoice = this.visit().invoice;
    if (!this.showMoney() || !invoice || typeof invoice === 'string') return null;
    return typeof invoice.remainingAmount === 'number' ? invoice.remainingAmount : null;
  });

  /**
   * Each tube with its tests (section and due time), its cap colour and its
   * sample ID — the tubes drawn today: a postponed test is listed in `held`.
   */
  protected readonly groups = computed(() => {
    const visit = this.visit();
    const today = this.items().filter((item) => !isHeldForLater(item));
    return sampleGroups(today, visit.code, { bySection: this.bySection() }).map((group) => {
      const tube = tubeByCode(group.tube);
      // The tube's own ID once drawn; before, the visit's code — the whole visit.
      const sampleId = group.sampleId ?? visit.code;
      return {
        ...group,
        color: tube?.color ?? '#fff',
        tubeName: tube?.name ?? null,
        sampleId,
        idBars: code128Bars(sampleId),
        rows: group.items.map((item) => ({
          item,
          category: nameOf(item.test.category as Named),
          due: dueAt(visit.createdAt, item.test.turnaroundTime),
        })),
      };
    });
  });

  /**
   * The tests postponed at the save — their sample is drawn on a later day —
   * each with the tube it will need.
   */
  protected readonly held = computed(() =>
    sampleGroups(this.items().filter(isHeldForLater), this.visit().code, { bySection: this.bySection() }).flatMap((group) => {
      const tube = tubeByCode(group.tube);
      return group.items.map((item) => ({
        item,
        color: tube?.color ?? '#fff',
        tubeName: tube?.name ?? null,
        sampleType: group.sampleType,
      }));
    }),
  );

  /** What each section draws today: its tubes, each once. */
  protected readonly sections = computed(() => {
    const sections = new Map<string, { key: string; name: Name | null; tubes: Map<string, { key: string; name: Name | null; color: string; sampleType: string }> }>();
    for (const group of this.groups()) {
      for (const row of group.rows) {
        const key = row.category ? JSON.stringify(row.category) : '';
        const section = sections.get(key) ?? { key, name: row.category, tubes: new Map() };
        section.tubes.set(group.key, { key: group.key, name: group.tubeName, color: group.color, sampleType: group.sampleType });
        sections.set(key, section);
      }
    }
    return [...sections.values()].map((section) => ({ ...section, tubes: [...section.tubes.values()] }));
  });

  /** Who drew the samples and when — the first tube drawn; nobody while none is. */
  protected readonly collected = computed(() => {
    const drawn = this.items()
      .filter((item) => item.sample?.collectedAt)
      .sort((a, b) => String(a.sample!.collectedAt).localeCompare(String(b.sample!.collectedAt)));
    const first = drawn[0]?.sample;
    const by = first?.collectedBy && typeof first.collectedBy === 'object' ? first.collectedBy : null;
    const lang = this.langService.lang() as 'ar' | 'en';
    const name = by ? (by.name ? localize(by.name, lang) : '') || by.username || null : null;
    return { by: name, at: first?.collectedAt ?? null };
  });

  /** Its listed doctor, else an older visit's free text — with «ا.د» where it has no title (`doctorTitle`). */
  protected readonly doctor = computed(() => {
    const visit = this.visit();
    const doctor = visit.doctor;
    const name =
      doctor && typeof doctor !== 'string'
        ? doctor.name
        : visit.referringDoctor
          ? localize(visit.referringDoctor, this.langService.lang() as 'ar' | 'en')
          : '';
    return doctorTitle(name) || null;
  });
  protected readonly branch = computed(() => {
    const branch = this.visit().branch;
    return branch && typeof branch !== 'string' ? branch.name : null;
  });

}
