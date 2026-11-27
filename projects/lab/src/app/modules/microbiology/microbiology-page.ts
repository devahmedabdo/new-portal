import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { Alert, Badge, Btn, Loading, Option, SaControl, Select, Tab, Tabs, ToastService, TooltipDirective } from '@space/ui';

import { PERM } from '../../core/permissions/perm-keys';
import { MicrobiologyApi } from './data-access/microbiology.api';
import {
  AntibioticPanel,
  MicroAntibiotic,
  MicroOrganism,
  MicrobiologyLists,
  ORGANISM_GROUPS,
} from './data-access/microbiology.models';

type ListName = keyof MicrobiologyLists;

/**
 * The laboratory's microbiology lists — the organisms it reports, the
 * antibiotics it tests, and the PANELS they are tested in ("Gram-negative,
 * urine"). A culture is entered from them: picking an organism starts its
 * panel, and each antibiotic is then one press.
 *
 * Until the laboratory saves its own, the standard lists stand in (and the page
 * says so), so the first culture needs no setting up. The three are saved
 * together, whole (`PUT /microbiology`); the server refuses a code twice, a
 * panel naming a drug not in the list, an organism naming a panel not in it —
 * and says which row.
 *
 * Results keep the names they were entered with, so renaming or removing an
 * entry here changes no report already issued.
 */
