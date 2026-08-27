import { NgClass } from '@angular/common';
import {
  Component,
  effect,
  ElementRef,
  forwardRef,
  input,
  viewChild,
  inject,
  ViewEncapsulation,
  output,
  AfterContentInit,
} from '@angular/core';
import {
  ControlValueAccessor,
  NG_VALUE_ACCESSOR,
  FormsModule,
} from '@angular/forms';

import { Icon } from '../icon/icon';
import { ControlError } from './components/error/error';
import { Loading } from "../loading/loading";
import { InputType } from './interfaces/control';
import { CONTROL_CONFIG, ControlConfig } from './control-config';
import { Validators } from '@angular/forms';
import { ControlLabel } from './components/control-label/control-label';
import { SaControlInputs } from './control-inputs';
@Component({
  selector: 'sa-control',
  templateUrl: './sa-control.html',
  styleUrls: ['./sa-control.scss'],
  encapsulation: ViewEncapsulation.None,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => SaControl),
      multi: true,
    },
  ],
  standalone: true,
  imports: [NgClass, ControlLabel, ControlError, Icon, FormsModule, Loading,],
})
export class SaControl extends SaControlInputs
  implements ControlValueAccessor, AfterContentInit {

  private readonly _config = inject(CONTROL_CONFIG, { optional: true }) as ControlConfig | undefined;

  icon = input<string>();
  icon_last = input<string>();
  show_pass_icon = input<string>(this._config?.show_pass_icon ?? 'eye')
  hide_pass_icon = input<string>(this._config?.hide_pass_icon ?? 'eye-slash')
  allow_clear = input<boolean>(false)
  currency = input<boolean>(this._config?.currency ?? false)
  transformer = input<(value: any) => string>();

  placeholder = input<string>(  '')
  type = input<InputType>((  'text') as InputType)
  color = input<string>((this._config?.color ?? 'success') as string)
  required = input<boolean>(  false)
  readonly = input<boolean>(  false)
  autocomplete = input<string>(  'off')
  minLength = input<number>()
  maxLength = input<number>()
  rows = input<number>(  5)
  min = input<number | null>();
  max = input<number | null>();
  classes = input<string>(this._config?.classes ?? '')
  input_classes = input<string>(this._config?.input_classes ?? '')
  focus = output<Event>();

  input = viewChild<ElementRef>('input')
  value: string = '';
  disabled!: boolean;

  constructor() {
    super()
    effect(() => {
      this.api_error.set(this.error() ?? '');
    });
  }
  override ngAfterContentInit(): void {
    // Resolves formControlRef and starts watching the control. Without this the
    // ref stays null, and every error the template gates on it — required,
    // email, a mapped 422 — has nowhere to render.
    super.ngAfterContentInit();

    const ctrl = this.formControl
    if (ctrl) {
      if (this.min() != null) {
        ctrl.addValidators(Validators.min(this.min()!));
      }
      if (this.max() != null) {
        ctrl.addValidators(Validators.max(this.max()!));
      }
    }
  }


  writeValue(obj: any): void {
    this.value = obj || '';
    if (obj) {
      this.touched();
    }
  }
  onKeyPress(event: KeyboardEvent): void {
    if (this.type() !== 'number') return;
    const char = event.key;
    // Allow only digits and one dot or comma
    const isDigit = /[0-9]/.test(char);
    const isDecimalSeparator = char === '.' || char === ',';
    const input = event.target as HTMLInputElement;
    // Prevent multiple decimal separators
    if (
      isDecimalSeparator &&
      (input.value.includes('.') || input.value.includes(','))
    ) {
      event.preventDefault();
      return;
    }
    if (!isDigit && !isDecimalSeparator) {
      event.preventDefault();
    }
  }

  onChange(event: any) {
    let value = event.target.value;
    if (this.transformer()) {
      value = this.transformer()!(value);
    }
    this.value = value || '';
    this.changed(value);
    this.removeError();
  }
  public changed: (value: string) => void = () => { };
  public touched: () => void = () => { };
  registerOnChange(fn: any): void {
    this.changed = fn;
  }
  registerOnTouched(fn: any): void {
    this.touched = fn;
  }
  setDisabledState?(isDisabled: boolean): void {
    this.disabled = isDisabled;
  }
}
