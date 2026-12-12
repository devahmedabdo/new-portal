import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormArray, FormGroup, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  Btn,
  BtnsGroup,
  ColorPicker,
  Editor,
  Icon,
  MenuItem,
  Option,
  Popup,
  SaControl,
  Select,
  Selection,
  Tab,
  TabContent,
  Tabs,
  TooltipDirective,
  Uploader,
} from '@space/ui';

import { MAX_INLINE_IMAGE_MB, storedImage } from './inline-images';
import {
  LETTERHEAD_BOUNDS,
  SIZED_TYPES,
  TEXT_TYPES,
  letterheadElementGroup,
  letterheadRowGroup,
  letterheadRows,
  setLetterhead,
} from './letterhead-form';
import { LETTERHEAD_PRESETS, LetterheadPresetId, letterheadPreset } from './letterhead-presets';
import {
  CONTACT_ICONS,
  LETTERHEAD_ALIGNS,
  LETTERHEAD_ICON_PLACEMENTS,
  LETTERHEAD_COLUMNS,
  LETTERHEAD_ELEMENT_TYPES,
  LETTERHEAD_LAB_FIELDS,
  LetterheadColumn,
  LetterheadElement,
  LetterheadElementType,
  LetterheadLabField,
  LetterheadPart,
  ReportLabCustomField,
} from '../report-design.models';

/** What the designer needs to know of a lab's own field: what to call it, and whether it is text or a picture. */
export type LetterheadCustomFieldOption = Pick<ReportLabCustomField, 'key' | 'label' | 'kind'>;

/** What a newly added element starts as. */
const STARTERS: Record<LetterheadElementType, Partial<LetterheadElement>> = {
  logo: { type: 'logo', height: 72 },
  labField: { type: 'labField', field: 'name' },
  customField: { type: 'customField', key: '' },
  text: { type: 'text', html: '' },
  image: { type: 'image', height: 64 },
  // Small on purpose: in the footer they print on EVERY page, and every pixel
  // of the footer's height comes off each page's results.
  signatures: { type: 'signatures', height: 36, fontSize: 9, bold: true },
  stamp: { type: 'stamp', height: 56 },
  divider: { type: 'divider', height: 1 },
  spacer: { type: 'spacer', height: 12 },
};

/** What a column's drop list carries, so a drop knows which form array it came from and goes to. */
interface ElementList {
  row: FormGroup;
  column: LetterheadColumn;
}

/** Types whose colour is their own — pictures and gaps have none. */
const UNCOLOURED: readonly LetterheadElementType[] = ['logo', 'image', 'stamp', 'spacer'];

/**
 * The letterhead editor — one header and footer, designed once, printed by
 * every template.
 *
 * A block is rows of three columns (left, a growing centre, right), each column
 * a list of elements: the lab's logo, a field of its profile, one of the fields
 * the lab added to its profile, rich text, an uploaded picture, a line or a gap.
 * Rows and elements are added, moved and removed in place, a ready layout can
 * replace the lot, and every element has the settings its type uses.
 *
 * It binds to a letterhead form (`letterheadGroup()`) and edits it directly;
 * saving is the page's. A page that lets pictures be uploaded here calls
 * `inlineImagesAsPicked` on its form, so a picked file becomes the data URL the
 * API stores.
 */
@Component({
  selector: 'lab-letterhead-designer',
  templateUrl: './letterhead-designer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    SaControl,
    Select,
    Option,
    Selection,
    Editor,
    Btn,
    BtnsGroup,
    Popup,
    MenuItem,
    TooltipDirective,
    Uploader,
    Icon,
    ColorPicker,
    Tabs,
    Tab,
    // Without it every `<ng-template tabContent>` pane renders EMPTY (CLAUDE.md).
    TabContent,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
  ],
})
export class LetterheadDesigner implements OnInit {
  /** The letterhead form — `letterheadGroup()`. */
  readonly group = input.required<FormGroup>();
  /** Which block is being edited. */
  readonly part = model<LetterheadPart>('header');
  /**
   * The fields the lab added to its profile, for a `customField` element to
   * print. Unset where there is no lab — the platform's designs — and the
   * element is not offered.
   */
  readonly customFields = input<readonly LetterheadCustomFieldOption[] | null>(null);

