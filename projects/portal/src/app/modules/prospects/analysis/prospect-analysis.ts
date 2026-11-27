import { addDays, localDay, percent, ProspectBreakdownRow, ProspectStats } from '../data-access/prospects.models';

/** The periods the analysis offers, newest work first. */
export const ANALYSIS_PERIODS = ['7d', '30d', '90d', 'month', 'all'] as const;
export type AnalysisPeriod = (typeof ANALYSIS_PERIODS)[number];

/** A period as the two Cairo days `GET /prospects/stats` takes; `all` is neither. */
export function periodRange(period: AnalysisPeriod, today = localDay()): { from: string | null; to: string | null } {
  switch (period) {
    case '7d':
      return { from: addDays(today, -6), to: today };
    case '30d':
      return { from: addDays(today, -29), to: today };
    case '90d':
      return { from: addDays(today, -89), to: today };
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
    default:
      return { from: null, to: null };
  }
}

/** One step of the way from a message to a subscription. */
export interface FunnelStep {
  key: 'messaged' | 'seen' | 'replied' | 'interested' | 'won';
  count: number;
  /** Of everybody messaged — the bar's length. */
  ofMessaged: number | null;
  /** Of the step before — what this step itself converts. */
  ofPrevious: number | null;
}

export function funnelSteps(stats: Pick<ProspectStats, 'messaged' | 'seen' | 'replied' | 'interested' | 'won'>): FunnelStep[] {
  const keys: FunnelStep['key'][] = ['messaged', 'seen', 'replied', 'interested', 'won'];
  return keys.map((key, i) => ({
    key,
    count: stats[key],
    ofMessaged: percent(stats[key], stats.messaged),
    ofPrevious: i === 0 ? null : percent(stats[key], stats[keys[i - 1]]),
  }));
}

/** A reply time said the way a person would: minutes, hours, or days. */
export function replyTime(hours: number | null): { value: number; unit: 'minutes' | 'hours' | 'days' } | null {
  if (hours === null || !Number.isFinite(hours)) return null;
  if (hours < 1) return { value: Math.max(1, Math.round(hours * 60)), unit: 'minutes' };
  if (hours < 48) return { value: Math.round(hours), unit: 'hours' };
  return { value: Math.round(hours / 24), unit: 'days' };
}

/** Too few to compare: a group where 1 of 1 replied is not the best group. */
export const MIN_TO_COMPARE = 5;

/** The row that answers best, among those with enough messages to judge. */
export function bestByReply(rows: ProspectBreakdownRow[]): (ProspectBreakdownRow & { rate: number }) | null {
  let best: (ProspectBreakdownRow & { rate: number }) | null = null;
  for (const row of rows) {
    if (row.key === null || row.messaged < MIN_TO_COMPARE) continue;
    const rate = percent(row.replied, row.messaged) ?? 0;
    if (!best || rate > best.rate || (rate === best.rate && row.messaged > best.messaged)) best = { ...row, rate };
  }
  return best;
}

export type Insight =
  | { kind: 'topReason'; reason: string; share: number; count: number }
  | { kind: 'bestPitch'; key: string; rate: number; messaged: number }
  | { kind: 'bestGroup'; key: string; rate: number; messaged: number }
  | { kind: 'unseen'; count: number; share: number }
  | { kind: 'friendship'; friend: number; notFriend: number }
  | { kind: 'unanswered'; count: number; share: number }
  | { kind: 'tooFew' };

/**
 * What the numbers say, in sentences: why most refusals happen, which message
 * and which group answer best, how many never even saw the message — and
 * whether being their friend on Facebook is why — and how many never answered
 * at all. Nothing
 * is claimed from fewer than {@link MIN_TO_COMPARE} messages.
 */
export function insights(stats: ProspectStats): Insight[] {
  if (stats.messaged < MIN_TO_COMPARE) return [{ kind: 'tooFew' }];
  const out: Insight[] = [];
  const top = stats.lostReasons.find((row) => row.key);
  if (top && stats.lost > 0) out.push({ kind: 'topReason', reason: top.key!, count: top.count, share: percent(top.count, stats.lost) ?? 0 });
  const pitch = bestByReply(stats.breakdowns.pitch);
  if (pitch && stats.breakdowns.pitch.filter((r) => r.key && r.messaged >= MIN_TO_COMPARE).length > 1)
    out.push({ kind: 'bestPitch', key: pitch.key!, rate: pitch.rate, messaged: pitch.messaged });
  const group = bestByReply(stats.breakdowns.group);
  if (group && stats.breakdowns.group.filter((r) => r.key && r.messaged >= MIN_TO_COMPARE).length > 1)
    out.push({ kind: 'bestGroup', key: group.key!, rate: group.rate, messaged: group.messaged });
  const unseen = stats.messaged - stats.seen;
  if (unseen > 0) out.push({ kind: 'unseen', count: unseen, share: percent(unseen, stats.messaged) ?? 0 });
  const byFriendship = new Map(stats.breakdowns.friendship.map((row) => [row.key, row]));
  const friend = byFriendship.get('friend');
  const stranger = byFriendship.get('not_friend');
  if (friend && stranger && friend.messaged >= MIN_TO_COMPARE && stranger.messaged >= MIN_TO_COMPARE)
    out.push({
      kind: 'friendship',
      friend: percent(friend.seen, friend.messaged) ?? 0,
      notFriend: percent(stranger.seen, stranger.messaged) ?? 0,
    });
  const silent = stats.messaged - stats.replied;
  if (silent > 0) out.push({ kind: 'unanswered', count: silent, share: percent(silent, stats.messaged) ?? 0 });
  return out;
}

/** The bars of the daily chart, every day of the period (an empty day is a bar of 0). */
export function dailyBars(stats: ProspectStats, range: { from: string | null; to: string | null }): { day: string; added: number; replied: number }[] {
  const byDay = new Map(stats.days.map((d) => [d.day, d]));
  const first = range.from ?? stats.days[0]?.day;
  const last = range.to ?? stats.days[stats.days.length - 1]?.day;
  if (!first || !last) return [];
  const out: { day: string; added: number; replied: number }[] = [];
  // At most a year of bars: past that a bar is thinner than a line.
  for (let day = first, n = 0; day <= last && n < 366; day = addDays(day, 1), n++) {
    out.push(byDay.get(day) ?? { day, added: 0, replied: 0 });
  }
  return out;
}
