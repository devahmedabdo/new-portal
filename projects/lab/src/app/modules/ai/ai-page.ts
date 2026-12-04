import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Loading, Tab, TabContent, Tabs } from '@space/ui';

import { AiConnections } from './ai-connections';
import { AiPreferencesTab } from './ai-preferences';
import { AiTry } from './ai-try';
import { AiUsageTab } from './ai-usage';
import { AiState } from './ai.state';

/**
 * `/ai` — the laboratory's AI (lab API `modules/ai`, FRONTEND.md there): its
 * connections to providers with its OWN keys and quotas, its preferences for
 * every answer with a box to try them beside, and what was used. Three tabs,
 * kept in the address (`?tab_url=`).
 */
@Component({
  selector: 'app-ai-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [AiState],
  imports: [TranslocoDirective, Alert, Btn, Loading, Tabs, Tab, TabContent, AiConnections, AiPreferencesTab, AiTry, AiUsageTab],
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4" data-ai-page>
        @if (state.loading()) {
          <sa-loading classes="h-[40dvh]" />
        } @else if (state.failed()) {
          <sa-alert color="error" data-ai-failed>
            <div class="flex flex-wrap items-center gap-3">
              <span>{{ t('lis.ai.failed') }}</span>
              <sa-btn icon="reload" (clicked)="state.load()">{{ t('lis.ai.retry') }}</sa-btn>
            </div>
          </sa-alert>
        } @else {
          <sa-tabs [render_if_active]="true" scroll_class="bg-panel-secondary">
            <tab [label]="t('lis.ai.tabs.connections')" url="connections" [badge]="state.connections().length || ''">
              <ng-template tabContent><app-ai-connections /></ng-template>
            </tab>
            <!-- The preferences and Try side by side (the owner, 2026-12-02: «merge tab test and tab preferences»): change, save, ask. -->
            <tab [label]="t('lis.ai.tabs.preferences')" url="preferences">
              <ng-template tabContent>
                <div class="grid items-start gap-4 xl:grid-cols-2" data-ai-preferences-and-try>
                  <app-ai-preferences />
                  @if (state.canAsk) {
                    <app-ai-try />
                  }
                </div>
              </ng-template>
            </tab>
            <tab [label]="t('lis.ai.tabs.usage')" url="usage">
              <ng-template tabContent><app-ai-usage /></ng-template>
            </tab>
          </sa-tabs>
        }
      </div>
    </ng-container>
  `,
})
export class AiPage {
  protected readonly state = inject(AiState);

  constructor() {
    this.state.load();
  }
}
