/* eslint-disable @typescript-eslint/no-unsafe-argument --
   Hand-rolled Prisma doubles are untyped by design. */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { FajrService, teacherTitle } from './fajr.service';
import { FAJR_RULES } from './fajr.rules';

// ═══════════════════════════════════════════════════════════════════════════
// «فرسان الفجر» — the rules being protected:
//   • one Fajr per student per day, worth FAJR_RULES.points;
//   • credited to the ACTIVE course;
//   • any instructor may record any student, except a student in «عزل»;
//   • only whoever recorded it (or an admin) may undo it.
// ═══════════════════════════════════════════════════════════════════════════

function build(opts: { existing?: any; holdingPool?: boolean } = {}) {
  const created: any[] = [];
  const deleted: string[] = [];
  const pointsLog = {
    findFirst: jest.fn().mockResolvedValue(opts.existing ?? null),
    create: jest.fn().mockImplementation(({ data }) => {
      created.push(data);
      return Promise.resolve({ id: 'log1' });
    }),
    count: jest.fn().mockResolvedValue(3),
    delete: jest.fn().mockImplementation(({ where }) => {
      deleted.push(where.id);
      return Promise.resolve({});
    }),
  };
  const prisma: any = {
    student: {
      findUnique: jest.fn().mockResolvedValue({
        id: 's1',
        fullName: 'محمد',
        deletedAt: null,
        instructor: { isHoldingPool: !!opts.holdingPool },
      }),
    },
    pointCategory: { findFirst: jest.fn().mockResolvedValue({ id: 'c1' }) },
    pointsLog,
    $transaction: (fn: any) =>
      fn({ $queryRaw: jest.fn().mockResolvedValue([{ ok: 1 }]), pointsLog }),
  };
  const terms: any = {
    requireActiveTermId: jest.fn().mockResolvedValue(7),
    getActiveTermId: jest.fn().mockResolvedValue(7),
    resolveRecordTimestamp: jest.fn().mockResolvedValue(undefined),
  };
  return { service: new FajrService(prisma, terms), created, deleted };
}

const teacher = { userId: 'u1', role: 'INSTRUCTOR' };