@Component({
  selector: 'app-microbiology-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, Tabs, Tab, SaControl, Select, Option, Btn, Alert, Badge, Loading, TooltipDirective],
  template: `
    <ng-container *transloco="let t">
      @if (!lists()) {
        @if (loadError(); as message) {
          <sa-alert color="error">{{ message }}</sa-alert>
        } @else {
          <sa-loading></sa-loading>
        }
      } @else {
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm text-ink-secondary">{{ t('lis.microbiology.hint') }}</p>
            @if (isDefault()) {
              <sa-badge color="primary" class="mt-1 inline-block" data-micro-default>{{ t('lis.microbiology.standard') }}</sa-badge>
            }
          </div>
          @if (canEdit) {
            <div class="flex flex-wrap gap-2">
              <sa-btn icon="reload" (clicked)="restoreStandard()" data-micro-restore>{{ t('lis.microbiology.restore') }}</sa-btn>
              <sa-btn variant="primary" color="success" icon="check-mark" [loading]="saving()" [disabled]="!dirty()"
                (clicked)="save()" data-micro-save>{{ t('common.save') }}</sa-btn>
            </div>
          }
        </div>

        @if (saveError(); as message) {
          <sa-alert color="error" class="mb-4 block" data-micro-error>
            <p>{{ message }}</p>
            @for (line of saveProblems(); track line) {
              <p class="text-xs" >{{ line }}</p>
            }
          </sa-alert>
        }

        <sa-tabs>
          <!-- ----- organisms ----- -->
          <tab [label]="t('lis.microbiology.organisms')" [badge]="lists()!.organisms.length">
            <div class="grid gap-2" data-micro-organisms>
              @for (organism of lists()!.organisms; track $index; let i = $index) {
                <div class="grid items-end gap-2 rounded-lg bg-panel border border-edge p-2 sm:grid-cols-[7rem_minmax(0,1fr)_10rem_12rem_auto]" data-micro-row>
                  <sa-control [ngModel]="organism.code" (ngModelChange)="patch('organisms', i, { code: upper($event) })"
                    [ngModelOptions]="{ standalone: true }" [readonly]="!canEdit" [label]="t('lis.microbiology.code')" ></sa-control>
                  <sa-control [ngModel]="organism.name" (ngModelChange)="patch('organisms', i, { name: $event ?? '' })"
                    [ngModelOptions]="{ standalone: true }" [readonly]="!canEdit" [label]="t('lis.microbiology.name')" ></sa-control>
                  <sa-select [ngModel]="organism.group" (ngModelChange)="patch('organisms', i, { group: $event })"
                    [ngModelOptions]="{ standalone: true }" [disabled]="!canEdit" [can_clear]="false" [label]="t('lis.microbiology.group')">
                    @for (group of GROUPS; track group) {
                      <sa-option [value]="group" [label]="t('lis.microbiology.groups.' + group)"></sa-option>
                    }
                  </sa-select>
                  <sa-select [ngModel]="organism.panel ?? ''" (ngModelChange)="patch('organisms', i, { panel: $event || undefined })"
                    [ngModelOptions]="{ standalone: true }" [disabled]="!canEdit" [label]="t('lis.microbiology.panel')">
                    @for (panel of lists()!.panels; track panel.code) {
                      <sa-option [value]="panel.code" [label]="panel.name"></sa-option>
                    }
                  </sa-select>
                  @if (canEdit) {
                    <sa-btn icon="delete" color="error" [saTooltip]="t('common.delete')" (clicked)="remove('organisms', i)"></sa-btn>
                  }
                </div>
              }
              @if (canEdit) {
                <sa-btn icon="plus" class="justify-self-start" (clicked)="addOrganism()" data-micro-add-organism>{{ t('lis.microbiology.addOrganism') }}</sa-btn>
              }
            </div>
          </tab>

          <!-- ----- antibiotics ----- -->
          <tab [label]="t('lis.microbiology.antibiotics')" [badge]="lists()!.antibiotics.length">
            <div class="grid gap-2" data-micro-antibiotics>
              @for (drug of lists()!.antibiotics; track $index; let i = $index) {
                <div class="grid items-end gap-2 rounded-lg border bg-panel border-edge p-2 sm:grid-cols-[7rem_minmax(0,1fr)_14rem_auto]" data-micro-row>
                  <sa-control [ngModel]="drug.code" (ngModelChange)="patch('antibiotics', i, { code: upper($event) })"
                    [ngModelOptions]="{ standalone: true }" [readonly]="!canEdit" [label]="t('lis.microbiology.code')" ></sa-control>
                  <sa-control [ngModel]="drug.name" (ngModelChange)="patch('antibiotics', i, { name: $event ?? '' })"
                    [ngModelOptions]="{ standalone: true }" [readonly]="!canEdit" [label]="t('lis.microbiology.name')" ></sa-control>
                  <sa-control [ngModel]="drug.family ?? ''" (ngModelChange)="patch('antibiotics', i, { family: $event || undefined })"
                    [ngModelOptions]="{ standalone: true }" [readonly]="!canEdit" [label]="t('lis.microbiology.family')" ></sa-control>
                  @if (canEdit) {
                    <sa-btn icon="delete" color="error" [saTooltip]="t('common.delete')" (clicked)="remove('antibiotics', i)"></sa-btn>
                  }
                </div>
              }
              @if (canEdit) {
                <sa-btn icon="plus" class="justify-self-start" (clicked)="addAntibiotic()" data-micro-add-antibiotic>{{ t('lis.microbiology.addAntibiotic') }}</sa-btn>
              }
            </div>
          </tab>

          <!-- ----- panels ----- -->
          <tab [label]="t('lis.microbiology.panels')" [badge]="lists()!.panels.length">
            <p class="mb-3 text-xs text-ink-secondary">{{ t('lis.microbiology.panelsHint') }}</p>
            <div class="grid gap-3" data-micro-panels>
              @for (panel of lists()!.panels; track $index; let i = $index) {
                <div class="grid gap-2 rounded-lg bg-panel border border-edge p-2" data-micro-row>
                  <div class="grid items-end gap-2 sm:grid-cols-[7rem_minmax(0,1fr)_auto]">
                    <sa-control [ngModel]="panel.code" (ngModelChange)="patch('panels', i, { code: upper($event) })"
                      [ngModelOptions]="{ standalone: true }" [readonly]="!canEdit" [label]="t('lis.microbiology.code')" ></sa-control>
                    <sa-control [ngModel]="panel.name" (ngModelChange)="patch('panels', i, { name: $event ?? '' })"
                      [ngModelOptions]="{ standalone: true }" [readonly]="!canEdit" [label]="t('lis.microbiology.name')"></sa-control>
                    @if (canEdit) {
                      <sa-btn icon="delete" color="error" [saTooltip]="t('common.delete')" (clicked)="remove('panels', i)"></sa-btn>
                    }
                  </div>
                  <sa-select [multiple]="true" [show_search]="true" [hug_height]="true" [ngModel]="panel.antibiotics"
                    (ngModelChange)="patch('panels', i, { antibiotics: $event ?? [] })" [ngModelOptions]="{ standalone: true }"
                    [disabled]="!canEdit" [label]="t('lis.microbiology.panelAntibiotics')">
                    @for (drug of lists()!.antibiotics; track drug.code) {
                      <sa-option [value]="drug.code" [label]="drug.name"></sa-option>
                    }
                  </sa-select>
                </div>
              }
              @if (canEdit) {
                <sa-btn icon="plus" class="justify-self-start" (clicked)="addPanel()" data-micro-add-panel>{{ t('lis.microbiology.addPanel') }}</sa-btn>
              }
            </div>
          </tab>
        </sa-tabs>
      }
    </ng-container>
  `,
})
export class MicrobiologyPage {
  private readonly api = inject(MicrobiologyApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);

