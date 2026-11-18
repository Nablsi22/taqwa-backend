/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access,
   @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument,
   @typescript-eslint/require-await --
   Hand-rolled Prisma doubles: their inputs are untyped by design. */
import { AttendanceService } from './attendance.service';
import { AttendanceController } from './attendance.controller';
import { StudentsService } from '../students/students.service';
import { TermsService } from '../terms/terms.service';

// ═══════════════════════════════════════════════════════════════════════════
// «أرقام الحضور والغياب لازم تكون للدورة الحالية فقط»
//
// Attendance has no course column: a mark belongs to the course whose dates
// contain its day. The guarantees pinned here:
//   • with no termId, every count is the ACTIVE course's
//   • termId = 0 is every course, termId > 0 that course
//   • the summer marks of a student never leak into the winter numbers
//   • `absent` keeps its old meaning (excused included); `excused` is new
// ═══════════════════════════════════════════════════════════════════════════

const SUMMER = 2;
const WINTER = 24;
const day = (d: string) => new Date(`${d}T00:00:00Z`);

const TERMS = [
  { id: SUMMER, startDate: day('2026-06-06'), endDate: day('2026-09-18') },
  { id: WINTER, startDate: day('2026-09-19'), endDate: null },
];

type Mark = {
  studentId: string;
  date: Date;
  status: 'PRESENT' | 'LATE' | 'ABSENT';
  excused: boolean;
};

/** Ryan: 4 summer marks, 5 winter marks. */
const MARKS: Mark[] = [
  {
    studentId: 'r',
    date: day('2026-07-04'),
    status: 'PRESENT',
    excused: false,
  },
  {
    studentId: 'r',
    date: day('2026-07-06'),
    status: 'PRESENT',
    excused: false,
  },
  { studentId: 'r', date: day('2026-07-08'), status: 'ABSENT', excused: false },
  { studentId: 'r', date: day('2026-09-16'), status: 'LATE', excused: false },
  {
    studentId: 'r',
    date: day('2026-09-19'),
    status: 'PRESENT',
    excused: false,
  },
  {
    studentId: 'r',
    date: day('2026-09-26'),
    status: 'PRESENT',
    excused: false,
  },
  { studentId: 'r', date: day('2026-10-03'), status: 'LATE', excused: false },
  { studentId: 'r', date: day('2026-10-10'), status: 'ABSENT', excused: true },
  { studentId: 'r', date: day('2026-11-14'), status: 'ABSENT', excused: false },
];

/** Prisma's DateTimeFilter subset these services produce. */
function inWindow(d: Date, f?: any): boolean {
  if (!f) return true;
  if (Array.isArray(f.in)) return f.in.some((x: Date) => +x === +d);
  if (f.gte && d < f.gte) return false;
  if (f.lte && d > f.lte) return false;
  if (f.gt && d <= f.gt) return false;
  if (f.lt && d >= f.lt) return false;
  return true;
}

function matches(m: Mark, where: any = {}): boolean {
  if (where.studentId && m.studentId !== where.studentId) return false;
  if (!inWindow(m.date, where.date)) return false;
  for (const extra of where.AND ?? []) if (!matches(m, extra)) return false;
  return true;
}

function buildPrisma() {
  return {
    term: {
      findUnique: jest.fn(
        async ({ where }: any) => TERMS.find((t) => t.id === where.id) ?? null,
      ),
      findFirst: jest.fn(async () => TERMS.find((t) => t.id === WINTER)),
    },
    attendance: {
      findMany: jest.fn(async ({ where, take }: any) =>
        MARKS.filter((m) => matches(m, where))
          .sort((a, b) => +b.date - +a.date)
          .slice(0, take),
      ),
      count: jest.fn(
        async ({ where }: any) => MARKS.filter((m) => matches(m, where)).length,
      ),
      groupBy: jest.fn(async ({ by, where }: any) => {
        const groups = new Map<string, any>();
        for (const m of MARKS.filter((x) => matches(x, where))) {
          const key = by.map((k: string) => String((m as any)[k])).join('|');
          const g = groups.get(key) ?? {
            ...Object.fromEntries(by.map((k: string) => [k, (m as any)[k]])),
            _count: 0,
          };
          g._count += 1;
          groups.set(key, g);
        }
        return [...groups.values()];
      }),
    },
  } as any;
}

function buildTerms(prisma: any, activeTermId: number | null) {
  const terms = new TermsService(prisma);
  jest.spyOn(terms, 'getActiveTermId').mockResolvedValue(activeTermId);
  return terms;
}

