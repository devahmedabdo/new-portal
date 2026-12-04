import {
  ClinicalAnswer,
  ClinicalQuestion,
  LocalizedLabel,
  cleanAnswers,
  clinicalQuestion,
  followUpChoice,
} from '@lab-shared/catalogue';

import { VisitRow } from '../data-access/visits.models';

/** One answer as the open visit shows it: the question, yes or no, and what followed. */
export interface ClinicalLine {
  key: string;
  question: LocalizedLabel;
  /** A yes/no question's answer; null for a question that asks for a number. */
  answer: 'yes' | 'no' | null;
  /** The hours, the drug, what was typed after a yes — or the number asked for. */
  detail: LocalizedLabel | null;
}

/**
 * What a visit answered — or, for one recorded before the questions, the two
 * flags it carried, read as the answers they were.
 */
export function recordedAnswers(row: VisitRow | null | undefined): ClinicalAnswer[] {
  if (!row) return [];
  if (row.clinicalAnswers) return row.clinicalAnswers;
  return [
    ...(row.fasting ? [{ key: 'fasting' as const, value: true }] : []),
    ...(row.onBloodThinners ? [{ key: 'anticoagulant' as const, value: true }] : []),
  ];
}

/**
 * The answers a visit recorded, as lines to read — in the questions' own
 * order, each once, skipping a key this version does not know. A "no" is a
 * line too: "not fasting" is what the bench needs to know before a glucose.
 */
export function clinicalLines(answers: readonly Partial<ClinicalAnswer>[] | null | undefined): ClinicalLine[] {
  return cleanAnswers(answers).flatMap((answer): ClinicalLine[] => {
    const question = clinicalQuestion(answer.key);
    if (!question) return [];
    if (question.kind === 'number') {
      return [{ key: answer.key, question: question.label, answer: null, detail: withUnit(answer.value, question.unit) }];
    }
    const yes = answer.value === true;
    return [{
      key: answer.key,
      question: question.label,
      answer: yes ? 'yes' : 'no',
      detail: yes ? detailOf(question, answer.detail) : null,
    }];
  });
}

/** A yes's follow-up in words: hours with their unit, the drug picked by its name, or what was typed. */
function detailOf(question: ClinicalQuestion, detail: ClinicalAnswer['detail']): LocalizedLabel | null {
  if (detail === undefined || detail === null || detail === '') return null;
  if (question.kind !== 'yesNo' || !question.followUp) return null;
  const followUp = question.followUp;
  if (followUp.kind === 'number') return withUnit(detail, followUp.unit);
  if (followUp.kind === 'choice') return followUpChoice(question, detail) ?? same(String(detail));
  return same(String(detail));
}

function withUnit(value: unknown, unit: LocalizedLabel): LocalizedLabel {
  return { ar: `${value} ${unit.ar}`, en: `${value} ${unit.en}` };
}

/** What reception typed reads the same in both languages. */
function same(text: string): LocalizedLabel {
  return { ar: text, en: text };
}
