import {
  Directive,
  TemplateRef,
  ViewContainerRef,
  effect,
  inject,
  input,
} from '@angular/core';

import { PermissionsService } from './permissions.service';

/**
 * Structural directive to show content only when the user holds at least
 * one of the given permission keys:
 *
 *   <button *appHasPerm="PERM.productsCreate">…</button>
 *   <div *appHasPerm="[PERM.productsUpdate, PERM.productsDelete]">…</div>
 */
@Directive({ selector: '[appHasPerm]' })
export class HasPermDirective {
  private readonly templateRef = inject(TemplateRef<unknown>);
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly permissions = inject(PermissionsService);

  readonly appHasPerm = input.required<string | readonly string[]>();

  constructor() {
    effect(() => {
      const value = this.appHasPerm();
      const keys = typeof value === 'string' ? [value] : value;
      const allowed = this.permissions.hasAny(keys);

      this.viewContainer.clear();
      if (allowed) {
        this.viewContainer.createEmbeddedView(this.templateRef);
      }
    });
  }
}