// ─────────────────────────────────────────────────────────────────────────
describe('TermsService.attendanceWindow', () => {
  it('defaults to the active course, open-ended while it runs', async () => {
    const terms = buildTerms(buildPrisma(), WINTER);
    await expect(terms.attendanceWindow()).resolves.toEqual({
      termId: WINTER,
      date: { gte: day('2026-09-19') },
    });
  });

  it('a closed course covers its start and end days', async () => {
    const terms = buildTerms(buildPrisma(), WINTER);
    await expect(terms.attendanceWindow(SUMMER)).resolves.toEqual({
      termId: SUMMER,
      date: { gte: day('2026-06-06'), lte: day('2026-09-18') },
    });
  });

  it('termId = 0 is every course', async () => {
    const terms = buildTerms(buildPrisma(), WINTER);
    await expect(terms.attendanceWindow(0)).resolves.toEqual({ termId: null });
  });

  it('no active course → every day, as with points', async () => {
    const terms = buildTerms(buildPrisma(), null);
    await expect(terms.attendanceWindow()).resolves.toEqual({ termId: null });
  });

  it('an unknown course matches no day', async () => {
    const terms = buildTerms(buildPrisma(), WINTER);
    await expect(terms.attendanceWindow(999)).resolves.toEqual({
      termId: 999,
      date: { in: [] },
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('GET /attendance/student/:id — one course', () => {
  function build(activeTermId: number | null = WINTER) {
    const prisma = buildPrisma();
    const service = new AttendanceService(
      prisma,
      {} as any,
      buildTerms(prisma, activeTermId),
    );
    return { prisma, service };
  }

  it('the summary counts the active course only (was: every course)', async () => {
    const { service } = build();
    const res = await service.getStudentHistory('r');
    expect(res.summary).toEqual({ present: 2, late: 1, absent: 2, excused: 1 });
    expect(res.termId).toBe(WINTER);
    expect(res.meta.total).toBe(5);
    expect(res.data.map((m: any) => m.date)).toEqual([
      day('2026-11-14'),
      day('2026-10-10'),
      day('2026-10-03'),
      day('2026-09-26'),
      day('2026-09-19'),
    ]);
  });

  it('a past course reads its own marks', async () => {
    const { service } = build();
    const res = await service.getStudentHistory('r', { termId: SUMMER });
    expect(res.summary).toEqual({ present: 2, late: 1, absent: 1, excused: 0 });
    expect(res.meta.total).toBe(4);
  });

  it('termId = 0 keeps the full history', async () => {
    const { service } = build();
    const res = await service.getStudentHistory('r', { termId: 0 });
    expect(res.summary).toEqual({ present: 4, late: 2, absent: 3, excused: 1 });
    expect(res.termId).toBeNull();
  });

  it('a month filter narrows the list, never the course summary', async () => {
    const { service } = build();
    const res = await service.getStudentHistory('r', { month: '2026-10' });
    expect(res.meta.total).toBe(2);
    expect(res.summary.present + res.summary.late + res.summary.absent).toBe(5);
  });

  it('a month outside the course lists nothing', async () => {
    const { service } = build();
    const res = await service.getStudentHistory('r', { month: '2026-07' });
    expect(res.data).toEqual([]);
    expect(res.meta.total).toBe(0);
  });
});

describe('AttendanceController — ?termId=', () => {
  const call = (termId?: string) => {
    const service: any = { getStudentHistory: jest.fn() };
    const controller = new AttendanceController(service);
    void controller.getStudentHistory(
      'r',
      undefined,
      undefined,
      undefined,
      termId,
    );
    return service.getStudentHistory.mock.calls[0][1].termId;
  };

  it('absent → the active course, 0 → every course, n → course n', () => {
    expect(call()).toBeUndefined();
    expect(call('')).toBeUndefined();
    expect(call('0')).toBe(0);
    expect(call('24')).toBe(24);
  });

  it('refuses a malformed termId', () => {
    expect(() => call('abc')).toThrow('termId');
    expect(() => call('-1')).toThrow('termId');
    expect(() => call('2.5')).toThrow('termId');
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('StudentsService — attendance counters follow the course', () => {
  function build(activeTermId: number | null = WINTER) {
    const prisma = buildPrisma();
    prisma.student = {
      findUnique: jest.fn(async () => ({ id: 'r', fullName: 'ريان المحمد' })),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
    };
    prisma.pointsLog = {
      aggregate: jest.fn(async () => ({ _sum: { amount: 0 } })),
      groupBy: jest.fn(async () => []),
    };
    const service = new StudentsService(
      prisma,
      buildTerms(prisma, activeTermId),
    );
    return { prisma, service };
  }

  it('GET /students/:id — attendance preview and counts are the course', async () => {
    const { prisma, service } = build();
    await service.findOne('r');
    const { include } = prisma.student.findUnique.mock.calls[0][0];
    expect(include.attendance.where).toEqual({
      date: { gte: day('2026-09-19') },
    });
    expect(include._count.select.attendance).toEqual({
      where: { date: { gte: day('2026-09-19') } },
    });
    expect(include._count.select.pointsLog).toEqual({
      where: { termId: WINTER },
    });
  });

  it('GET /students — the list counters are the viewed course', async () => {
    const { prisma, service } = build();
    await service.findAll({ termId: SUMMER });
    const { include } = prisma.student.findMany.mock.calls[0][0];
    expect(include._count.select.attendance).toEqual({
      where: { date: { gte: day('2026-06-06'), lte: day('2026-09-18') } },
    });
    expect(include._count.select.pointsLog).toEqual({
      where: { termId: SUMMER },
    });
  });

  it('termId = 0 counts every course, as before', async () => {
    const { prisma, service } = build();
    await service.findAll({ termId: 0 });
    const { include } = prisma.student.findMany.mock.calls[0][0];
    expect(include._count.select).toEqual({
      attendance: { where: {} },
      pointsLog: { where: {} },
    });
  });

  it('GET /students/:id/stats — attendance by status, this course only', async () => {
    const { service } = build();
    const stats = await service.getStudentStats('r');
    const byStatus = Object.fromEntries(
      (stats.attendance as any[]).map((g) => [g.status, g._count]),
    );
    expect(byStatus).toEqual({ PRESENT: 2, LATE: 1, ABSENT: 2 });
  });
});
