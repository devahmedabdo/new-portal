import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BtnsGroup } from './btns-group';

describe('BtnsGroup', () => {
  let component: BtnsGroup;
  let fixture: ComponentFixture<BtnsGroup>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BtnsGroup]
    })
    .compileComponents();

    fixture = TestBed.createComponent(BtnsGroup);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
