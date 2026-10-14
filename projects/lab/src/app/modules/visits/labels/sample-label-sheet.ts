import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { SampleLabel } from './sample-label';
import { SampleLabelData } from './sample-labels';

/**
 * The labels of one print job — what `PrintService.printComponent` renders.
 *
 * One label per PAGE: the job's `@page` is the label's own size, so a label
 * printer feeds one label for each, and a label split across a page boundary —
 * half a barcode, which scans as nothing — cannot happen.
 */
@Component({
  selector: 'app-sample-label-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SampleLabel],
  template: `
    @for (label of labels(); track $index) {
      <app-sample-label class="sheet__label" [label]="label" [width]="width()" [height]="height()" />
    }
  `,
  styles: `
    :host {
      display: block;
      background: #fff;
    }

    .sheet__label {
      display: block;
      break-inside: avoid;
      break-after: page;
      page-break-after: always;
    }

    .sheet__label:last-child {
      break-after: auto;
      page-break-after: auto;
    }
  `,
})
export class SampleLabelSheet {
  readonly labels = input.required<SampleLabelData[]>();
  /** Millimetres. */
  readonly width = input(50);
  readonly height = input(25);
}
