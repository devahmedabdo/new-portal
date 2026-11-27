import { describe, expect, it } from 'vitest';

import { cleanMessage, detectProtocol, readMessage, ReadSettings, ReadingProtocol } from './message-reading';
import CASES from './reading-cases.json';

/** A shared case by the start of its name — never by position: new cases go anywhere. */
const caseText = (name: string) => CASES.find((c) => c.name.startsWith(name))!.text;

/**
 * The browser copy of the connector's readers. `reading-cases.json` is run by
 * the desktop app's tests too (`desktop/test/reading-cases.test.js`) — the
 * preview must read exactly what the connector will.
 */
describe('reading an analyser message as the connector does', () => {
  it('has the shared cases', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(8);
  });

  for (const c of CASES) {
    it(c.name, () => {
      const reading = readMessage(c.protocol as ReadingProtocol, c.text, c.settings as ReadSettings);
      expect({ samples: reading.samples, unread: reading.unread }).toEqual(c.expect);
    });
  }
});

describe('what was pasted', () => {
  const FINECARE = caseText('Wondfo Finecare (a real capture)');

  it('takes a block copied out of the capture tool: only what the DEVICE sent, its bytes spelled out', () => {
    const log = [
      'Space Lab analyser capture 1.0',
      'Link    : TCP: this PC listens on port 8004',
      '',
      '[18:05:50.186] DEVICE 64 bytes',
      '    <VT>MSH|^~\\&|FineCarePlus|<E9><A3><9E><E6><B5><8B>Plus|||20261123||ORU^R01|1|P|2.4<CR>',
      '    OBR|1||V-00071<CR>',
      '    OBX|1|NM||PRL|12.5 ng/mL|ng/mL<CR>',
      '    <FS><CR>',
      '[18:05:50.190] REPLY  HL7 ACK',
      '    <VT>MSH|^~\\&|SPACE-LAB|||||ACK^R01|9|P|2.4<CR>MSA|AA|1<CR><FS><CR>',
    ].join('\r\n');
    const text = cleanMessage(log);
    expect(text).toContain('FineCarePlus|飞测Plus|');
    expect(text).not.toContain('SPACE-LAB');
    const reading = readMessage('hl7', log, { sampleIdField: 'OBR.3', codeField: 'OBX.3', codeComponent: 1 });
    expect(reading.samples).toEqual([{ sampleId: 'V-00071', records: [{ code: 'PRL', value: '12.5', unit: 'ng/mL' }] }]);
  });

  it('takes ASTM E1381 frames: the frame numbers, checksums and link characters go', () => {
    const framed =
      '\x05\x021H|\\^&\r\x0300\r\n\x022O|1|S1\r\x0300\r\n\x023R|1|^^^GLU|5.1|mmol/L\r\x0300\r\n\x024L|1|N\r\x0300\r\n\x04';
    const reading = readMessage('astm', framed, { sampleIdField: 'O.3', codeComponent: 4 });
    expect(reading.detected).toBe('astm');
    expect(reading.samples).toEqual([{ sampleId: 'S1', records: [{ code: 'GLU', value: '5.1', unit: 'mmol/L' }] }]);
  });

  it('takes the text as a logged message shows it, lines and all', () => {
    const copied = FINECARE.replace(/\r/g, '\n');
    expect(readMessage('hl7', copied, { sampleIdField: 'OBR.3', codeComponent: 1 }).samples[0].records[0].code).toBe('PRL');
  });

  it('says what the text looks like, whatever the form says', () => {
    expect(detectProtocol(cleanMessage(FINECARE))).toBe('hl7');
    expect(detectProtocol('H|\\^&\rL|1|N')).toBe('astm');
    expect(detectProtocol('hello')).toBeNull();
    expect(readMessage('astm', FINECARE, { sampleIdField: 'O.3', codeComponent: 4 }).detected).toBe('hl7');
  });

  it('an empty paste reads nothing', () => {
    expect(readMessage('hl7', '   ', { sampleIdField: 'OBR.3', codeComponent: 1 }).samples).toEqual([]);
  });
});

describe('what each setting WOULD read — the pickers label their choices with it', () => {
  it('HL7: each place a barcode may be, each code field, each component', () => {
    const reading = readMessage('hl7', caseText('Wondfo Finecare (a real capture)'), { sampleIdField: 'OBR.3', codeField: 'OBX.3', codeComponent: 1 });
    expect(reading.sampleIdCandidates['OBR.3']).toBe('1');
    expect(reading.sampleIdCandidates['OBR.2']).toBe('F2461690A');
    expect(reading.sampleIdCandidates['SPM.2']).toBe('');
    // OBX-3 is empty in a Finecare message — said plainly, without the fallback.
    expect(reading.codeFieldCandidates['OBX.3']).toEqual([]);
    expect(reading.codeFieldCandidates['OBX.4']).toEqual(['PRL']);
  });

  it('HL7: the components of the code field', () => {
    const reading = readMessage('hl7', caseText('A Mindray-style count'), { sampleIdField: 'OBR.3', codeField: 'OBX.3', codeComponent: 2 });
    expect(reading.componentCandidates[1]).toEqual(['6690-2', '789-8', '718-7']);
    expect(reading.componentCandidates[2]).toEqual(['WBC', 'RBC', 'HGB']);
    expect(reading.componentCandidates[3]).toEqual(['LN', 'LN', 'LN']);
  });

  it('ASTM: the order and patient fields, and R.3 components', () => {
    const reading = readMessage('astm', caseText('ASTM: the code in R.3 component 4'), { sampleIdField: 'O.3', codeComponent: 4 });
    expect(reading.sampleIdCandidates).toEqual({ 'O.3': 'S1', 'O.4': 'R-55', 'P.3': '', 'P.4': 'P-7' });
    expect(reading.componentCandidates[4]).toEqual(['GLU', 'CHOL']);
    expect(reading.codeFieldCandidates).toEqual({});
  });
});
