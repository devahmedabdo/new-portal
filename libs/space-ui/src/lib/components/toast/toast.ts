import { Component, ElementRef, effect, inject, input, output, signal } from '@angular/core';
import { Icon } from '../icon/icon';
import { LangPipe } from '../../pipes/lang-pipe';
import { Lang } from '../../interfaces/lang';
import { Color } from '../../interfaces/colors';
import { ToastType } from './interfaces/toast';
import { TOAST_CONFIG, ToastConfig } from './toast-config';
import { SA_TOAST_I18N } from '../../i18n/tokens/toast';
import { getColorVars } from '../../utils/color-vars.util';

@Component({
  selector: 'sa-toast',
  imports: [Icon, LangPipe],
  templateUrl: './toast.html',
  styleUrls: ['./toast.scss', '../../animations/css/slide.css'],
})
export class Toast {
  private readonly _config = inject(TOAST_CONFIG, { optional: true }) as ToastConfig | undefined;
  lang = inject(SA_TOAST_I18N)
  close = output<Event>()
  type = input<ToastType>(this._config?.type ?? 'success');
  icon = input<string>('');
  classes = input<string>(this._config?.classes ?? '');
  id = input<number>();
  message = input<Lang | string>();
  header = input<Lang | string>();
  duration = input<number>(this._config?.duration ?? 5000);
  progress = signal(100);
  icons = signal(
    this._config?.icons ??
    {
      success: 'circle-check',
      error: 'circle-error',
      warning: 'circle-warning',
      primary: 'circle-check',
      info: 'circle-info'
    }
  );
  headers = signal(this.lang.headers);

  private readonly _el = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    /*
     * Scope `--color-50 … --color-950` onto the host so the icon and the
     * duration bar can use STATIC classes (`text-(--color-500)`).
     *
     * They used to interpolate the type into the class name —
     * `bg-(var(--{{type()}}-500))` — which failed twice over: the shorthand
     * takes a bare custom property (`bg-(--x)`, not `bg-(var(--x))`), and a
     * name built at runtime is invisible to Tailwind's scanner, so no rule was
     * ever generated and the bar rendered with no colour at all.
     *
     * Every `ToastType` has a matching `--color-<type>-*` scale in tokens.css,
     * including `info`, which is why the cast is safe.
     */
    effect(() => {
      const el = this._el.nativeElement;
      for (const [prop, value] of Object.entries(getColorVars(this.type() as Color))) {
        el.style.setProperty(prop, value);
      }
    });
  }

  private intervalId: any;
  ngOnInit() {
    const duration = this.duration() ?? 5000;
    const steps = duration / 100;
    let count = steps;

    this.intervalId = setInterval(() => {
      count--;
      this.progress.set((count / steps) * 100);
      if (count <= 0) {
        clearInterval(this.intervalId);
        this.close.emit(new Event('timeout'));
      }
    }, 100);
  }

  ngOnDestroy() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
    }
  }
}
