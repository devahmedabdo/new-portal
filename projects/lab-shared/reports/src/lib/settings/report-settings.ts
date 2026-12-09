import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { ColorPicker, Editor, Option, SaControl, Select, Selection } from '@space/ui';

import {
  REPORT_ALIGNS,
  REPORT_BARCODE_PLACEMENTS,
  REPORT_BODY_LAYOUTS,
  REPORT_BORDER_STYLES,
  REPORT_ORIENTATIONS,
  REPORT_PAPER_SIZES,
  REPORT_PATIENT_LANGUAGES,
  REPORT_TABLE_HEADINGS,
  ReportCultureLayout,
} from '../report-design.models';
import { cleanReportHtml } from '../sheet/report-html';

/**
 * The template half of a report design, as form sections: `body` (columns,
 * signatures, font, table colours), `page` (paper, margins, pages, printing) or
 * `patient` (the patient and visit block, which prints with the letterhead).
 *
 * Rendered by the dashboard's template designer and the portal's design screen,
 * each inside a tab of its own — which is why it is sections and not its own
 * tabs. It binds to a group holding `body`, `page` and `print`
 * (`reportSettingsControls()`).
 */
@Component({
  selector: 'lab-report-settings',
  templateUrl: './report-settings.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, SaControl, Select, Option, Selection, ColorPicker, Editor],
})
export class ReportSettings implements OnInit {
  readonly group = input.required<FormGroup>();
  readonly section = input<'body' | 'page' | 'patient'>('body');

  protected readonly paperSizes = REPORT_PAPER_SIZES;
  protected readonly orientations = REPORT_ORIENTATIONS;
  protected readonly borderStyles = REPORT_BORDER_STYLES;
  protected readonly patientLanguages = REPORT_PATIENT_LANGUAGES;
  protected readonly barcodePlacements = REPORT_BARCODE_PLACEMENTS;
  protected readonly aligns = REPORT_ALIGNS;
  protected readonly tableHeadings = REPORT_TABLE_HEADINGS;
  protected readonly layouts = REPORT_BODY_LAYOUTS;
  /**
   * What a written report may name. Listed on the screen that writes it: a
   * template is typed by a laboratory, and a placeholder nobody can look up is
   * a placeholder nobody uses.
   */
  protected readonly contentTokens = [
    '{{CODE}}',
    '{{CODE.unit}}',
    '{{CODE.range}}',
    '{{CODE.flag}}',
    '{{CODE.name}}',
    '{{CODE.colored}}',
    '{{#CODE}} … {{/CODE}}',
    '{{test.name}}',
    '{{patient.name}}',
    '{{patient.age}}',
    '{{patient.sex}}',
    '{{visit.code}}',
    '{{visit.date}}',
    '{{image}}',
    '{{image.2}}',
    '{{images}}',
    '{{histogram.wbc}}',
    '{{histogram.rbc}}',
    '{{histogram.plt}}',
    '{{histograms}}',
    '{{culture}}',
    '{{culture.growth}}',
    '{{culture.organisms}}',
  ];

  /**
   * The written report's editor cleans with the PRINT's own rules, not the
   * editor's default allowlist — which keeps text, lists and links only, so a
   * form pasted into its source view came back as bare lines of text. What the
   * editor keeps is then exactly what the page prints.
   */
  protected readonly cleanReportHtml = cleanReportHtml;

  /** How a culture's sensitivities print — see `ReportCultureLayout`. */
  protected readonly cultureLayouts: readonly ReportCultureLayout[] = ['panels', 'table', 'lists'];

  private readonly destroyRef = inject(DestroyRef);
  /** Repaints this OnPush view as the form changes, for the switches that reveal others. */
  private readonly version = signal(0);

  protected readonly print = computed(() => {
    this.version();
    return (this.group().get('print')?.value ?? {}) as { hideHeader?: boolean; hideFooter?: boolean };
  });

  protected readonly body = computed(() => {
    this.version();
    return (this.group().get('body')?.value ?? {}) as {
      layout?: string;
      cultureLayout?: string;
      rowBorder?: boolean;
      valueBorder?: boolean;
      patientRowBorder?: boolean;
      patientBarcode?: boolean;
      patientBorder?: boolean;
      subCategoryBorderWidth?: number | string;
      sectionBorderWidth?: number | string;
    };
  });

  /** A section heading has a line under it — its style and colour are worth offering. A typed number is a string. */
  protected readonly sectionLined = computed(() => Number(this.body().sectionBorderWidth ?? 0) > 0);
  protected readonly subCategoryLined = computed(
    () => Number(this.body().subCategoryBorderWidth ?? 0) > 0,
  );

  ngOnInit(): void {
    this.group()
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.version.update((value) => value + 1));
  }

  protected sub(name: 'body' | 'page' | 'print'): FormGroup {
    return this.group().get(name) as FormGroup;
  }
}
