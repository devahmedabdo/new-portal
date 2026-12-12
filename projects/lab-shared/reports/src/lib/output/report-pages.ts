import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert } from '@space/ui';

import {
  Letterhead,
  PAGE_NUMBER_LABELS,
  PX_PER_MM,
  ReportLanguage,
  ReportTemplateConfig,
  VisitReport,
  completeTemplate,
  paperSizeMm,
} from '../report-design.models';
import { ReportSheet } from '../sheet/report-sheet';
import { drawReportPages } from './report-page-draw';

/**
 * A report as its PAGES — each one the paper's size, its letterhead's header at
 * the top and its footer at the foot, holding the results that page holds — so
 * what is previewed is what is printed or exported, page by page.
 *
 * The sheet is drawn once, hidden, at the width of the page's content box
 * (`ReportSheet` with `paged`), measured, and cut where the output cuts it
 * (`planReportPages`): in `pdf`, by the PDF export's own planner; in `print`,
 * by the browser's rules, with the print settings applied — the lab's paper,
 * page numbers in the bottom margin. Each page then shows windows onto copies
 * of that one sheet (`drawReportPages`): the head, its slice of the results,
 * the footer.
 *
 * The copies are plain DOM, re-cut whenever the hidden sheet changes or
 * resizes (an edit in a designer, a logo that loads), so a preview beside a
 * form follows every keystroke. Nothing in them is live: it is a picture of
 * the sheet, as the PDF is.
 */
@Component({
  selector: 'lab-report-pages',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Alert, ReportSheet],
  template: `
    <!-- The sheet being cut: laid out at the content box's width, never seen. -->
    <div aria-hidden="true" style="height: 0; overflow: hidden; visibility: hidden" data-report-pages-source>
      <div #source [style.width.px]="contentWidthPx()">
        <lab-report-sheet
          [report]="report()"
          [chrome]="chrome()"
          [letterhead]="letterhead()"
          [language]="language()"
          [mode]="mode()"
          [paged]="true"
        ></lab-report-sheet>
      </div>
    </div>
    @if (noRoom()) {
      <sa-alert *transloco="let t" color="error" class="mb-3 block" data-report-pages-no-room>
        {{ t('reportDesign.preview.noRoom') }}
      </sa-alert>
    }
    <div #pages class="flex w-max min-w-full flex-col gap-4" data-report-pages></div>
  `,
})
export class ReportPages {
  readonly report = input.required<VisitReport>();
  /** The template look, as `ReportSheet` takes it; unset, the first test's. */
  readonly chrome = input<Partial<ReportTemplateConfig> | null>(null);
  readonly letterhead = input<Letterhead | null>(null);
  readonly language = input<ReportLanguage | null>(null);
  /** `pdf`: the pages of the exported file. `print`: the printed pages, on the lab's paper. */
  readonly mode = input<'pdf' | 'print'>('pdf');

  /** How many pages are drawn; 0 until the sheet has been measured. */
  readonly pageCount = signal(0);
  /** The header and footer leave no room for results on a page — the PDF export refuses such a page too. */
  protected readonly noRoom = signal(false);

  private readonly look = computed(() => completeTemplate(this.chrome() ?? this.report().tests[0]?.template));
  /** As `ReportOutput` lays the sheet out for the PDF: rounded, so text wraps where the export's does. */
  protected readonly contentWidthPx = computed(() => {
    const page = this.look().page;
    return Math.round((paperSizeMm(page).width - page.marginLeft - page.marginRight) * PX_PER_MM);
  });

  private readonly source = viewChild.required<ElementRef<HTMLElement>>('source');
  private readonly pages = viewChild.required<ElementRef<HTMLElement>>('pages');
  private frame = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const source = this.source().nativeElement;
      const schedule = () => this.schedule();
      // Any change Angular makes to the sheet — a new report, an edit in a designer.
      const mutations = new MutationObserver(schedule);
      mutations.observe(source, { subtree: true, childList: true, characterData: true, attributes: true });
      // Any change of size it does not — a logo or a font that arrives later.
      const resizes = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
      resizes?.observe(source);
      destroyRef.onDestroy(() => {
        mutations.disconnect();
        resizes?.disconnect();
        if (this.frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
      });
      this.schedule();
    });
  }

  /** One re-cut per frame, however many changes arrived in it. */
  private schedule(): void {
    if (this.frame) return;
    const run = () => {
      this.frame = 0;
      this.paginate();
    };
    this.frame =
      typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : (setTimeout(run) as unknown as number);
  }

  private paginate(): void {
    const { page, print } = this.look();
    const drawn = drawReportPages(
      this.source().nativeElement.querySelector<HTMLElement>('lab-report-sheet > div'),
      this.pages().nativeElement,
      {
        page,
        repeat: print.repeatHeader,
        mode: this.mode(),
        // A printout numbers its pages where the template says so; a PDF never does, as the export.
        pageNumbers: print.showPageNumbers
          ? PAGE_NUMBER_LABELS[this.language() ?? this.report().language ?? 'en']
          : undefined,
      },
    );
    this.noRoom.set(drawn !== null && 'noRoom' in drawn);
    this.pageCount.set(drawn && 'pages' in drawn ? drawn.pages : 0);
  }
}
