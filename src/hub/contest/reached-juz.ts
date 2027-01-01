import { getSurahMeta } from '../../quran-metadata/quran-ayat-pages.util';
import {
  PriorSelection,
  juzRanges,
  pagesOf,
  selectionAyat,
} from '../../recitation/memorization.logic';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * «الجزء الذي وصل إليه» — where a student's stages come from.
 *
 * What an instructor records is not only new memorization: a student at the
 * tenth juz also comes back to جزء عمّ now and then. So the last recitation
 * does not say where he is. What says it is where he keeps adding ayat he
 * had not recited before:
 *
 *   • an ayah counts the first time only, and never when «محفوظات قديمة»
 *     already holds it, so a revision moves nothing;
 *   • recent days weigh more than old ones, and one day is one voice
 *     however much was recited on it;
 *   • the last three ajza' are where everyone begins: once he has really
 *     begun another, a return to them is taken for a revision;
 *   • from there he goes on to the neighbouring juz as soon as he starts it.
 *
 * Nobody is ever asked from جزء عمّ for want of an answer, unless nothing at
 * all is known of him. An instructor can always set the juz himself.
 * ═══════════════════════════════════════════════════════════════════════════
 */

/** A counted recitation, in the order it was heard. */
export interface HeardPassage {
  /** 'YYYY-MM-DD'. */
  day: string;
  surah: number;
  fromAya: number;
  toAya: number;
}

/** How much weaker each earlier day speaks. */
const FADE = 0.85;
/** A return to the last three ajza' after beginning another. */
const TAIL_WEIGHT = 0.3;
/** «He has begun it»: this many pages, on two days or from its first page. */
const BEGUN_PAGES = 1;
const BEGUN_AT_START_PAGES = 0.5;
/** Nearly all of a juz, or its last ayat: he is done with it. */
const DONE_SHARE = 0.6;
const LAST_SHARE = 0.9;

const isTail = (juz: number) => juz >= 28;

// ── The mushaf as one line of 6236 ayat ──

interface Mushaf {
  /** Index of ayah 1 of each surah, by surah number. */
  at: number[];
  /** The juz of each ayah. */
  juz: Uint8Array;
  /** First index of each juz, and one past the last. */
  juzAt: number[];
  /** Share of its page each ayah takes. */
  page: Float64Array;
}

let line: Mushaf | null = null;

function mushaf(): Mushaf {
  if (line) return line;
  const at = [0];
  let n = 0;
  for (let s = 1; s <= 114; s++) {
    at.push(n);
    n += getSurahMeta(s)?.numAyas ?? 0;
  }
  const juz = new Uint8Array(n);
  const page = new Float64Array(n);
  const juzAt = [0];
  for (let j = 1; j <= 30; j++) {
    const ranges = juzRanges(j);
    juzAt.push(at[ranges[0].surah] + ranges[0].from - 1);
    for (const r of ranges)
      for (let a = r.from; a <= r.to; a++) {
        juz[at[r.surah] + a - 1] = j;
        page[at[r.surah] + a - 1] = pagesOf(r.surah, [a]);
      }
  }
  juzAt.push(n);
  return (line = { at, juz, juzAt, page });
}

/** 0 … 6235, or null for an ayah that does not exist. */
export function ayahIndex(surah: number, aya: number): number | null {
  const ayat = getSurahMeta(surah)?.numAyas ?? 0;
  return aya >= 1 && aya <= ayat ? mushaf().at[surah] + aya - 1 : null;
}

// ── What he holds ──

export interface Held {
  /** One flag for each ayah. */
  ayat: Uint8Array;
}

/** Everything he recited here or had memorized before. */
export function heldAyat(
  passages: readonly HeardPassage[],
  prior: PriorSelection | null,
): Held {
  const ayat = new Uint8Array(mushaf().juz.length);
  for (const [surah, set] of selectionAyat(prior))
    for (const a of set) {
      const i = ayahIndex(surah, a);
      if (i !== null) ayat[i] = 1;
    }
  for (const p of passages) for (const i of indexes(p)) ayat[i] = 1;
  return { ayat };
}

/** The share of some consecutive ayat he holds. */
export function heldShare(held: Held, from: number, to: number): number {
  let n = 0;
  for (let i = from; i < to; i++) n += held.ayat[i];
  return to > from ? n / (to - from) : 0;
}

function* indexes(p: HeardPassage): Generator<number> {
  const ayat = getSurahMeta(p.surah)?.numAyas ?? 0;
  const from = Math.max(1, p.fromAya);
  const to = Math.min(ayat, p.toAya);
  const at = mushaf().at[p.surah];
  for (let a = from; a <= to; a++) yield at + a - 1;
}

// ── Where he is ──

interface Visit {
  juz: number;
  /** Days on which he added to it → pages added. */
  days: Map<string, number>;
  pages: number;
  /** When he first and last added to it, in the order things were heard. */
  first: number;
  last: number;
  /** His first new ayah in it, as a share of the juz. */
  from: number;
}

export type ReachedBy = 'CHOSEN' | 'RECITED' | 'REVISED' | 'PRIOR' | 'NONE';

export interface Reached {
  juz: number;
  by: ReachedBy;
}

/**
 * The juz he has reached. [passages]: his counted recitations of every
 * course, oldest first. [chosen]: what an instructor set, if anything.
 */
