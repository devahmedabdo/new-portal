import { Component, input, TemplateRef, viewChild } from '@angular/core';

@Component({
  selector: 'tab',
  template: `<ng-template #tab><ng-content></ng-content></ng-template>`,
})
export class Tab {
  label = input<string>('');
  classes = input<string>('');
  badge = input<string | number>('');
  url = input<string>()
  content = viewChild<TemplateRef<null>>('tab');
}
