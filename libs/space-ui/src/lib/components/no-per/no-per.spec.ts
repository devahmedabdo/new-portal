import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NoPer } from './no-per';
import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';

describe('NoPer', () => {
  let component: NoPer;
  let fixture: ComponentFixture<NoPer>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NoPer],
      providers: [provideSpaceUiTesting()],
    })
    .compileComponents();

    fixture = TestBed.createComponent(NoPer);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
