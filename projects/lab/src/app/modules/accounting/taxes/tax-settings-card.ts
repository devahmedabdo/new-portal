import { ChangeDetectionStrategy, Component, DestroyRef, inject, output } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { Alert, Card, Option, Select, Selection } from '@space/ui';
import { map, startWith } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { TaxCodesApi } from '../data-access/accounting.api';
import { TaxSettings } from '../data-access/accounting.models';

/**
 * The laboratory's tax settings (API guide section 6.6): whether its invoices
 * carry tax at all, whether its prices already contain it, and the code a test
 * is billed under when neither it nor its category names one.
 *
 * Off by default, and said so plainly: whether a laboratory's services are
 * taxable is a question for its tax adviser — Egyptian VAT exempts many medical
 * services — so nothing is taxed until someone decides it should be.
 *
 * A change applies to invoices issued AFTER it. Each invoice keeps the mode it
 * was issued in and each line its code and rate, so the card says that too: a
 * setting that seemed to do nothing to yesterday's invoices is working.
 */
@Component({
  selector: 'app-tax-settings-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    Form,
    FormSaveBar,
    Card,
    Alert,
    Select,
    Option,
    Selection,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-card [title]="t('lis.taxes.settings.title')" data-tax-settings>
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-alert color="neutral">{{ t('lis.taxes.settings.hint') }}</sa-alert>

          <div>
            <sa-selection type="switch" formControlName="enabled" data-tax-enabled>
              {{ t('lis.taxes.settings.enabled') }}
            </sa-selection>
            <p class="mt-1 text-xs text-ink-secondary">{{ t('lis.taxes.settings.enabledHint') }}</p>
          </div>

          @if (enabled()) {
            <div class="grid gap-4 sm:grid-cols-2" data-tax-options>
              <div>
                <sa-selection type="switch" formControlName="pricesIncludeTax">
                  {{ t('lis.taxes.settings.pricesIncludeTax') }}
                </sa-selection>
                <p class="mt-1 text-xs text-ink-secondary">{{ t('lis.taxes.settings.pricesIncludeTaxHint') }}</p>
              </div>

              <!-- Active codes only: an inactive one is offered for no new invoice. -->
              <sa-select #codes api="tax-codes" formControlName="defaultTaxCode"
                [label]="t('lis.taxes.settings.defaultTaxCode')"
                [hint]="t('lis.taxes.settings.defaultTaxCodeHint')">
                <sa-option [value]="null" [label]="t('lis.taxes.settings.noDefault')"></sa-option>
                @for (option of codes.data(); track option._id) {
                  <sa-option [value]="option._id" [label]="option.label"></sa-option>
                }
              </sa-select>
            </div>
          }

          <div *appHasPerm="PERM.taxCodesUpdate" class="flex justify-end">
            <app-form-save-bar mode="embedded" />
          </div>
        </form>
      </sa-card>
    </ng-container>
  `,
  providers: [
    provideFormStore<TaxSettings, TaxSettings>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          enabled: fb.control(false),
          pricesIncludeTax: fb.control(false),
          defaultTaxCode: fb.control<ObjectId | null>(null),
        });
      },
      load: () => inject(TaxCodesApi).settings(),
      toForm: (row) => ({
        enabled: !!row?.enabled,
        pricesIncludeTax: !!row?.pricesIncludeTax,
        defaultTaxCode: row?.defaultTaxCode ?? null,
      }),
      submit: (value) => {
        const v = value as { enabled: boolean; pricesIncludeTax: boolean; defaultTaxCode: ObjectId | null };
        return inject(TaxCodesApi).updateSettings({
          enabled: v.enabled,
          pricesIncludeTax: v.pricesIncludeTax,
          // Always sent, and `''` — not null — when there is none: the API drops
          // every null from a body as "not sent", which would keep the old default.
          defaultTaxCode: v.defaultTaxCode || '',
        });
      },
      successToastKey: 'lis.taxes.settings.saved',
      embedded: true,
    }),
  ],
})
export class TaxSettingsCard {
  protected readonly PERM = PERM;
  protected readonly store = inject(FormStoreProvider) as FormStore<TaxSettings, TaxSettings>;
  protected readonly form = this.store.form;

  /** Saved — the page re-reads its codes, which the first switch-on creates. */
  readonly saved = output<void>();

  private readonly destroyRef = inject(DestroyRef);

  /** The two options only mean anything with tax on, so they appear with it. */
  protected readonly enabled = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => !!this.form.getRawValue().enabled),
    ),
    { initialValue: false },
  );

  constructor() {
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.saved.emit());
  }
}
