import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';

import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';
import { Mention } from './mention';

@Component({
  imports: [FormsModule, Mention],
  template: `
    <sa-mention
      [ngModel]="value()"
      [ngModelOptions]="{ standalone: true }"
      [options]="people"
      trigger="@"
    ></sa-mention>
  `,
})
class Host {
  readonly value = signal('');
  readonly people = [
    { id: 1, name: 'Ahmed' },
    { id: 2, name: 'Bilal' },
    { id: 3, name: 'Carim' },
  ];
}

/**
 * The suggestion list carries `saArrowNavigation`, but that listens on the list
 * and the caret never leaves the textarea while a mention is being typed — so
 * the arrows reached the textarea and did nothing at all.
 */
describe('sa-mention keyboard', () => {
  let fixture: ComponentFixture<Host>;
  let textarea: HTMLTextAreaElement;

  /** Types the trigger so the list opens, the way a user would. */
  const openList = async () => {
    textarea.value = '@';
    textarea.selectionStart = 1;
    textarea.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };

  const press = async (key: string) => {
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await fixture.whenStable();
  };

  // The list lives in a CDK overlay attached to document.body, not inside the
  // fixture, so it has to be queried from the document.
  const options = () =>
    Array.from(document.querySelectorAll('[data-nav-item]')) as HTMLElement[];

  // `data-active`, not the class: every option carries `hover:bg-panel-hover`,
  // so a substring match on the class list finds the first one every time.
  const highlighted = () => options().findIndex((el) => el.hasAttribute('data-active'));

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();

    textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    await openList();
  });

  it('opens the list on the trigger', () => {
    expect(options().length).toBe(3);
  });

  it('starts on the first option', () => {
    expect(highlighted()).toBe(0);
  });

  it('moves down with ArrowDown', async () => {
    await press('ArrowDown');
    expect(highlighted()).toBe(1);
  });

  it('moves back up with ArrowUp', async () => {
    await press('ArrowDown');
    await press('ArrowDown');
    await press('ArrowUp');
    expect(highlighted()).toBe(1);
  });

  it('wraps past the end rather than sticking', async () => {
    await press('ArrowDown');
    await press('ArrowDown');
    await press('ArrowDown');
    expect(highlighted()).toBe(0);
  });

  it('wraps backwards from the first option', async () => {
    await press('ArrowUp');
    expect(highlighted()).toBe(2);
  });

  it('inserts the highlighted option on Enter, not the first', async () => {
    await press('ArrowDown');
    await press('Enter');

    expect(textarea.value).toContain('Bilal');
  });

  it('keeps the caret in the textarea while arrowing', async () => {
    await press('ArrowDown');
    expect(document.activeElement === textarea || document.activeElement === document.body).toBe(
      true,
    );
  });

  it('closes on Escape', async () => {
    await press('Escape');
    expect(options().length).toBe(0);
  });
});
