import { ComponentFixture, TestBed } from '@angular/core/testing';

import { StatusChanger } from './status-changer';
import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';

describe('StatusChanger', () => {
  let component: StatusChanger;
  let fixture: ComponentFixture<StatusChanger>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StatusChanger],
      providers: [provideSpaceUiTesting()],
    })
    .compileComponents();

    fixture = TestBed.createComponent(StatusChanger);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
