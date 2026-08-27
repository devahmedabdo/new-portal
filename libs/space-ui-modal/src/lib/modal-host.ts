import { InjectionToken, Injectable, Injector, Provider, inject, runInInjectionContext } from '@angular/core';

import { ModalRouteConfig, ModalRouteHandle, ModalRouteService } from './modal-route';

/**
 * Everything a page declares about its modals — the page-side analog of
 * `DataTableConfig`. Today it carries the deep-linkable `routes`; it is the
 * extension seam for future modal capabilities (e.g. a `provideModalAction()`
 * contributing footer buttons, mirroring data-table's toolbar contributions).
 * Add a capability the same way data-table does: write its `provide<Cap>()` and
 * spread it inside {@link provideModal} — no consumer changes.
 */
export interface ModalConfig {
  /**
   * Deep-linkable modal bindings (`?<param>=<value>`). Each `open` runs in the
   * page injection context, so it uses `inject()` for everything it needs
   * (`inject(Dialog)`, `injectDataTable()`, `inject(ActivatedRoute)`, …) — the
   * same convention as `provideDataTable`'s `fetch`.
   */
  routes?: ModalRouteConfig[];
}

const MODAL_CONFIG = new InjectionToken<ModalConfig>('MODAL_CONFIG');

/**
 * Page-scoped orchestration for a page's modals: owns the deep-link bindings
 * (via {@link ModalRouteService}) and is the seam future capabilities compose
 * into. The store-equivalent of data-table's `ListStore`.
 *
 * Declared `routes` are bound on construction; read their handles in the
 * template with {@link injectModalHost}`().route(param)`. For a binding that
 * needs the component instance (`this`) at declare time, call {@link bind}
 * from a field initializer instead.
 */
@Injectable()
export class ModalHost {
  private readonly routes = inject(ModalRouteService);
  private readonly injector = inject(Injector);
  private readonly handles = new Map<string, ModalRouteHandle>();

  constructor() {
    const config = inject(MODAL_CONFIG, { optional: true });
    for (const route of config?.routes ?? []) this.bind(route);
  }

  /**
   * Declare one deep-linkable binding and return its handle. The `open` factory
   * is run inside the page injection context, so `inject()` works inside it.
   */
  bind(config: ModalRouteConfig): ModalRouteHandle {
    const handle = this.routes.bind({
      ...config,
      open: (value) => runInInjectionContext(this.injector, () => config.open(value)),
    });
    this.handles.set(config.param, handle);
    return handle;
  }

  /** Handle for a previously-declared `param` binding (open/close it). */
  route(param: string): ModalRouteHandle {
    const handle = this.handles.get(param);
    if (!handle) throw new Error(`[ModalHost] no modal route declared for param "${param}"`);
    return handle;
  }
}

/**
 * Declare a page's modal capability in one provider — the modal analog of
 * `provideDataTable`. Composes the deep-link routing (and, in future, any other
 * modal capability) so a page no longer wires `provideModalRoute()` and
 * `modalRoute()` separately:
 *
 *   providers: [
 *     provideModal<EditModal>({
 *       routes: [{ param: 'edit', open: (v) => inject(Dialog).open(EditModal, { data: { value: v } }) }],
 *     }),
 *   ],
 *   // …in the class:
 *   protected readonly editRoute = injectModalHost().route('edit');
 */
export function provideModal(config: ModalConfig = {}): Provider[] {
  return [ModalRouteService, { provide: MODAL_CONFIG, useValue: config }, ModalHost];
}

/** Inject the page's {@link ModalHost}. Call in an injection context. */
export function injectModalHost(): ModalHost {
  return inject(ModalHost);
}