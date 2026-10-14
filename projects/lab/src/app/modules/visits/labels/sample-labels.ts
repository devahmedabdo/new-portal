import { TubeCode } from '@space/core-lab-catalogue';

import { SampleType } from '../../../core/models/lis.enums';
import { SampleGroup } from '../data-access/sample-groups';
import { VisitRow, visitPatient } from '../data-access/visits.models';

/**
 * The tube label sizes on offer, width × height in millimetres. 50 × 25 is the
 * commonest thermal tube label; the others are what label printers ship with.
 */
export const SAMPLE_LABEL_SIZES = ['50x25', '40x25', '38x25', '60x40'] as const;
export type SampleLabelSize = (typeof SAMPLE_LABEL_SIZES)[number];

export function labelSize(size: SampleLabelSize): { width: number; height: number } {
  const [width, height] = size.split('x').map(Number);
  return { width, height };
}

/** "50 × 25 mm". */
export function labelSizeName(size: SampleLabelSize): string {
  const { width, height } = labelSize(size);
  return `${width} × ${height} mm`;
}

/** What one tube label prints. */
export interface SampleLabelData {
  /** The VISIT's barcode — its code — on every tube it drew. */
  barcode: string;
  patientName: string;
  /** When the tube was drawn, or the visit's date before it is. */
  date: string | null;
  /** The tube drawn; null prints the sample type instead. */
  tube: TubeCode | null;
  sampleType: SampleType;
  /** The codes of the tests this tube is for. */
  tests: string[];
}

/**
 * One label per container: the visit's barcode, the patient, the container and
 * the codes of the tests drawn into it — so a tube read at the bench says what
 * it is for without a lookup.
 */
export function sampleLabels(visit: VisitRow, groups: readonly SampleGroup[]): SampleLabelData[] {
  const patient = visitPatient(visit);
  return groups.map((group) => ({
    barcode: visit.code,
    patientName: patient?.name ?? '',
    date:
      group.items.find((item) => item.sample?.collectedAt)?.sample?.collectedAt ??
      visit.createdAt ??
      null,
    tube: group.tube,
    sampleType: group.sampleType,
    tests: group.items.map((item) => item.test.code || item.test.name),
  }));
}
