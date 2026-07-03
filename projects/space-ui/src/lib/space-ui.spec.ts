import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SpaceUi } from './space-ui';

describe('SpaceUi', () => {
  let component: SpaceUi;
  let fixture: ComponentFixture<SpaceUi>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SpaceUi]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SpaceUi);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
