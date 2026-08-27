import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';
import { Pagination } from './pagination';

describe('Pagination', () => {
  let component: Pagination;
  let fixture: ComponentFixture<Pagination>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Pagination],
      providers: [provideSpaceUiTesting()],
    })
    .compileComponents();

    fixture = TestBed.createComponent(Pagination);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('pagination', { page: 1, limit: 10, total: 42 });
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
