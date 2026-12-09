import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { Option, Select, Selection, ToastService } from '@space/ui';

import { PERM } from '../../core/permissions/perm-keys';
import { VisitSettings, VisitSettingsService } from '../../core/settings/visit-settings';
import { INVOICE_PAPERS, InvoicePaper, InvoicePaperSettings } from '../visits/print/invoice-paper';

type Key = keyof VisitSettings;

interface Section {
  key: string;
  switches: readonly Key[];
}

/**
 * `/visit-settings` — how the laboratory runs its visits (the owner,
 * 2026-12-02): which steps it skips, what may go out before approval, and what
 * prints when a visit is saved. Each switch saves as it is flipped.
 *
 * A switch that another makes meaningless is not shown: results before
 * collection where collection is hidden (every sample is collected on save),
 * and printing or sending before approval where approval is hidden (every
 * result is approved as it is saved).
 */
@Component({
  selector: 'app-visit-settings-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, Selection, Select, Option],
  template: `
    <ng-container *transloco="let t">
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-4" data-visit-settings>
        <p class="text-sm text-ink-secondary">{{ t('lis.visitSettings.intro') }}</p>
        @for (section of sections; track section.key) {
          <section class="flex flex-col gap-4 rounded-2xl border border-edge bg-panel p-4" [attr.data-visit-settings-section]="section.key">
            <h2 class="text-sm font-semibold text-ink">{{ t('lis.visitSettings.sections.' + section.key) }}</h2>
            @for (key of section.switches; track key) {
              @if (shown(key)) {
                <sa-selection type="switch" [ngModel]="settings()[key]" (ngModelChange)="save(key, !!$event)"
                  [disabled]="!canEdit" [loading]="saving() === key" [attr.data-visit-setting]="key">
                  {{ t('lis.visitSettings.' + key) }}
                  <span selection-helper class="block text-xs font-normal text-ink-secondary">{{ t('lis.visitSettings.' + key + 'Hint') }}</span>
                </sa-selection>
              }
            }
            @if (section.key === 'invoice') {
              <!-- Per computer, like the tube labels' size: a receipt printer sits at one desk. -->
              <div class="max-w-sm" data-invoice-paper>
                <sa-select [label]="t('lis.visitSettings.invoicePaper')" [hint]="t('lis.visitSettings.invoicePaperHint')"
                  [ngModel]="invoicePaper.paper()" (ngModelChange)="setPaper($event)">
                  @for (paper of papers; track paper) {
                    <sa-option [value]="paper" [label]="t('lis.visitSettings.papers.' + paper)"></sa-option>
                  }
                </sa-select>
              </div>
            }
          </section>
        }
      </div>
    </ng-container>
  `,
})
export class VisitSettingsPage {
  private readonly service = inject(VisitSettingsService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected readonly canEdit = inject(PermissionsService).has(PERM.labProfileUpdate);
  protected readonly invoicePaper = inject(InvoicePaperSettings);
  protected readonly papers = INVOICE_PAPERS;
  protected readonly saving = signal<Key | null>(null);
  protected readonly sections: readonly Section[] = [
    { key: 'steps', switches: ['hideCollect', 'resultsBeforeCollection', 'hideApprove', 'amendWithoutReason'] },
    { key: 'tubes', switches: ['tubePerSection'] },
    { key: 'beforeApproval', switches: ['printBeforeApproval', 'whatsappBeforeApproval'] },
    { key: 'onSave', switches: ['printJobOrderOnSave', 'printInvoiceOnSave'] },
    { key: 'invoice', switches: ['invoiceHidePrices'] },
  ];

  constructor() {
    // Fresh from the server whenever the page opens: another PC may have changed them.
    this.service.reload();
  }

  protected settings(): VisitSettings {
    return this.service.settings();
  }

  protected shown(key: Key): boolean {
    const settings = this.settings();
    if (key === 'resultsBeforeCollection') return !settings.hideCollect;
    if (key === 'printBeforeApproval' || key === 'whatsappBeforeApproval') return !settings.hideApprove;
    return true;
  }

  /** This computer's paper for the client's invoice — kept here, not on the server. */
  protected setPaper(paper: InvoicePaper | null): void {
    if (paper) this.invoicePaper.set(paper);
  }

  protected save(key: Key, value: boolean): void {
    if (this.settings()[key] === value || this.saving()) return;
    this.saving.set(key);
    this.service.save({ [key]: value }).subscribe({
      next: () => {
        this.saving.set(null);
        this.toaster.show({ message: this.transloco.translate('lis.visitSettings.saved'), icon: 'circle-check', type: 'success' });
      },
      error: () => this.saving.set(null),
    });
  }
}
