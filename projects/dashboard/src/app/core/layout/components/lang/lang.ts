import { Component, inject } from '@angular/core';
import { LangService } from '@space-core-translate';
import { Btn } from '@space-ui/ui';

@Component({
  selector: 'app-lang',
  imports: [Btn],
  templateUrl: './lang.html',
})
export class Lang {
  lang = inject(LangService)
  changeLanguage() {
    this.lang.toggle()
    location.reload();
  }

}
