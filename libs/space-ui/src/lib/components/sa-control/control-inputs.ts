import { AfterContentInit, ChangeDetectorRef, DestroyRef, inject, Injector, input, signal, effect, Component, } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { AbstractControl, NgControl } from "@angular/forms";
import { TooltipPosition } from "../tooltip/interfaces/tooltip";

@Component(
  {
    template: ''
  }
)
export class SaControlInputs
  implements AfterContentInit {

  private readonly injector = inject(Injector);
  private readonly _cdr = inject(ChangeDetectorRef);
  private readonly _destroy_ref = inject(DestroyRef);

  error = input<string>() //  from api 
  api_error = signal<string>(''); // set by error input 
  external_message = input<string>() // from outside to show any message even if there is no error

  label = input<string>()
  hint = input<string>()

  tooltip_position = input<TooltipPosition>()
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

    // These apps run zoneless, and a control is a plain object: `setErrors()`
    // from a 422, `markAsTouched()`, a status flip — none of them notify
    // Angular that anything happened, so a template reading `formControlRef()`
    // keeps painting whatever it saw at the last check. That is why a server
    // validation message could be sitting on the control and never appear.
    // The control's own event stream is the missing notification.
    ctrl?.events.pipe(takeUntilDestroyed(this._destroy_ref)).subscribe(() => this._cdr.markForCheck());
  }
  removeError() {
    this.api_error.set('');
  }

}
