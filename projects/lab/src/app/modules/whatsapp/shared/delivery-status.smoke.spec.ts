import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { Icon } from '@space/ui';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../../public/i18n/ar.json';
import enBundle from '../../../../../public/i18n/en.json';
import { DELIVERY_STATUSES, MESSAGE_KINDS } from '../data-access/whatsapp.models';
import { DELIVERY_STATUS_ICON, WhatsappDeliveryBadge } from './delivery-status';

/** Keys back as themselves — the render is what is under test, not the copy. */
class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render(status: string | null | undefined, compact = false) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
    ] as never[],
  });
  const fixture = TestBed.createComponent(WhatsappDeliveryBadge);
  fixture.componentRef.setInput('status', status);
  fixture.componentRef.setInput('compact', compact);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const icon = fixture.debugElement.query(By.directive(Icon))?.componentInstance as Icon | undefined;
  return { host, icon, text: () => host.textContent?.trim() ?? '' };
}

/** The value at a dotted key — the same walk transloco does. */
function at(bundle: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>(
    (value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined),
    bundle,
  );
}

describe('the WhatsApp delivery status', () => {
  it('renders every status the server can send, with its own icon and label', () => {
    for (const status of DELIVERY_STATUSES) {
      const { host, icon, text } = render(status);
      expect(icon?.icon(), status).toBe(DELIVERY_STATUS_ICON[status]);
      expect(text(), status).toBe(`lis.whatsapp.status.${status}`);
      expect(host.querySelector('[data-status]')?.getAttribute('data-status')).toBe(status);
    }
  });

  it('draws the ticks WhatsApp draws: one, two, two blue', () => {
    expect(render('sent').icon?.icon()).toBe('check-mark');
    expect(render('delivered').icon?.icon()).toBe('double-check');
    const read = render('read');
    expect(read.icon?.icon()).toBe('double-check');
    // The palette's `success` scale is the blue one.
    expect(read.host.querySelector('sa-icon')?.className).toContain('text-success-500');
    expect(render('delivered').host.querySelector('sa-icon')?.className).not.toContain('text-success-500');
  });

  it('keeps the label as a tooltip and for screen readers when compact', () => {
    const { host } = render('delivered', true);
    const wrapper = host.querySelector('[data-status]');
    expect(wrapper?.getAttribute('title')).toBe('lis.whatsapp.status.delivered');
    expect(host.querySelector('.sr-only')?.textContent?.trim()).toBe('lis.whatsapp.status.delivered');
  });

  it('draws a dash with no status, and survives one it does not know', () => {
    expect(render(null).text()).toBe('—');
    const unknown = render('sending');
    expect(unknown.icon?.icon()).toBe('circle-help');
  });

  it('has a label for every status and every kind, in both bundles', () => {
    const missing: string[] = [];
    const keys = [
      ...DELIVERY_STATUSES.map((s) => `lis.whatsapp.status.${s}`),
      ...MESSAGE_KINDS.map((k) => `lis.whatsapp.kind.${k}`),
    ];
    for (const key of keys) {
      for (const [lang, bundle] of [['ar', arBundle], ['en', enBundle]] as const) {
        const value = at(bundle, key);
        if (typeof value !== 'string' || !value.trim()) missing.push(`${lang}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
