import { ThemeService } from '@space-core-bootstrap';
import { Component, inject, ViewEncapsulation } from '@angular/core';
import { Icon, Btn, } from '@space-ui/ui';

@Component({
  selector: 'app-theme',
  imports: [Icon, Btn,],
  templateUrl: './theme.html',
  encapsulation: ViewEncapsulation.None,
  styleUrl: './theme.scss',
})
export class Theme {
  readonly theme = inject(ThemeService);
  mode = this.theme.mode;
  changeMode() {
    console.log(this.mode);
    this.theme.set(this.mode() == 'dark' ? 'light' : 'dark');
  }
}
