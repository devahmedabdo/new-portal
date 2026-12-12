import {
  AbstractControl,
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ValidationErrors,
  Validators,
} from '@angular/forms';

import {
  Letterhead,
  LetterheadAlign,
  LetterheadBlock,
  LetterheadElement,
  LetterheadElementType,
  CONTACT_ICONS,
  LetterheadIconPlacement,
  LetterheadLabField,
  LetterheadPart,
  LetterheadRow,
  completeLetterhead,
  defaultLetterheadBlock,
} from '../report-design.models';

const HEX = /^#[0-9a-fA-F]{6}$/;

/** The element types that take a size in px, and which kind it is. A lab's own field may be a picture. */
export const SIZED_TYPES: readonly LetterheadElementType[] = [
  'logo',
  'image',
  'customField',
  'signatures',
  'stamp',
  'spacer',
  'divider',
];
/**
 * The element types that print text, and so take a font size, weight and slant.
 * A lab's own field may be text; the signatures print each signer's name and title.
 */
export const TEXT_TYPES: readonly LetterheadElementType[] = ['labField', 'customField', 'text', 'signatures'];

/** A lab field needs its field, a lab's own field its key, an image its picture — the refusals the API makes. */
function elementRules(group: AbstractControl): ValidationErrors | null {
  const type = group.get('type')?.value as LetterheadElementType;
  if (type === 'labField' && !group.get('field')?.value) return { fieldRequired: true };
  if (type === 'customField' && !group.get('key')?.value) return { customFieldRequired: true };
  if (type === 'image' && !group.get('image')?.value) return { imageRequired: true };
  return null;
}

/**
 * What each number in a letterhead may be, mirroring the server schema.
 *
 * One table, because the bound is needed twice: the form validates against it,
 * and the designer hands it to the control so the stepper stops there rather
 * than nudging a value the save would refuse. Two copies would be one more
 * pair that can disagree.
 */
export const LETTERHEAD_BOUNDS: Record<string, { min: number; max: number }> = {
  // A block's own numbers.
  minHeight: { min: 0, max: 400 },
  paddingX: { min: 0, max: 80 },
  paddingY: { min: 0, max: 80 },
  fontSize: { min: 6, max: 32 },
  borderWidth: { min: 0, max: 8 },
  // One element's.
  elementHeight: { min: 2, max: 240 },
  elementFontSize: { min: 6, max: 48 },
};

/** That bound as validators. */
const within = (name: string) => [Validators.min(LETTERHEAD_BOUNDS[name].min), Validators.max(LETTERHEAD_BOUNDS[name].max)];

export function letterheadElementGroup(
  fb: NonNullableFormBuilder,
  element: Partial<LetterheadElement> = {},
): FormGroup {
  return fb.group(
    {
      type: fb.control<LetterheadElementType>(element.type ?? 'text'),
      field: fb.control<LetterheadLabField | ''>(element.field ?? ''),
      key: fb.control(element.key ?? ''),
      label: fb.control(element.label ?? '', Validators.maxLength(60)),
      html: fb.control(element.html ?? ''),
      // A data URL once stored; a File for the moment between picking and reading.
      image: fb.control<string | File>(element.image ?? ''),
      height: fb.control<number | null>(element.height ?? null, within('elementHeight')),
      fontSize: fb.control<number | null>(element.fontSize ?? null, within('elementFontSize')),
      bold: fb.control(element.bold ?? false),
      italic: fb.control(element.italic ?? false),
      color: fb.control(element.color ?? ''),
      // A contact line's icon — only a contact field prints one.
      icon: fb.control(element.icon ?? false),
      iconSize: fb.control<number | null>(element.iconSize ?? null, within('elementFontSize')),
      iconColor: fb.control(element.iconColor ?? ''),
      iconPlacement: fb.control<LetterheadIconPlacement>(element.iconPlacement ?? 'before'),
      iconBgColor: fb.control(element.iconBgColor ?? ''),
    },
    { validators: elementRules },
  );
}

export function letterheadRowGroup(fb: NonNullableFormBuilder, row: Partial<LetterheadRow> = {}): FormGroup {
  const column = (elements: LetterheadElement[] | undefined) =>
    fb.array((elements ?? []).map((element) => letterheadElementGroup(fb, element)));
  return fb.group({
    start: column(row.start),
    center: column(row.center),
    end: column(row.end),
    // Each column's own alignment; the outer two default to the edge they
    // sit on, which is where they were fixed before this was settable.
    startAlign: fb.control<LetterheadAlign>(row.startAlign ?? 'start'),
    centerAlign: fb.control<LetterheadAlign>(row.centerAlign ?? 'center'),
    endAlign: fb.control<LetterheadAlign>(row.endAlign ?? 'end'),
    bgColor: fb.control(row.bgColor ?? ''),
    textColor: fb.control(row.textColor ?? ''),
    divider: fb.control(row.divider ?? false),
  });
}

export function letterheadBlockGroup(
  fb: NonNullableFormBuilder,
  part: LetterheadPart,
  block?: Partial<LetterheadBlock> | null,
): FormGroup {
  const value = { ...defaultLetterheadBlock(part), ...block };
  return fb.group({
    rows: fb.array((value.rows ?? []).map((row) => letterheadRowGroup(fb, row))),
    // A ready picture drawn in place of the rows: a data URL once stored, a File while it is read.
    image: fb.control<string | File>(value.image ?? ''),
    bgColor: fb.control(value.bgColor, [Validators.required, Validators.pattern(HEX)]),
    textColor: fb.control(value.textColor, [Validators.required, Validators.pattern(HEX)]),
    minHeight: fb.control(value.minHeight, [Validators.required, ...within('minHeight')]),
    paddingX: fb.control(value.paddingX, [Validators.required, ...within('paddingX')]),
    paddingY: fb.control(value.paddingY, [Validators.required, ...within('paddingY')]),
    fontSize: fb.control(value.fontSize, [Validators.required, ...within('fontSize')]),
    borderWidth: fb.control(value.borderWidth, [Validators.required, ...within('borderWidth')]),
    borderColor: fb.control(value.borderColor, [Validators.required, Validators.pattern(HEX)]),
  });
}

