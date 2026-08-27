import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Datepicker } from './datepicker';
import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';

describe('Datepicker', () => {
  let component: Datepicker;
  let fixture: ComponentFixture<Datepicker>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Datepicker],
      providers: [provideSpaceUiTesting()],
    })
    .compileComponents();

    fixture = TestBed.createComponent(Datepicker);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
