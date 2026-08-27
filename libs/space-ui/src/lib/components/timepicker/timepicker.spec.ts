import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Timepicker } from './timepicker';
import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';

describe('Timepicker', () => {
  let component: Timepicker;
  let fixture: ComponentFixture<Timepicker>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Timepicker],
      providers: [provideSpaceUiTesting()],
    })
    .compileComponents();

    fixture = TestBed.createComponent(Timepicker);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