/** A letterhead as a form: `header` and `footer` groups whose rows and columns are FormArrays. */
export function letterheadGroup(fb: NonNullableFormBuilder, letterhead?: Partial<Letterhead> | null): FormGroup {
  const value = completeLetterhead(letterhead ?? null);
  return fb.group({
    header: letterheadBlockGroup(fb, 'header', value.header),
    footer: letterheadBlockGroup(fb, 'footer', value.footer),
  });
}

/**
 * Loads a letterhead into an EXISTING letterhead group.
 *
 * `patchValue` cannot grow a FormArray, so each block's rows are rebuilt — but
 * the block groups themselves are kept and patched. Replacing them with
 * `setControl` leaves every input already bound to the old block's controls
 * (the style fields) attached to controls the form no longer holds, and the
 * first value such an input writes back throws.
 */
export function setLetterhead(
  group: FormGroup,
  fb: NonNullableFormBuilder,
  letterhead: Partial<Letterhead> | null | undefined,
): void {
  const value = completeLetterhead(letterhead ?? null);
  for (const part of ['header', 'footer'] as const) {
    const block = group.get(part) as FormGroup | null;
    if (!block) {
      group.setControl(part, letterheadBlockGroup(fb, part, value[part]));
      continue;
    }
    const { rows, ...style } = value[part];
    // A letterhead with no picture of its own takes away the one on screen: a layout is a whole letterhead.
    block.patchValue({ image: '', ...style });
    const array = block.get('rows') as FormArray<FormGroup>;
    array.clear();
    for (const row of rows) array.push(letterheadRowGroup(fb, row));
  }
}

/** The rows FormArray of one block. */
export function letterheadRows(group: FormGroup, part: LetterheadPart): FormArray<FormGroup> {
  return group.get([part, 'rows']) as FormArray<FormGroup>;
}

const number = (value: unknown): number | undefined =>
  value === null || value === undefined || value === '' ? undefined : Number(value);

/**
 * The letterhead a form holds, as the API takes it: each element carries only
 * what its type uses, and a picture still being read counts as none.
 */
export function letterheadPayload(value: any): Letterhead {
  const element = (raw: any): LetterheadElement => {
    const out: LetterheadElement = { type: raw.type };
    if (raw.type === 'labField') {
      out.field = raw.field || undefined;
      if (raw.label?.trim()) out.label = raw.label.trim();
    }
    if (raw.type === 'customField') {
      out.key = raw.key || undefined;
      if (raw.label?.trim()) out.label = raw.label.trim();
    }
    if (raw.type === 'text') out.html = raw.html ?? '';
    if (raw.type === 'image') out.image = typeof raw.image === 'string' ? raw.image : '';
    if (SIZED_TYPES.includes(raw.type) && number(raw.height) !== undefined) out.height = number(raw.height);
    if (TEXT_TYPES.includes(raw.type)) {
      if (number(raw.fontSize) !== undefined) out.fontSize = number(raw.fontSize);
      if (raw.bold) out.bold = true;
      if (raw.italic) out.italic = true;
    }
    if (raw.color && !['logo', 'image', 'stamp', 'spacer'].includes(raw.type)) out.color = raw.color;
    // Kept only where it can print: a contact field that asked for an icon.
    if (raw.type === 'labField' && raw.icon && CONTACT_ICONS[raw.field as LetterheadLabField]) {
      out.icon = true;
      if (number(raw.iconSize) !== undefined) out.iconSize = number(raw.iconSize);
      if (raw.iconColor) out.iconColor = raw.iconColor;
      if (raw.iconPlacement === 'after') out.iconPlacement = 'after';
      if (raw.iconBgColor) out.iconBgColor = raw.iconBgColor;
    }
    return out;
  };

  const row = (raw: any): LetterheadRow => ({
    start: (raw.start ?? []).map(element),
    center: (raw.center ?? []).map(element),
    end: (raw.end ?? []).map(element),
    startAlign: raw.startAlign ?? 'start',
    centerAlign: raw.centerAlign ?? 'center',
    endAlign: raw.endAlign ?? 'end',
    divider: Boolean(raw.divider),
    ...(raw.bgColor ? { bgColor: raw.bgColor } : {}),
    ...(raw.textColor ? { textColor: raw.textColor } : {}),
  });

  const block = (raw: any, part: LetterheadPart): LetterheadBlock => {
    const defaults = defaultLetterheadBlock(part);
    return {
      rows: (raw?.rows ?? []).map(row),
      // Only a stored picture: one still being read counts as none.
      ...(typeof raw?.image === 'string' && raw.image ? { image: raw.image } : {}),
      bgColor: raw?.bgColor || defaults.bgColor,
      textColor: raw?.textColor || defaults.textColor,
      minHeight: number(raw?.minHeight) ?? defaults.minHeight,
      paddingX: number(raw?.paddingX) ?? defaults.paddingX,
      paddingY: number(raw?.paddingY) ?? defaults.paddingY,
      fontSize: number(raw?.fontSize) ?? defaults.fontSize,
      borderWidth: number(raw?.borderWidth) ?? defaults.borderWidth,
      borderColor: raw?.borderColor || defaults.borderColor,
    };
  };

  return { header: block(value?.header, 'header'), footer: block(value?.footer, 'footer') };
}
