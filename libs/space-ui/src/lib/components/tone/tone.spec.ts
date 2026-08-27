import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Tone } from './tone';

describe('Tone', () => {
  let component: Tone;
  let fixture: ComponentFixture<Tone>;
  let host: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Tone]
    })
    .compileComponents();

    fixture = TestBed.createComponent(Tone);
    component = fixture.componentInstance;
    host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('scopes the palette onto the host as --color-*', () => {
    fixture.componentRef.setInput('color', 'error');
    fixture.detectChanges();

    expect(host.style.getPropertyValue('--color-50')).toBe('var(--color-error-50)');
    expect(host.style.getPropertyValue('--color-950')).toBe('var(--color-error-950)');
  });

  it('pairs every light shade with a dark one', () => {
    fixture.componentRef.setInput('color', 'error');
    fixture.detectChanges();

    expect(host.className).toContain('bg-(--color-50)');
    expect(host.className).toContain('dark:bg-(--color-950)');
  });

  it('falls back to the base surface when no colour is given', () => {
    fixture.componentRef.setInput('color', '');
    fixture.detectChanges();

    // neutral is the base family, so it rides the semantic tokens and needs
    // no dark: variant of its own.
    expect(host.className).toContain('bg-panel-hover');
    expect(host.className).not.toContain('dark:');
  });

  it('keeps the border width opt-in', () => {
    expect(host.className).not.toContain('border ');

    fixture.componentRef.setInput('bordered', true);
    fixture.detectChanges();

    expect(host.className.split(' ')).toContain('border');
  });
});
