/**
 * How much of the Quran a student holds — one calculation for his own page,
 * his instructor's page and the roster.
 *
 * Two sources:
 *   • recitations — what an instructor heard and recorded;
 *   • «محفوظات قديمة» — whole ajza' and surahs he had memorized before the
 *     mosque began recording him. These fill the map and the page counter
 *     only: no recitation row, no points, no contest.
 *
 * No database here: rows in, figures out.
 */
import {
  SURA_METADATA,
  TOTAL_QURAN_PAGES,
  getSuraByNumber,
} from '../quran-metadata/quran-metadata';
import {
  getPageForAya,
  getSurahMeta,
} from '../quran-metadata/quran-ayat-pages.util';
import { JUZ_STARTS } from '../hub/contest/contest.rules';

/** The recitation columns this reads. */
export interface HeldRow {
  surahNumber: number;
  surahNumbers?: number[] | null;
  pagesRecited: number;
  isCompleteSura: boolean;
  rating: string;
  date: Date;
  startSurah: number | null;
  startAya: number | null;
  endSurah: number | null;
  endAya: number | null;
}

/** «محفوظات قديمة» as the instructor chose it. */
export interface PriorSelection {
  juz: readonly number[];
  surahs: readonly number[];
}

/** Surah number → its ayat. */
export type AyatBySurah = ReadonlyMap<number, ReadonlySet<number>>;

const SURAHS = 114;
const NONE: ReadonlySet<number> = new Set();
const ayatIn = (surah: number) => getSurahMeta(surah)?.numAyas ?? 0;

/** The surahs a recitation row covers. */
export function surahsOf(rec: {
  surahNumber: number;
  surahNumbers?: number[] | null;
}): number[] {
  return rec.surahNumbers && rec.surahNumbers.length > 0
    ? rec.surahNumbers
    : [rec.surahNumber];
}

/** Every surah a juz touches, with the ayat of it that lie in the juz. */
export function juzRanges(
  juz: number,
): { surah: number; from: number; to: number }[] {
  const start = JUZ_STARTS[juz - 1];
  if (!start) return [];
  const [endSurah, endAya] = JUZ_STARTS[juz] ?? [SURAHS + 1, 1];
  const out: { surah: number; from: number; to: number }[] = [];
  for (let s = start[0]; s <= Math.min(endSurah, SURAHS); s++) {
    const from = s === start[0] ? start[1] : 1;
    const to = s === endSurah ? endAya - 1 : ayatIn(s);
    if (from <= to) out.push({ surah: s, from, to });
  }
  return out;
}

/** The ayat a selection covers. */
export function selectionAyat(
  selection: PriorSelection | null | undefined,
): AyatBySurah {
  const out = new Map<number, Set<number>>();
  const add = (surah: number, from: number, to: number) => {
    let set = out.get(surah);
    if (!set) out.set(surah, (set = new Set()));
    for (let a = from; a <= to; a++) set.add(a);
  };
  for (const j of selection?.juz ?? [])
    for (const r of juzRanges(j)) add(r.surah, r.from, r.to);
  for (const s of selection?.surahs ?? []) add(s, 1, ayatIn(s));
  return out;
}

let perPage: Map<number, number> | null = null;

/** Ayat on each page of the mushaf, from any surah. */
function ayatPerPage(): Map<number, number> {
  if (perPage) return perPage;
  perPage = new Map();
  for (let s = 1; s <= SURAHS; s++)
    for (let a = 1; a <= ayatIn(s); a++) {
      const p = getPageForAya(s, a);
      if (p !== null) perPage.set(p, (perPage.get(p) ?? 0) + 1);
    }
  return perPage;
}

/**
 * Pages of the mushaf some ayat fill: each aya is its share of its page — the
 * measure recitation points use, so a juz is its 20 pages and the whole
 * Quran is 604.
 */
export function pagesOf(surah: number, ayat: Iterable<number>): number {
  const onPage = ayatPerPage();
  let total = 0;
  for (const a of ayat) {
    const p = getPageForAya(surah, a);
    if (p !== null) total += 1 / (onPage.get(p) ?? 1);
  }
  return total;
}

