import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Btn, Card, Option, SaControl, Select, Selection, ToastService } from '@space/ui';

import { AI_LANGUAGES, AI_LENGTHS, AI_TONES, AiPreferences, CUSTOM_INSTRUCTIONS_MAX } from './data-access/ai.api';
import { AiState } from './ai.state';

/**
 * How every answer should read — the same for every provider: the server turns
 * these into one system text (shown under the form, as the AI gets it).
 */
@Component({
  selector: 'app-ai-preferences',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, Btn, Card, Option, SaControl, Select, Selection],
  template: `
    <ng-container *transloco="let t">
      @if (prefs(); as p) {
        <sa-card class="block" [title]="t('lis.ai.tabs.preferences')" [description]="t('lis.ai.preferences.intro')" data-ai-preferences>
        <div class="grid gap-4">
          <div class="grid gap-4 sm:grid-cols-3">
            <sa-select [label]="t('lis.ai.preferences.language')" [ngModel]="p.language" (ngModelChange)="set('language', $event)" [can_clear]="false" [disabled]="!state.canUpdate" data-ai-language>
              @for (v of languages; track v) {
                <sa-option [value]="v" [label]="t('lis.ai.language.' + v)"></sa-option>
              }
            </sa-select>
            <sa-select [label]="t('lis.ai.preferences.tone')" [ngModel]="p.tone" (ngModelChange)="set('tone', $event)" [can_clear]="false" [disabled]="!state.canUpdate" data-ai-tone>
              @for (v of tones; track v) {
                <sa-option [value]="v" [label]="t('lis.ai.tone.' + v)"></sa-option>
              }
            </sa-select>
            <sa-select [label]="t('lis.ai.preferences.length')" [ngModel]="p.length" (ngModelChange)="set('length', $event)" [can_clear]="false" [disabled]="!state.canUpdate" data-ai-length>
              @for (v of lengths; track v) {
                <sa-option [value]="v" [label]="t('lis.ai.length.' + v)"></sa-option>
              }
            </sa-select>
          </div>

          <div class="grid gap-2">
            <span class="text-sm font-medium text-ink">{{ t('lis.ai.preferences.formatting') }}</span>
            <div class="flex flex-wrap gap-4">
              @for (f of formats; track f) {
                <sa-selection type="checkbox" [ngModel]="p[f]" (ngModelChange)="set(f, !!$event)" [disabled]="!state.canUpdate" [attr.data-ai-format]="f">
                  {{ t('lis.ai.format.' + f) }}
                </sa-selection>
              }
            </div>
          </div>

          <sa-control type="textarea" [rows]="4" [maxLength]="max" [label]="t('lis.ai.preferences.custom')" [hint]="t('lis.ai.preferences.customHint', { max: max })"
            [ngModel]="p.customInstructions" (ngModelChange)="set('customInstructions', $event ?? '')" [readonly]="!state.canUpdate" data-ai-custom></sa-control>

          <sa-select [label]="t('lis.ai.preferences.defaultConnection')" [hint]="t('lis.ai.preferences.defaultHint')" [ngModel]="defaultConnection()" (ngModelChange)="pickDefault($event ?? null)" [disabled]="!state.canUpdate" data-ai-default-connection>
            @for (c of state.connections(); track c._id) {
              <sa-option [value]="c._id" [label]="c.name + ' — ' + state.providerName(c.provider)"></sa-option>
            }
          </sa-select>

          @if (state.canUpdate) {
            <div>
              <sa-btn variant="primary" icon="circle-check" [loading]="saving()" [disabled]="!dirty()" (clicked)="save()" data-ai-save-preferences>{{ t('lis.ai.preferences.save') }}</sa-btn>
            </div>
          }

          @if (state.settings()?.preview; as preview) {
            <details class="rounded-lg border border-edge" data-ai-preview>
              <summary class="cursor-pointer px-3 py-2 text-sm font-medium">{{ t('lis.ai.preferences.preview') }}</summary>
              <pre class="whitespace-pre-wrap border-t border-edge p-3 text-xs text-ink-secondary" dir="ltr">{{ preview }}</pre>
            </details>
          }
        </div>
        </sa-card>
      }
    </ng-container>
  `,
})
export class AiPreferencesTab {
  protected readonly state = inject(AiState);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected readonly languages = AI_LANGUAGES;
  protected readonly tones = AI_TONES;
  protected readonly lengths = AI_LENGTHS;
  protected readonly formats = ['bullets', 'headings', 'examples'] as const;
  protected readonly max = CUSTOM_INSTRUCTIONS_MAX;

  protected readonly prefs = signal<AiPreferences | null>(null);
  protected readonly defaultConnection = signal<string | null>(null);
  protected readonly dirty = signal(false);
  protected readonly saving = signal(false);

  constructor() {
    // The saved preferences, until the person changes one.
    effect(() => {
      const settings = this.state.settings();
      if (!settings || this.dirty()) return;
      this.prefs.set({ ...settings.preferences });
      this.defaultConnection.set(settings.defaultConnection);
    });
  }

  protected set<K extends keyof AiPreferences>(key: K, value: AiPreferences[K]): void {
    const current = this.prefs();
    if (!current || current[key] === value) return;
    this.prefs.set({ ...current, [key]: value });
    this.dirty.set(true);
  }

  protected pickDefault(id: string | null): void {
    if (id === this.defaultConnection()) return;
    this.defaultConnection.set(id);
    this.dirty.set(true);
  }

  protected save(): void {
    const prefs = this.prefs();
    if (!prefs) return;
    this.saving.set(true);
    this.state.api.saveSettings({ ...prefs, defaultConnection: this.defaultConnection() }).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.dirty.set(false);
        this.state.settings.set(saved);
        this.state.reloadConnections();
        this.toaster.show({ message: this.transloco.translate('lis.ai.preferences.saved'), icon: 'circle-check', type: 'success' });
      },
      error: () => this.saving.set(false),
    });
  }
}
