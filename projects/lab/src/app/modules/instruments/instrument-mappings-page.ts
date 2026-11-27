import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormGroup, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Alert, Badge, Btn, Icon, Option, SaControl, Select, Selection, ToastService } from '@space/ui';
import { catchError, distinctUntilChanged, filter, map, of, switchMap } from 'rxjs';

import { PERM } from '../../core/permissions/perm-keys';
import { InstrumentsApi } from './data-access/instruments.api';
import {
  formatValueMap,
  InstrumentMapping,
  InstrumentRow,
  MappingSuggestion,
  parseValueMap,
  sameUnit,
  SeenCode,
} from './data-access/instruments.models';

/** A code as the code table compares it: trimmed, upper-cased, inner spaces collapsed. */
const codeKey = (code: unknown) => String(code ?? '').trim().toUpperCase().replace(/\s+/g, ' ');

/** One row of the code table — see `group()` for its controls. */
type MappingGroup = FormGroup;

const optionalNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * `/instruments/:id/mappings` — what each of the analyser's assay codes means
 * in this laboratory.
 *
 * A code names a laboratory PARAMETER, not one test's column of it, so one row
 * for HGB fills haemoglobin in the blood count and in a stand-alone
 * haemoglobin. The table is saved whole. "Suggest from the preset" adds the
 * codes the analyser usually sends, matched to this laboratory's parameters by
 * code; a code the platform has no parameter for is listed, not added.
 *
 * Above the table, the codes the analyser has actually SENT and the table
 * does not map — from its own message log, each with its last value and unit
 * and the parameter it most likely is. That is how an analyser whose preset
 * knows few codes (or which has none) gets its table: run each test once, then
 * add what arrived, with a click.
 */
