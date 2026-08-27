import { DialogRef } from '@angular/cdk/dialog';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';

/**
 * CDK `DialogRef<R, C>` is invariant in both its Result and Component type
 * params, so a concrete `dialog.open(SomeComponent)` (inferred as
 * `DialogRef<unknown, SomeComponent>`) is NOT assignable to `DialogRef<unknown>`.
 * The service only ever touches a ref opaquely (`.closed` / `.close()`), so it
 * accepts any concrete ref via this alias.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDialogRef = DialogRef<any, any>;

/**
 * One auto-open binding between a query param and a CDK dialog.
 *
 * `open(value)` launches the dialog (typically `dialog.open(Cmp, { data })`).
 * Returning the `DialogRef` lets the watcher tie the param to the dialog's
 * lifecycle: when the dialog closes, the param is stripped from the URL; when
 * the param is cleared from the URL, the open dialog is closed. Either way the
 * URL and the on-screen dialog stay in sync — so a modal open is deep-linkable
 * and shareable (`?edit=5` reopens the same dialog on refresh).
 */
export interface ModalRouteConfig {
  /** Query-param key this binding owns, e.g. `'edit'` for `?edit=<value>`. */
  param: string;
  /**
   * Launch the dialog for `value` (the param's current value). Return the
   * `DialogRef` so the param clears when the dialog closes; returning `void`
   * still works — the param then only clears via `closeModalParam()`.
   */
  open: (value: string) => AnyDialogRef | void;
  /**
   * Re-open `open()` when the param VALUE changes while a dialog is already
   * open (default false: the same param staying present is idempotent, but a
   * NEW value reopens regardless). Set true only if `open` is cheap/reentrant.
   */
  multi?: boolean;
}

/**
 * Live binding handle returned by {@link modalRoute}. Store it as a page field
 * and drive the modal straight from the template — `editRoute.open(row.id)` and
 * `editRoute.close()` are pre-bound to this binding's param, so they are safe to
 * call from `(click)` handlers (no injection context needed at call time).
 */
export interface ModalRouteHandle {
  /** Set this binding's param to `value` (deep-link the open). Pushes history. */
  open(value: string | number): void;
  /** Clear this binding's param — the watcher then closes its dialog. */
  close(): void;
}

/**
 * Reactive bridge between query params and CDK dialogs — inject in a page and
 * call {@link modalRoute} from its constructor. The watcher and the imperative
 * `openModalParam`/`closeModalParam` helpers all read/write the SAME param, so
 * a row click can deep-link a modal by navigating (`?edit=5`) and the watcher
 * opens it. Closing the dialog or clearing the param removes it from the URL.
 *
 * Lives at the component-injection level (the page that declares the binding),
 * so each page gets its own instance and bindings tear down with the page.
 */
@Injectable()
export class ModalRouteService {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  /** param → currently-open dialog state (guards against reopening). */
  private readonly open = new Map<string, { value: string; ref?: AnyDialogRef }>();

  /**
   * Watch `config.param` and auto-open/close its dialog as the URL changes.
   * Idempotent: the same param value never reopens (unless `multi`); a new
   * value swaps the dialog. Cleans up automatically on the page's destroy.
   */
  bind(config: ModalRouteConfig): ModalRouteHandle {
    // queryParamMap fires on EVERY URL change (paging/filters write params too);
    // narrow to this param and skip duplicates so the watcher only reacts when
    // OUR value actually changes — which is also the correct trigger for `multi`.
    this.route.queryParamMap
      .pipe(
        map((params) => params.get(config.param)),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((value) => this.sync(config, value));

    return {
      open: (value) => this.openParam(config.param, value),
      close: () => this.clear(config.param),
    };
  }

  /**
   * Imperatively set the param (deep-link a modal): merges `?<param>=<value>`
   * into the URL, which the watcher picks up and opens. A history push (not
   * replace) so Back closes the modal.
   */
  openParam(param: string, value: string | number): void {
    void this.navigate({ [param]: String(value) }, false);
  }

  /** Imperatively clear the param — the watcher then closes its dialog. */
  closeParam(param: string): void {
    this.clear(param);
  }

  // ----- internals ----------------------------------------------------------

  /** Reconcile the binding to the param's current value. */
  private sync(config: ModalRouteConfig, value: string | null): void {
    const current = this.open.get(config.param);

    // Param gone → close any open dialog and forget it.
    if (value === null) {
      if (current) {
        this.open.delete(config.param);
        current.ref?.close();
      }
      return;
    }

    // Same value already open → idempotent unless `multi` asks to reopen.
    if (current && current.value === value && !config.multi) return;

    // A different value (or `multi`) replaces the current dialog.
    if (current?.ref && current.value !== value) current.ref.close();

    const ref = config.open(value) ?? undefined;
    this.open.set(config.param, { value, ref });

    // When the dialog closes itself (Save/X/backdrop), strip the param so the
    // URL no longer deep-links a dismissed modal. Guard the value: a fresh
    // open of a NEW value must not be wiped by the OLD dialog's close event.
    ref?.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      const latest = this.open.get(config.param);
      if (latest?.ref === ref) {
        this.open.delete(config.param);
        this.clear(config.param);
      }
    });
  }

  /** Drop the param from the URL (merge, replaceUrl). */
  private clear(param: string): void {
    if (this.route.snapshot.queryParamMap.get(param) === null) return;
    void this.navigate({ [param]: null }, true);
  }

  private navigate(params: Params, replaceUrl: boolean): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: this.route,
      queryParams: params,
      queryParamsHandling: 'merge',
      replaceUrl,
    });
  }
}

/**
 * Provider for {@link ModalRouteService} — add to a page's `providers` so the
 * binding lives and dies with that page. `modalRoute()`/`openModalParam()`/
 * `closeModalParam()` all resolve this instance, so they share param state.
 *
 *   @Component({ providers: [provideModalRoute()], … })
 */
export function provideModalRoute() {
  return ModalRouteService;
}

/**
 * Declare an auto-open binding from a page's injection context (constructor or
 * a field initializer). Watches `?<param>=` and opens/closes the dialog as the
 * URL changes; tears down with the page.
 *
 *   readonly editRoute = modalRoute({
 *     param: 'edit',
 *     open: (id) => this.dialog.open(EditModal, { data: { id } }),
 *   });
 */
export function modalRoute(config: ModalRouteConfig): ModalRouteHandle {
  return inject(ModalRouteService).bind(config);
}

/**
 * Capture an imperative `(param, value) => void` opener, bound to the page's
 * {@link ModalRouteService}. Call this in the injection context (field
 * initializer) and store the result; the returned function is then safe to call
 * from a `(click)` handler — it sets `?<param>=<value>`, which the matching
 * {@link modalRoute} watcher opens.
 *
 *   protected readonly openModalParam = openModalParam();   // field init
 *   // template: (click)="openModalParam('edit', row.id)"
 *
 * Prefer the handle from {@link modalRoute} (`editRoute.open(row.id)`) when you
 * only drive one param — this free helper is for pages with several.
 */
export function openModalParam(): (param: string, value: string | number) => void {
  const service = inject(ModalRouteService);
  return (param, value) => service.openParam(param, value);
}

/** Capture an imperative `(param) => void` closer — see {@link openModalParam}. */
export function closeModalParam(): (param: string) => void {
  const service = inject(ModalRouteService);
  return (param) => service.closeParam(param);
}