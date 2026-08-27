import { Component, inject, input, } from '@angular/core';
import { ControlErrors } from '../../interfaces/control';
import { KeyValuePipe } from '@angular/common';
import { LangPipe } from '../../../../pipes/lang-pipe';
import { AbstractControl, } from '@angular/forms';
import { CONTROL_CONFIG, ControlConfig } from '../../control-config';

@Component({
  selector: 'control-error',
  imports: [KeyValuePipe, LangPipe],
  templateUrl: './error.html',
  styleUrl: './error.scss'
})
export class ControlError {
  private readonly _config = inject(CONTROL_CONFIG, { optional: true }) as ControlConfig | undefined;

  control = input<AbstractControl>()
  api_error = input<string>()
  external_message = input<string>()
  errors_messages: ControlErrors = this._config?.control_errors ?? {
    required: {
      message: {
        ar: 'هذا الحقل مطلوب!',
        en: 'This field is required!',
      },
    },
    email: {
      message: {
        ar: 'بريد الكترونى غير صالح!',
        en: 'Invalid email address!',
      },
    },
    max: {
      message: {
        ar: 'أقصى قيمة مسموح بها هي : ',
        en: 'The maximum allowed value is: ',
      },
      extra: 'max',
    },
    min: {
      message: {
        ar: 'أقل قيمة مسموح بها هي : ',
        en: 'The minimum allowed value is: ',
      },
      extra: 'min',
    },
    maxlength: {
      message: {
        ar: 'يجب ان لا يتجاوز طول الحقل عن : ',
        en: 'This field must not be longer than: ',
      },
      extra: 'requiredLength',
    },
    minlength: {
      message: {
        ar: 'يجب ان لا يقل طول الحقل عن : ',
        en: 'This field must be at least: ',
      },
      extra: 'requiredLength',
    },
    pattern: {
      message: {
        ar: 'من فضلك ادخل القيمة بشكل صحيح',
        en: 'Please enter a valid value',
      },
    },
    forbiddenUsername: {
      message: {
        ar: 'هذا الاسم ممنوع',
        en: 'This name is not allowed',
      },
    },
  };
}
