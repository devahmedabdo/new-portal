import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Badge } from '@space-ui/ui';

import { ReferenceConditions } from './data-access/reference-profiles.models';

/**
 * A profile's conditions as a row of chips.
 *
 * Two profiles differ only by their conditions, so wherever a profile is listed
 * the conditions have to be legible at a glance — a count would tell the reader
 * nothing. An empty set is spelled out as "everyone", because that is the
 * meaningful reading: a profile with no conditions is the fallback every patient
 * matches.
 */
@Component({
  selector: 'app-conditions-summary',
  imports: [Badge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (chips().length) {
      <span class="flex flex-wrap items-center gap-1">
        @for (chip of chips(); track chip) {
          <sa-badge color="neutral">{{ chip }}</sa-badge>
        }
      </span>
    } @else {
      <sa-badge color="primary">{{ everyone() }}</sa-badge>
    }
  `,
})
export class ConditionsSummary {
  readonly conditions = input<ReferenceConditions | null | undefined>();

  private readonly transloco = inject(TranslocoService);

  protected readonly everyone = computed(() =>
    this.transloco.translate('lis.referenceProfiles.everyone'),
  );

  protected readonly chips = computed<string[]>(() => {
    const conditions = this.conditions();
    if (!conditions) return [];
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(key, params);
    const chips: string[] = [];

    // `any` is stored as a real value but means "does not constrain", so it is
    // not worth a chip.
    if (conditions.gender && conditions.gender !== 'any') {
      chips.push(t(`lis.gender.${conditions.gender}`));
    }

    const age = conditions.age;
    if (age) {
      const unit = t(`lis.ageUnit.${age.unit}`);
      if (age.from != null && age.to != null) {
        chips.push(`${age.from}–${age.to} ${unit}`);
      } else if (age.from != null) {
        chips.push(`${t('lis.referenceProfiles.ageFromShort')} ${age.from} ${unit}`);
      } else if (age.to != null) {
        chips.push(`${t('lis.referenceProfiles.ageToShort')} ${age.to} ${unit}`);
      }
    }

    if (conditions.pregnant === true) chips.push(t('lis.referenceProfiles.pregnantYes'));
    if (conditions.pregnant === false) chips.push(t('lis.referenceProfiles.pregnantNo'));
    if (conditions.trimester) {
      chips.push(t('lis.referenceProfiles.trimesterN', { n: conditions.trimester }));
    }
    if (conditions.menopausalStatus) {
      chips.push(t(`lis.menopausalStatus.${conditions.menopausalStatus}`));
    }
    if (conditions.cyclePhase) {
      chips.push(t(`lis.cyclePhase.${conditions.cyclePhase}`));
    }

    return chips;
  });
}
