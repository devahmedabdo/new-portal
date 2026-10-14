import { localize } from '@space/core-translate';

import { LocalizedText } from '../../../core/models/erp.models';

/**
 * A department or leave-type name in the active language, never blank.
 *
 * It lived in `report-chart.ts` until the shared `<app-chart>` replaced that
 * file. It is a **localisation** helper, not a charting one — the reports use
 * it for table rows as much as for axis labels — so it moved here rather than
 * into `shared/chart/`, where it would have made every future chart import a
 * dependency on HR's idea of a fallback.
 */
export function nameOf(
  value: LocalizedText | null | undefined,
  lang: 'ar' | 'en',
  fallback: string,
): string {
  return localize(value, lang) || fallback;
}
