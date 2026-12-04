import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Badge, Btn, Card, Icon, Option, SaControl, Select, Selection, ToastService } from '@space/ui';

import { AI_PROVIDERS, AiConnection, AiDraft, AiModelOption, AiProvider } from './data-access/ai.api';
import { AiState } from './ai.state';

/**
 * The laboratory's connections to AI providers — each with ITS key, used on
 * its own quota. A key is typed once and never shown again (the server answers
 * its last four characters); testing and listing models happen before saving,
 * on what is being typed, so a wrong key is found in the form, not later.
 */
@Component({
  selector: 'app-ai-connections',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, DatePipe, Alert, Badge, Btn, Card, Icon, Option, SaControl, Select, Selection],
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4" data-ai-connections>
        <p class="text-sm text-ink-secondary">{{ t('lis.ai.connections.intro') }}</p>

        @for (c of state.connections(); track c._id) {
          <div class="grid gap-3 rounded-2xl border border-edge bg-panel p-4" data-ai-connection [attr.data-provider]="c.provider">
            <div class="flex flex-wrap items-center gap-2">
              <sa-icon icon="sparkles" class="text-primary-600 dark:text-primary-400" />
              <strong class="text-ink">{{ c.name }}</strong>
              <sa-badge color="neutral">{{ state.providerName(c.provider) }}</sa-badge>
              @if (c.isDefault) {
                <sa-badge color="success" data-ai-default>{{ t('lis.ai.connections.default') }}</sa-badge>
              }
              @if (!c.enabled) {
                <sa-badge color="warning">{{ t('lis.ai.connections.off') }}</sa-badge>
              }
            </div>
            <div class="grid gap-1 text-sm sm:grid-cols-3">
              <div>
                <span class="text-ink-secondary">{{ t('lis.ai.connections.model') }}:</span>
                @if (c.model) {
                  <bdi class="ms-1 font-mono text-xs" dir="ltr">{{ c.model }}</bdi>
                } @else {
                  <span class="ms-1 text-warning-600 dark:text-warning-400" data-ai-no-model>{{ t('lis.ai.connections.noModel') }}</span>
                }
              </div>
              <div>
                <span class="text-ink-secondary">{{ t('lis.ai.connections.key') }}:</span>
                <bdi class="ms-1 font-mono text-xs" dir="ltr">{{ c.keyHint }}</bdi>
              </div>
              <div>
                @if (c.lastTest; as last) {
                  @if (last.ok) {
                    <span class="text-success-600 dark:text-success-400" data-ai-last-test="ok">✓ {{ t('lis.ai.connections.testedOk', { ms: last.latencyMs ?? 0 }) }}</span>
                  } @else {
                    <span class="text-error-600 dark:text-error-400" data-ai-last-test="failed">{{ state.reason(last.reason, last.detail) }}</span>
                  }
                  <span class="ms-1 text-xs text-ink-secondary">{{ last.at | date: 'short' }}</span>
                } @else {
                  <span class="text-ink-secondary">{{ t('lis.ai.connections.notTested') }}</span>
                }
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              @if (state.canTest) {
                <sa-btn icon="network" [loading]="busy() === 'test:' + c._id" (clicked)="testSaved(c)" data-ai-test-saved>{{ t('lis.ai.connections.test') }}</sa-btn>
              }
              @if (state.canUpdate) {
                <sa-btn icon="edit" (clicked)="edit(c)" data-ai-edit>{{ t('lis.ai.connections.edit') }}</sa-btn>
                @if (!c.isDefault && c.enabled) {
                  <sa-btn icon="circle-check" [loading]="busy() === 'default:' + c._id" (clicked)="makeDefault(c)">{{ t('lis.ai.connections.makeDefault') }}</sa-btn>
                }
                <sa-btn [icon]="c.enabled ? 'unlink' : 'link'" [loading]="busy() === 'enable:' + c._id" (clicked)="toggle(c)">
                  {{ c.enabled ? t('lis.ai.connections.switchOff') : t('lis.ai.connections.switchOn') }}
                </sa-btn>
                <sa-btn icon="delete" color="error" [loading]="busy() === 'delete:' + c._id" (clicked)="remove(c)" data-ai-delete>
                  {{ confirming() === c._id ? t('lis.ai.connections.confirmDelete') : t('lis.ai.connections.delete') }}
                </sa-btn>
              }
            </div>
          </div>
        } @empty {
          <sa-alert color="neutral" icon="sparkles" data-ai-no-connections>{{ t('lis.ai.connections.none') }}</sa-alert>
        }

        @if (state.canUpdate && !open()) {
          <div>
            <sa-btn variant="primary" icon="plus" (clicked)="add()" data-ai-add>{{ t('lis.ai.connections.add') }}</sa-btn>
          </div>
        }

        @if (open()) {
          <sa-card [title]="editingId() ? t('lis.ai.form.editTitle') : t('lis.ai.form.addTitle')" data-ai-form>
            <div class="grid gap-4">
              <div class="grid gap-4 sm:grid-cols-2">
                <sa-select [label]="t('lis.ai.form.provider')" [ngModel]="provider()" (ngModelChange)="pickProvider($event)" [can_clear]="false" [disabled]="!!editingId()" data-ai-provider>
                  @for (id of providerIds; track id) {
                    <sa-option [value]="id" [label]="state.providerName(id)"></sa-option>
                  }
                </sa-select>
                <sa-control [label]="t('lis.ai.form.name')" [ngModel]="name()" (ngModelChange)="name.set($event)" [maxLength]="80" [required]="true"></sa-control>
              </div>
              @if (info(); as p) {
                <p class="text-xs text-ink-secondary" data-ai-key-help>
                  {{ t('lis.ai.form.keyFrom', { provider: p.name }) }}
                  <a class="text-primary-600 underline dark:text-primary-400" [href]="p.keyUrl" target="_blank" rel="noopener noreferrer"><bdi dir="ltr">{{ p.keyUrl }}</bdi></a>
                  @if (p.freeTier) {
                    · {{ t('lis.ai.form.freeTier') }}
                  }
                </p>
              }
              <div class="grid gap-4 sm:grid-cols-2">
                <sa-control type="password" autocomplete="new-password" [label]="t('lis.ai.form.apiKey')"
                  [placeholder]="editingId() ? t('lis.ai.form.keepKey', { hint: editingHint() }) : ''"
                  [ngModel]="apiKey()" (ngModelChange)="apiKey.set($event)" [required]="!editingId()" data-ai-api-key></sa-control>
                @if (info()?.needsAccountId) {
                  <sa-control [label]="t('lis.ai.form.accountId')" [hint]="t('lis.ai.form.accountIdHint')" [ngModel]="accountId()" (ngModelChange)="accountId.set($event)" [required]="true" data-ai-account></sa-control>
                }
              </div>

              <!-- The model, chosen for a person who need not know what one is: the server orders
                   them best first and picks three; the full list is there for whoever wants it. -->
              <div class="grid gap-3 rounded-xl border border-edge p-3" data-ai-model-choice>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-sm font-semibold text-ink">{{ t('lis.ai.form.chooseModel') }}</span>
                  <sa-btn icon="reload" [loading]="busy() === 'models'" [disabled]="!canReach()" (clicked)="loadModels()" data-ai-load-models>
                    {{ models().length ? t('lis.ai.form.reloadModels') : t('lis.ai.form.loadModels') }}
                  </sa-btn>
                </div>

                @if (!models().length) {
                  <p class="text-xs text-ink-secondary">{{ t('lis.ai.form.loadFirst') }}</p>
                  <sa-control [label]="t('lis.ai.form.model')" [hint]="t('lis.ai.form.modelHint')" [ngModel]="model()" (ngModelChange)="model.set($event)" data-ai-model></sa-control>
                } @else {
                  @if (hasFree() && hasPaid()) {
                    <sa-selection type="switch" [ngModel]="freeOnly()" (ngModelChange)="setFreeOnly(!!$event)" data-ai-free-only>{{ t('lis.ai.form.freeOnly') }}</sa-selection>
                  } @else if (!hasFree()) {
                    <p class="text-xs text-warning-600 dark:text-warning-400" data-ai-no-free>{{ t('lis.ai.form.noFree') }}</p>
                  }

                  <div class="grid gap-2 sm:grid-cols-3" data-ai-tiers>
                    @for (m of picks(); track m.id) {
                      <button type="button" class="grid content-start gap-1 rounded-xl border-2 p-3 text-start transition hover:border-primary-400"
                        [class.border-primary-500]="m.id === model()" [class.bg-primary-50]="m.id === model()" [class.dark:bg-primary-950]="m.id === model()"
                        [class.border-edge]="m.id !== model()" (click)="model.set(m.id)" [attr.data-ai-tier]="m.tier" [attr.aria-pressed]="m.id === model()">
                        <span class="flex flex-wrap items-center gap-1 text-sm font-semibold text-ink">
                          {{ t('lis.ai.tier.' + m.tier) }}
                          @if (m.free) {
                            <sa-badge color="success">{{ t('lis.ai.form.free') }}</sa-badge>
                          }
                        </span>
                        <span class="text-xs leading-5 text-ink-secondary">{{ t('lis.ai.tier.' + m.tier + 'Hint') }}</span>
                        <bdi class="truncate font-mono text-[11px] text-ink-secondary" dir="ltr">{{ m.name }}</bdi>
                      </button>
                    }
                  </div>

                  <button type="button" class="justify-self-start text-sm text-primary-600 underline dark:text-primary-400" (click)="showAll.set(!showAll())" data-ai-show-all>
                    {{ showAll() ? t('lis.ai.form.hideAll') : t('lis.ai.form.showAll', { count: filtered().length }) }}
                  </button>
                  @if (showAll()) {
                    <sa-control [label]="t('lis.ai.form.model')" [hint]="t('lis.ai.form.modelHint')" [ngModel]="model()" (ngModelChange)="model.set($event)" data-ai-model></sa-control>
                    <div class="grid max-h-64 overflow-y-auto rounded-lg border border-edge" data-ai-models>
                      @for (m of shownModels(); track m.id) {
                        <button type="button" class="flex items-center justify-between gap-2 border-b border-edge px-3 py-2 text-start text-sm last:border-0 hover:bg-panel-secondary"
                          [class.bg-panel-secondary]="m.id === model()" (click)="model.set(m.id)">
                          <bdi class="min-w-0 truncate" dir="ltr">{{ m.name }}</bdi>
                          <span class="flex shrink-0 gap-1">
                            @if (m.free) {
                              <sa-badge color="success">{{ t('lis.ai.form.free') }}</sa-badge>
                            }
                            @if (m.preview) {
                              <sa-badge color="warning">{{ t('lis.ai.form.preview') }}</sa-badge>
                            }
                          </span>
                        </button>
                      }
                      @if (filtered().length > shownModels().length) {
                        <span class="px-3 py-2 text-xs text-ink-secondary">{{ t('lis.ai.form.moreModels', { count: filtered().length - shownModels().length }) }}</span>
                      }
                    </div>
                  }
                }
              </div>

              @if (message(); as m) {
                <sa-alert [color]="m.warn ? 'warning' : m.ok ? 'success' : 'error'" data-ai-form-message>{{ m.text }}</sa-alert>
              }

              <div class="flex flex-wrap gap-2">
                <sa-btn variant="primary" icon="circle-check" [loading]="busy() === 'save'" [disabled]="!canSave()" (clicked)="save()" data-ai-save>{{ t('lis.ai.form.save') }}</sa-btn>
                @if (state.canTest) {
                  <sa-btn icon="network" [loading]="busy() === 'test'" [disabled]="!canReach()" (clicked)="testDraft()" data-ai-test>{{ t('lis.ai.form.test') }}</sa-btn>
                }
                <sa-btn (clicked)="close()">{{ t('lis.ai.form.cancel') }}</sa-btn>
              </div>
            </div>
          </sa-card>
        }
      </div>
    </ng-container>
  `,
})
export class AiConnections {
  protected readonly state = inject(AiState);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  protected readonly providerIds = AI_PROVIDERS;

  protected readonly busy = signal<string | null>(null);
  protected readonly confirming = signal<string | null>(null);

  // ── the form ────────────────────────────────────────────────────────────────
  protected readonly open = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly editingHint = signal('');
  protected readonly provider = signal<AiProvider>('gemini');
  protected readonly name = signal('');
  protected readonly apiKey = signal('');
  protected readonly accountId = signal('');
  protected readonly model = signal('');
  /** The key's models, best first, as the server ranked them. */
  protected readonly models = signal<AiModelOption[]>([]);
  protected readonly message = signal<{ ok: boolean; text: string; warn?: boolean } | null>(null);
  /** «عرض المجاني فقط» (the owner, 2026-12-02). */
  protected readonly freeOnly = signal(false);
  protected readonly showAll = signal(false);

  protected readonly info = computed(() => this.state.providers().find((p) => p.id === this.provider()) ?? null);
  protected readonly hasFree = computed(() => this.models().some((m) => m.free));
  protected readonly hasPaid = computed(() => this.models().some((m) => !m.free));
  /** The models shown: all, or the free ones. */
  protected readonly filtered = computed(() => (this.freeOnly() ? this.models().filter((m) => m.free) : this.models()));
  /** The three to choose between — or, where the filter left none of them, the best of what is left. */
  protected readonly picks = computed(() => {
    const tiered = this.filtered().filter((m) => m.tier !== 'other');
    return tiered.length ? tiered : this.filtered().slice(0, 3);
  });
  /** The full list, narrowed by what is typed, the first sixty of it. */
  protected readonly shownModels = computed(() => {
    const typed = this.model().trim().toLowerCase();
    const all = this.filtered();
    const matching = typed && !all.some((m) => m.id.toLowerCase() === typed) ? all.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(typed)) : all;
    return matching.slice(0, 60);
  });
  /** A key to try: typed, or the saved one of the connection being edited. */
  protected readonly canReach = computed(() => {
    if (this.info()?.needsAccountId && !/^[0-9a-f]{32}$/i.test(this.accountId().trim())) return false;
    return !!this.editingId() || this.apiKey().trim().length >= 8;
  });
  protected readonly canSave = computed(() => !!this.name().trim() && this.canReach());

  protected add(): void {
    this.reset();
    this.pickProvider('gemini');
    this.open.set(true);
  }

  protected edit(c: AiConnection): void {
    this.reset();
    this.editingId.set(c._id);
    this.editingHint.set(c.keyHint);
    this.provider.set(c.provider);
    this.name.set(c.name);
    this.accountId.set(c.accountId ?? '');
    this.model.set(c.model);
    this.open.set(true);
    // Its key is saved: the ranked models straight away, the one it uses kept.
    this.loadModels();
  }

  protected close(): void {
    this.open.set(false);
    this.reset();
  }

  private reset(): void {
    this.editingId.set(null);
    this.editingHint.set('');
    this.name.set('');
    this.apiKey.set('');
    this.accountId.set('');
    this.model.set('');
    this.models.set([]);
    this.freeOnly.set(false);
    this.showAll.set(false);
    this.message.set(null);
  }

  protected pickProvider(id: AiProvider | null): void {
    if (!id) return;
    const before = this.state.providerName(this.provider());
    this.provider.set(id);
    // The name follows the provider until someone types one of their own.
    if (!this.name().trim() || this.name() === before) this.name.set(this.state.providerName(id));
    this.models.set([]);
    this.freeOnly.set(false);
    this.showAll.set(false);
    this.message.set(null);
  }

  private draft(): AiDraft {
    return {
      ...(this.editingId() ? { connectionId: this.editingId() } : { provider: this.provider() }),
      ...(this.apiKey().trim() ? { apiKey: this.apiKey().trim() } : {}),
      ...(this.info()?.needsAccountId ? { accountId: this.accountId().trim().toLowerCase() } : {}),
      ...(this.model().trim() ? { model: this.model().trim() } : {}),
    };
  }

  protected loadModels(): void {
    this.busy.set('models');
    this.message.set(null);
    const { model: _model, ...draft } = this.draft();
    this.state.api.models(draft).subscribe({
      next: (answer) => {
        this.busy.set(null);
        if (answer.ok) {
          this.models.set(answer.models);
          this.showAll.set(false);
          // Free only, where there is a choice — unless the connection already uses a paid one.
          const saved = this.model().trim();
          const current = answer.models.find((m) => m.id === saved);
          this.freeOnly.set(this.hasFree() && this.hasPaid() && (!current || current.free));
          this.pickRecommended();
          // A saved model the list does not have (an audio one, one gone): replaced, and said — nothing is saved until Save.
          if (saved && !current && this.model() !== saved) {
            this.message.set({ ok: true, warn: true, text: this.transloco.translate('lis.ai.form.replacedModel', { model: saved }) });
          }
          if (!answer.models.length) this.message.set({ ok: false, text: this.transloco.translate('lis.ai.form.noModels') });
        } else this.message.set({ ok: false, text: this.state.reason(answer.reason, answer.detail) });
      },
      error: () => this.busy.set(null),
    });
  }

  /** The recommended model of what is shown, unless one of the shown ones is chosen already. */
  private pickRecommended(): void {
    const shown = this.filtered();
    if (shown.some((m) => m.id === this.model().trim())) return;
    const best = shown.find((m) => m.tier === 'recommended') ?? shown[0];
    if (best) this.model.set(best.id);
  }

  protected setFreeOnly(on: boolean): void {
    this.freeOnly.set(on);
    this.pickRecommended();
  }

  protected testDraft(): void {
    this.busy.set('test');
    this.message.set(null);
    this.state.api.test(this.draft()).subscribe({
      next: (answer) => {
        this.busy.set(null);
        this.message.set(
          answer.ok
            ? { ok: true, text: this.transloco.translate(answer.model ? 'lis.ai.form.testOkModel' : 'lis.ai.form.testOkKey', { ms: answer.latencyMs, model: answer.model ?? '' }) }
            : { ok: false, text: this.state.reason(answer.reason, answer.detail) },
        );
        if (this.editingId()) this.state.reloadConnections();
      },
      error: () => this.busy.set(null),
    });
  }

  protected save(): void {
    if (!this.canSave()) return;
    this.busy.set('save');
    const id = this.editingId();
    const accountId = this.info()?.needsAccountId ? this.accountId().trim().toLowerCase() : undefined;
    const request = id
      ? this.state.api.update(id, { name: this.name().trim(), model: this.model().trim(), ...(this.apiKey().trim() ? { apiKey: this.apiKey().trim() } : {}), ...(accountId ? { accountId } : {}) })
      : this.state.api.create({ name: this.name().trim(), provider: this.provider(), apiKey: this.apiKey().trim(), model: this.model().trim(), ...(accountId ? { accountId } : {}) });
    request.subscribe({
      next: () => {
        this.busy.set(null);
        this.toaster.show({ message: this.transloco.translate('lis.ai.form.saved'), icon: 'circle-check', type: 'success' });
        this.close();
        this.state.reloadConnections();
      },
      error: () => this.busy.set(null),
    });
  }

  protected testSaved(c: AiConnection): void {
    this.busy.set(`test:${c._id}`);
    this.state.api.test({ connectionId: c._id }).subscribe({
      next: () => {
        this.busy.set(null);
        this.state.reloadConnections();
      },
      error: () => this.busy.set(null),
    });
  }

  protected makeDefault(c: AiConnection): void {
    const settings = this.state.settings();
    if (!settings) return;
    this.busy.set(`default:${c._id}`);
    this.state.api.saveSettings({ ...settings.preferences, defaultConnection: c._id }).subscribe({
      next: (saved) => {
        this.busy.set(null);
        this.state.settings.set(saved);
        this.state.reloadConnections();
      },
      error: () => this.busy.set(null),
    });
  }

  protected toggle(c: AiConnection): void {
    this.busy.set(`enable:${c._id}`);
    this.state.api.update(c._id, { enabled: !c.enabled }).subscribe({
      next: () => {
        this.busy.set(null);
        this.state.reloadConnections();
      },
      error: () => this.busy.set(null),
    });
  }

  /** Two presses: the first asks, the second deletes — a key cannot be brought back. */
  protected remove(c: AiConnection): void {
    if (this.confirming() !== c._id) {
      this.confirming.set(c._id);
      return;
    }
    this.confirming.set(null);
    this.busy.set(`delete:${c._id}`);
    this.state.api.remove(c._id).subscribe({
      next: () => {
        this.busy.set(null);
        this.state.reloadConnections();
        this.state.api.settings().subscribe((settings) => this.state.settings.set(settings));
      },
      error: () => this.busy.set(null),
    });
  }
}
