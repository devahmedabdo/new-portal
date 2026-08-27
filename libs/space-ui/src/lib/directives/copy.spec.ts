import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ToastService } from '../components/toast/services/toast.service';
import { provideSpaceUiTesting } from '../../testing/provide-space-ui-testing';
import { CopyDirective } from './copy';

@Component({
  imports: [CopyDirective],
  template: `
    <span id="explicit" [saCopy]="value">rendered text</span>
    <span id="implicit" saCopy>  the element's own text  </span>
    <span id="blank" [saCopy]="''"></span>
  `,
})
class Host {
  value = 'copied-value';
}

describe('saCopy', () => {
  let fixture: ComponentFixture<Host>;
  let written: string[];
  let toasts: unknown[];

  const click = (id: string) =>
    (fixture.nativeElement.querySelector(`#${id}`) as HTMLElement).click();

  beforeEach(async () => {
    written = [];
    toasts = [];

    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    TestBed.inject(ToastService).show = (opt) => void toasts.push(opt);

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => (written.push(text), Promise.resolve()) },
    });

    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  it('copies the bound value', async () => {
    click('explicit');
    await fixture.whenStable();

    expect(written).toEqual(['copied-value']);
  });

  it('falls back to the element text, trimmed', async () => {
    click('implicit');
    await fixture.whenStable();

    expect(written).toEqual(['the element\'s own text']);
  });

  it('shows a mini toast', async () => {
    click('explicit');
    await fixture.whenStable();

    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ mini: true, icon: 'copy' });
  });

  it('does nothing when there is nothing to copy', async () => {
    click('blank');
    await fixture.whenStable();

    expect(written).toEqual([]);
    expect(toasts).toEqual([]);
  });

  it('is reachable by keyboard', () => {
    const el = fixture.nativeElement.querySelector('#explicit') as HTMLElement;
    expect(el.getAttribute('tabindex')).toBe('0');
  });
});
