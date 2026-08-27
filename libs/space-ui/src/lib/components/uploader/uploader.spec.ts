import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';
import { Uploader } from './uploader';

function file(name: string, type: string, sizeBytes = 10): File {
  return new File([new Uint8Array(sizeBytes)], name, { type });
}

describe('Uploader', () => {
  let fixture: ComponentFixture<Uploader>;
  let component: Uploader;
  let emitted: unknown;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Uploader],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Uploader);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('accept', 'image/*');
    fixture.componentRef.setInput('max_size', 1);
    fixture.detectChanges();

    emitted = undefined;
    component.registerOnChange((value) => (emitted = value));
  });

  /** `add` is private; a drop is the honest way to reach it. */
  function drop(...files: File[]): void {
    const event = new Event('drop') as DragEvent;
    Object.defineProperty(event, 'dataTransfer', { value: { files } });
    (component as unknown as { onDrop(e: DragEvent): void }).onDrop(event);
  }

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('emits the File itself, not a url or a wrapper', () => {
    const png = file('a.png', 'image/png');
    drop(png);
    expect(emitted).toBe(png);
  });

  it('emits null once the only file is removed', () => {
    drop(file('a.png', 'image/png'));
    (component as unknown as { remove(i: number): void }).remove(0);
    expect(emitted).toBeNull();
  });

  it('replaces rather than appends when not multiple', () => {
    drop(file('a.png', 'image/png'));
    const second = file('b.png', 'image/png');
    drop(second);
    expect(emitted).toBe(second);
  });

  it('emits an array when multiple', () => {
    fixture.componentRef.setInput('multiple', true);
    fixture.detectChanges();
    drop(file('a.png', 'image/png'), file('b.png', 'image/png'));
    expect(Array.isArray(emitted)).toBe(true);
    expect((emitted as File[]).length).toBe(2);
  });

  it('rejects a file over the size ceiling and keeps the value empty', () => {
    drop(file('big.png', 'image/png', 2 * 1024 * 1024));
    expect(emitted).toBeUndefined();
    expect(component.api_error()).toContain('1');
  });

  it('rejects a type outside accept', () => {
    // `accept` is advisory on the input and ignored entirely on drop, which is
    // why the component re-checks it.
    drop(file('notes.pdf', 'application/pdf'));
    expect(emitted).toBeUndefined();
    expect(component.api_error()).toBeTruthy();
  });

  it('matches an accept rule written as a bare extension', () => {
    fixture.componentRef.setInput('accept', '.pdf');
    fixture.detectChanges();
    const pdf = file('notes.pdf', 'application/pdf');
    drop(pdf);
    expect(emitted).toBe(pdf);
  });

  it('accepts anything when accept is a wildcard', () => {
    fixture.componentRef.setInput('accept', '*');
    fixture.detectChanges();
    const any = file('x.bin', 'application/octet-stream');
    drop(any);
    expect(emitted).toBe(any);
  });

  it('ignores a non-File written by a form reset', () => {
    component.writeValue(null);
    expect(component['picked']().length).toBe(0);

    // A url string is not a File: showing it would imply it can be removed.
    component.writeValue('https://cdn.test/receipt.png');
    expect(component['picked']().length).toBe(0);
  });
});