  protected readonly parts: readonly LetterheadPart[] = ['header', 'footer'];
  protected readonly presets = LETTERHEAD_PRESETS;
  protected readonly elementTypes = computed(() =>
    this.customFields() ? LETTERHEAD_ELEMENT_TYPES : LETTERHEAD_ELEMENT_TYPES.filter((type) => type !== 'customField'),
  );
  protected readonly labFields = LETTERHEAD_LAB_FIELDS;
  protected readonly aligns = LETTERHEAD_ALIGNS;
  protected readonly iconPlacements = LETTERHEAD_ICON_PLACEMENTS;
  protected readonly columns = LETTERHEAD_COLUMNS;

  /** The row's control that aligns this column — on the column's own tab. */
  protected alignOf(column: LetterheadColumn): 'startAlign' | 'centerAlign' | 'endAlign' {
    return `${column}Align`;
  }

  /** Where else an element of this column can go. */
  protected otherColumns(column: LetterheadColumn): readonly LetterheadColumn[] {
    return this.columns.filter((other) => other !== column);
  }
  /**
   * What each number may be. Every one of them is nudged until the block looks
   * right, so every one gets its own up and down — and each stops where the
   * form and the server stop, rather than offering a value the save refuses.
   */
  protected readonly bounds = LETTERHEAD_BOUNDS;
  protected readonly MAX_IMAGE_MB = MAX_INLINE_IMAGE_MB;
  protected readonly storedImage = storedImage;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Bumped on every form change. The view is OnPush and a control is a plain
   * object, so without it a picture written back asynchronously — or a layout
   * loaded into the form — would not repaint.
   */
  private readonly version = signal(0);

  /** Both blocks are rendered at once, so these take the part rather than reading it. */
  protected blockOf(part: LetterheadPart): FormGroup {
    this.version();
    return this.group().get(part) as FormGroup;
  }

  protected rowsOf(part: LetterheadPart): FormGroup[] {
    this.version();
    return letterheadRows(this.group(), part).controls;
  }

  /**
   * Whether a ready picture stands in for this block's rows — a stored one, or
   * a file still being read into one.
   */
  protected hasImage(part: LetterheadPart): boolean {
    const value = this.blockOf(part).get('image')?.value;
    return typeof value === 'string' ? value !== '' : Boolean(value);
  }

  /** How many elements a row holds, for the line a collapsed row shows. */
  protected countOf(row: FormGroup): number {
    return this.columns.reduce((total, column) => total + this.elements(row, column).length, 0);
  }

  /** Rows the designer has folded away. An editing aid: never saved, never printed. */
  private readonly shut = signal(new Set<FormGroup>());

  protected collapsed(row: FormGroup): boolean {
    return this.shut().has(row);
  }

  protected toggleRow(row: FormGroup): void {
    this.shut.update((current) => {
      const next = new Set(current);
      if (!next.delete(row)) next.add(row);
      return next;
    });
  }

