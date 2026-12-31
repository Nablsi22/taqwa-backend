/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment --
   Hand-rolled Prisma double is untyped by design. */
import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  SURA_METADATA,
  getSuraByNumber,
} from '../quran-metadata/quran-metadata';
import {
  calculatePages,
  getSurahMeta,
} from '../quran-metadata/quran-ayat-pages.util';
import { PriorMemorizationDto } from './dto/prior-memorization.dto';
import { PriorMemorizationService } from './prior-memorization.service';
import {
  HeldRow,
  heldQuran,
  juzRanges,
  mosqueRecord,
  pagesOf,
  selectionAyat,
  selectionTotals,
} from './memorization.logic';

// ═══════════════════════════════════════════════════════════════════════════
// What is being protected:
//   • a student with no «محفوظات قديمة» keeps exactly the figures he had;
//   • a juz recorded as old counts as its pages of the mushaf, once — reciting
//     it later never counts it twice;
//   • saving a selection writes one table and nothing that earns points.
// ═══════════════════════════════════════════════════════════════════════════

const range = (
  surah: number,
  from: number,
  to: number,
  rating = 'VERY_GOOD',
): HeldRow => ({
  surahNumber: surah,
  surahNumbers: [surah],
  pagesRecited: Math.max(1, Math.round(calculatePages(surah, from, surah, to))),
  isCompleteSura: from === 1 && to >= getSurahMeta(surah)!.numAyas,
  rating,
  date: new Date('2026-10-01'),
  startSurah: surah,
  startAya: from,
  endSurah: surah,
  endAya: to,
});

const legacy = (surahs: number[], pages: number, whole = false): HeldRow => ({
  surahNumber: surahs[0],
  surahNumbers: surahs,
  pagesRecited: pages,
  isCompleteSura: whole,
  rating: 'GOOD',
  date: new Date('2026-05-01'),
  startSurah: null,
  startAya: null,
  endSurah: null,
  endAya: null,
});

const sura = (r: ReturnType<typeof heldQuran>, n: number) =>
  r.suraProgress.find((s) => s.surahNumber === n)!;

describe('ajza’ and their ayat', () => {
  it('covers every ayah of the Quran exactly once', () => {
    let ayat = 0;
    for (let j = 1; j <= 30; j++)
      for (const r of juzRanges(j)) ayat += r.to - r.from + 1;
    expect(ayat).toBe(6236);
  });

  it('gives a juz the ayat of the surahs it touches', () => {
    expect(juzRanges(1)).toEqual([
      { surah: 1, from: 1, to: 7 },
      { surah: 2, from: 1, to: 141 },
    ]);
    expect(juzRanges(30)).toHaveLength(37);
    expect(juzRanges(31)).toEqual([]);
  });

  it('measures pages as the mushaf does', () => {
    let all = 0;
    for (let s = 1; s <= 114; s++)
      all += pagesOf(s, selectionAyat({ juz: [], surahs: [s] }).get(s)!);
    expect(all).toBeCloseTo(604, 6);
    for (let j = 2; j <= 29; j++) {
      const { pages } = selectionTotals({ juz: [j], surahs: [] });
      expect(pages).toBeGreaterThanOrEqual(19.5);
      expect(pages).toBeLessThanOrEqual(20.5);
    }
    expect(selectionTotals({ juz: [30], surahs: [] })).toEqual({
      pages: 23,
      completedSuras: 37,
    });
  });

  it('counts a surah chosen beside its juz once', () => {
    const both = selectionTotals({ juz: [30], surahs: [78, 114] });
    expect(both).toEqual(selectionTotals({ juz: [30], surahs: [] }));
  });
});

