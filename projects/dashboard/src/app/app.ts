import { Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import {
  Btn,
  Icon,
  LangPipe,
  // AppTranslateService,
  Loading,
  BtnsGroup,
  Card,
  Tooltip,
  TooltipDirective,
  Alert,
  Badge,
  Popup,
  MenuItem,
  Selection,
  Pagination,
  // Modal,
  SaControl,
  ToastService,
  Datepicker,
  ToastOption,
  Select,
  Option,
  Timepicker,
  Tabs,
  Tab,
  Table,
  Column,
  TableEmpty,
  Mention,
  Tags,
} from '@space-ui/ui';
import { Localized, localize } from '@space-core-translate';
export function staticUsernameValidator(): AsyncValidatorFn {
  return (control: AbstractControl) => {
    const forbiddenUsernames = ['admin', 'root', 'test'];
    // console.log(control)
    const value = (control.value || '').toString().trim().toLowerCase();
    const isForbidden = forbiddenUsernames.includes(value);
    return of(isForbidden ? { forbiddenUsername: true } : null).pipe(
      delay(1111),
    );
  };
}
import {
  FormFieldRegisterDirective,
  FormSaveBar,
  FormStoreProvider,
  provideFormStore,
} from '@space-ui/form';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  FormsModule,
  Validators,
  FormBuilder,
  AbstractControl,
  AsyncValidatorFn,
} from '@angular/forms';
import { delay, of } from 'rxjs';
import { JsonPipe } from '@angular/common';
@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    ReactiveFormsModule,
    Selection,
    Alert,
    SaControl,
    FormFieldRegisterDirective,
    FormSaveBar,
    Mention,
    FormsModule,
    TableEmpty,
    Timepicker,
    Datepicker,
    ReactiveFormsModule,
    LangPipe,
    RouterOutlet,
    SaControl,
    Icon,
    Btn,
    // Theme,
    // Lang,
    Select,
    Option,
    Loading,
    BtnsGroup,
    Card,
    TooltipDirective,
    Tooltip,
    Alert,
    Badge,
    Popup,
    MenuItem,
    Selection,
    Pagination,
    // Modal,
    JsonPipe,
    Tabs,
    Tab,
    Table,
    Column,
    Tags,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  providers: provideFormStore<any | null, unknown>({
    form: () => {
      const fb = inject(NonNullableFormBuilder);
      return fb.group({
        name: fb.control('', Validators.required),
        email: fb.control('', [Validators.required, Validators.email]),
        active: fb.control(false),
      });
    },
    // `'new'` emits null (empty baseline, parent seeded by the form factory);
    // otherwise the row is loaded by uuid so a cold deep-link survives refresh.
    // load: () => {
    //   const { value } = inject<any>(DIALOG_DATA);
    //   return value === 'new' ? of(null) : inject(AccountsApi).show(value);
    // },
    // For `'new'` the load emits null → keep the form's factory defaults (the
    // parent id was seeded there); patch only when editing a real row.
    // toForm: (row) => {
    //   const { parentId } = inject<any>(DIALOG_DATA);
    //   return row
    //     ? {
    //         id: row.id,
    //         name: { en: row.name.en, ar: row.name.ar },
    //         code: row.code,
    //         account_type: row.account_type,
    //         normal_balance: row.normal_balance,
    //         parent_id: row.parent_id,
    //         description: row.description,
    //         status: row.status,
    //       }
    //     : {
    //         id: null,
    //         name: { en: '', ar: '' },
    //         code: null,
    //         account_type: 'asset' as any,
    //         normal_balance: 'debit' as any,
    //         parent_id: parentId ?? null,
    //         description: null,
    //         status: true,
    //       };
    // },
    submit: (value) => {
      const v = value as any;
      // const api = inject(AccountsApi);
      const body: any = {
        name: v.name,
        code: v.code || null,
        normal_balance: v.normal_balance,
        parent_id: v.parent_id,
        description: v.description,
        status: v.status,
      };
      // `account_type` is required by the BE only for ROOT accounts; a child
      // inherits its parent's type, so only send it when there is no parent.
      if (!v.parent_id) body.account_type = v.account_type;
      return of(v.id);
    },
    successToastKey: 'accounting.accounts.saved',
    embedded: true,
  }),
})

export class App {
  protected readonly title = signal('dashboard');
  protected readonly store = inject(FormStoreProvider) as any;
  protected readonly form = this.store.form;
  // private app_translate_s = inject(AppTranslateService);
  private toast_s = inject(ToastService);
  private fb = inject(FormBuilder);
  selected = signal<any>(null);
  alert(asd: any) {
    console.log(asd);
  }
  logFormValue(asd: any) {
    console.log(asd);
  }
  formR = this.fb.group({
    name: this.fb.control('www', {
      validators: [Validators.required],
      asyncValidators: [staticUsernameValidator()],
      updateOn: 'blur',
    }),
  });
  popup = signal<string>('SAR');
  sortedBy: any;
  sorted_tytpr: any;

  awd: any = [];
  is_more(row: any) {
    return row.price == '12.000' ? 'warning' : '';
  }

  users = signal([
    {
      id: 1,
      name: 'Ahmed',
    },
    {
      id: 2,
      name: 'Mohamed',
    },
    {
      id: 3,
      name: 'Mahmoud',
    },
    {
      id: 4,
      name: 'Ali',
    },
    {
      id: 5,
      name: 'Omar',
    },
  ]);

  searchUsers(term: string) {
    console.log('search term:', term);

    const allUsers = [
      { id: 1, name: 'Ahmed' },
      { id: 2, name: 'Mohamed' },
      { id: 3, name: 'Mahmoud' },
      { id: 4, name: 'Ali' },
      { id: 5, name: 'Omar' },
    ];

    this.users.set(
      allUsers.filter((user) =>
        user['name'].toLowerCase().includes(term.toLowerCase()),
      ),
    );
  }

  onUserSelected(user: any) {
    console.log('selected user:', user);

    /*
    {
      id: 1,
      name: 'Ahmed'
    }
    */
  }

  customMen(token: any) {
    return `<span style="color: red;">${token.name}</span>`;
  }

  range = {
    start: new Date('2026-06-12'),
    end: new Date('2026-06-01'),
  };
  date1 = new Date('2026-05-12');
  date2 = '2026-01-05';
  date3 = '2026-01-05';
  date4 = '2026-01-05';
  date5 = '2026-01-05';
  select1 = [1, 2];
  select2 = [1, 11, 22];
  pagination2 = {
    page: 1,
    limit: 10,
    total: 100,
  };
  pagination = {
    page: 1,
    limit: 10,
    total: 100,
  };
  changePage(page: number) {
    this.pagination.page = page;
  }
  changeLimit(limit: number) {
    this.pagination = {
      ...this.pagination,
      limit,
    };
  }
  constructor() {
    this.formR.get('name')?.valueChanges.subscribe((value) => {
      // console.log('Value changed:', this.formR.get('name'));
    });

  }
  creatToast(opt: ToastOption) {
    this.toast_s.show({
      ...opt,
      duration: 1000,
      message: { en: 'This is a toast message', ar: 'هذه رسالة توست' },
    });
  }
  // form = this.fb.group({
  //   name: ['', [Validators.required, Validators.minLength(2)]],
  //   email: ['', [Validators.required, Validators.email]],
  //   active: [false],
  // });
}
