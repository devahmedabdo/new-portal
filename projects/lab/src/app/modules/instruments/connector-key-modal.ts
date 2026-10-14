import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn } from '@space/ui';
import { ModalShell } from '@space/ui-modal';

import { ApiService } from '../../core/services/api.service';

interface ConnectorKeyData {
  name: string;
  key: string;
}

/**
 * The connector's key — shown here once, and never again: the server keeps
 * only its hash. With it, the address the desktop app talks to, so a person
 * setting up the PC in the laboratory has both in one place.
 */
@Component({
  selector: 'app-connector-key-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Alert, Btn],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.instruments.connector.keyTitle', { name: data.name })" size="md" variant="top">
        <div class="grid gap-4">
          <sa-alert color="warning">{{ t('lis.instruments.connector.keyOnce') }}</sa-alert>

          <div>
            <div class="mb-1 text-xs text-ink-secondary">{{ t('lis.instruments.connector.server') }}</div>
            <div class="flex items-center gap-2">
              <bdi class="grow select-all break-all rounded-lg bg-panel-secondary p-2 font-mono text-sm" data-connector-server>{{ server }}</bdi>
              <sa-btn icon="copy" variant="edge" [title]="t('common.copy')" (clicked)="copy(server, 'server')"></sa-btn>
            </div>
          </div>

          <div>
            <div class="mb-1 text-xs text-ink-secondary">{{ t('lis.instruments.connector.key') }}</div>
            <div class="flex items-center gap-2">
              <bdi class="grow select-all break-all rounded-lg bg-panel-secondary p-2 font-mono text-sm" data-connector-key>{{ data.key }}</bdi>
              <sa-btn icon="copy" variant="edge" [title]="t('common.copy')" (clicked)="copy(data.key, 'key')"></sa-btn>
            </div>
            @if (copied()) {
              <p class="mt-1 text-xs text-success-600">{{ t('lis.instruments.connector.copied') }}</p>
            }
          </div>

          <ol class="list-decimal ps-5 text-sm text-ink-secondary">
            <li>{{ t('lis.instruments.connector.step1') }}</li>
            <li>{{ t('lis.instruments.connector.step2') }}</li>
            <li>{{ t('lis.instruments.connector.step3') }}</li>
          </ol>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class ConnectorKeyModal {
  protected readonly data = inject<ConnectorKeyData>(DIALOG_DATA);
  /** The API the desktop app talks to — this dashboard's own, as the browser reaches it. */
  protected readonly server = inject(ApiService).baseUrl;
  protected readonly copied = signal<string>('');

  protected copy(value: string, what: string): void {
    // Some app views refuse the clipboard: the text is selectable either way.
    navigator.clipboard?.writeText(value).then(
      () => this.copied.set(what),
      () => this.copied.set(''),
    );
  }
}