describe('heldQuran without old memorization', () => {
  /** The figures as they were computed before «محفوظات قديمة» existed. */
  function before(rows: HeldRow[]) {
    const map = new Map<
      number,
      { pages: number; ayat: Set<number>; done: boolean }
    >();
    for (const r of rows)
      for (const n of r.surahNumbers!) {
        const p = map.get(n) ?? { pages: 0, ayat: new Set(), done: false };
        map.set(n, p);
        const total = getSuraByNumber(n)!.totalPages;
        if (r.rating !== 'VERY_GOOD' && r.rating !== 'GOOD') continue;
        if (r.startAya != null) {
          for (let a = r.startAya; a <= r.endAya!; a++) p.ayat.add(a);
          if (p.ayat.size >= getSurahMeta(n)!.numAyas) p.done = true;
        } else if (r.surahNumbers!.length > 1) {
          p.pages += total;
          p.done = true;
        } else {
          p.pages += r.pagesRecited;
          if (r.isCompleteSura || p.pages >= total) p.done = true;
        }
      }
    return SURA_METADATA.map((s) => {
      const p = map.get(s.number);
      const n = getSurahMeta(s.number)!.numAyas;
      const old = Math.min(p?.pages ?? 0, s.totalPages);
      const pct = Math.max(
        (old / s.totalPages) * 100,
        ((p?.ayat.size ?? 0) / n) * 100,
      );
      const pages = Math.max(old, ((p?.ayat.size ?? 0) / n) * s.totalPages);
      return {
        n: s.number,
        pages: Math.round(pages * 100) / 100,
        pct: Math.min(100, Math.round(pct * 10) / 10),
        done: p?.done || old >= s.totalPages || (p?.ayat.size ?? 0) >= n,
      };
    });
  }

  it('is what it always was, over many random histories', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    for (let run = 0; run < 60; run++) {
      const rows: HeldRow[] = [];
      for (let k = int(0, 40); k > 0; k--) {
        const s = int(1, 114);
        const n = getSurahMeta(s)!.numAyas;
        const kind = rnd();
        if (kind < 0.7) {
          const from = int(1, n);
          const rating = ['VERY_GOOD', 'GOOD', 'REPEAT', 'MAQRAA'][int(0, 3)];
          rows.push(range(s, from, int(from, n), rating));
        } else if (kind < 0.85) rows.push(legacy([s], int(1, 5), rnd() < 0.3));
        else rows.push(legacy([s, Math.min(114, s + 1)], 2));
      }
      const now = heldQuran(rows, rnd() < 0.5 ? null : { juz: [], surahs: [] });
      expect(
        now.suraProgress.map((x) => ({
          n: x.surahNumber,
          pages: x.individualPagesMemorized,
          pct: x.percentage,
          done: x.isComplete,
        })),
      ).toEqual(before(rows));
    }
  });
});

describe('heldQuran with old memorization', () => {
  it('fills the pages and the green surahs of a juz', () => {
    const r = heldQuran([], { juz: [30], surahs: [] });
    expect(r.totalPagesMemorized).toBeCloseTo(23, 1);
    expect(r.completedSuras).toBe(37);
    expect(sura(r, 78)).toMatchObject({
      percentage: 100,
      isComplete: true,
      priorPercentage: 100,
      lastRating: null,
    });
    expect(sura(r, 77).percentage).toBe(0);
  });

  it('leaves a surah that crosses into the next juz partly filled', () => {
    const r = heldQuran([], { juz: [1], surahs: [] });
    expect(sura(r, 1).isComplete).toBe(true);
    expect(sura(r, 2).isComplete).toBe(false);
    expect(sura(r, 2).percentage).toBeCloseTo((141 / 286) * 100, 1);
    expect(r.totalPagesMemorized).toBeCloseTo(21, 1);
  });

  it('is the whole Quran when all thirty are chosen', () => {
    const all = Array.from({ length: 30 }, (_, i) => i + 1);
    const r = heldQuran([], { juz: all, surahs: [] });
    expect(Math.round(r.totalPagesMemorized)).toBe(604);
    expect(r.overallPercentage).toBe(100);
    expect(r.completedSuras).toBe(114);
  });

  it('never counts the same ayat twice', () => {
    const only = heldQuran([range(78, 1, 40)], null);
    const both = heldQuran([range(78, 1, 40)], { juz: [], surahs: [78] });
    expect(sura(both, 78).individualPagesMemorized).toBe(
      sura(only, 78).individualPagesMemorized,
    );
    // An old whole-surah row: which ayat is unknown, so the larger stands.
    const old = heldQuran([legacy([18], 5)], { juz: [], surahs: [18] });
    expect(sura(old, 18).individualPagesMemorized).toBeLessThanOrEqual(12);
    expect(sura(old, 18).percentage).toBe(100);
  });

  it('completes a surah half recited, half held before', () => {
    // Al-Kahf 1–74 is in juz 15, 75–110 in juz 16.
    const r = heldQuran([range(18, 75, 110)], { juz: [15], surahs: [] });
    expect(sura(r, 18)).toMatchObject({ percentage: 100, isComplete: true });
    expect(sura(r, 18).individualPagesMemorized).toBeLessThanOrEqual(12);
  });

  it('never lowers what the recitations gave', () => {
    const rows = [range(2, 1, 200), legacy([3], 9), range(36, 1, 83)];
    const alone = heldQuran(rows, null);
    const more = heldQuran(rows, { juz: [1, 23], surahs: [3] });
    for (const s of alone.suraProgress) {
      const m = sura(more, s.surahNumber);
      expect(m.individualPagesMemorized).toBeGreaterThanOrEqual(
        s.individualPagesMemorized,
      );
      expect(m.percentage).toBeGreaterThanOrEqual(s.percentage);
    }
  });
});

