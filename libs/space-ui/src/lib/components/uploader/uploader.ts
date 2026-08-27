import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  forwardRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

import { SA_UPLOADER_I18N } from '../../i18n/tokens/uploader';
import { Icon } from '../icon/icon';
import { ControlLabel } from '../sa-control/components/control-label/control-label';
import { ControlError } from '../sa-control/components/error/error';
import { SaControlInputs } from '../sa-control/control-inputs';
import { UPLOADER_CONFIG, UploaderConfig } from './uploader-config';

/** A chosen file plus the preview url held open for it. */
interface Picked {
  file: File;
  /** An object url for images, null for everything else. */
  preview: string | null;
}

const BYTES_PER_MB = 1024 * 1024;

/**
 * A file picker.
 *
 * It holds `File` objects and nothing else — it does not upload, and it has no
 * idea where the bytes are going. That is deliberate: transport belongs to the
 * feature's API client, which knows the endpoint, the field name and the
 * error handling. A component that both picks and uploads ends up carrying
 * credentials, which is exactly how the legacy portal shipped a CDN storage
 * key in its client bundle.
 *
 * The value is a `File` (or `File[]` when `multiple`), so a form can hand it
 * straight to `FormData`.
 */
@Component({
  selector: 'sa-uploader',
  templateUrl: './uploader.html',
  styleUrl: './uploader.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, ControlLabel, ControlError],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Uploader),
      multi: true,
    },
  ],
})
export class Uploader extends SaControlInputs implements ControlValueAccessor {
  private readonly _config = inject(UPLOADER_CONFIG, { optional: true }) as
    | UploaderConfig
    | undefined;

  protected readonly lang = inject(SA_UPLOADER_I18N);

  /** Passed straight to the input's `accept`, and checked again on drop. */
  readonly accept = input<string>(this._config?.accept ?? 'image/*');
  /** Ceiling in megabytes. */
  readonly max_size = input<number>(this._config?.max_size ?? 5);
  readonly multiple = input<boolean>(false);
  /** Only meaningful when `multiple`. */
  readonly max_files = input<number>(this._config?.max_files ?? 5);
  readonly required = input<boolean>(false);
  readonly classes = input<string>(this._config?.classes ?? '');

  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  protected readonly picked = signal<Picked[]>([]);
  protected readonly dragging = signal(false);
  protected readonly disabledState = signal(false);

  protected readonly isEmpty = computed(() => this.picked().length === 0);
  protected readonly canAddMore = computed(
    () => this.multiple() && this.picked().length < this.max_files(),
  );

  constructor() {
    super();
    // Object urls are a document-lifetime resource; without this every pick
    // leaks the previous preview for as long as the tab is open.
    inject(DestroyRef).onDestroy(() => this.releaseAll());
  }

  // ----- ControlValueAccessor --------------------------------------------------------

  /**
   * Accepts what it emits (a `File`/`File[]`), and tolerates the `null` a form
   * reset sends. A url string — an already-uploaded file — is NOT a `File` and
   * is deliberately not accepted: rendering one here would suggest it can be
   * removed, which this component cannot do.
   */
  writeValue(value: unknown): void {
    this.releaseAll();

    const files = Array.isArray(value) ? value : value ? [value] : [];
    this.picked.set(files.filter(isFile).map((file) => ({ file, preview: previewOf(file) })));
  }

  registerOnChange(fn: (value: unknown) => void): void {
    this.onChangeFn = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouchedFn = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabledState.set(isDisabled);
  }

  private onChangeFn: (value: unknown) => void = () => {};
  private onTouchedFn: () => void = () => {};

  // ----- picking ---------------------------------------------------------------------

  protected openPicker(): void {
    if (this.disabledState()) return;
    this.fileInput()?.nativeElement.click();
  }

  protected onSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.add(Array.from(input.files ?? []));
    // Cleared so choosing the SAME file twice in a row still fires `change`.
    input.value = '';
  }

  protected onDragOver(event: DragEvent): void {
    if (this.disabledState()) return;
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDragLeave(): void {
    this.dragging.set(false);
  }

  protected onDrop(event: DragEvent): void {
    if (this.disabledState()) return;
    event.preventDefault();
    this.dragging.set(false);
    this.add(Array.from(event.dataTransfer?.files ?? []));
  }

  protected remove(index: number): void {
    const current = this.picked();
    const target = current[index];
    if (target?.preview) URL.revokeObjectURL(target.preview);

    this.picked.set(current.filter((_, i) => i !== index));
    this.emit();
  }

  protected sizeLabel(file: File): string {
    const mb = file.size / BYTES_PER_MB;
    return mb >= 0.1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`;
  }

  private add(files: File[]): void {
    if (!files.length) return;
    this.removeError();

    const accepted: Picked[] = [];
    for (const file of files) {
      if (!this.typeAllowed(file)) {
        return this.reject(this.lang.wrongType);
      }
      if (file.size > this.max_size() * BYTES_PER_MB) {
        return this.reject(this.lang.tooLarge.replace('{{max}}', String(this.max_size())));
      }
      accepted.push({ file, preview: previewOf(file) });
    }

    if (!this.multiple()) {
      this.releaseAll();
      this.picked.set(accepted.slice(0, 1));
      // Anything past the first is dropped, so its preview never leaks.
      accepted.slice(1).forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
    } else {
      const room = this.max_files() - this.picked().length;
      if (accepted.length > room) {
        accepted.slice(room).forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
        this.reject(this.lang.tooMany.replace('{{max}}', String(this.max_files())));
      }
      this.picked.update((current) => [...current, ...accepted.slice(0, Math.max(0, room))]);
    }

    this.emit();
  }

  /** Rejected files never enter the value, so only the message is set. */
  private reject(message: string): void {
    this.api_error.set(message);
    this.onTouchedFn();
  }

  /**
   * `accept` is advisory on the native input and ignored entirely by drop, so
   * it is re-checked here. Both spellings are honoured: a MIME type with or
   * without a wildcard, and a bare extension.
   */
  private typeAllowed(file: File): boolean {
    const accept = this.accept().trim();
    if (!accept || accept === '*' || accept === '*/*') return true;

    const name = file.name.toLowerCase();
    const type = file.type.toLowerCase();

    return accept.split(',').some((raw) => {
      const rule = raw.trim().toLowerCase();
      if (!rule) return false;
      if (rule.startsWith('.')) return name.endsWith(rule);
      if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1));
      return type === rule;
    });
  }

  private emit(): void {
    const files = this.picked().map((p) => p.file);
    this.onChangeFn(this.multiple() ? files : (files[0] ?? null));
    this.onTouchedFn();
  }

  private releaseAll(): void {
    for (const item of this.picked()) {
      if (item.preview) URL.revokeObjectURL(item.preview);
    }
  }
}

function isFile(value: unknown): value is File {
  return typeof File !== 'undefined' && value instanceof File;
}

/** Images get a thumbnail; everything else renders as an icon and a name. */
function previewOf(file: File): string | null {
  return file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
}
