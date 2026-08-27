import { ElementRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';
import { Scroll } from './scroll';

describe('Scroll', () => {
  let component: Scroll;
  let fixture: ComponentFixture<Scroll>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Scroll],
      providers: [provideSpaceUiTesting()],
    })
    .compileComponents();

    fixture = TestBed.createComponent(Scroll);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('parent', new ElementRef(document.createElement('div')));
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