describe('mosqueRecord', () => {
  // The phone's own count while the instructor chooses (mushaf_parts.dart):
  // the surah's figures from the server, and whole parts of it chosen.
  const all = Array.from({ length: 30 }, (_, i) => i + 1);
  function onThePhone(rows: HeldRow[], juz: number[], surahs: number[]) {
    const heard = new Map(mosqueRecord(rows).surahs.map((s) => [s.surah, s]));
    const parts = all.flatMap((j) => juzRanges(j).map((r) => ({ j, ...r })));
    let pages = 0;
    for (let s = 1; s <= 114; s++) {
      const h = heard.get(s);
      let chosen = 0;
      let whole = 0;
      for (const p of parts.filter((x) => x.surah === s)) {
        const ayat = Array.from(
          { length: p.to - p.from + 1 },
          (_, i) => p.from + i,
        );
        const full = pagesOf(s, ayat);
        whole += full;
        if (juz.includes(p.j) || surahs.includes(s))
          chosen += h ? h.rest[p.j] : full;
      }
      const cap = Math.max(
        whole,
        SURA_METADATA.find((m) => m.number === s)!.totalPages,
      );
      pages += Math.max(
        h?.legacyPages ?? 0,
        chosen > 0
          ? Math.min(cap, (h?.ayaPages ?? 0) + chosen)
          : (h?.ayaPages ?? 0),
      );
    }
    return Math.min(604, pages);
  }

  it('is what he recited, without the old', () => {
    const r = mosqueRecord([
      range(78, 1, 40),
      range(18, 1, 37),
      range(2, 1, 9, 'REPEAT'),
    ]);
    expect(r.surahs.map((s) => s.surah)).toEqual([18, 78]);
    expect(r.surahs[1]).toMatchObject({ percentage: 100, isComplete: true });
    expect(r.completedSuras).toBe(1);
    expect(r.juz).toHaveLength(30);
    expect(r.juz[29]).toBeGreaterThan(4);
    expect(r.juz[14]).toBeGreaterThan(10);
    expect(r.juz[0]).toBe(0);
  });

  it('fills a juz only when all of it was heard', () => {
    const amma = Array.from({ length: 37 }, (_, i) =>
      legacy([78 + i], 1, true),
    );
    expect(mosqueRecord(amma).juz[29]).toBe(100);
    expect(mosqueRecord(amma.slice(1)).juz[29]).toBeLessThan(100);
    expect(mosqueRecord([]).surahs).toEqual([]);
  });

  it('lets the phone count the total the server will save', () => {
    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    for (let run = 0; run < 80; run++) {
      const rows: HeldRow[] = [];
      for (let k = int(0, 30); k > 0; k--) {
        const s = int(1, 114);
        const n = getSurahMeta(s)!.numAyas;
        const from = int(1, n);
        const kind = rnd();
        if (kind < 0.7) rows.push(range(s, from, int(from, n), 'GOOD'));
        else rows.push(legacy([s], int(1, 5), rnd() < 0.3));
      }
      const juz = all.filter(() => rnd() < 0.2);
      const surahs = Array.from({ length: 114 }, (_, i) => i + 1).filter(
        () => rnd() < 0.05,
      );
      const saved = heldQuran(rows, { juz, surahs }).totalPagesMemorized;
      expect(Math.abs(onThePhone(rows, juz, surahs) - saved)).toBeLessThan(0.4);
    }
  });
});

describe('the request', () => {
  const errors = (juz: unknown, surahs: unknown) =>
    validateSync(plainToInstance(PriorMemorizationDto, { juz, surahs })).length;

  it('accepts ajza’ 1–30 and surahs 1–114, or nothing', () => {
    expect(errors([], [])).toBe(0);
    expect(errors([1, 30], [1, 114])).toBe(0);
  });

  it('refuses anything else', () => {
    expect(errors([0], [])).toBe(1);
    expect(errors([31], [])).toBe(1);
    expect(errors([], [115])).toBe(1);
    expect(errors([1, 1], [])).toBe(1);
    expect(errors(['1'], [])).toBe(1);
    expect(errors(undefined, [])).toBe(1);
  });
});

describe('PriorMemorizationService', () => {
  function build(student: { deletedAt: Date | null } | null) {
    const sql: string[] = [];
    const tag = (rows: unknown) =>
      jest.fn((parts: TemplateStringsArray) => {
        sql.push(parts.join('?'));
        return Promise.resolve(rows);
      });
    const prisma: any = {
      student: { findUnique: jest.fn().mockResolvedValue(student) },
      instructor: { findFirst: jest.fn().mockResolvedValue(null) },
      recitation: { findMany: jest.fn().mockResolvedValue([]) },
      $queryRaw: tag([]),
      $executeRaw: tag(1),
    };
    return { service: new PriorMemorizationService(prisma), prisma, sql };
  }

  it('writes its own table only', async () => {
    const { service, sql } = build({ deletedAt: null });
    await service.save('s1', { juz: [30], surahs: [18] }, 'u1');
    const writes = sql.filter((q) => /INSERT|UPDATE|DELETE/.test(q));
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('"prior_memorization"');
  });

  it('clears the row when nothing is chosen', async () => {
    const { service, sql } = build({ deletedAt: null });
    await service.save('s1', { juz: [], surahs: [] }, 'u1');
    expect(
      sql.some((q) => q.includes('DELETE FROM "prior_memorization"')),
    ).toBe(true);
  });

  it('refuses a student who is not there', async () => {
    for (const s of [null, { deletedAt: new Date() }]) {
      const { service, sql } = build(s);
      await expect(
        service.save('s1', { juz: [30], surahs: [] }, 'u1'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(sql).toHaveLength(0);
    }
  });
});