  ngOnInit(): void {
    this.group()
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.version.update((value) => value + 1));
  }

  protected elements(row: FormGroup, column: LetterheadColumn): FormGroup[] {
    return (row.get(column) as FormArray<FormGroup>).controls;
  }

  protected typeOf(element: FormGroup): LetterheadElementType {
    return element.get('type')?.value as LetterheadElementType;
  }

  /**
   * Whether the lab's own field an element names is text or a picture — null
   * while it names none the profile has, when the settings of both are shown.
   */
  protected customKind(element: FormGroup): LetterheadCustomFieldOption['kind'] | null {
    const key = element.get('key')?.value;
    return this.customFields()?.find((field) => field.key === key)?.kind ?? null;
  }

  protected sized(element: FormGroup): boolean {
    if (this.typeOf(element) === 'customField') return this.customKind(element) !== 'text';
    return SIZED_TYPES.includes(this.typeOf(element));
  }

  /** Whether this element is a means of contact, and so can print an icon. */
  protected contactField(element: FormGroup): boolean {
    if (this.typeOf(element) !== 'labField') return false;
    return Boolean(CONTACT_ICONS[element.get('field')?.value as LetterheadLabField]);
  }

  protected texty(element: FormGroup): boolean {
    if (this.typeOf(element) === 'customField') return this.customKind(element) !== 'image';
    return TEXT_TYPES.includes(this.typeOf(element));
  }

  protected coloured(element: FormGroup): boolean {
    if (this.typeOf(element) === 'customField') return this.customKind(element) !== 'image';
    return !UNCOLOURED.includes(this.typeOf(element));
  }

  // ----- rows -----------------------------------------------------------------

  protected addRow(part: LetterheadPart): void {
    letterheadRows(this.group(), part).push(letterheadRowGroup(this.fb));
    this.changed();
  }

  protected removeRow(part: LetterheadPart, index: number): void {
    const rows = letterheadRows(this.group(), part);
    rows.removeAt(index);
    this.changed();
  }

  /** ArrowUp / ArrowDown on a row's handle — the keyboard's way to drag it. */
  protected moveRow(part: LetterheadPart, index: number, delta: -1 | 1): void {
    move(letterheadRows(this.group(), part), index, delta);
    this.changed();
  }

  protected dropRow(part: LetterheadPart, event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    move(letterheadRows(this.group(), part), event.previousIndex, event.currentIndex - event.previousIndex);
    this.changed();
  }

  // ----- elements -------------------------------------------------------------

  protected addElement(row: FormGroup, column: LetterheadColumn, type: LetterheadElementType): void {
    // A lab's own field starts on the first one the profile has.
    const starter =
      type === 'customField' ? { ...STARTERS[type], key: this.customFields()?.[0]?.key ?? '' } : STARTERS[type];
    (row.get(column) as FormArray<FormGroup>).push(letterheadElementGroup(this.fb, starter));
    this.changed();
  }

  protected removeElement(row: FormGroup, column: LetterheadColumn, index: number): void {
    (row.get(column) as FormArray<FormGroup>).removeAt(index);
    this.changed();
  }

  /** ArrowUp / ArrowDown on an element's handle — the keyboard's way to drag. */
  protected moveElement(row: FormGroup, column: LetterheadColumn, index: number, delta: -1 | 1): void {
    move(row.get(column) as FormArray<FormGroup>, index, delta);
    this.changed();
  }

  /** An element's "move to" menu: to the end of another column of the same row. */
  protected moveToColumn(row: FormGroup, from: LetterheadColumn, index: number, to: LetterheadColumn): void {
    if (from === to) return;
    const source = row.get(from) as FormArray<FormGroup>;
    const element = source.at(index);
    if (!element) return;
    source.removeAt(index, { emitEvent: false });
    (row.get(to) as FormArray<FormGroup>).push(element);
    this.changed();
  }

  /** A drop: within a column it reorders, onto another column of the row it moves the element there. */
  protected dropElement(event: CdkDragDrop<ElementList>): void {
    const source = event.previousContainer.data.row.get(event.previousContainer.data.column) as FormArray<FormGroup>;
    const target = event.container.data.row.get(event.container.data.column) as FormArray<FormGroup>;

    if (source === target) {
      if (event.previousIndex === event.currentIndex) return;
      move(source, event.previousIndex, event.currentIndex - event.previousIndex);
    } else {
      const element = source.at(event.previousIndex);
      source.removeAt(event.previousIndex, { emitEvent: false });
      target.insert(event.currentIndex, element);
    }
    this.changed();
  }

  /** Replaces the header AND the footer: a layout is a whole letterhead. */
  protected applyPreset(id: LetterheadPresetId): void {
    setLetterhead(this.group(), this.fb, letterheadPreset(id));
    this.changed();
  }

  /** `''` means inherit the block's colour, or — for a picture — none. */
  protected clear(control: AbstractControl | null): void {
    control?.setValue('');
    control?.markAsDirty();
  }

  private changed(): void {
    this.group().markAsDirty();
  }
}

function move(array: FormArray, index: number, delta: number): void {
  const target = index + delta;
  if (target < 0 || target >= array.length) return;
  const control = array.at(index);
  array.removeAt(index, { emitEvent: false });
  array.insert(target, control);
}
