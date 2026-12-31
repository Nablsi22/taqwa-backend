/* eslint-disable @typescript-eslint/no-unsafe-argument --
   Hand-rolled Prisma doubles are untyped by design. */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { isoDow } from '../../attendance-stats/meeting-days';
import {
  calculatePages,
  calculatePoints,
} from '../../quran-metadata/quran-ayat-pages.util';
import {
  RecitedRow,
  fajrStreak,
  juzOf,
  juzPath,
  levelsDone,
  passageLabel,
  saturdayCells,
  saturdayStreak,
  scoreStudent,
  sharedRanks,
  stageRef,
  tierIndex,
  weekStart,
} from './contest.logic';
import { JUZ_STARTS } from './contest.rules';
import { ContestService } from './contest.service';

// ═══════════════════════════════════════════════════════════════════════════
// «المسابقة القرآنية الكبرى» — the rules being protected:
//   • the same points as the balance, from the first day on, any weekday;
//   • a repeat has no part, and an ayah counts once;
//   • the fire is Saturday's: an absence puts it out, an excuse does not;
//   • Fajr counts consecutive days, and a day nobody recorded breaks no one;
//   • a juz opens when the student recites from it to his instructor.
// ═══════════════════════════════════════════════════════════════════════════

const row = (
  surah: number,
  fromAya: number,
  toAya: number,
  day = '2027-01-02',
  rating = 'VERY_GOOD',
): RecitedRow => ({
  id: `${surah}:${fromAya}:${toAya}:${day}`,
  studentId: 's1',
  day,
  rating,
  surah,
  fromAya,
  toAya,
  points: calculatePoints(calculatePages(surah, fromAya, surah, toAya), rating),
});

describe('contest points and pages', () => {
  it('keeps exactly the points a new recitation earned', () => {
    const r = row(8, 1, 75);
    const [s] = scoreStudent([r]);
    expect(s.contestPoints).toBe(r.points);
    expect(s.newPages).toBe(10);
  });

  it('adds nothing for the same passage again', () => {
    const s = scoreStudent([row(8, 1, 75), row(8, 1, 75, '2027-01-07')]);
    expect(s[1].contestPoints).toBe(0);
    expect(s[1].newPages).toBe(0);
  });

  it('credits only the new part of an overlapping passage', () => {
    const s = scoreStudent([row(19, 1, 40), row(19, 21, 98, '2027-01-07')]);
    expect(s[1].newPages).toBeCloseTo(calculatePages(19, 41, 19, 98), 1);
    expect(s[1].contestPoints).toBeGreaterThan(0);
    expect(s[1].contestPoints).toBeLessThan(row(19, 21, 98).points);
  });

  it('shares a place between equal scores', () => {
    expect(sharedRanks([9, 7, 7, 3])).toEqual([1, 2, 2, 4]);
  });

  it('gives tiers by pages', () => {
    expect([0, 9.9, 10, 25, 44, 45, 200].map(tierIndex)).toEqual([
      0, 0, 1, 2, 2, 3, 4,
    ]);
  });

  it('starts the week on Saturday', () => {
    expect(weekStart('2027-01-02')).toBe('2027-01-02'); // Saturday
    expect(weekStart('2027-01-08')).toBe('2027-01-02'); // Friday
    expect(weekStart('2027-01-09')).toBe('2027-01-09');
  });
});

describe('«نار الحماسة»', () => {
  const start = '2027-01-02';
  const none = new Set<string>();
  const marks = (m: Record<string, [string, boolean?]>) =>
    new Map(
      Object.entries(m).map(([d, [status, excused]]) => [
        d,
        { status, excused: !!excused },
      ]),
    );

  it('counts only Saturdays, then shows the coming one', () => {
    const c = saturdayCells(start, null, '2027-01-20', marks({}), none);
    expect(c.map((x) => x.day)).toEqual([
      '2027-01-02',
      '2027-01-09',
      '2027-01-16',
      '2027-01-23',
    ]);
    expect(c.every((x) => isoDow(x.day) === 6)).toBe(true);
    expect(c[3].state).toBe('NEXT');
  });

  it('finds the first Saturday when the contest opens midweek', () => {
    const c = saturdayCells('2027-01-06', null, '2027-01-07', marks({}), none);
    expect(c).toEqual([{ day: '2027-01-09', state: 'NEXT' }]);
  });

  it('burns while he comes, late or not', () => {
    const c = saturdayCells(
      start,
      null,
      '2027-01-12',
      marks({ '2027-01-02': ['PRESENT'], '2027-01-09': ['LATE'] }),
      none,
    );
    expect(saturdayStreak(c)).toEqual({ streak: 2, best: 2, flame: 'LIT' });
  });

  it('goes out on an absence and lights again from one', () => {
    const m = {
      '2027-01-02': ['PRESENT'],
      '2027-01-09': ['ABSENT'],
    } as Record<string, [string, boolean?]>;
    const out = saturdayCells(start, null, '2027-01-12', marks(m), none);
    expect(saturdayStreak(out)).toEqual({ streak: 0, best: 1, flame: 'OUT' });
    m['2027-01-16'] = ['PRESENT'];
    const lit = saturdayCells(start, null, '2027-01-16', marks(m), none);
    expect(saturdayStreak(lit)).toEqual({ streak: 1, best: 1, flame: 'LIT' });
  });

  it('is untouched by an excused absence or an unrecorded Saturday', () => {
    const c = saturdayCells(
      start,
      null,
      '2027-01-25',
      marks({
        '2027-01-02': ['PRESENT'],
        '2027-01-09': ['ABSENT', true],
        '2027-01-23': ['PRESENT'],
      }),
      none,
    );
    expect(c.map((x) => x.state)).toEqual([
      'LIT',
      'EXCUSED',
      'NONE',
      'LIT',
      'NEXT',
    ]);
    expect(saturdayStreak(c).streak).toBe(2);
  });

  it('takes a Saturday recitation as presence', () => {
    const c = saturdayCells(
      start,
      null,
      '2027-01-04',
      marks({}),
      new Set(['2027-01-02']),
    );
    expect(c[0].state).toBe('LIT');
  });

  it('waits for today, and stops at the last day of the contest', () => {
    const c = saturdayCells(start, '2027-01-10', '2027-01-09', marks({}), none);
    expect(c.map((x) => x.state)).toEqual(['NONE', 'TODAY']);
  });
});