/** A whole surah's pages of the mushaf. */
const fullPages = (surah: number) =>
  pagesOf(
    surah,
    Array.from({ length: ayatIn(surah) }, (_, i) => i + 1),
  );

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** The selection's own figures, whatever he recited since. */
export function selectionTotals(selection: PriorSelection | null | undefined) {
  let pages = 0;
  let suras = 0;
  for (const [surah, ayat] of selectionAyat(selection)) {
    pages += pagesOf(surah, ayat);
    if (ayat.size >= ayatIn(surah)) suras++;
  }
  return { pages: round1(pages), completedSuras: suras };
}

interface Heard {
  individualPages: number;
  ayaUnion: Set<number>;
  isComplete: boolean;
  lastDate: Date | null;
  lastRating: string | null;
}

/** What the recitations alone say of each surah. */
function hear(recitations: readonly HeldRow[]): Map<number, Heard> {
  const heard = new Map<number, Heard>();

  for (const rec of recitations) {
    const surahNums = surahsOf(rec);
    const isMulti = surahNums.length > 1;
    const isAyaRange =
      rec.startAya != null &&
      rec.endAya != null &&
      rec.startSurah != null &&
      rec.endSurah != null &&
      rec.startSurah === rec.endSurah;

    for (const surahNum of surahNums) {
      let progress = heard.get(surahNum);
      if (!progress) {
        progress = {
          individualPages: 0,
          ayaUnion: new Set(),
          isComplete: false,
          lastDate: null,
          lastRating: null,
        };
        heard.set(surahNum, progress);
      }
      const sura = getSuraByNumber(surahNum);

      if (rec.rating === 'VERY_GOOD' || rec.rating === 'GOOD') {
        if (isAyaRange && rec.startSurah === surahNum) {
          for (let a = rec.startAya!; a <= rec.endAya!; a++) {
            progress.ayaUnion.add(a);
          }
          const meta = getSurahMeta(surahNum);
          if (meta && progress.ayaUnion.size >= meta.numAyas) {
            progress.isComplete = true;
          }
        } else if (isMulti) {
          progress.individualPages += sura?.totalPages ?? 0;
          progress.isComplete = true;
        } else {
          progress.individualPages += rec.pagesRecited;
          if (
            rec.isCompleteSura ||
            progress.individualPages >= (sura?.totalPages ?? Infinity)
          ) {
            progress.isComplete = true;
          }
        }
      }

      progress.lastDate = rec.date;
      progress.lastRating = rec.rating;
    }
  }
  return heard;
}

/**
 * Surah by surah, then the totals. Without a selection the figures are
 * exactly what the recitations alone always gave.
 */
