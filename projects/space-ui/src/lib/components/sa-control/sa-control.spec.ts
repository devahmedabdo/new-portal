import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SaControl } from './sa-control';

describe('SaControl', () => {
  let component: SaControl;
  let fixture: ComponentFixture<SaControl>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SaControl]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SaControl);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