describe('«حماسة الفجر»', () => {
  const held = ['2027-01-01', '2027-01-02', '2027-01-04', '2027-01-05'];

  it('passes over a day nobody recorded', () => {
    expect(fajrStreak(new Set(held), held, '2027-01-05')).toEqual({
      current: 4,
      best: 4,
      total: 4,
      today: true,
      unbroken: true,
    });
  });

  it('breaks on a missed day and remembers the best run', () => {
    const s = fajrStreak(
      new Set(['2027-01-01', '2027-01-02', '2027-01-05']),
      held,
      '2027-01-05',
    );
    expect(s).toMatchObject({ current: 1, best: 2, unbroken: false });
  });

  it('does not break before today is over', () => {
    const s = fajrStreak(
      new Set(['2027-01-01', '2027-01-02', '2027-01-04']),
      held,
      '2027-01-05',
    );
    expect(s).toMatchObject({ current: 3, today: false, unbroken: true });
  });
});

describe('«المراحل»', () => {
  it('knows the thirty ajza’', () => {
    expect(JUZ_STARTS).toHaveLength(30);
    expect(juzOf(1, 1)).toBe(1);
    expect(juzOf(18, 74)).toBe(15);
    expect(juzOf(18, 75)).toBe(16);
    expect(juzOf(20, 135)).toBe(16);
    expect(juzOf(78, 1)).toBe(30);
    expect(juzOf(114, 6)).toBe(30);
  });

  it('opens what he recited and heads on the way he goes', () => {
    const p = juzPath([
      { surah: 78, fromAya: 1, toAya: 40 },
      { surah: 67, fromAya: 1, toAya: 30 },
      { surah: 58, fromAya: 1, toAya: 22 },
    ]);
    expect(p.opened).toEqual([30, 29, 28]);
    expect(p.current).toBe(28);
    expect(p.ahead.slice(0, 3)).toEqual([27, 26, 25]);
    expect(p.ahead).toHaveLength(27);
  });

  it('goes forward for a student who began at the front', () => {
    const p = juzPath([
      { surah: 2, fromAya: 1, toAya: 141 },
      { surah: 2, fromAya: 142, toAya: 200 },
    ]);
    expect(p.current).toBe(2);
    expect(p.ahead.slice(0, 2)).toEqual([3, 4]);
  });

  it('gives a beginner جزء عمّ', () => {
    expect(juzPath([])).toMatchObject({ opened: [30], current: 30 });
  });

  it('counts passed levels in a row', () => {
    const best = new Map([
      [stageRef(16, 1), 10],
      [stageRef(16, 2), 8],
      [stageRef(16, 3), 7],
      [stageRef(16, 4), 9],
    ]);
    expect(levelsDone(16, best)).toBe(2);
  });

  it('names a passage', () => {
    expect(passageLabel(8, 1, 75)).toBe('سورة الأنفال كاملة');
    expect(passageLabel(19, 22, 58)).toBe('مريم 22–58');
  });
});

// ── The service, over a small database double ──

