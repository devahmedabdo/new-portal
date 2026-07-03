import { AfterContentInit, inject, Injector, input, signal, effect, Component, } from "@angular/core";
import { AbstractControl, NgControl } from "@angular/forms";
import { TooltipPostion } from "../tooltip/interfaces/tooltip";

@Component(
  {
    template: ''
  }
)
export class SaControlInputs
  implements AfterContentInit {

  private readonly injector = inject(Injector);

  error = input<string>() //  from api 
  api_error = signal<string>(''); // set by error input 
  external_message = input<string>() // from outside to show any message even if there is no error

  label = input<string>()
  hint = input<string>()

  tooltip_postion = input<TooltipPostion>()
  tooltip = input<string>()
  random: number = Math.trunc(Math.random() * 10000);
  formControlRef = signal<AbstractControl | null>(null);
  get formControl(): any {
    const ngControl = this.injector.get(NgControl, null, {
      self: true
    });
    if (!ngControl) return null;
    const ctrl = ngControl.control;
    return ctrl;
  }

  constructor() {
    effect(() => {
      this.api_error.set(this.error() ?? '');
    });

  }
  ngAfterContentInit(): void {
    const ctrl = this.formControl
    this.formControlRef.set(ctrl)

  }
  removeError() {
    this.api_error.set('');
  }

}