export function reachedJuz(
  passages: readonly HeardPassage[],
  prior: PriorSelection | null,
  chosen: number | null = null,
): Reached {
  if (chosen !== null && chosen >= 1 && chosen <= 30)
    return { juz: chosen, by: 'CHOSEN' };
  const before = heldAyat([], prior).ayat;
  const added = visits(passages, before);
  const juz = added.length > 0 ? settle(added, passages, before) : null;
  if (juz !== null) return { juz, by: 'RECITED' };
  // Nothing new: he is revising what he held before, and is asked there.
  const all = visits(passages, null);
  const again = all.length > 0 ? settle(all, passages, before) : null;
  if (again !== null) return { juz: again, by: 'REVISED' };
  const old = priorFrontier(before);
  return old !== null ? { juz: old, by: 'PRIOR' } : { juz: 30, by: 'NONE' };
}

/** What each passage added, by juz. [before] null counts every ayah once. */
function visits(
  passages: readonly HeardPassage[],
  before: Uint8Array | null,
): Visit[] {
  const m = mushaf();
  const seen = before ? Uint8Array.from(before) : new Uint8Array(m.juz.length);
  const out = new Map<number, Visit>();
  passages.forEach((p, order) => {
    // الفاتحة is everyone's: it says nothing of the first juz.
    if (p.surah === 1) return;
    for (const i of indexes(p)) {
      if (seen[i]) continue;
      seen[i] = 1;
      const juz = m.juz[i];
      let v = out.get(juz);
      if (!v) {
        const at = m.juzAt[juz];
        v = {
          juz,
          days: new Map(),
          pages: 0,
          first: order,
          last: order,
          from: (i - at) / (m.juzAt[juz + 1] - at),
        };
        out.set(juz, v);
      }
      // One passage can run into the next juz: the later one came last.
      v.last = order + i / 10_000;
      v.pages += m.page[i];
      v.days.set(p.day, (v.days.get(p.day) ?? 0) + m.page[i]);
    }
  });
  return [...out.values()];
}

/** He did not just pass by it. */
const begun = (v: Visit): boolean =>
  (v.days.size >= 2 && v.pages >= BEGUN_PAGES) ||
  (v.from <= 0.1 && v.pages >= BEGUN_AT_START_PAGES);

function settle(
  all: readonly Visit[],
  passages: readonly HeardPassage[],
  before: Uint8Array,
): number | null {
  const elsewhere = all.some((v) => !isTail(v.juz) && begun(v));
  const inTail = all.some((v) => isTail(v.juz));
  // A single passage from afar (آية الكرسي…) does not move a beginner.
  const list = all.filter((v) => isTail(v.juz) || !inTail || begun(v));
  if (list.length === 0) return null;

  const days = [...new Set(list.flatMap((v) => [...v.days.keys()]))].sort();
  const age = new Map(days.map((d, i) => [d, days.length - 1 - i]));
  const voice = (v: Visit) => {
    let sum = 0;
    for (const d of v.days.keys()) sum += FADE ** (age.get(d) ?? 0);
    return isTail(v.juz) && elsewhere ? sum * TAIL_WEIGHT : sum;
  };
  let at = list.reduce((a, b) => {
    const d = voice(b) - voice(a);
    return d > 1e-9 || (Math.abs(d) <= 1e-9 && b.last > a.last) ? b : a;
  });

  // On to the neighbour he began after it, when he is done here or keeps
  // adding there.
  const held = heldAyat(passages, null).ayat.map((x, i) => x | before[i]);
  for (let guard = 0; guard < 30; guard++) {
    const onward = list.filter(
      (v) =>
        v.first > at.first &&
        v.last > at.last &&
        follows(at.juz, v.juz) &&
        (!isTail(v.juz) || isTail(at.juz)) &&
        (done(at.juz, held) || since(v, at) >= 2),
    );
    if (onward.length === 0) break;
    at = onward.reduce((a, b) => (b.last > a.last ? b : a));
  }
  return at.juz;
}

/** Side by side, or from the last three back to the front of the mushaf. */
const follows = (from: number, to: number): boolean =>
  Math.abs(from - to) === 1 || (isTail(from) && to === 1);

function done(juz: number, held: Uint8Array): boolean {
  const m = mushaf();
  const from = m.juzAt[juz];
  const to = m.juzAt[juz + 1];
  if (heldShare({ ayat: held }, from, to) >= DONE_SHARE) return true;
  // Short surahs are not memorized in order, so their end says nothing.
  const tail = from + Math.floor((to - from) * LAST_SHARE);
  return !isTail(juz) && heldShare({ ayat: held }, tail, to) > 0;
}

/** Days he added to [v] after he last added to [at]. */
function since(v: Visit, at: Visit): number {
  const last = [...at.days.keys()].sort().pop() ?? '';
  return [...v.days.keys()].filter((d) => d > last).length;
}

/**
 * From «محفوظات قديمة» alone: the far end of what he holds. Students go from
 * the front of the mushaf forward, or from its end backwards.
 */
function priorFrontier(ayat: Uint8Array): number | null {
  const m = mushaf();
  const has = (j: number) =>
    heldShare({ ayat }, m.juzAt[j], m.juzAt[j + 1]) >= 0.5;
  const all = Array.from({ length: 30 }, (_, i) => i + 1).filter(has);
  if (all.length === 0) {
    // Surahs here and there: the juz he holds most of.
    let best: number | null = null;
    let most = 0;
    for (let j = 1; j <= 30; j++) {
      const share = heldShare({ ayat }, m.juzAt[j], m.juzAt[j + 1]);
      if (share > most) {
        most = share;
        best = j;
      }
    }
    return best;
  }
  let forward = 0;
  while (forward < 30 && has(forward + 1)) forward++;
  if (forward >= 1 && forward < 28) return forward;
  let back = 31;
  while (back > 1 && has(back - 1)) back--;
  return back <= 30 ? back : all[all.length - 1];
}
