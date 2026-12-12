import { describe, expect, it } from 'vitest';

import { doctorTitle, hasDoctorTitle } from './doctor-title';

describe('a referring doctor as shown', () => {
  it('puts «ا.د» in front of an Arabic name with no title', () => {
    expect(doctorTitle('محمد عبدالله بدير')).toBe('ا.د محمد عبدالله بدير');
    expect(doctorTitle('  أحمد مراد ')).toBe('ا.د أحمد مراد');
    // A name that only STARTS with «د» is a name: داود, دعاء, دينا.
    expect(doctorTitle('داود سليمان')).toBe('ا.د داود سليمان');
    expect(doctorTitle('دعاء علي')).toBe('ا.د دعاء علي');
    // «السيد» is a first name in Egypt, not a title.
    expect(doctorTitle('السيد جرير')).toBe('ا.د السيد جرير');
  });

  it('leaves a name that is titled already as it was typed', () => {
    for (const name of [
      'د/ محمد السيد',
      'د/محمد السيد',
      'د. هبه علي',
      'د.هبه علي',
      'د محمد',
      'ا.د محمد',
      'أ.د/ محمد',
      'أ.د. محمد',
      'ا د محمد',
      'أ د محمد',
      'ا/د محمد',
      'ا.م.د محمد',
      'أ.م.د/ محمد',
      'م.د محمد',
      'دكتور محمد',
      'دكتورة هبه',
      'الدكتور محمد',
      'الأستاذ الدكتور محمد',
      'استاذ دكتور محمد',
      'استشاري محمد',
      'Dr. Hany',
      'Dr Hany',
      'dr.hany',
      'Prof. Hany',
      'Prof Dr Hany',
    ]) {
      expect(hasDoctorTitle(name), name).toBe(true);
      expect(doctorTitle(name), name).toBe(name);
    }
  });

  it('titles nothing that is not a person', () => {
    for (const name of [
      'مستشفى النخيل التخصصي',
      'المستشفى العام',
      'معمل بداية',
      'عيادة د. أحمد',
      'مركز الشفاء',
      'خارجي',
      'لا يوجد',
      'Hospital of Hope',
      'Clinic Al Salam',
      'OP',
      '01000000000',
      '٠١٠٠٠٠٠٠٠٠٠',
    ]) {
      expect(doctorTitle(name), name).toBe(name);
    }
  });

  it('gives a name in Latin letters the same title in English', () => {
    expect(doctorTitle('Hany Ali')).toBe('Prof. Dr. Hany Ali');
    // «Drew» is a name, not «Dr».
    expect(doctorTitle('Drew Smith')).toBe('Prof. Dr. Drew Smith');
    // An initial is not a title in English.
    expect(doctorTitle('A. Hassan')).toBe('Prof. Dr. A. Hassan');
  });

  it('keeps nothing as nothing', () => {
    expect(doctorTitle('')).toBe('');
    expect(doctorTitle('   ')).toBe('');
    expect(doctorTitle(null)).toBe('');
    expect(doctorTitle(undefined)).toBe('');
  });
});
