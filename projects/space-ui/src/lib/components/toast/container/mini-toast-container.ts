import { Icon } from '../../icon/icon';
import { Component, inject, ViewEncapsulation } from '@angular/core';
import { ToastData } from '../interfaces/toast';
import { LangPipe } from '../../../pipes/lang-pipe';
import { TOAST_CONFIG, ToastConfig } from '../toast-config';

@Component({
  selector: 'mini-toast-container',
  imports: [LangPipe, Icon],
  template: `
    <div class="flex flex-col gap-3">
      @for (toast of toasts; track toast.id;) {
        <div class="rounded-full text-sm flex gap-2 items-center w-fit bg-neutral-900 text-white px-4 py-2" animate.enter="slide-enter-bottom" animate.leave="slide-leave-bottom">
          <sa-icon [icon]="toast.icon ?? 'circle-info'"  [size]="20"></sa-icon>
          {{toast.message!|lang}}
          <sa-icon class="cursor-pointer p-1" [size]="20" (click)="toasts.splice($index,1)" icon="x"></sa-icon>
        </div> 
      }
    </div>
  `,
  styleUrls: ['../../../animations/css/slide.css'],
  encapsulation: ViewEncapsulation.None
})
export class MiniToastContainer {
  private readonly _config = inject(TOAST_CONFIG, { optional: true }) as ToastConfig | undefined;
  toasts: ToastData[] = [];
  addToast(toast: ToastData) {
    this.toasts.push(toast);
    setTimeout(() => {
      const index = this.toasts.findIndex(e => toast.id == e.id)
      this.toasts.splice(index, 1)
    }, toast.duration ?? this._config?.duration ?? 5000)
  }

}
