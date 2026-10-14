import { ChangeDetectionStrategy, Component, inject, ViewEncapsulation } from '@angular/core';
import { ThemeService } from '@space/core-bootstrap';
import { Btn, Icon } from '@space/ui';

@Component({
  selector: 'app-theme',
  imports: [Icon, Btn],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-btn classes="icon size-9" variant="" class="theme-btn" (clicked)="toggle()">
      <sa-icon [size]="20" icon="sun"></sa-icon>
      <sa-icon [size]="20" icon="moon"></sa-icon>
    </sa-btn>
  `,
})
export class Theme {
  private readonly theme = inject(ThemeService);
  protected readonly mode = this.theme.mode;

  protected toggle(): void {
    this.theme.set(this.mode() === 'dark' ? 'light' : 'dark');
  }
}
