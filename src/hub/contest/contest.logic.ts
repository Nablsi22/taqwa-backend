import { addDays, isoDow } from '../../attendance-stats/meeting-days';
import {
  calculatePages,
  getSurahMeta,
} from '../../quran-metadata/quran-ayat-pages.util';
import { CONTEST_RULES, CONTEST_TIERS } from './contest.rules';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * The contest's arithmetic — pure functions, no I/O. Days are 'YYYY-MM-DD'
 * in the mosque's calendar.
 * ═══════════════════════════════════════════════════════════════════════════
 */

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export const isCounted = (rating: string): boolean =>
  (CONTEST_RULES.countedRatings as readonly string[]).includes(rating);

// ── Points and pages ──────────────────────────────────────────────────────

export interface RecitedRow {
  id: string;
  studentId: string;
  day: string;
  rating: string;
  surah: number;
  fromAya: number;
  toAya: number;
  /** What the recitation put in the student's balance. */
  points: number;
}

export interface ScoredRow extends RecitedRow {
  /** Pages recited for the first time in the contest. */
  newPages: number;
  /** Their share of the recitation's points. */
  contestPoints: number;
}

/** Weight of one ayah: the share of its mushaf page it takes. */
const ayahPages = new Map<number, number>();
function pageShare(surah: number, aya: number): number {
  const key = surah * 1000 + aya;
  let v = ayahPages.get(key);
  if (v === undefined) {
    v = calculatePages(surah, aya, surah, aya);
    ayahPages.set(key, v);
  }
  return v;
}

/**
 * One student's recitations, oldest first, each credited only for the ayat
 * not yet recited in the contest. A recitation with nothing repeated keeps
 * exactly the points it earned.
 */
export function scoreStudent(rows: readonly RecitedRow[]): ScoredRow[] {
  const seen = new Set<number>();
  return rows.map((r) => {
    let all = 0;
    let fresh = 0;
    let repeated = false;
    for (let a = r.fromAya; a <= r.toAya; a++) {
      const w = pageShare(r.surah, a);
      all += w;
      const key = r.surah * 1000 + a;
      if (seen.has(key)) {
        repeated = true;
      } else {
        seen.add(key);
        fresh += w;
      }
    }
    if (!repeated) {
      return {
        ...r,
        newPages: calculatePages(r.surah, r.fromAya, r.surah, r.toAya),
        contestPoints: round3(r.points),
      };
    }
    const ratio = all > 0 ? fresh / all : 0;
    return {
      ...r,
      newPages: round3(fresh),
      contestPoints: round3(r.points * ratio),
    };
  });
}

export function tierIndex(pages: number): number {
  let i = 0;
  while (i + 1 < CONTEST_TIERS.length && pages >= CONTEST_TIERS[i + 1].pages)
    i++;
  return i;
}

/** 1, 2, 2, 4 … — equal scores share a place. [scores] sorted, best first. */
export function sharedRanks(scores: readonly number[]): number[] {
  const out: number[] = [];
  scores.forEach((s, i) => {
    out.push(i > 0 && s === scores[i - 1] ? out[i - 1] : i + 1);
  });
  return out;
}

/** The Saturday that opened the week [day] falls in. */
export function weekStart(day: string): string {
  return addDays(day, -((isoDow(day) - CONTEST_RULES.streakDow + 7) % 7));
}

// ── «نار الحماسة»: Saturdays ──────────────────────────────────────────────

/**
 * LIT      came (or recited) that Saturday
 * OUT      absent without an excuse
 * EXCUSED  «غائب بعذر» — changes nothing
 * NONE     nothing recorded for him — changes nothing
 * TODAY    today is Saturday and nothing is recorded yet
 * NEXT     the coming Saturday
 */
export type SaturdayState =
  'LIT' | 'OUT' | 'EXCUSED' | 'NONE' | 'TODAY' | 'NEXT';

export interface SaturdayCell {
  day: string;
  state: SaturdayState;
}

export interface AttendanceMark {
  /** PRESENT · LATE · ABSENT */
  status: string;
  excused: boolean;
}

/** Every Saturday from [start] to today, then the coming one. */
export function saturdayCells(
  start: string,
  end: string | null,
  today: string,
  marks: ReadonlyMap<string, AttendanceMark>,
  recitedDays: ReadonlySet<string>,
): SaturdayCell[] {
  const out: SaturdayCell[] = [];
  let day = start;
  while (isoDow(day) !== CONTEST_RULES.streakDow) day = addDays(day, 1);
  for (; end === null || day <= end; day = addDays(day, 7)) {
    if (day > today) {
      out.push({ day, state: 'NEXT' });
      break;
    }
    const m = marks.get(day);
    let state: SaturdayState;
    if (recitedDays.has(day) || m?.status === 'PRESENT' || m?.status === 'LATE')
      state = 'LIT';
    else if (m?.status === 'ABSENT') state = m.excused ? 'EXCUSED' : 'OUT';
    else state = day === today ? 'TODAY' : 'NONE';
    out.push({ day, state });
  }
  return out;
}

export type Flame = 'LIT' | 'OUT' | 'NEW';

/** Saturdays in a row, and whether the fire burns, is out, or never lit. */
export function saturdayStreak(cells: readonly SaturdayCell[]): {
  streak: number;
  best: number;
  flame: Flame;
} {
  let run = 0;
  let best = 0;
  let flame: Flame = 'NEW';
  for (const c of cells) {
    if (c.state === 'LIT') {
      run++;
      best = Math.max(best, run);
      flame = 'LIT';
    } else if (c.state === 'OUT') {
      run = 0;
      flame = 'OUT';
    }
  }
  return { streak: run, best, flame };
}

// ── «حماسة الفجر»: consecutive days ───────────────────────────────────────

export interface FajrStreak {
  /** Days in a row up to today (or yesterday, while today is not recorded). */
  current: number;
  best: number;
  total: number;
  today: boolean;
  /** Has not missed a recorded Fajr since his first one. */
  unbroken: boolean;
}

/**
 * [held] — every day on which at least one student was recorded, oldest
 * first. A day nobody recorded says nothing about anyone and is passed over.
 * Today only ever adds: until the day is over, a missing record may still
 * come.
 */
export function fajrStreak(
  attended: ReadonlySet<string>,
  held: readonly string[],
  today: string,
): FajrStreak {
  let run = 0;
  let best = 0;
  let total = 0;
  let broken = false;
  for (const day of held) {
    if (attended.has(day)) {
      run++;
      total++;
      best = Math.max(best, run);
    } else if (day !== today) {
      if (total > 0) broken = true;
      run = 0;
    }
  }
  return {
    current: run,
    best,
    total,
    today: attended.has(today),
    unbroken: total > 0 && !broken,
  };
}

/** 'مريم 22–58', 'سورة الأنفال كاملة'. */
export function passageLabel(
  surah: number,
  fromAya: number,
  toAya: number,
): string {
  const meta = getSurahMeta(surah);
  const name = meta?.nameAr ?? `سورة ${surah}`;
  if (meta && fromAya === 1 && toAya >= meta.numAyas)
    return `سورة ${name} كاملة`;
  return fromAya === toAya
    ? `${name} ${fromAya}`
    : `${name} ${fromAya}–${toAya}`;
}
