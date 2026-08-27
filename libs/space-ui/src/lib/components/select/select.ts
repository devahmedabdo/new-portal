import { GLOBAL_ANIMATION_DURATION } from './../../animations/animations';
import { CacheDataPayload, CacheService } from '@space-core-http';
import { FocusTrapFactory } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedOverlayPositionChange } from '@angular/cdk/overlay';
import { HttpErrorResponse, } from '@angular/common/http';
import { ChangeDetectorRef, Component, computed, contentChildren, DestroyRef, effect, ElementRef, forwardRef, HostListener, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { ObservableInput, Observable, of, map, catchError, throwError, Subscription } from 'rxjs';
import { Option } from './components/option/option';
import { NgClass, } from '@angular/common';
import { Icon } from '../icon/icon';
import { ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR } from '@angular/forms';
import { Loading } from "../loading/loading";
import { Selection } from "../selection/selection";
import { SaControl } from '../sa-control/sa-control';
import { SaControlInputs } from '../sa-control/control-inputs';
import { ControlError } from '../sa-control/components/error/error';
import { ControlLabel } from '../sa-control/components/control-label/control-label';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ArrowNavigationDirective } from '../../directives/navigation';
import { SELECT_CONFIG, SelectConfig } from './select-config';
import { SA_SELECT_I18N } from '../../i18n/tokens/select';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { Tone } from '../tone/tone';

@Component({
  selector: 'sa-select',
  imports: [NgClass, CdkOverlayOrigin, ScrollingModule, ArrowNavigationDirective, ControlError, ControlLabel, Icon, SaControl, FormsModule, CdkConnectedOverlay, Loading, Selection, Tone],
  templateUrl: './select.html',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Select),
      multi: true,
    },

  ],
  styleUrls: ['./select.scss', '../../animations/css/dropdown.css'],

})
export class Select extends SaControlInputs implements ControlValueAccessor {
  private readonly _config = inject(SELECT_CONFIG, { optional: true }) as SelectConfig | undefined;
  lang = inject(SA_SELECT_I18N)

  @HostListener('keydown', ['$event'])
  onKeyDown(e: KeyboardEvent): void {
    const key = e.key;
    if (key === 'Esc') {
      this.close();
    } else if (key === 'Enter') {
      this.open();
    }
  }
  // services
  cache_s = inject(CacheService);
  focusTrapFactory = inject(FocusTrapFactory);
  cdr = inject(ChangeDetectorRef);
  data = signal<any>([])
  destroy_ref = inject(DestroyRef)

  // childes 
  trigger_ref = viewChild<CdkOverlayOrigin>('trigger')
  contentRef = viewChild<ElementRef>('content')
  options = contentChildren<Option>(Option)

  // inputs
  placeholder = input<string>(this.lang.placeholder)
  icon = input<string>('')
  classes = input<string>(this._config?.classes ?? '')
  dropmenu_classes = input<string>(this._config?.dropmenu_classes ?? '');
  search_key = input<string>('label');
  hug_height = input<boolean>(this._config?.hug_height ?? false)
  show_search = input<boolean>(false)
  show_length = input<boolean>(false)
  required = input<boolean>(false)
  disabled = input<boolean>(false)
  multiple = input<boolean>(false)
  can_clear = input<boolean>(true)
  clear_search_after_select = input<boolean>(false)

  // outputs
  chosed = output<Option>()
  fetch_failed = output<any>()
  get_value = output<any>()

  selected: Option[] = [];
  opened = signal<boolean>(false)
  server_search_key = input<string>(this._config?.server_search_key ?? 'search')
  first_init_filter = input<string>('')
  extra_url = input<string>('')
  api = input<string>('')
  server_search = input<boolean>(false)
  fetch_cache = input<boolean>(true)
  auto_fetch = input<boolean>(false)
  auto_fetch_delay = input<number>(0)


  public value: any = '';
  direction: any = document.documentElement.dir;
  position: string = 'bottom';
  filter: any[] = [];
  private debounceTimer: any;
  private data_sub?: Subscription;

  search = signal<string>('')
  loading = signal<boolean>(false);


  filtered_options = computed(() => {
    if (!this.search()) return this.options()
    return this.options().filter((e: Option) => {
      if (e.obj() && this.search_key()) {
        return e.obj()[this.search_key()].toString().includes(this.search())
      } else {
        return e.label()!.includes(this.search())
      }
    })
  })
  constructor() {
    super();

    /*
     * Options are content children, so they do not exist yet when a form
     * writes an initial value: `writeValue` runs while the directive is being
     * set up, filters an empty list, and leaves the trigger blank even though
     * the control holds a perfectly good value. Nothing recomputed afterwards,
     * because `selected` is a plain array — so the value stayed invisible for
     * the life of the control.
     *
     * This re-resolves once the options actually arrive. It is guarded on a
     * selection that is still empty, so a later change to the option list — a
     * server search narrowing it, say — can never drop a label that already
     * resolved.
     */
    effect(() => {
      const options = this.options();
      if (!options.length) return;

      /*
       * Tracked on purpose, and the whole reason this works.
       *
       * The query resolves the `<sa-option>` instances before their `[value]`
       * inputs have been bound, so the first run of this effect sees a list of
       * nulls and matches nothing. Reading every value signal here is what
       * brings the effect back once the real values land.
       */
      const values = options.map((option) => option.value());

      untracked(() => {
        if (!this.hasUnresolvedValue()) return;

        // Loose equality, matching `resolveSelected` — an id arrives as a
        // number from one endpoint and a string from the next.
        this.selected = this.multiple()
          ? options.filter((_, index) => (this.value as unknown[]).includes(values[index]))
          : options.filter((_, index) => values[index] == this.value);

        // `markForCheck` rather than `detectChanges`: this runs inside the
        // reactive pass, where forcing a synchronous check is not safe.
        if (this.selected.length) this.cdr.markForCheck();
      });
    });
  }

