import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TabelPaginationView } from './tabel-pagination-view';

describe('TabelPaginationView', () => {
  let component: TabelPaginationView;
  let fixture: ComponentFixture<TabelPaginationView>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TabelPaginationView]
    })
    .compileComponents();

    fixture = TestBed.createComponent(TabelPaginationView);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
