import { suggestParameterCode } from './parameter-code';

/**
 * The code a parameter is suggested from its name.
 *
 * Both apps fill an empty code field with this, so a case pinned here is pinned
 * on the portal's master-parameter form and on the dashboard's at once.
 */
describe('suggesting a parameter code from its name', () => {
  it('knows the abbreviations a laboratory actually prints', () => {
    // The headline case: nothing derivable from "Platelet Count" is PLT.
    expect(suggestParameterCode('Platelet Count')).toBe('PLT');
    expect(suggestParameterCode('Haemoglobin')).toBe('HGB');
    expect(suggestParameterCode('White Blood Cells')).toBe('WBC');
    expect(suggestParameterCode('Alanine Aminotransferase')).toBe('ALT');
  });

  it('reads a known analyte inside a longer name, longest phrase first', () => {
    expect(suggestParameterCode('Absolute Neutrophil Count')).toBe('NEUT');
    // `mean corpuscular haemoglobin` also matches; the longer phrase wins.
    expect(suggestParameterCode('Mean Corpuscular Haemoglobin Concentration')).toBe('MCHC');
  });

  it('takes the initials of a name it does not know', () => {
    expect(suggestParameterCode('Serum Amyloid Marker')).toBe('SAM');
  });

  it('drops the words that carry nothing', () => {
    expect(suggestParameterCode('Volume of Distribution Width')).toBe('VDW');
  });

  it('keeps a word that carries digits whole', () => {
    expect(suggestParameterCode('Complement Factor B12')).toBe('CFB12');
  });

  it('shortens a single unknown word to three letters', () => {
    expect(suggestParameterCode('Myoglobin')).toBe('MYO');
  });

  it('answers nothing for a name it cannot spell in ASCII', () => {
    // A code lives in formulas and imports, both ASCII. Better an empty field
    // the operator fills than a code no formula could name.
    expect(suggestParameterCode('صفائح دموية')).toBe('');
    expect(suggestParameterCode('   ')).toBe('');
    expect(suggestParameterCode(null)).toBe('');
  });

  it('never suggests a code the code fields would reject', () => {
    const allowed = /^[A-Z0-9_%.-]+$/;
    for (const name of ['C-Reactive Protein', 'Vitamin D (25-OH)', 'Free T4/T3 ratio']) {
      const code = suggestParameterCode(name);
      expect(code).not.toBe('');
      expect(allowed.test(code)).toBe(true);
    }
  });
});
