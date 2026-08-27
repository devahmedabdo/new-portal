import { TestBed } from '@angular/core/testing';

import { provideSpaceUiTesting } from '../../testing/provide-space-ui-testing';
import { LangPipe } from './lang-pipe';

describe('LangPipe', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideSpaceUiTesting()] });
  });

  it('create an instance', () => {
    const pipe = TestBed.runInInjectionContext(() => new LangPipe());
    expect(pipe).toBeTruthy();
  });

  it('picks the active language out of a { ar, en } value', () => {
    const pipe = TestBed.runInInjectionContext(() => new LangPipe());
    expect(pipe.transform({ ar: 'مرحبا', en: 'Hello' })).toBe('مرحبا');
  });
});
