import { ElementRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ArrowNavigationDirective } from './navigation';

describe('ArrowNavigationDirective', () => {
  it('should create an instance', () => {
    // `input()` needs an injection context, so the directive cannot simply be
    // `new`-ed outside of one.
    const directive = TestBed.runInInjectionContext(
      () => new ArrowNavigationDirective(new ElementRef(document.createElement('div'))),
    );
    expect(directive).toBeTruthy();
  });
});
