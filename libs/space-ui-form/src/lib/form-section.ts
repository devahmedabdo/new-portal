import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * A titled form section — the full-width white panel used to group fields in a
 * "separated" multi-section form (enterprise settings, role editor, …). Title +
 * optional description header, then projected fields. Width is the parent's to
 * decide (full-page forms span; constrained forms cap via their container).
 *
 *   <app-form-section [title]="t('x.section')" [description]="t('x.sectionHint')">
 *     <div class="grid gap-4 sm:grid-cols-2"> …fields… </div>
 *   </app-form-section>
 *
 * Both inputs are ALREADY-translated strings (the page resolves the keys).
 */
@Component({
  selector: 'app-form-section',
  templateUrl: './form-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FormSection {
  readonly title = input<string>('');
  readonly description = input<string>('');
}
