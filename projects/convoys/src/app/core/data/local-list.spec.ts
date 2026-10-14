import { localPage } from './local-list';

interface Row {
  id: string;
  name: string;
  phone: string;
  state: string;
  at: string;
}

const rows: Row[] = [
  { id: '1', name: 'أحمد عبده', phone: '01000000001', state: 'paid', at: '2026-08-20T08:00:00Z' },
  { id: '2', name: 'احمد سيد', phone: '01000000002', state: 'unpaid', at: '2026-08-22T21:00:00Z' },
  { id: '3', name: 'منى علي', phone: '01100000003', state: 'partial', at: '2026-08-25T10:00:00Z' },
];

const options = {
  searchable: (row: Row) => [row.name, row.phone],
  column: (row: Row, key: string) => (key === 'state' ? row.state : ''),
  date: (row: Row, key: string) => (key === 'at' ? row.at : null),
  defaultSort: (a: Row, b: Row) => a.id.localeCompare(b.id),
};

describe('localPage', () => {
  it('matches Arabic names regardless of how the alef was typed', () => {
    // أحمد and احمد are the same patient to everyone but a string comparison.
    expect(localPage(rows, { search: 'احمد' }, options).items.map((row) => row.id)).toEqual([
      '1',
      '2',
    ]);
  });

  it('requires every word to match, in any order', () => {
    const result = localPage(rows, { search: '0100000000 احمد' }, options);
    expect(result.items.map((row) => row.id)).toEqual(['1', '2']);
  });

  it('filters by column and by CSV of columns', () => {
    expect(localPage(rows, { columns: { state: 'paid' } }, options).items).toHaveLength(1);
    expect(localPage(rows, { columns: { state: 'paid,partial' } }, options).items).toHaveLength(2);
    // An empty value means "no filter", not "match nothing".
    expect(localPage(rows, { columns: { state: '' } }, options).items).toHaveLength(3);
  });

  it('matches a row whose column holds several values', () => {
    // A visit has many tests, and the lab worklist filters by one of them: the
    // row matches if ANY of its values does, not if the whole list equals it.
    const baskets = [
      { id: 'a', tests: ['230', '1'] },
      { id: 'b', tests: ['1'] },
      { id: 'c', tests: ['76'] },
    ];
    const withTests = { column: (row: (typeof baskets)[number], key: string) => (key === 'test' ? row.tests : '') };

    expect(
      localPage(baskets, { columns: { test: '230' } }, withTests).items.map((row) => row.id),
    ).toEqual(['a']);
    expect(
      localPage(baskets, { columns: { test: '1' } }, withTests).items.map((row) => row.id),
    ).toEqual(['a', 'b']);
    // A CSV filter against a multi-valued column is an intersection test.
    expect(
      localPage(baskets, { columns: { test: '76,230' } }, withTests).items.map((row) => row.id),
    ).toEqual(['a', 'c']);
  });

  it('includes a row recorded late on the last day of a date range', () => {
    // 21:00 UTC on the 22nd is still the 22nd; comparing raw ISO strings would
    // drop it from a range ending that day.
    const result = localPage(
      rows,
      { ranges: { at: { from: '2026-08-21', to: '2026-08-22' } } },
      options,
    );
    expect(result.items.map((row) => row.id)).toEqual(['2']);
  });

  it('reports a page range the pager can render', () => {
    const { items, pagination } = localPage(rows, { page: 2, limit: 2 }, options);
    expect(items.map((row) => row.id)).toEqual(['3']);
    expect(pagination).toMatchObject({ mode: 'full', from: 3, to: 3, total: 3, current: 2 });
  });

  it('clamps a page left over from a wider filter', () => {
    // Page 3 of an unfiltered list, then a filter cuts it to one row: without
    // clamping the table would show an empty page with rows sitting on page 1.
    const { items, pagination } = localPage(
      rows,
      { page: 3, limit: 2, columns: { state: 'paid' } },
      options,
    );
    expect(items).toHaveLength(1);
    expect(pagination).toMatchObject({ current: 1, total: 1 });
  });

  it('reports zeroes rather than a phantom row when nothing matches', () => {
    const { items, pagination } = localPage(rows, { search: 'nobody' }, options);
    expect(items).toHaveLength(0);
    expect(pagination).toMatchObject({ from: 0, to: 0, total: 0 });
  });
});