  ngOnInit(): void {
    if (this.api() && this.auto_fetch()) {
      setTimeout(() => {
        this.get_data(this.first_init_filter());
      }, this.auto_fetch_delay());
    }
  }

  //  ControlValueAccessor
  writeValue(obj: any): void {
    this.value = obj;
    this.setCurrentSelect(obj);
  }
  public changed: (value: any) => void = () => { };
  public touched: () => void = () => { };
  registerOnChange(fn: any): void {
    this.changed = fn;
  }
  registerOnTouched(fn: any): void {
    this.touched = fn;
  }
  onChange() {
    let values: any[] = this.selected.map((op: Option) => {
      return op.value();
    });
    if (this.multiple()) {
      this.value = values;
    } else {
      this.value = values[0];
    }
    this.changed(this.value);
  }
  // other mothods 
  setCurrentSelect(obj: any) {
    this.resolveSelected(obj);
    this.detectChanges();
  }

  /** Matches the written value against the options that exist right now. */
  private resolveSelected(obj: any): void {
    if (obj != null) {
      if (this.multiple()) {
        this.selected = this.options()
          .filter((op) => obj.includes(op.value()));
      } else {
        this.selected = this.options().filter((op) => op.value() == obj);
      }
    } else {
      this.selected = [];
    }
  }

  /** A value is written but nothing matched it — nothing to display. */
  private hasUnresolvedValue(): boolean {
    if (this.selected.length) return false;
    if (this.value === '' || this.value === null || this.value === undefined) return false;
    return !this.multiple() || (Array.isArray(this.value) && this.value.length > 0);
  }
  setPosition(event: ConnectedOverlayPositionChange) {
    this.position = event.connectionPair.originY;
  }
  open() {
    if (this.disabled()) return;
    if (this.api()) {
      this.get_data();
    }
    this.opened.set(true)
    this.cdr.detectChanges();
    setTimeout(() => {
      this.focusTrapFactory.create(
        this.contentRef()?.nativeElement
      );
      this.contentRef()?.nativeElement.focus();
      const firstOption =
        this.contentRef()!.nativeElement.querySelector('[data-nav-item]:not([disabled])')
      firstOption?.focus();
    }, GLOBAL_ANIMATION_DURATION)
  }
  close() {
    this.touched();
    this.opened.set(false);
    this.search.set('')
  }
  removeOption(index: number, event: Event) {
    event.stopPropagation();
    this.selected.splice(index, 1);
    this.onChange();
  }
  clearSearch() {
    this.search.set('')
  }
  clickOption(option: Option, $event?: MouseEvent): void {
    this.chosed.emit(option);
    if (this.clear_search_after_select()) this.clearSearch()
    if (this.multiple()) {
      // if exist
      const option_index = this.selected.indexOf(option);
      option_index < 0
        ? this.selected.push(option)
        : this.selected.splice(option_index, 1);
    } else {
      this.selected = [option];
      this.opened.set(false)
    }
    this.onChange();
  }
  search_server() {
    if (!this.server_search()) return
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      const trimmed_value = this.search().trim()
      this.get_data(trimmed_value ? `?${this.server_search_key()}=${encodeURIComponent(trimmed_value)}` : undefined);
    }, 500);
  }

  get_data(search?: string) {
    this.data_sub?.unsubscribe();
    this.loading.set(true);
    const params: string = `${this.extra_url()}${this.first_init_filter()}${search || ''}`;
    const payload: CacheDataPayload = {
      name: this.api()!,
      params,
      get_cache: this.fetch_cache()
    }
    this.data_sub = this.cache_s.get_data(payload).pipe(takeUntilDestroyed(this.destroy_ref)).subscribe({
      next: (data) => {
        this.get_value.emit(data);
        this.data.set(data)
        setTimeout(() => {
          this.setCurrentSelect(this.value);
        }, 100);
        this.loading.set(false);
      },
      error: (error) => {
        this.loading.set(false);
        this.fetch_failed.emit(error)
      },
    });
  }
  detectChanges() {
    this.cdr.detectChanges();
  }
  clear_select(event: Event) {
    event.stopPropagation();
    this.selected = [];
    this.onChange();
    this.touched();
  }
}
