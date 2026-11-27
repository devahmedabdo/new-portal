import { Injectable, inject } from '@angular/core';
import { PrintService } from '@space/core-print';

import { SampleGroup } from '../data-access/sample-groups';
import { VisitItem, VisitRow } from '../data-access/visits.models';
import { SampleLabelSettings } from './sample-label-settings';
import { SampleLabelSheet } from './sample-label-sheet';
import { SampleLabelData, labelSize, sampleLabels } from './sample-labels';

/**
 * Prints a visit's tube labels — one per container — through the shared print
 * pipeline, on this computer's label size, one label to a page.
 */
@Injectable({ providedIn: 'root' })
export class SampleLabelPrinter {
  private readonly printer = inject(PrintService);
  private readonly settings = inject(SampleLabelSettings);

  print(visit: VisitRow, groups: readonly SampleGroup[]): void {
    if (!groups.length) return;
    this.send(visit, sampleLabels(visit, groups), `labels-${visit.code}`);
  }

  /**
   * One label for ONE test.
   *
   * A test added to a visit whose tubes are already drawn needs to reach the
   * bench, and the tube it would be run from is in the rack — so what is
   * missing is a label naming that one analysis, not a second draw. It carries
   * the same barcode as every other label of the visit, because the barcode is
   * the VISIT's: that is what the collection screen and the result bench both
   * scan.
   */
  printTest(visit: VisitRow, group: SampleGroup, item: VisitItem): void {
    const label = sampleLabels(visit, [{ ...group, items: [item] }])[0];
    if (!label) return;
    this.send(visit, [label], `label-${visit.code}-${item.test?.code || item._id}`);
  }

  /** The label size this computer prints at, one label to a page. */
  private send(visit: VisitRow, labels: SampleLabelData[], title: string): void {
    const { width, height } = labelSize(this.settings.preferences().size);
    this.printer.printComponent(SampleLabelSheet, {
      inputs: { labels, width, height },
      // The file name when somebody saves the job as PDF instead.
      title,
      page: { size: `${width}mm ${height}mm`, margin: '0' },
      // In the desktop app, straight to the label printer this PC chose (D31).
      kind: 'labels',
    });
  }
}
