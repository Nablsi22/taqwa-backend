import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TermsService } from '../terms/terms.service';
import { ATTENDANCE_RULES } from '../attendance-stats/attendance-stats.rules';
import { isCalendarDay, localToday } from '../attendance-stats/meeting-days';
import { addDaysIso } from '../hub/calendar/hijri';
import { FAJR_RULES } from './fajr.rules';
import { FajrMarkDto } from './fajr.dto';

/** A name that already begins with how he is addressed. */
const TITLED =
  /^(?:[أاآدم]\s*[./]|[أاآ]\s|(?:ال)?(?:[أا]ستاذة?|شيخ|دكتورة?|مهندسة?|حاجة?|[آا]نسة)(?![\u0621-\u064A]))/;

/** «أ. محمد الخطيب»: a teacher is never named bare. */
export const teacherTitle = (name: string): string => {
  const n = name.trim();
  return n === '' || TITLED.test(n) ? n : `أ. ${n}`;
};

/** Who is asking. `userId` is a user id; an instructor's own id differs. */
export interface Viewer {
  userId: string;
  role: string;
}

export interface FajrStudent {
  studentId: string;
  fullName: string;
  fatherName: string;
  /** Attended Fajr on the board's day. */
  attended: boolean;
  /** Who recorded it (instructor name, or «الإدارة»). */
  recordedBy: string | null;
  /** The viewer recorded it — or is an admin — so he may undo it. */
  canUndo: boolean;
  /** Fajr prayers attended in the active course. */
  courseCount: number;
}

/** One day of «أسبوع الفجر». */
export interface FajrWeekDay {
  /** 'YYYY-MM-DD'. */
  date: string;
  /** From the viewer's own حلقة; 0 when he has none. */
  mine: number;
  /** From the whole mosque. */
  mosque: number;
}

export interface FajrHalaqa {
  instructorId: string;
  instructorName: string;
  isMine: boolean;
  attended: number;
  students: FajrStudent[];
}

/**
 * ═════════════════════════════════════════════════════════════════════════
 * «فرسان الفجر» — Fajr attendance.
 *
 * Storage: no table of its own. A recorded Fajr IS its points row —
 *   points_log { source_type = 'FAJR', source_id = 'YYYY-MM-DD', term_id = active }
 * so the balance, the leaderboard and the course isolation all keep working
 * untouched, the single-source-of-truth rule for points holds, and nothing
 * needs a migration. «Once per student per day» is enforced inside a
 * transaction holding an advisory lock on (student, day), so two
 * instructors tapping the same student at the same moment still produce
 * exactly one row.
 *
 * Independent of the halaqa schedule: every day counts, the attendance
 * table is never read or written, and attendance statistics are unaffected.
 * ═════════════════════════════════════════════════════════════════════════
 */
