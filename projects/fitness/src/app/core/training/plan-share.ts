/**
 * The weekly plan as a link someone else can open — and the way back in.
 *
 * There is no server to keep a shared plan on, so the link IS the plan: it
 * rides in the address's fragment (`/exercises/plan#share=…`), which a browser
 * never sends anywhere — opening one works offline in the installed app, and
 * no server log ever holds it. Pure apart from the browser's own codecs, so it
 * is tested without a page.
 *
 * The token is compact JSON — one array per exercise,
 * `[weekday, exerciseId, name, target, equipment, sets]`, each set
 * `[weight, reps]` or `[weight, reps, rir]` — deflated where the browser can
 * (`z…`) and left as it is where it cannot (`j…`), then base64url'd. A week of
 * training is a link of a kilobyte or two, which every messenger carries.
 */
import { PlannedExercise, Weekday, WorkoutSet } from '../models';
import { WEEKDAYS, copySets, planForDay } from './plan';

/** One exercise of a shared plan — what a plan entry is, less what is the device's own (id, order, dates). */
export type SharedExercise = Pick<PlannedExercise, 'weekday' | 'exerciseId' | 'name' | 'target' | 'equipment' | 'sets'>;

const VERSION = 1;
const PARAM = 'share';

type PackedSet = (number | null)[];
type PackedExercise = [Weekday, string, string, string, string, PackedSet[]];

/** The plan in the order it is done — weekday by weekday, each in its own order — without the device's ids. */
export function sharedPlan(plan: readonly PlannedExercise[]): SharedExercise[] {
  return WEEKDAYS.flatMap((weekday) => planForDay(plan, weekday)).map(({ weekday, exerciseId, name, target, equipment, sets }) => ({
    weekday,
    exerciseId,
    name,
    target,
    equipment,
    sets: copySets(sets),
  }));
}

export async function encodePlan(plan: readonly PlannedExercise[]): Promise<string> {
  const packed: PackedExercise[] = sharedPlan(plan).map((e) => [e.weekday, e.exerciseId, e.name, e.target, e.equipment, e.sets.map(packSet)]);
  const json = new TextEncoder().encode(JSON.stringify({ v: VERSION, p: packed }));
  const deflated = await codec(json, 'compress');
  return deflated ? `z${toBase64Url(deflated)}` : `j${toBase64Url(json)}`;
}

/** The plan in a token, or null when it is not one this app wrote — cut short, mistyped, or from a newer version. */
export async function decodePlan(token: string): Promise<SharedExercise[] | null> {
  try {
    const bytes = fromBase64Url(token.slice(1));
    const json = token[0] === 'z' ? await codec(bytes, 'decompress') : token[0] === 'j' ? bytes : null;
    return json ? unpack(JSON.parse(new TextDecoder().decode(json))) : null;
  } catch {
    return null;
  }
}

/** The link that opens the plan page with `token` ready to import. `base` is the app's own address (`document.baseURI`). */
export const shareLink = (base: string, token: string): string => new URL(`exercises/plan#${PARAM}=${token}`, base).href;

/**
 * The token in whatever was pasted or opened — the whole link, its fragment,
 * or the bare token — or null when there is none.
 */
export function shareToken(text: string | null | undefined): string | null {
  const trimmed = (text ?? '').trim();
  const inLink = trimmed.match(new RegExp(`(?:^|[#&])${PARAM}=([zj][A-Za-z0-9_-]+)`));
  if (inLink) return inLink[1];
  return /^[zj][A-Za-z0-9_-]{8,}$/.test(trimmed) ? trimmed : null;
}

/** Trailing nulls dropped: a set with no RIR is two figures, not three. */
function packSet(set: WorkoutSet): PackedSet {
  const packed: PackedSet = [set.weight, set.reps];
  if (typeof set.rir === 'number') packed.push(set.rir);
  return packed;
}

const figure = (value: unknown): number | null | undefined =>
  value === null ? null : typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

function unpackSet(raw: unknown): WorkoutSet | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 3) return null;
  const [weight, reps, rir] = [figure(raw[0]), figure(raw[1]), raw.length === 3 ? figure(raw[2]) : null];
  if (weight === undefined || reps === undefined || rir === undefined) return null;
  return rir === null ? { weight, reps } : { weight, reps, rir };
}

/** All or nothing: one malformed exercise means the link was damaged, and half a plan is not what was sent. */
function unpack(data: unknown): SharedExercise[] | null {
  const body = data as { v?: unknown; p?: unknown };
  if (!body || body.v !== VERSION || !Array.isArray(body.p)) return null;
  const plan: SharedExercise[] = [];
  for (const row of body.p) {
    if (!Array.isArray(row) || row.length !== 6) return null;
    const [weekday, exerciseId, name, target, equipment, rawSets] = row as unknown[];
    if (!WEEKDAYS.includes(weekday as Weekday) || typeof exerciseId !== 'string' || !exerciseId) return null;
    if (typeof name !== 'string' || typeof target !== 'string' || typeof equipment !== 'string') return null;
    if (!Array.isArray(rawSets) || !rawSets.length) return null;
    const sets = rawSets.map(unpackSet);
    if (sets.some((set) => set === null)) return null;
    plan.push({ weekday: weekday as Weekday, exerciseId, name, target, equipment, sets: sets as WorkoutSet[] });
  }
  return plan;
}

/**
 * Deflate or inflate with the browser's own streams — or null where it has
 * none. Written and read concurrently: awaiting the write first would wait on
 * a reader that has not started, for anything past the stream's buffer.
 */
async function codec(bytes: Uint8Array, direction: 'compress' | 'decompress'): Promise<Uint8Array | null> {
  const Stream = direction === 'compress' ? globalThis.CompressionStream : globalThis.DecompressionStream;
  if (typeof Stream !== 'function') return null;
  const stream = new Stream('deflate-raw');
  const writer = stream.writable.getWriter();
  // A damaged token fails the write too; the read below reports it, so this one is not left unhandled.
  writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => undefined);
  writer.close().catch(() => undefined);

  const chunks: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) chunks.push(next.value);
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** atob forgives the missing padding. */
function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
