import { ComponentFixture, TestBed } from '@angular/core/testing';

import { IconViewer } from './test';

describe('IconViewer', () => {
  let component: IconViewer;
  let fixture: ComponentFixture<IconViewer>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IconViewer]
    })
    .compileComponents();

    fixture = TestBed.createComponent(IconViewer);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
