import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Table } from './table';
import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';

describe('Table', () => {
  let component: Table;
  let fixture: ComponentFixture<Table>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Table],
      providers: [provideSpaceUiTesting()],
    })
    .compileComponents();

    fixture = TestBed.createComponent(Table);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
