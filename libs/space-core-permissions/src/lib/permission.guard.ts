import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';

import { PermissionsService } from './permissions.service';

/** Route gate: any of the given frozen permission keys grants access. */
export function permissionGuard(...keys: string[]): CanMatchFn {
  return () => {
    const permissions = inject(PermissionsService);
    const router = inject(Router);
    return permissions.hasAny(keys) ? true : router.createUrlTree(['/forbidden']);
  };
}