@Injectable()
export class FajrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly terms: TermsService,
  ) {}

  private today(): string {
    return localToday(ATTENDANCE_RULES.localTimeZone);
  }

  private day(date?: string): string {
    const day = date ?? this.today();
    if (!isCalendarDay(day)) {
      throw new BadRequestException(
        'صيغة التاريخ غير صحيحة. يرجى اختيار التاريخ من التقويم.',
      );
    }
    if (day > this.today()) {
      throw new BadRequestException('لا يمكن التسجيل في يوم لم يأتِ بعد');
    }
    return day;
  }

  private async instructorOf(viewer: Viewer): Promise<string | null> {
    const own = await this.prisma.instructor.findUnique({
      where: { userId: viewer.userId },
      select: { id: true },
    });
    return own?.id ?? null;
  }

  /** user id → display name of whoever recorded. */
  private async recorderNames(userIds: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return new Map();
    const instructors = await this.prisma.instructor.findMany({
      where: { userId: { in: unique } },
      select: { userId: true, fullName: true },
    });
    const names = new Map(
      instructors.map((i) => [i.userId, teacherTitle(i.fullName)]),
    );
    for (const id of unique) if (!names.has(id)) names.set(id, 'الإدارة');
    return names;
  }

  // ───────────────────────────────────────────────────────────────────────
  // The board — every حلقة with its students and the day's Fajr
  // ───────────────────────────────────────────────────────────────────────

  async board(viewer: Viewer, date?: string) {
    const day = this.day(date);
    const own = await this.instructorOf(viewer);
    const isAdmin = viewer.role === 'ADMIN';

    const term = await this.prisma.term.findFirst({
      where: { isActive: true },
      select: { id: true, nameAr: true },
    });

    const instructors = await this.prisma.instructor.findMany({
      where: {
        isHoldingPool: false,
        user: { deletedAt: null },
        students: { some: { deletedAt: null } },
      },
      select: {
        id: true,
        fullName: true,
        students: {
          where: { deletedAt: null },
          select: { id: true, fullName: true, fatherName: true },
          orderBy: { fullName: 'asc' },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    const studentIds = instructors.flatMap((i) => i.students.map((s) => s.id));

    const [dayLogs, courseCounts] = await Promise.all([
      studentIds.length === 0
        ? Promise.resolve([])
        : this.prisma.pointsLog.findMany({
            where: {
              sourceType: FAJR_RULES.sourceType,
              sourceId: day,
              studentId: { in: studentIds },
            },
            select: { studentId: true, awardedBy: true },
          }),
      studentIds.length === 0 || !term
        ? Promise.resolve([])
        : this.prisma.pointsLog.groupBy({
            by: ['studentId'],
            where: {
              sourceType: FAJR_RULES.sourceType,
              termId: term.id,
              studentId: { in: studentIds },
            },
            _count: { _all: true },
          }),
    ]);

    const recordedBy = new Map(dayLogs.map((l) => [l.studentId, l.awardedBy]));
    const names = await this.recorderNames(dayLogs.map((l) => l.awardedBy));
    const counts = new Map(
      courseCounts.map((c) => [c.studentId, c._count._all]),
    );

    const halaqas: FajrHalaqa[] = instructors.map((i) => {
      const students: FajrStudent[] = i.students.map((s) => {
        const by = recordedBy.get(s.id);
        return {
          studentId: s.id,
          fullName: s.fullName,
          fatherName: s.fatherName,
          attended: by !== undefined,
          recordedBy:
            by === undefined
              ? null
              : by === viewer.userId
                ? 'أنت'
                : (names.get(by) ?? null),
          canUndo: by !== undefined && (isAdmin || by === viewer.userId),
          courseCount: counts.get(s.id) ?? 0,
        };
      });
      return {
        instructorId: i.id,
        instructorName: i.fullName,
        isMine: i.id === own,
        attended: students.filter((s) => s.attended).length,
        students,
      };
    });

    // My own حلقة first, then the rest alphabetically.
    halaqas.sort((a, b) =>
      a.isMine === b.isMine
        ? a.instructorName.localeCompare(b.instructorName, 'ar')
        : a.isMine
          ? -1
          : 1,
    );

    return {
      date: day,
      today: this.today(),
      points: FAJR_RULES.points,
      week: await this.week(
        day,
        studentIds,
        halaqas.find((h) => h.isMine)?.students.map((s) => s.studentId) ?? [],
      ),
      course: term ? { id: term.id, nameAr: term.nameAr } : null,
      totals: {
        students: studentIds.length,
        attended: dayLogs.length,
      },
      halaqas,
    };
  }

  /** The seven days that end on [day], oldest first. */
  private async week(
    day: string,
    studentIds: string[],
    mine: string[],
  ): Promise<FajrWeekDay[]> {
    const days = Array.from({ length: 7 }, (_, i) => addDaysIso(day, i - 6));
    const logs =
      studentIds.length === 0
        ? []
        : await this.prisma.pointsLog.findMany({
            where: {
              sourceType: FAJR_RULES.sourceType,
              sourceId: { in: days },
              studentId: { in: studentIds },
            },
            select: { studentId: true, sourceId: true },
          });
    const own = new Set(mine);
    return days.map((date) => {
      const those = logs.filter((l) => l.sourceId === date);
      return {
        date,
        mine: those.filter((l) => own.has(l.studentId)).length,
        mosque: those.length,
      };
    });
  }

  // ───────────────────────────────────────────────────────────────────────
  // One student's Fajr record — every course, current course first
  // ───────────────────────────────────────────────────────────────────────

  async history(viewer: Viewer, studentId: string) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: { id: true, fullName: true, deletedAt: true },
    });
    if (!student || student.deletedAt) {
      throw new NotFoundException('الطالب غير موجود');
    }

    const logs = await this.prisma.pointsLog.findMany({
      where: { studentId, sourceType: FAJR_RULES.sourceType },
      select: { sourceId: true, awardedBy: true, termId: true },
      orderBy: { sourceId: 'desc' },
    });

    const termIds = [
      ...new Set(
        logs.map((l) => l.termId).filter((t): t is number => t != null),
      ),
    ];
    const [terms, names] = await Promise.all([
      this.prisma.term.findMany({
        where: { OR: [{ id: { in: termIds } }, { isActive: true }] },
        select: { id: true, nameAr: true, isActive: true, startDate: true },
      }),
      this.recorderNames(logs.map((l) => l.awardedBy)),
    ]);

    const courses = terms
      .sort((a, b) =>
        a.isActive === b.isActive
          ? b.startDate.getTime() - a.startDate.getTime()
          : a.isActive
            ? -1
            : 1,
      )
      .map((t) => {
        const days = logs
          .filter((l) => l.termId === t.id)
          .map((l) => ({
            date: l.sourceId ?? '',
            recordedBy:
              l.awardedBy === viewer.userId
                ? 'أنت'
                : (names.get(l.awardedBy) ?? null),
          }));
        return {
          termId: t.id,
          nameAr: t.nameAr,
          isActive: t.isActive,
          count: days.length,
          points: days.length * FAJR_RULES.points,
          days,
        };
      })
      // A past course with no Fajr says nothing; the current one always shows.
      .filter((c) => c.isActive || c.count > 0);

    return {
      studentId: student.id,
      fullName: student.fullName,
      pointsPerFajr: FAJR_RULES.points,
      total: logs.length,
      courses,
    };
  }

  // ───────────────────────────────────────────────────────────────────────
  // Recording
  // ───────────────────────────────────────────────────────────────────────

  private async requireStudent(studentId: string) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: {
        id: true,
        fullName: true,
        deletedAt: true,
        instructor: { select: { isHoldingPool: true } },
      },
    });
    if (!student || student.deletedAt) {
      throw new NotFoundException('الطالب غير موجود');
    }
    if (student.instructor?.isHoldingPool) {
      throw new BadRequestException('هذا الطالب في العزل، لا تُسجَّل له نقاط');
    }
    return student;
  }

  async attend(viewer: Viewer, dto: FajrMarkDto) {
    const day = this.day(dto.date);
    const student = await this.requireStudent(dto.studentId);

    // Points always go to the ACTIVE course; a past day must fall inside it.
    const termId = await this.terms.requireActiveTermId();
    const createdAt = await this.terms.resolveRecordTimestamp(
      day === this.today() ? undefined : day,
    );

    const category =
      (await this.prisma.pointCategory.findFirst({
        where: { type: 'EARN', isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      })) ??
      (await this.prisma.pointCategory.findFirst({
        where: { isActive: true },
        select: { id: true },
      }));
    if (!category) {
      throw new BadRequestException(
        'لا توجد فئات نقاط مفعّلة في النظام. يرجى إضافة فئة من لوحة الإدارة.',
      );
    }

    const log = await this.prisma.$transaction(async (tx) => {
      const key = `fajr:${student.id}:${day}`;
      await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS l`;

      const existing = await tx.pointsLog.findFirst({
        where: {
          studentId: student.id,
          sourceType: FAJR_RULES.sourceType,
          sourceId: day,
        },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(
          `حضور الفجر مسجَّل مسبقاً للطالب ${student.fullName} في هذا اليوم`,
        );
      }

      return tx.pointsLog.create({
        data: {
          studentId: student.id,
          categoryId: category.id,
          amount: FAJR_RULES.points,
          description: FAJR_RULES.description,
          awardedBy: viewer.userId,
          sourceType: FAJR_RULES.sourceType,
          sourceId: day,
          termId,
          ...(createdAt && { createdAt }),
        },
        select: { id: true },
      });
    });

    const courseCount = await this.prisma.pointsLog.count({
      where: {
        studentId: student.id,
        sourceType: FAJR_RULES.sourceType,
        termId,
      },
    });

    return {
      message: `بارك الله فيه — أُضيفت ${FAJR_RULES.points} نقاط للطالب ${student.fullName}`,
      data: {
        id: log.id,
        studentId: student.id,
        date: day,
        amount: FAJR_RULES.points,
        courseCount,
      },
    };
  }

  /**
   * Undo a recording mistake. Only whoever recorded it (or an admin) may,
   * and only while it still belongs to the active course — a closed
   * course's points are an archive and are never changed.
   */
  async undo(viewer: Viewer, dto: FajrMarkDto) {
    const day = this.day(dto.date);
    const log = await this.prisma.pointsLog.findFirst({
      where: {
        studentId: dto.studentId,
        sourceType: FAJR_RULES.sourceType,
        sourceId: day,
      },
      select: { id: true, awardedBy: true, termId: true },
    });
    if (!log) throw new NotFoundException('لا يوجد حضور فجر مسجَّل لهذا اليوم');

    if (viewer.role !== 'ADMIN' && log.awardedBy !== viewer.userId) {
      throw new ForbiddenException(
        'يمكن إلغاء التسجيل فقط من الأستاذ الذي سجّله',
      );
    }
    const activeTermId = await this.terms.getActiveTermId();
    if (log.termId !== activeTermId) {
      throw new BadRequestException(
        'هذا التسجيل يتبع دورة منتهية، ونقاط الدورات السابقة لا تُعدَّل',
      );
    }

    await this.prisma.pointsLog.delete({ where: { id: log.id } });
    return { message: 'أُلغي تسجيل حضور الفجر وخُصمت نقاطه' };
  }
}
