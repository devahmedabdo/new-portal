import { Component,   ElementRef, inject, input, signal,   linkedSignal } from '@angular/core';
import { Icon } from '../icon/icon';
import { LayoutService } from '../../services/layout.service';
@Component({
  selector: 'app-scroll',
  imports: [Icon],
  templateUrl: './scroll.html',
  styleUrl: './scroll.scss'
})
export class Scroll {
  parent = input.required<ElementRef>()
  start = input<boolean>(false)
  classes = input<string>('h-full w-10 flex-center rounded bg-neutral-100')


  isRTL = inject(LayoutService).isRTL()
  reachToStart = signal<boolean>(true);
  reachToEnd = signal<boolean>(false);

  scrollTable(back?: any) {
    const scrollAmount = 200;
    const currentScrollPosition = this.parent().nativeElement.scrollLeft;
    const newScrollPosition =
      this.isRTL
        ? !back
          ? currentScrollPosition - scrollAmount
          : currentScrollPosition + scrollAmount
        : !back
          ? currentScrollPosition + scrollAmount
          : currentScrollPosition - scrollAmount;
    this.parent().nativeElement.scrollTo({
      left: newScrollPosition,
      behavior: "smooth",
    });
    this.checkEnd();
  }
  checkEnd() {
    if (this.isRTL) {
      this.reachToEnd.set(this.parent().nativeElement.scrollLeft - this.parent().nativeElement.getBoundingClientRect().width - 3 <=
        -this.parent().nativeElement.scrollWidth)
      this.reachToStart.set(this.parent().nativeElement.scrollLeft >= 0);
    } else {
      this.reachToStart.set(this.parent().nativeElement.scrollLeft <= 0);
      this.reachToEnd.set(this.parent().nativeElement.scrollLeft + this.parent().nativeElement.getBoundingClientRect().width + 3 >=
        this.parent().nativeElement.scrollWidth)
    }
  }

  isScrollable = linkedSignal(() => {
    return this.parent().nativeElement.scrollWidth > this.parent().nativeElement.clientWidth;;
  })

}
