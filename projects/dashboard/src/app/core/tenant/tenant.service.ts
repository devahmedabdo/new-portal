import { Injectable, computed, signal } from '@angular/core';
import { environment } from 'projects/dashboard/src/environments/environment';

// import { environment } from '';

const STORAGE_KEY = 'retm-tenant';

/**
 * Tenant context. The backend resolves the tenant from the API subdomain
 * (`https://{serviceCode}.retm.sa`), so the service code entered at login
 * decides which origin every API call targets.
 */
@Injectable({ providedIn: 'root' })
export class TenantService {
  private readonly serviceCodeState = signal<string | null>(localStorage.getItem(STORAGE_KEY));

  readonly serviceCode = this.serviceCodeState.asReadonly();

  readonly apiOrigin = computed(() => {
    const code = this.serviceCodeState();
    return code ? environment.apiDomainTemplate.replace('{tenant}', code) : null;
  });

  readonly apiBaseUrl = computed(() => {
    const origin = this.apiOrigin();
    return origin ? `${origin}${environment.apiBasePath}` : null;
  });

  setServiceCode(code: string): void {
    const normalized = code?.trim().toLowerCase();
    this.serviceCodeState.set(normalized);
    localStorage.setItem(STORAGE_KEY, normalized);
  }

  clear(): void {
    this.serviceCodeState.set(null);
    localStorage.removeItem(STORAGE_KEY);
  }
}
