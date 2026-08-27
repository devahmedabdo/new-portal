import { grantedPermissionIds } from './settings.models';

/**
 * The role edit form ticks boxes by comparing against catalogue ids, so every
 * shape a grants payload can arrive in has to collapse to those ids. Getting
 * this wrong is invisible — the form just opens with nothing ticked.
 */
describe('grantedPermissionIds', () => {
  it('passes bare ids through', () => {
    expect(grantedPermissionIds([152, 162, 183])).toEqual([152, 162, 183]);
  });

  it('reads ids off whole permission objects', () => {
    const raw = [
      { id: 152, name: 'cs-152', title: 'انشاء', activate: null, grouping: 'Sales' },
      { id: 162, name: 'vs-162', title: 'اطلاع', activate: null, grouping: 'Sales' },
    ];

    expect(grantedPermissionIds(raw)).toEqual([152, 162]);
  });

  it('flattens the grouped catalogue', () => {
    const raw = [
      { title: 'المبيعات', items: [{ id: 152, activate: null }, { id: 162, activate: null }] },
      { title: 'المستخدمين', items: [{ id: 163, activate: null }] },
    ];

    expect(grantedPermissionIds(raw)).toEqual([152, 162, 163]);
  });

  it('keeps only the marked ones when the payload marks any', () => {
    const raw = [
      {
        title: 'المبيعات',
        items: [
          { id: 152, activate: 1 },
          { id: 162, activate: null },
          { id: 183, activate: '2026-01-01' },
        ],
      },
    ];

    expect(grantedPermissionIds(raw)).toEqual([152, 183]);
  });

  it('treats everything as granted when nothing is marked', () => {
    const raw = [{ id: 152, activate: null }, { id: 162, activate: null }];

    expect(grantedPermissionIds(raw)).toEqual([152, 162]);
  });

  it('survives the shapes that mean "none"', () => {
    expect(grantedPermissionIds(undefined)).toEqual([]);
    expect(grantedPermissionIds(null)).toEqual([]);
    expect(grantedPermissionIds([])).toEqual([]);
    expect(grantedPermissionIds({})).toEqual([]);
    expect(grantedPermissionIds([null, undefined, {}])).toEqual([]);
  });
});
