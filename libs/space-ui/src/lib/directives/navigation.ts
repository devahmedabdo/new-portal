import {
  Directive,
  ElementRef,
  HostListener,
  input,
  OnInit,
} from '@angular/core';



@Directive({
  selector: '[saArrowNavigation]',
  standalone: true,
})
export class ArrowNavigationDirective   {
 
  selector = input('[data-nav-item]'); 

  constructor(
    private elementRef: ElementRef<HTMLElement>
  ) { }
  
  @HostListener('keydown', ['$event'])
  handle(event: KeyboardEvent) {
    console.log(event.key)
    const keys = [
      'ArrowDown',
      'ArrowUp',
      'ArrowLeft',
      'ArrowRight',
      'Tab',
    ];

    if (!keys.includes(event.key)) return;

    const container = this.elementRef.nativeElement;

    const items = Array.from(
      container.querySelectorAll<HTMLElement>(this.selector())
    ).filter(el =>
      !el.hasAttribute('disabled') &&
      el.tabIndex !== -1
    );

    if (!items.length) return;

    const current = document.activeElement as HTMLElement;

    const index = items.indexOf(current);

    if (index === -1) return;

    event.preventDefault();

    let nextIndex = index;

    switch (event.key) {

      case 'ArrowDown':
      case 'ArrowRight':
      case 'Tab':
        nextIndex = (index + 1) % items.length;
        break;

      case 'ArrowUp':
      case 'ArrowLeft':
        nextIndex = (index - 1 + items.length) % items.length;
        break;
    }

    items[nextIndex]?.focus();
  }
}