export function heldQuran(
  recitations: readonly HeldRow[],
  selection?: PriorSelection | null,
) {
  const heard = hear(recitations);
  const prior = selectionAyat(selection);

  const suraProgress = SURA_METADATA.map((sura) => {
    const progress = heard.get(sura.number);
    const numAyas = ayatIn(sura.number);
    const before = prior.get(sura.number) ?? NONE;

    const legacyPages = Math.min(
      progress?.individualPages || 0,
      sura.totalPages,
    );
    const legacyPct =
      sura.totalPages > 0 ? (legacyPages / sura.totalPages) * 100 : 0;

    const recited = progress?.ayaUnion ?? NONE;
    const ayaPct = numAyas > 0 ? (recited.size / numAyas) * 100 : 0;
    let ayaPages = (ayaPct / 100) * sura.totalPages;
    let ayaCount = recited.size;

    // What he held before and has not recited since, on top of it.
    if (before.size > 0) {
      const added = [...before].filter((a) => !recited.has(a));
      ayaCount += added.length;
      // The surah table and the mushaf differ by a fraction of a page here
      // and there; a whole surah may reach the larger of the two.
      const cap = Math.max(sura.totalPages, fullPages(sura.number));
      ayaPages = Math.min(cap, ayaPages + pagesOf(sura.number, added));
    }

    const heldPct = numAyas > 0 ? (ayaCount / numAyas) * 100 : 0;
    const percentage = Math.min(100, round1(Math.max(legacyPct, heldPct)));
    const pages = round2(Math.max(legacyPages, ayaPages));
    const isComplete =
      progress?.isComplete ||
      legacyPages >= sura.totalPages ||
      (numAyas > 0 && ayaCount >= numAyas);

    return {
      surahNumber: sura.number,
      suraName: sura.nameAr,
      totalSuraPages: sura.totalPages,
      individualPagesMemorized: pages,
      totalPagesProgress: pages,
      percentage,
      isComplete,
      juz: sura.juzStart,
      lastDate: progress?.lastDate || null,
      lastRating: progress?.lastRating || null,
      /** Of the surah, held before the mosque recorded him: 0–100. */
      priorPercentage:
        numAyas > 0 ? Math.min(100, round1((before.size / numAyas) * 100)) : 0,
    };
  });

  const cappedTotal = Math.min(
    suraProgress.reduce((sum, s) => sum + s.individualPagesMemorized, 0),
    TOTAL_QURAN_PAGES,
  );

  return {
    totalPagesMemorized: round2(cappedTotal),
    totalQuranPages: TOTAL_QURAN_PAGES,
    overallPercentage: round1((cappedTotal / TOTAL_QURAN_PAGES) * 100),
    completedSuras: suraProgress.filter((s) => s.isComplete).length,
    totalSuras: SURAHS,
    suraProgress,
  };
}

/**
 * What was heard in the mosque, for the instructor's «محفوظات قديمة» screen:
 * the surahs he recited well, how much of each juz they come to, and enough
 * of each one (legacyPages, ayaPages, rest) for the phone to count, while he
 * chooses, the very total heldQuran gives once it is saved.
 */
export function mosqueRecord(recitations: readonly HeldRow[]) {
  const heard = hear(recitations);
  const held = heldQuran(recitations);
  const surahs = held.suraProgress
    .filter((s) => s.percentage > 0 || s.isComplete)
    .map((s) => {
      const h = heard.get(s.surahNumber)!;
      const legacyPages = Math.min(h.individualPages, s.totalSuraPages);
      return {
        surah: s.surahNumber,
        percentage: s.isComplete ? 100 : s.percentage,
        isComplete: s.isComplete,
        lastDate: s.lastDate,
        lastRating: s.lastRating,
        legacyPages,
        ayaPages: round4(
          (h.ayaUnion.size / ayatIn(s.surahNumber)) * s.totalSuraPages,
        ),
      };
    });

  const rest: Record<number, Record<number, number>> = {};
  const juz: number[] = [];
  const bySurah = new Map(surahs.map((s) => [s.surah, s]));
  for (let j = 1; j <= JUZ_STARTS.length; j++) {
    let all = 0;
    let got = 0;
    for (const r of juzRanges(j)) {
      const ayat = Array.from(
        { length: r.to - r.from + 1 },
        (_, i) => r.from + i,
      );
      const pages = pagesOf(r.surah, ayat);
      all += pages;
      const s = bySurah.get(r.surah);
      if (!s) continue;
      const union = heard.get(r.surah)!.ayaUnion;
      const left = ayat.filter((a) => !union.has(a));
      (rest[r.surah] ??= {})[j] = round4(pagesOf(r.surah, left));
      // Pages recorded without their ayat are spread over the surah.
      const share = s.isComplete
        ? 1
        : Math.max(
            (ayat.length - left.length) / ayat.length,
            s.legacyPages / (getSuraByNumber(r.surah)?.totalPages || Infinity),
          );
      got += pages * share;
    }
    // 100 is kept for a juz heard to its last aya.
    juz.push(
      got >= all - 1e-6 ? 100 : Math.min(99.9, round1((got / all) * 100)),
    );
  }

  return {
    pages: held.totalPagesMemorized,
    completedSuras: held.completedSuras,
    juz,
    surahs: surahs.map((s) => ({ ...s, rest: rest[s.surah] })),
  };
}
