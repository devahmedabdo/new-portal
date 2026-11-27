import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from '@space/ui';

import {
  CONTACT_ICONS,
  LetterheadAlign,
  LetterheadBlock,
  LetterheadElement,
  LetterheadPart,
  ReportLab,
  ReportLabCustomField,
  labCustomField,
  labFieldText,
} from '../report-design.models';

/**
 * One block of a letterhead — the header or the footer — drawn from its rows.
 *
 * A row is a three-column grid: `start` and `end` take the width their content
 * needs, `center` takes the rest. Lab fields — the profile's own, and the ones
 * the lab added to it — print the profile's values and print nothing when the
 * profile has none, so a letterhead designed once still reads cleanly for a lab
 * that has not filled everything in.
 *
 * Rich text is bound through `[innerHTML]`, so Angular's sanitizer always runs:
 * anyone who can edit the letterhead writes it, and everyone printing reads it.
 */
@Component({
  selector: 'lab-letterhead-block',
  templateUrl: './letterhead-block.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, Icon],
  host: { class: 'block' },
})
export class LetterheadBlockView {
  readonly block = input.required<LetterheadBlock>();
  readonly lab = input<ReportLab | null>(null);
  readonly part = input<LetterheadPart>('header');

  /** For the chip's padding, which is derived from the icon's size. */
  protected readonly Math = Math;

  protected fieldText(element: LetterheadElement): string {
    return labFieldText(this.lab(), element.field);
  }

  /**
   * The icon a contact line prints before itself, or null.
   *
   * Only where the laboratory asked for one, and only for a field that IS a
   * means of contact — a licence number with a telephone icon beside it would
   * be worse than no icon at all, so the mapping is fixed rather than chosen.
   */
  protected contactIcon(element: LetterheadElement): string | null {
    if (!element.icon || !element.field) return null;
    return CONTACT_ICONS[element.field] ?? null;
  }

  /**
   * The lab's own field a `customField` element prints — null once the profile
   * no longer has it, or has it empty, so a letterhead never prints a bare label.
   */
  protected customField(element: LetterheadElement): ReportLabCustomField | null {
    const field = labCustomField(this.lab(), element.key);
    return field && (field.kind === 'image' ? field.image : field.text) ? field : null;
  }

  protected border(width: number, color: string): string | null {
    return width > 0 ? `${width}px solid ${color}` : null;
  }

  protected itemsClass(align: LetterheadAlign): string {
    return align === 'start' ? 'items-start text-left' : align === 'end' ? 'items-end text-right' : 'items-center text-center';
  }
}
