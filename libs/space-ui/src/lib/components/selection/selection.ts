import { NgClass } from "@angular/common";
import { Component, computed, forwardRef, inject, input, signal } from "@angular/core";
import {
  ControlValueAccessor,
  FormsModule,
  NG_VALUE_ACCESSOR,
} from "@angular/forms";
import { Color } from "../../interfaces/colors";
import { SelectionType, Size, Sizes } from "./selection.interface";
import { SELECTION_CONFIG, SelectionConfig } from "./selection-config";
import { SaControlInputs } from "../sa-control/control-inputs";

@Component({
  selector: 'sa-selection',
  imports: [NgClass, FormsModule,],
  templateUrl: './selection.html',
  styleUrl: './selection.scss',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Selection),
      multi: true,
    },
  ],
})
export class Selection extends SaControlInputs implements ControlValueAccessor {

  private readonly _config = inject(SELECTION_CONFIG, { optional: true }) as SelectionConfig | undefined;
  /**
   * The bound control's value.
   *
   * A signal because the rendered state is derived from it — as a plain field
   * it changed without anything repainting, which is why a control-bound
   * checkbox never appeared ticked no matter what the form held.
   */
  readonly value = signal<unknown>(undefined);
  type = input<SelectionType>(this._config?.type || 'switch')
  color = input<Color>(this._config?.color || "success")
  color_of = input<Color | ''>(this._config?.color_of || '')
  tabIndex = input<number>(0)
  radio = input<string>()
  checked = input<boolean>(false)
  circle = input<boolean>(this._config?.circle || false)
  size = input<Size>(this._config?.size || "l")
  classes = input<string>() 
  disabled_on_loading = input<boolean>(this._config?.disabled_on_loading || true)
  toggle_number = input<boolean>(false);
  loading = input<boolean>(false);
  unique_id = input<number>(Math.random())
  sizes: Sizes = {
    xs: 12,
    s: 14,
    l: 18,
    xl: 22,
    xxl: 26,
  };
  disabled = input<boolean>()
  disabled_internal = signal<boolean>(false)
  
  style = computed(() => {
    return `
      --color: var(--${this.color()}-500);
      --color-of: var(--${this.color_of()}-500);
      --width: ${this.sizes[this.size()]}px ;
      --circle: ${this.circle() ? '40px' : '4px'}  
    `
  })
  /**
   * What the box shows.
   *
   * `checked` is the display-only input, for a row that renders state it does
   * not own. A bound control wins over it, because then the form is what holds
   * the truth — and the two are only ever both set on a radio, where they say
   * the same thing anyway. With no control attached the value stays undefined
   * and `checked` is all there is.
   */
  protected readonly isChecked = computed(() => {
    const bound = this.value();
    if (bound === undefined) return this.checked();
    return this.type() === 'radio' ? bound === this.radio() : Boolean(bound);
  });

  writeValue(obj: any): void {
    if (
      (this.type() === 'switch' || this.type() === 'checkbox')
    ) {
      this.value.set(Boolean(obj));
    } else {
      this.value.set(obj);
    }
  }

  touched(): void {
    this.onTouchedFn();
  }

  onChange(event: any) {
    let newValue;
    if (this.type() === "checkbox" || this.type() === "switch") {
      newValue = this.toggle_number() ? Number(event.target.checked) : event.target.checked;
    } else if (this.type() === "radio") {
      // `this.radio` is the input signal itself; the value is what it holds.
      newValue = this.radio();
    } else {
      newValue = event.target.value;
    }
    this.value.set(newValue);
    this.removeError()
    this.onChangeFn(newValue);
  }

  onChangeFn: (value: any) => void = () => { };
  onTouchedFn: () => void = () => { };
  registerOnChange(fn: any): void {
    this.onChangeFn = fn;
  }
  // Register the touched function
  registerOnTouched(fn: any): void {
    this.onTouchedFn = fn;
  }

  // Disable the component
  setDisabledState(isDisabled: boolean): void {
    this.disabled_internal.set(isDisabled);
  }
}