  /** Saving takes the catalogue's right to change a test; reading, only a sign-in. */
  protected readonly canEdit = inject(PermissionsService).has(PERM.testDefinitionsUpdate);
  protected readonly GROUPS = ORGANISM_GROUPS;

  protected readonly lists = signal<MicrobiologyLists | null>(null);
  protected readonly isDefault = signal(false);
  /** What was last loaded or saved, to tell an edit from nothing. */
  private readonly saved = signal('');
  protected readonly saving = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saveError = signal<string | null>(null);
  protected readonly saveProblems = signal<string[]>([]);

  protected readonly dirty = computed(() => {
    const lists = this.lists();
    // The standard lists are saveable as they are: saving them makes them the lab's.
    return !!lists && (this.isDefault() || JSON.stringify(lists) !== this.saved());
  });

  constructor() {
    this.api.lists().subscribe({
      next: ({ isDefault, ...lists }) => this.take(lists, isDefault),
      error: (error: unknown) =>
        this.loadError.set(error instanceof ApiError ? error.message : this.transloco.translate('common.loadError')),
    });
  }

  protected upper(value: string | null): string {
    return (value ?? '').trim().toUpperCase();
  }

  protected patch<K extends ListName>(list: K, index: number, change: Partial<MicrobiologyLists[K][number]>): void {
    const lists = this.lists();
    if (!lists) return;
    const rows = (lists[list] as MicrobiologyLists[K][number][]).map((row, i) => (i === index ? { ...row, ...change } : row));
    this.lists.set({ ...lists, [list]: rows });
  }

  protected remove(list: ListName, index: number): void {
    const lists = this.lists();
    if (!lists) return;
    this.lists.set({ ...lists, [list]: (lists[list] as unknown[]).filter((_, i) => i !== index) });
  }

  protected addOrganism(): void {
    this.append('organisms', { code: '', name: '', group: 'gram_negative' } satisfies MicroOrganism);
  }

  protected addAntibiotic(): void {
    this.append('antibiotics', { code: '', name: '' } satisfies MicroAntibiotic);
  }

  protected addPanel(): void {
    this.append('panels', { code: '', name: '', antibiotics: [] } satisfies AntibioticPanel);
  }

  private append<K extends ListName>(list: K, row: MicrobiologyLists[K][number]): void {
    const lists = this.lists();
    if (!lists) return;
    this.lists.set({ ...lists, [list]: [...(lists[list] as unknown[]), row] });
  }

  /** The standard lists, in place of these — saved only when Save is pressed. */
  protected restoreStandard(): void {
    void this.confirm
      .ask({
        titleKey: 'lis.microbiology.restoreTitle',
        messageKey: 'lis.microbiology.restoreMessage',
        color: 'warning',
      })
      .then((ok) => {
        if (!ok) return;
        this.api.defaults().subscribe((defaults) => this.lists.set(defaults));
      });
  }

  protected save(): void {
    const lists = this.lists();
    if (!lists || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.saveProblems.set([]);
    this.api.save(lists).subscribe({
      next: ({ isDefault, ...saved }) => {
        this.saving.set(false);
        this.take(saved, isDefault);
        this.toaster.show({ message: this.transloco.translate('lis.microbiology.saved'), icon: 'circle-check', type: 'success' });
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.saveError.set(error instanceof ApiError ? error.message : this.transloco.translate('common.error'));
        // "organisms.3.code: duplicate" — which row, in the list's own numbering.
        if (error instanceof ApiValidationError) {
          this.saveProblems.set(
            Object.entries(error.errors ?? {}).map(([path, messages]) => `${this.rowLabel(path)}: ${[messages].flat()[0]}`),
          );
        }
      },
    });
  }

  /** `organisms.3.code` → "Organisms 4 · code". */
  private rowLabel(path: string): string {
    const [list, index, ...rest] = path.split('.');
    const name = ['organisms', 'antibiotics', 'panels'].includes(list)
      ? this.transloco.translate(`lis.microbiology.${list}`)
      : list;
    const row = Number.isFinite(Number(index)) ? ` ${Number(index) + 1}` : '';
    return `${name}${row}${rest.length ? ` · ${rest.join('.')}` : ''}`;
  }

  private take(lists: MicrobiologyLists, isDefault: boolean): void {
    this.lists.set(lists);
    this.isDefault.set(isDefault);
    this.saved.set(JSON.stringify(lists));
  }
}
