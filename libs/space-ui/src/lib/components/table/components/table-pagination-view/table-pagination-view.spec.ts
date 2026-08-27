import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TablePaginationView } from './table-pagination-view';
import { provideSpaceUiTesting } from '../../../../../testing/provide-space-ui-testing';

describe('TablePaginationView', () => {
  let component: TablePaginationView;
  let fixture: ComponentFixture<TablePaginationView>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TablePaginationView],
      providers: [provideSpaceUiTesting()],
    })
    .compileComponents();

    fixture = TestBed.createComponent(TablePaginationView);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