describe('FajrService', () => {
  it('records today’s Fajr in the active course', async () => {
    const { service, created } = build();
    const res = await service.attend(teacher, { studentId: 's1' });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      studentId: 's1',
      amount: FAJR_RULES.points,
      sourceType: 'FAJR',
      termId: 7,
      awardedBy: 'u1',
    });
    expect(created[0].sourceId).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.data.courseCount).toBe(3);
  });

  it('refuses a second Fajr on the same day', async () => {
    const { service, created } = build({ existing: { id: 'old' } });
    await expect(
      service.attend(teacher, { studentId: 's1' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(created).toHaveLength(0);
  });

  it('refuses a student in «عزل»', async () => {
    const { service } = build({ holdingPool: true });
    await expect(
      service.attend(teacher, { studentId: 's1' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a future day', async () => {
    const { service } = build();
    await expect(
      service.attend(teacher, { studentId: 's1', date: '2999-01-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets only the recorder undo', async () => {
    const existing = { id: 'log9', awardedBy: 'u2', termId: 7 };
    const other = build({ existing });
    await expect(
      other.service.undo(teacher, { studentId: 's1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(other.deleted).toHaveLength(0);

    const own = build({ existing: { ...existing, awardedBy: 'u1' } });
    await own.service.undo(teacher, { studentId: 's1' });
    expect(own.deleted).toEqual(['log9']);
  });

  it('never undoes a closed course’s Fajr', async () => {
    const { service, deleted } = build({
      existing: { id: 'log9', awardedBy: 'u1', termId: 3 },
    });
    await expect(
      service.undo(teacher, { studentId: 's1' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(deleted).toHaveLength(0);
  });
  it('groups a student’s Fajr days by course, current course first', async () => {
    const prisma: any = {
      student: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 's1', fullName: 'محمد', deletedAt: null }),
      },
      pointsLog: {
        findMany: jest.fn().mockResolvedValue([
          { sourceId: '2026-11-30', awardedBy: 'u1', termId: 7 },
          { sourceId: '2026-11-29', awardedBy: 'u2', termId: 7 },
          { sourceId: '2026-08-01', awardedBy: 'u2', termId: 3 },
        ]),
      },
      term: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 3,
            nameAr: 'صيفية',
            isActive: false,
            startDate: new Date('2026-06-01'),
          },
          {
            id: 7,
            nameAr: 'شتوية',
            isActive: true,
            startDate: new Date('2026-09-19'),
          },
        ]),
      },
      instructor: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ userId: 'u2', fullName: 'بلال' }]),
      },
    };
    const service = new FajrService(prisma, {} as any);
    const res = await service.history(teacher, 's1');
    expect(res.total).toBe(3);
    expect(res.courses.map((c) => c.termId)).toEqual([7, 3]);
    expect(res.courses[0].count).toBe(2);
    expect(res.courses[0].points).toBe(2 * FAJR_RULES.points);
    expect(res.courses[0].days[0]).toEqual({
      date: '2026-11-30',
      recordedBy: 'أنت',
    });
    expect(res.courses[0].days[1].recordedBy).toBe('أ. بلال');
  });
});

describe('teacherTitle', () => {
  it('puts «أ.» before a bare name, once', () => {
    expect(teacherTitle(' محمد الخطيب ')).toBe('أ. محمد الخطيب');
    expect(teacherTitle(teacherTitle('أحمد'))).toBe('أ. أحمد');
  });

  it('leaves a name that has its own title', () => {
    for (const n of [
      'أ.محمد',
      'أ / محمد',
      'الأستاذ محمد',
      'الشيخ أحمد',
      'د. سامر',
      'الآنسة هدى',
    ])
      expect(teacherTitle(n)).toBe(n);
  });

  it('does not take a name for a title', () => {
    expect(teacherTitle('الشيخاني محمد')).toBe('أ. الشيخاني محمد');
    expect(teacherTitle('داود')).toBe('أ. داود');
  });
});

describe('the board’s week', () => {
  const students = ['a', 'b', 'c'].map((id) => ({
    id,
    fullName: id,
    fatherName: '',
  }));
  function board(logs: { studentId: string; sourceId: string }[], own = 'i1') {
    const findMany = jest
      .fn()
      .mockImplementation(({ where }) =>
        Promise.resolve(
          logs
            .filter((l) =>
              typeof where.sourceId === 'string'
                ? l.sourceId === where.sourceId
                : where.sourceId.in.includes(l.sourceId),
            )
            .map((l) => ({ ...l, awardedBy: 'u1' })),
        ),
      );
    const prisma: any = {
      instructor: {
        findUnique: jest.fn().mockResolvedValue(own ? { id: own } : null),
        findMany: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(
            where.userId
              ? [{ userId: 'u1', fullName: 'أنس' }]
              : [
                  { id: 'i1', fullName: 'أنس', students: students.slice(0, 2) },
                  { id: 'i2', fullName: 'عمر', students: students.slice(2) },
                ],
          ),
        ),
      },
      term: { findFirst: jest.fn().mockResolvedValue({ id: 7, nameAr: 'د' }) },
      pointsLog: { findMany, groupBy: jest.fn().mockResolvedValue([]) },
    };
    return new FajrService(prisma, {} as any);
  }

  it('is seven days, oldest first, his حلقة beside the mosque', async () => {
    const r = await board([
      { studentId: 'a', sourceId: '2026-12-31' },
      { studentId: 'c', sourceId: '2026-12-31' },
      { studentId: 'a', sourceId: '2026-12-25' },
      { studentId: 'b', sourceId: '2026-12-25' },
      { studentId: 'b', sourceId: '2026-12-24' },
    ]).board(teacher, '2026-12-31');
    expect(r.week).toHaveLength(7);
    expect(r.week[0]).toEqual({ date: '2026-12-25', mine: 2, mosque: 2 });
    expect(r.week[3]).toEqual({ date: '2026-12-28', mine: 0, mosque: 0 });
    expect(r.week[6]).toEqual({ date: '2026-12-31', mine: 1, mosque: 2 });
    // The last day is the board itself.
    expect(r.week[6].mosque).toBe(r.totals.attended);
  });

  it('counts the mosque alone for a viewer without a حلقة', async () => {
    const r = await board(
      [{ studentId: 'a', sourceId: '2026-12-31' }],
      '',
    ).board({ userId: 'admin', role: 'ADMIN' }, '2026-12-31');
    expect(r.week[6]).toEqual({ date: '2026-12-31', mine: 0, mosque: 1 });
  });
});
