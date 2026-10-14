import {
  ApplicationRef,
  ComponentRef,
  EmbeddedViewRef,
  EnvironmentInjector,
  Injectable,
  InputSignal,
  TemplateRef,
  Type,
  ViewRef,
  createComponent,
  inject,
} from '@angular/core';

import { PrintHost } from './print-host';

/** Options shared by every print entry point. */
export interface PrintOptions {
  /**
   * Document title used by the browser for the print job (and the default
   * file name for "Save as PDF"). Restored to the previous title afterwards.
   */
  title?: string;
}

/**
 * Inputs accepted by `printComponent`: each property's VALUE type. Signal
 * inputs (`input()`/`input.required()`) expose an `InputSignal<V>` on the
 * class, so unwrap them to `V` — callers pass the value, not the signal.
 */
export type PrintComponentInputs<C> = {
  [K in keyof C]?: C[K] extends InputSignal<infer V> ? V : C[K];
};

/** `printComponent` also accepts inputs to set on the created component. */
export interface PrintComponentOptions<C> extends PrintOptions {
  /** Signal/decorator inputs to set on the instance before rendering. */
  inputs?: PrintComponentInputs<C>;
}

/**
 * Client-side print/PDF subsystem — no backend. Renders a branded, A4-friendly
 * layout into the off-screen `#print-root` container (owned by `PrintHost`),
 * shows it for `@media print` only via `body.printing`, calls `window.print()`
 * (which also offers "Save as PDF"), then tears the rendered view down.
 *
 * Three entry points, same lifecycle:
 *
 *   inject(PrintService).printElement(el, { title: 'INV-001' });
 *   inject(PrintService).printTemplate(tpl, ctx, { title: 'INV-001' });
 *   inject(PrintService).printComponent(InvoicePrint, { inputs: { invoice }, title: 'INV-001' });
 *
 * The content renders in the SAME document, so it inherits the app's fonts,
 * design tokens and `<html dir>`. A job in flight is serialized: a new call
 * waits for the current one to settle before starting.
 */
@Injectable({ providedIn: 'root' })
export class PrintService {
  private readonly host = inject(PrintHost);
  private readonly appRef = inject(ApplicationRef);
  private readonly environmentInjector = inject(EnvironmentInjector);

  /** Serializes overlapping print calls — only one job runs at a time. */
  private pending: Promise<void> = Promise.resolve();

  /**
   * Print the given element's content in isolation. The element is CLONED
   * (the live one stays in the page, untouched) into `#print-root`.
   * This is the stable signature the Report agent calls for PDF export.
   */
  printElement(el: HTMLElement, opts?: PrintOptions): void {
    this.run(() => {
      const clone = el.cloneNode(true) as HTMLElement;
      this.host.root().appendChild(clone);
      // No Angular view backs a raw clone — nothing to detach on cleanup.
      return null;
    }, opts);
  }

  /**
   * Instantiate a `TemplateRef` (with optional context), render it into
   * `#print-root`, print, then destroy the embedded view.
   */
  printTemplate(tpl: TemplateRef<unknown>, context?: unknown, opts?: PrintOptions): void {
    this.run(() => {
      const view = tpl.createEmbeddedView(context ?? {});
      this.appRef.attachView(view);
      this.mountView(view);
      return view;
    }, opts);
  }

  /**
   * Create the component dynamically, apply any inputs, render into
   * `#print-root`, print, then destroy the component.
   */
  printComponent<C>(cmp: Type<C>, opts?: PrintComponentOptions<C>): void {
    this.run(() => {
      const hostEl = this.host.root().ownerDocument.createElement('div');
      const ref: ComponentRef<C> = createComponent(cmp, {
        environmentInjector: this.environmentInjector,
        hostElement: hostEl,
      });
      if (opts?.inputs) {
        for (const [name, value] of Object.entries(opts.inputs)) {
          ref.setInput(name, value);
        }
      }
      this.appRef.attachView(ref.hostView);
      this.host.root().appendChild(hostEl);
      return ref;
    }, opts);
  }

  // ----- lifecycle ----------------------------------------------------------

  /** Append an embedded view's root nodes into the print container. */
  private mountView(view: EmbeddedViewRef<unknown>): void {
    const root = this.host.root();
    for (const node of view.rootNodes) root.appendChild(node as Node);
  }

  /**
   * One print job: render → tick → print → restore. `render` returns the
   * Angular view (or component) to destroy afterwards, or null for a raw
   * clone. Jobs are chained so two near-simultaneous calls don't interleave
   * their `body.printing` toggles or document titles.
   */
  private run(
    render: () => ViewRef | ComponentRef<unknown> | null,
    opts?: PrintOptions,
  ): void {
    this.pending = this.pending
      .catch(() => undefined)
      .then(() => this.execute(render, opts));
  }

  private execute(
    render: () => ViewRef | ComponentRef<unknown> | null,
    opts?: PrintOptions,
  ): Promise<void> {
    const doc = this.host.root().ownerDocument;
    const win = doc.defaultView;
    if (!win) return Promise.resolve();

    this.host.clear();
    const rendered = render();
    // Flush change detection so the freshly mounted view is fully rendered
    // (inputs applied, bindings resolved) before the print snapshot is taken.
    this.appRef.tick();
    this.host.setPrinting(true);

    const previousTitle = doc.title;
    if (opts?.title) doc.title = opts.title;

    return new Promise<void>((resolve) => {
      const cleanup = (): void => {
        win.removeEventListener('afterprint', onAfter);
        win.clearTimeout(fallback);
        doc.title = previousTitle;
        this.host.setPrinting(false);
        if (rendered) {
          this.appRef.detachView(rendered instanceof ComponentRef ? rendered.hostView : rendered);
          rendered.destroy();
        }
        this.host.clear();
        resolve();
      };

      let done = false;
      const onAfter = (): void => {
        if (done) return;
        done = true;
        cleanup();
      };

      win.addEventListener('afterprint', onAfter);
      // Safety net: a few browsers never fire `afterprint` (or fire it before
      // the dialog opens). Reclaim the view so a stuck job can't wedge the
      // queue or leave `body.printing` on.
      const fallback = win.setTimeout(onAfter, 60_000);

      // Let the browser paint the print-only layout before opening the dialog.
      win.requestAnimationFrame(() => {
        try {
          win.print();
        } catch {
          onAfter();
        }
      });
    });
  }
}
