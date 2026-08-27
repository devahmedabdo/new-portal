// toast-container.ts
import { Component, signal, ViewEncapsulation } from '@angular/core';
import { Toast } from '../toast';
import { ToastData } from '../interfaces/toast';

@Component({
  selector: 'toast-container',
  imports: [Toast],
  template: `
    <div class="flex flex-col gap-3">
      @for (toast of toasts(); track toast.id) {
        <sa-toast
          animate.enter="slide-enter-end" animate.leave="slide-leave-end"
          [type]="toast?.type!"
          [duration]="toast.duration!"
          [message]="toast.message"
          [header]="toast.header"
          [icon]="toast.icon!"
          (close)="remove(toast.id)">
        </sa-toast>
      }
    </div>
  `,
  styleUrls: ['../../../animations/css/slide.css'],
  encapsulation: ViewEncapsulation.None,
})
export class ToastContainer {
  toasts = signal<ToastData[]>([]);

  addToast(toast: ToastData) {
    this.toasts.update((list) => [...list, toast]);
  }

  remove(id: number) {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }
}