@Component({
  selector: 'app-instrument-mappings-page',
  templateUrl: './instrument-mappings-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    HasPermDirective,
    SaControl,
    Select,
    Option,
    Selection,
    Btn,
    Badge,
    Alert,
    Icon,
  ],
})
export class InstrumentMappingsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(InstrumentsApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly instrument = signal<InstrumentRow | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly suggesting = signal(false);
  /** Suggested codes this laboratory has no parameter for — shown, not added. */
  protected readonly unmatched = signal<MappingSuggestion[]>([]);
  /** The codes the analyser has sent — `GET /instruments/:id/seen-codes`. */
  protected readonly seen = signal<SeenCode[]>([]);
  /** Parameter names by id, for the saved values the picker's window does not hold. */
  protected readonly labels = signal<ReadonlyMap<string, string>>(new Map());

  protected readonly rows = new FormArray<MappingGroup>([]);

  constructor() {
    // The router reuses this page when the id changes: read the param stream.
    this.route.paramMap
      .pipe(
        map((params) => params.get('id')),
        filter((id): id is string => !!id),
        distinctUntilChanged(),
        switchMap((id) => {
          this.loading.set(true);
          return this.api.get(id);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (row) => {
          this.instrument.set(row);
          this.rows.clear();
          for (const mapping of row.mappings ?? []) this.rows.push(this.group(mapping));
          this.unmatched.set([]);
          this.loading.set(false);
          this.loadLabels(row.mappings ?? []);
          this.loadSeen(row._id);
        },
        error: () => this.loading.set(false),
      });
  }

  /**
   * The saved parameter as an option of its own, when the picker's loaded
   * window does not already hold it — otherwise a saved row renders blank.
   */
  protected savedOption(
    row: MappingGroup,
    loaded: readonly { _id: unknown }[] | null | undefined,
  ): { value: string; label: string } | null {
    const id = String(row.controls['parameter'].value ?? '');
    if (!id || (loaded ?? []).some((option) => String(option._id) === id)) return null;
    const label = this.labels().get(id);
    return label ? { value: id, label } : null;
  }

  private loadLabels(mappings: InstrumentMapping[]): void {
    const ids = [...new Set(mappings.map((m) => String(m.parameter ?? '')).filter(Boolean))];
    if (!ids.length) return;
    this.api.parameterLabels(ids).subscribe({
      next: (items) => this.addLabels(items.map((item) => [String(item._id), item.label])),
      error: () => undefined,
    });
  }

  private addLabels(entries: [string, string][]): void {
    const next = new Map(this.labels());
    for (const [id, label] of entries) if (id && label) next.set(id, label);
    this.labels.set(next);
  }

  private loadSeen(id: string): void {
    // A server from before this list answers 404: the section simply is not there.
    this.api
      .seenCodes(id)
      .pipe(catchError(() => of([] as SeenCode[])))
      .subscribe((codes) => this.seen.set(codes));
  }

  /** What the analyser sent that the table — as it is on screen, unsaved rows included — does not map. */
  protected pendingSeen(): SeenCode[] {
    const taken = new Set(this.rows.controls.map((row) => codeKey(row.controls['code'].value)));
    return this.seen().filter((code) => !code.mapped && !taken.has(codeKey(code.code)));
  }

  /** The analyser's unit and the parameter's differ, and nothing says how to convert. */
  protected unitDiffers(code: SeenCode): boolean {
    return !!code.unit && !!code.parameterUnit && !code.factor && !code.asWritten && !sameUnit(code.unit, code.parameterUnit);
  }

  protected addSeen(code: SeenCode): void {
    this.pushSeen(code);
  }

  protected addAllSeen(): void {
    const pending = this.pendingSeen();
    for (const code of pending) this.pushSeen(code);
    this.toaster.show({
      icon: 'plus',
      message: this.transloco.translate('lis.instruments.mapping.seenAdded', { count: pending.length }),
      type: 'success',
    });
  }

  private pushSeen(code: SeenCode): void {
    this.rows.push(
      this.group({
        code: code.code,
        parameter: code.parameter ?? '',
        factor: code.factor,
        decimals: code.decimals,
        note: code.note ?? undefined,
      }),
    );
    if (code.parameter && code.parameterName) this.addLabels([[String(code.parameter), code.parameterName]]);
  }

  protected add(): void {
    this.rows.push(this.group());
  }

  protected removeAt(index: number): void {
    this.rows.removeAt(index);
  }

  protected suggest(): void {
    const id = this.instrument()?._id;
    if (!id) return;
    this.suggesting.set(true);
    this.api.suggestions(id).subscribe({
      next: (suggestions) => {
        const taken = new Set(this.rows.controls.map((row) => String(row.controls['code'].value).trim().toUpperCase()));
        let added = 0;
        for (const suggestion of suggestions) {
          if (!suggestion.parameter || taken.has(suggestion.code.toUpperCase())) continue;
          this.rows.push(
            this.group({
              code: suggestion.code,
              parameter: suggestion.parameter,
              factor: suggestion.factor ?? null,
              decimals: suggestion.decimals ?? null,
              note: suggestion.note ?? undefined,
            }),
          );
          added++;
        }
        this.addLabels(
          suggestions
            .filter((s) => s.parameter && s.parameterName)
            .map((s) => [String(s.parameter), String(s.parameterName)]),
        );
        this.unmatched.set(suggestions.filter((s) => !s.parameter));
        this.toaster.show({
          icon: 'sparkles',
          message: this.transloco.translate('lis.instruments.mapping.suggested', { count: added }),
          type: 'success',
        });
        this.suggesting.set(false);
      },
      error: () => this.suggesting.set(false),
    });
  }

  protected save(): void {
    const id = this.instrument()?._id;
    if (!id) return;
    this.rows.markAllAsTouched();
    if (this.rows.invalid) return;
    const mappings: InstrumentMapping[] = this.rows.controls.map((row) => {
      const v = row.getRawValue() as Record<string, any>;
      const valueMap = parseValueMap(String(v['valueMap'] ?? ''));
      return {
        code: String(v['code']).trim(),
        parameter: v['parameter'],
        factor: optionalNumber(v['factor']),
        offset: optionalNumber(v['offset']),
        decimals: optionalNumber(v['decimals']),
        valueMap: valueMap.length ? valueMap : null,
        sendInOrders: !!v['sendInOrders'],
        isActive: !!v['isActive'],
        note: String(v['note'] ?? '').trim() || null,
      };
    });
    this.saving.set(true);
    this.api.setMappings(id, mappings).subscribe({
      next: (row) => {
        this.instrument.set(row);
        this.saving.set(false);
        this.toaster.show({ icon: 'check-mark', message: this.transloco.translate('lis.instruments.mapping.saved'), type: 'success' });
      },
      error: () => this.saving.set(false),
    });
  }

  private group(mapping: Partial<InstrumentMapping> = {}): MappingGroup {
    return this.fb.group({
      code: this.fb.control(mapping.code ?? '', Validators.required),
      parameter: this.fb.control(mapping.parameter ?? '', Validators.required),
      factor: this.fb.control<number | string | null>(mapping.factor ?? null),
      offset: this.fb.control<number | string | null>(mapping.offset ?? null),
      decimals: this.fb.control<number | string | null>(mapping.decimals ?? null),
      valueMap: this.fb.control(formatValueMap(mapping.valueMap)),
      sendInOrders: this.fb.control(mapping.sendInOrders !== false),
      isActive: this.fb.control(mapping.isActive !== false),
      note: this.fb.control(mapping.note ?? ''),
    });
  }
}