function build(opts: {
  settings?: unknown;
  today?: string;
  recitations?: any[];
  attendance?: any[];
  fajr?: { studentId: string; sourceId: string }[];
  passages?: any[];
  stages?: { ref: string; best: number }[];
}) {
  const writes: string[] = [];
  const names = [
    { id: 's1', fullName: 'أحمد' },
    { id: 's2', fullName: 'بلال' },
    { id: 's3', fullName: 'زيد' },
  ];
  const sqlOf = (s: any): string => (Array.isArray(s) ? s.join('?') : '');
  const prisma: any = {
    $queryRaw: jest.fn((s: any) => {
      const q = sqlOf(s);
      if (q.includes('app_settings'))
        return Promise.resolve([{ value: opts.settings ?? null }]);
      if (q.includes('"recitations"'))
        return Promise.resolve(opts.recitations ?? []);
      if (q.includes('"attendance"'))
        return Promise.resolve(opts.attendance ?? []);
      if (q.includes('hub_activity')) return Promise.resolve(opts.stages ?? []);
      return Promise.resolve([]);
    }),
    $executeRaw: jest.fn((s: any) => {
      writes.push(sqlOf(s));
      return Promise.resolve(1);
    }),
    student: {
      findMany: jest.fn().mockResolvedValue(names),
      count: jest.fn().mockResolvedValue(names.length),
      findUnique: jest.fn().mockResolvedValue({ id: 's1', deletedAt: null }),
    },
    pointsLog: { findMany: jest.fn().mockResolvedValue(opts.fajr ?? []) },
    recitation: { findMany: jest.fn().mockResolvedValue(opts.passages ?? []) },
  };
  const calendar: any = { today: () => opts.today ?? '2027-01-12' };
  return { service: new ContestService(prisma, calendar), writes };
}

const student = { userId: 'u1', role: 'STUDENT' };
const admin = { userId: 'a1', role: 'ADMIN' };
const on = { enabled: true, start: '2027-01-02', end: null };

describe('ContestService', () => {
  const recitations = [
    { ...row(8, 1, 75), studentId: 's2' },
    row(19, 1, 98),
    { ...row(20, 1, 54, '2027-01-07', 'GOOD') },
    { ...row(21, 1, 112, '2027-01-07', 'REPEAT'), points: 0 },
    { ...row(2, 1, 5), studentId: 'deleted' },
  ];

  it('stays hidden until an admin gives it a first day', async () => {
    const { service } = build({ recitations });
    const o = await service.overview(student);
    expect(o.phase).toBe('OFF');
    expect(o.standings).toEqual([]);
    expect(await service.summary('s1')).toBeNull();
  });

  it('announces itself before the first day without any score', async () => {
    const { service } = build({ settings: on, today: '2026-12-31' });
    expect((await service.overview(student)).phase).toBe('SOON');
    expect((await service.summary('s1'))?.standing).toBeNull();
  });

  it('ranks by the same points the balance received', async () => {
    const { service } = build({ settings: on, recitations });
    const o = await service.overview(student);
    expect(o.phase).toBe('RUNNING');
    expect(o.standings.map((s) => s.studentId).sort()).toEqual(['s1', 's2']);
    const mine = o.me?.standing;
    expect(mine?.points).toBeCloseTo(
      row(19, 1, 98).points + row(20, 1, 54, '', 'GOOD').points,
      3,
    );
    expect(o.standings[0].points).toBeGreaterThanOrEqual(o.standings[1].points);
  });

  it('shows a repeat to its owner alone', async () => {
    const { service } = build({ settings: on, recitations });
    const mine = await service.student(student, 's1');
    expect(mine.repeats.map((r) => r.label)).toEqual(['سورة الأنبياء كاملة']);
    expect(
      mine.sessions.flatMap((d) => d.parts).some((x) => x.rating === 'REPEAT'),
    ).toBe(false);
    const other = await service.student(student, 's2');
    expect(other.repeats).toEqual([]);
  });

  it('ranks Fajr by days in a row', async () => {
    const f = (studentId: string, ...days: number[]) =>
      days.map((d) => ({
        studentId,
        sourceId: `2027-01-${String(d).padStart(2, '0')}`,
      }));
    const { service } = build({
      today: '2027-01-05',
      fajr: [...f('s1', 1, 2, 4, 5), ...f('s2', 1, 2, 3, 4), ...f('s3', 1, 2)],
    });
    const r = await service.fajrStreaks(student);
    expect(r.list.map((x) => [x.studentId, x.current, x.rank])).toEqual([
      ['s2', 4, 1],
      ['s1', 2, 2],
    ]);
    expect(r.mine).toMatchObject({ current: 2, best: 2, today: true });
  });

  it('opens a stage only in order, and only in a juz he recited', async () => {
    const { service, writes } = build({
      passages: [{ startSurah: 19, startAya: 1, endAya: 98 }],
      stages: [{ ref: 'j16l1', best: 9 }],
    });
    const s = await service.stages(student);
    expect(s).toMatchObject({ current: 16, opened: [{ juz: 16, done: 1 }] });
    await expect(
      service.saveStage(student, { juz: 15, level: 1, score: 10 }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.saveStage(student, { juz: 16, level: 3, score: 10 }),
    ).rejects.toThrow(ForbiddenException);
    expect(writes).toHaveLength(0);
    const ok = await service.saveStage(student, {
      juz: 16,
      level: 2,
      score: 8,
    });
    expect(ok.passed).toBe(true);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('hub_activity');
  });

  it('checks the dates an admin gives', async () => {
    const { service, writes } = build({});
    await expect(
      service.saveSettings(admin, { enabled: true }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.saveSettings(admin, {
        enabled: true,
        start: '2027-01-09',
        end: '2027-01-02',
      }),
    ).rejects.toThrow(BadRequestException);
    await service.saveSettings(admin, { enabled: true, start: '2027-01-02' });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('app_settings');
    expect((await service.settings()).start).toBe('2027-01-02');
  });
});
