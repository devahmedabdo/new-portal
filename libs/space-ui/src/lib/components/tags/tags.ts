import { CacheDataPayload, CacheService } from '@space-core-http';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { NgClass } from '@angular/common';
import {
  Component,
  ElementRef,
  forwardRef,
  input,
  viewChild,
  inject,
  ViewEncapsulation,
  output,
  AfterContentInit,
  computed,
  linkedSignal,
  signal,
  DestroyRef,
} from '@angular/core';
import {
  ControlValueAccessor,
  NG_VALUE_ACCESSOR,
  FormsModule,
} from '@angular/forms';

import { Icon } from '../icon/icon';
import { ControlError } from '../sa-control/components/error/error';
import { Loading } from '../loading/loading';
import { TAG_CONFIG, TagConfig } from './tags-config';
import { ControlLabel } from '../sa-control/components/control-label/control-label';
import { SaControlInputs } from '../sa-control/control-inputs';
import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { OverlayService } from '../../services/overlay.service';
import { ArrowNavigationDirective } from '../../directives/navigation';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, Subscription } from 'rxjs';
import { SA_TAG_I18N } from '../../i18n/tokens/tag';
import { Tone } from '../tone/tone';
@Component({
  selector: 'sa-tags',
  templateUrl: './tags.html',
  styleUrls: [
    './tags.scss',
    '../../animations/css/dropdown.css',
    '../../animations/css/scale.css',
  ],
  encapsulation: ViewEncapsulation.None,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Tags),
      multi: true,
    },
  ],
  standalone: true,
  imports: [
    NgClass,
    ControlLabel,
    ArrowNavigationDirective,
    ControlError,
    CdkOverlayOrigin,
    CdkConnectedOverlay,
    Icon,
    FormsModule,
    Loading,
    Tone,
  ],
})
export class Tags
  extends SaControlInputs
  implements ControlValueAccessor, AfterContentInit
{
  private readonly _config = inject(TAG_CONFIG, { optional: true }) as
    | TagConfig
    | undefined;

  cache_s = inject(CacheService);
  overlay_s = inject(OverlayService);
  destroy_ref = inject(DestroyRef);
  lang = inject(SA_TAG_I18N);

  input = viewChild<ElementRef>('input_ref');
  dropdown = viewChild<ElementRef>('dropdown');

  icon = input<string>();
  allow_clear = input<boolean>(true);
  hug_height = input<boolean>(false);
  placeholder = input<string>(this.lang.placeholder ?? '');
  required = input<boolean>(false);
  classes = input<string>(this._config?.classes ?? '');
  api = input<string>('');
  loading = signal(false);
  input_classes = input<string>(this._config?.input_classes ?? '');
  focus = output<Event>();
  server_search_key = input<string>('search');
  server_search = input<boolean>(false);
  local_options = input<string[]>([], {
    alias: 'options',
  });
  fetch_failed = output<any>();
  get_value = output<any>();

  private data_sub?: Subscription;
  value: string[] = [];
  input_value = signal('');
  disabled!: boolean;
  private debounceTimer: any;
  positions: ConnectedPosition[] = [
    {
      originX: 'start',
      originY: 'bottom',
      overlayX: 'start',
      overlayY: 'top',
      offsetY: 10,
    },
    {
      originX: 'start',
      originY: 'bottom',
      overlayX: 'start',
      overlayY: 'bottom',
      offsetY: -10,
    },
  ];

  data_fetched = signal(false);
  opened = signal(false);
  position = signal('bottom');
  options = linkedSignal(() => {
    return this.local_options();
  });
  filtered_options = computed(() => {
    const search = this.input_value().trim();

    const selected = new Set(this.value);

    if (!search) {
      return this.options().filter((e) => !selected.has(e));
    }

    return this.options().filter(
      (e) => e.toLowerCase().includes(search.toLowerCase()) && !selected.has(e),
    );
  });
  show_options = computed(() => {
    return (
      this.opened() &&
      !!this.input_value() &&
      this.filtered_options().length > 0
    );
  });

  search_server() {
    if (!this.server_search()) return;
    clearTimeout(this.debounceTimer);
    console.log('serching', this.input_value());
    this.debounceTimer = setTimeout(() => {
      const trimmed_value = this.input_value().trim();
      this.get_data(
        trimmed_value
          ? `?${this.server_search_key()}=${encodeURIComponent(trimmed_value)}`
          : undefined,
      );
    }, 500);
  }
  get_data(search?: string) {
    this.data_sub?.unsubscribe();
    if (!this.api()) return;
    this.loading.set(true);
    const params: string = `${search || ''}`;
    const payload: CacheDataPayload = {
      name: this.api()!,
      params,
      get_cache: !search,
    };
    this.data_sub = this.cache_s
      .get_data(payload)
      .pipe(
        takeUntilDestroyed(this.destroy_ref),
        finalize(() => {
          this.loading.set(false);
          this.data_fetched.set(true);
        }),
      )
      .subscribe({
        next: (data) => {
          this.get_value.emit(data);
          this.options.set(data);
        },
        error: (error) => {
          this.fetch_failed.emit(error);
        },
      });
  }

  input_focus(event: Event) {
    this.opened.set(true);
    this.focus.emit(event);
    if (!this.data_fetched()) {
      this.get_data();
    }
  }
  close() {
    this.opened.set(false);
  }
  writeValue(value: string[] | null): void {
    this.value = Array.isArray(value) ? value : [];
  }
  clear(): void {
    if (!this.input()) return;
    this.input()!.nativeElement.value = '';
    this.input_value.set('');
  }

  addTag(tag: string): void {
    const value = tag.trim();
    if (!value) return;
    this.value = Array.from(new Set([...this.value, value]));
    this.changed(this.value);
    this.removeError();
    this.clear();
    this.input()?.nativeElement.focus();
  }

  remove(index: number): void {
    this.value = this.value.filter((_, i) => i !== index);
    this.changed(this.value);
  }

  blur() {
    setTimeout(() => {
      this.touched();
    }, 100);
  }

  onKeyDown(event: KeyboardEvent) {
    if (event.code == 'ArrowDown' && this.show_options()) {
      event.stopPropagation();
      const firstChild = (this.dropdown()?.nativeElement as HTMLElement)
        .firstElementChild as HTMLElement;
      firstChild?.focus();
      return;
    }
    const input = this.input()!.nativeElement;
    const value = input.value;
    if (
      event.key === 'Backspace' &&
      input.value.length === 0 &&
      this.value.length
    ) {
      this.value.pop();
      this.changed(this.value);
    }

    if (event.key === 'Enter' && value.trim()) {
      this.addTag(value.trim());
    }
  }

  onChange(tag: string) {
    this.value = Array.from(new Set([...this.value, tag]));
    this.changed(this.value);
    this.removeError();
  }
  public changed: (value: string[]) => void = () => {};
  public touched: () => void = () => {};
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
