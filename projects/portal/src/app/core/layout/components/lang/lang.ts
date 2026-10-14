import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LangService } from '@space/core-translate';
import { Btn, Icon } from '@space/ui';

/**
 * Language switch. `LangService.set` reloads the page on purpose: server
 * responses (error messages, lookup labels) are localized from `x-lang`, so
 * already-loaded data would otherwise stay in the previous language.
 */
@Component({
  selector: 'app-lang',
  imports: [Btn, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-btn classes="icon size-9" variant="" (clicked)="lang.toggle()">
      <sa-icon [size]="20" icon="lang"></sa-icon>
    </sa-btn>
  `,
})
export class Lang {
  protected readonly lang = inject(LangService);
}
