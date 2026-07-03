import { ControlLabel } from './../sa-control/components/control-label/control-label';
import { ControlError } from './../sa-control/components/error/error';
import { Component, forwardRef, inject, input } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { LangPipe } from '../../pipes/lang-pipe';
import { SaControlInputs } from '../sa-control/control-inputs';
import { STATUS_CHANGER_CONFIG, StatusChangerConfig, Statuses } from './status-changer-config';

@Component({
  selector: 'status-changer',
  imports: [LangPipe, ControlLabel, ControlError],
  templateUrl: './status-changer.html',
  styleUrl: './status-changer.scss',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => StatusChanger),
      multi: true,
    },
  ],
})
export class StatusChanger extends SaControlInputs implements ControlValueAccessor {
  private readonly _cfg = inject(STATUS_CHANGER_CONFIG, { optional: true }) as StatusChangerConfig | undefined;
  statuses = input<Statuses[]>(this._cfg?.statuses ?? [
    {
      name: {
        ar: 'تفعيل',
        en: 'Activate'
      },
      class: 'success',
      id: 1
    },
    {
      name: {
        ar: 'إيقاف',
        en: 'Deactivate'
      },
      class: 'error',
      id: 0
    },
  ])
  classes = input<string>(this._cfg?.classes ?? '')
  required = input<boolean>(false)

  public value: any;
  writeValue(obj: any): void {
    this.value = Number(obj);
  }
  touched(): void {
    this.onTouchedFn();
  }
  onChange(val: number) {
    this.value = val;
    this.onChangeFn(val);
    this.touched()
  }
  onChangeFn: (value: any) => void = () => { };
  onTouchedFn: () => void = () => { };

  registerOnChange(fn: any): void {
    this.onChangeFn = fn;
  }
  registerOnTouched(fn: any): void {
    this.onTouchedFn = fn;
  }
}
