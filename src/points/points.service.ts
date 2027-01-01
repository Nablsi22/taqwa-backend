import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TermsService } from '../terms/terms.service';
import { AwardPointsDto } from './dto/award-points.dto';
import { FAJR_RULES } from '../fajr/fajr.rules';

/**
 * points_log.source_type of the one row per (student, active course) that
 * keeps the balance from going below zero. Written only by the database
 * trigger from migration 20261213000000_points_floor_at_zero.
 */
export const FLOOR_ADJUST_SOURCE = 'FLOOR_ADJUST';

/**
 * DTO for the manual award endpoint. Either `ruleId` (for predefined
 * rules — amount comes from the rule, locked) OR (`amount` + `reason`)
 * for free-form custom points. Never both.
 */
export interface AwardManualPointsInput {
  studentId: string;
  ruleId?: string;
  amount?: number;
  reason?: string;
  /** «تاريخ التسجيل» 'YYYY-MM-DD'; absent = now. */
  date?: string | null;
}

@Injectable()
export class PointsService {
  // Hard cap on custom point amounts to prevent runaway typos.
  private static readonly MAX_CUSTOM_POINTS = 9999;

  constructor(
    private readonly prisma: PrismaService,
    private readonly termsService: TermsService,
  ) {}

  // ═══════════════════════════════════════════════════════════════════════
  // TERM FILTER RESOLVER
  //
  // Resolves which term to filter points queries by:
  //   • explicit === undefined → currently-active term (default; this is
  //                              what student APKs hit, giving them the
  //                              "fresh start" view)
  //   • explicit === 0         → no filter (admin viewing full history)
  //   • explicit > 0           → that specific term id
  // ═══════════════════════════════════════════════════════════════════════
  private async resolveTermId(
    explicit?: number | null,
  ): Promise<number | null> {
    if (explicit === 0) return null; // explicit "all courses"
    if (typeof explicit === 'number' && explicit > 0) return explicit;
    return this.termsService.getActiveTermId();
  }

  private async resolveTermWhere(
    explicit?: number | null,
  ): Promise<Prisma.PointsLogWhereInput> {
    const termId = await this.resolveTermId(explicit);
    if (termId == null) return {}; // all courses, or no active course
    return { termId };
  }

  // ─────────────────────────────────────────────────────────────────────
  // CATEGORIES (unchanged)
  // ─────────────────────────────────────────────────────────────────────
  async getCategories() {
    const categories = await this.prisma.pointCategory.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    return { data: categories };
  }

  // ─────────────────────────────────────────────────────────────────────
  // LEGACY AWARD (unchanged — DB trigger fills term_id)
  // ─────────────────────────────────────────────────────────────────────
  async awardPoints(dto: AwardPointsDto, awardedByUserId: string) {
    const student = await this.prisma.student.findUnique({
      where: { id: dto.studentId },
    });
    if (!student || student.deletedAt) {
      throw new NotFoundException('الطالب غير موجود');
    }

    const category = await this.prisma.pointCategory.findUnique({
      where: { id: dto.categoryId },
    });
    if (!category || !category.isActive) {
      throw new NotFoundException('فئة النقاط غير موجودة أو غير مفعّلة');
    }

    let amount = dto.amount;
    if (category.hasRating && dto.rating === 'REPEAT') amount = 0;
    if (category.type === 'DEDUCT' && amount > 0) amount = -amount;

    // Stamped in the application layer rather than relying on the
    // set_term_id_to_active DB trigger alone: the course a point belongs to
    // is part of what this endpoint means, and a missing active course must
    // fail with an actionable message, not a constraint violation.
    const termId = await this.termsService.requireActiveTermId();
    // «تاريخ التسجيل» — undefined keeps the database default (now).
    const createdAt = await this.termsService.resolveRecordTimestamp(dto.date);

    const log = await this.prisma.pointsLog.create({
      data: {
        studentId: dto.studentId,
        categoryId: dto.categoryId,
        amount,
        rating: dto.rating || null,
        description: dto.description || category.nameAr || category.name,
        awardedBy: awardedByUserId,
        sourceType: 'MANUAL',
        termId,
        ...(createdAt && { createdAt }),
      },
      include: {
        student: { select: { fullName: true } },
        category: { select: { name: true, nameAr: true } },
      },
    });

    return {
      message:
        amount >= 0
          ? `تم إضافة ${amount} نقطة للطالب ${log.student.fullName}`
          : `تم خصم ${Math.abs(amount)} نقطة من الطالب ${log.student.fullName}`,
      data: {
        id: log.id,
        studentName: log.student.fullName,
        categoryName: log.category.nameAr || log.category.name,
        amount: log.amount,
        rating: log.rating,
        description: log.description,
        createdAt: log.createdAt,
      },
    };
  }

  // ─────────────────────────────────────────────────────────────────────
  // MANUAL AWARD (unchanged — DB trigger fills term_id)
  // ─────────────────────────────────────────────────────────────────────
  async awardManualPoints(
    input: AwardManualPointsInput,
    awardedByUserId: string,
  ) {
    const student = await this.prisma.student.findUnique({
      where: { id: input.studentId },
    });
    if (!student || student.deletedAt) {
      throw new NotFoundException('الطالب غير موجود');
    }

    const hasRule = !!input.ruleId;
    const hasCustom =
      input.amount !== undefined &&
      input.amount !== null &&
      input.reason !== undefined &&
      input.reason !== null &&
      String(input.reason).trim().length > 0;

    if (hasRule && hasCustom) {
      throw new BadRequestException(
        'لا يمكن إرسال قاعدة ونقاط مخصصة في نفس الوقت',
      );
    }
    if (!hasRule && !hasCustom) {
      throw new BadRequestException(
        'يجب اختيار قاعدة أو إدخال نقاط مخصصة مع السبب',
      );
    }

    let finalAmount: number;
    let finalDescription: string;

    if (hasRule) {
      const rule = await this.prisma.pointRule.findUnique({
        where: { id: input.ruleId! },
      });
      if (!rule || !rule.isActive) {
        throw new NotFoundException('القاعدة غير موجودة أو غير مفعّلة');
      }
      if (rule.isAutomatic) {
        throw new BadRequestException(
          'لا يمكن تطبيق هذه القاعدة يدوياً (قاعدة تلقائية)',
        );
      }
      finalAmount = rule.points;
      finalDescription = rule.nameAr;
    } else {
      const rawAmount = Number(input.amount);
      if (!Number.isFinite(rawAmount) || rawAmount === 0) {
        throw new BadRequestException('يرجى إدخال عدد نقاط صالح (غير صفر)');
      }
      if (Math.abs(rawAmount) > PointsService.MAX_CUSTOM_POINTS) {
        throw new BadRequestException(
          `الحد الأقصى للنقاط المخصصة هو ${PointsService.MAX_CUSTOM_POINTS}`,
        );
      }
      finalAmount = Math.trunc(rawAmount);
      finalDescription = String(input.reason).trim();
    }

    const neededType = finalAmount >= 0 ? 'EARN' : 'DEDUCT';
    let category = await this.prisma.pointCategory.findFirst({
      where: { type: neededType, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!category) {
      category = await this.prisma.pointCategory.findFirst({
        where: { isActive: true },
      });
    }
    if (!category) {
      throw new BadRequestException(
        'لا توجد فئات نقاط مفعّلة في النظام. يرجى إضافة فئة من لوحة الإدارة.',
      );
    }

    const termId = await this.termsService.requireActiveTermId();
    // «تاريخ التسجيل» — undefined keeps the database default (now).
    const createdAt = await this.termsService.resolveRecordTimestamp(
      input.date,
    );

    const log = await this.prisma.pointsLog.create({
      data: {
        studentId: input.studentId,
        categoryId: category.id,
        amount: finalAmount,
        description: finalDescription,
        awardedBy: awardedByUserId,
        sourceType: 'MANUAL',
        termId,
        ...(createdAt && { createdAt }),
      },
      include: { student: { select: { fullName: true } } },
    });

    return {
      message:
        finalAmount >= 0
          ? `تم إضافة ${finalAmount} نقطة للطالب ${log.student.fullName}`
          : `تم خصم ${Math.abs(finalAmount)} نقطة من الطالب ${log.student.fullName}`,
      data: {
        id: log.id,
        studentName: log.student.fullName,
        amount: log.amount,
        description: log.description,
        sourceType: log.sourceType,
        createdAt: log.createdAt,
      },
    };
  }

  // ═══════════════════════════════════════════════════════════════════════
  // GET STUDENT POINTS — ◄── FILTERED to active term by default
  //
  // Student APKs (which don't pass termId) receive only active-term data,
  // creating the "fresh start" effect without any client-side change.
  // Admin/instructor APKs can pass `?termId=0` for full history or
  // `?termId=<id>` for a specific past term.
  // ═══════════════════════════════════════════════════════════════════════
  async getStudentPoints(
    studentId: string,
    params?: { page?: number; limit?: number; termId?: number | null },
  ) {
    const { page = 1, limit = 30, termId } = params || {};
    const skip = (page - 1) * limit;

    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
    });
    if (!student || student.deletedAt) {
      throw new NotFoundException('الطالب غير موجود');
    }

    const resolvedTermId = await this.resolveTermId(termId);
    const termWhere = await this.resolveTermWhere(termId);
    const baseWhere: Prisma.PointsLogWhereInput = { studentId, ...termWhere };

    const [logs, total, totalPointsAgg] = await Promise.all([
      this.prisma.pointsLog.findMany({
        where: baseWhere,
        include: {
          category: { select: { name: true, nameAr: true, type: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.pointsLog.count({ where: baseWhere }),
      this.prisma.pointsLog.aggregate({
        where: baseWhere,
        _sum: { amount: true },
      }),
    ]);

    const totalPointsNumber = Number(totalPointsAgg._sum.amount ?? 0);

    return {
      student: {
        id: student.id,
        fullName: student.fullName,
      },
      // Which course these figures belong to. Echoed back so a screen can
      // label the total it is showing and never present one course's points
      // under another course's heading.
      termId: resolvedTermId,
      totalPoints: totalPointsNumber,
      data: logs.map((log) => {
        const sourceTypeKey = this.normalizeSourceType(log.sourceType);
        // «فرسان الفجر» keeps sourceType MANUAL for older APKs; only the
        // label tells it apart.
        const displayLabel =
          log.sourceType === FAJR_RULES.sourceType
            ? FAJR_RULES.displayLabel
            : log.sourceType === FLOOR_ADJUST_SOURCE
              ? 'تسوية الرصيد'
              : this.labelForSourceType(sourceTypeKey);
        return {
          id: log.id,
          description:
            log.description || log.category?.nameAr || log.category?.name || '',
          displayLabel,
          sourceType: sourceTypeKey,
          categoryName: log.category?.nameAr || log.category?.name || '',
          categoryType: log.category?.type || null,
          amount: Number(log.amount),
          rating: log.rating,
          createdAt: log.createdAt,
        };
      }),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  private normalizeSourceType(
    raw: string | null | undefined,
  ): 'MANUAL' | 'RECITATION' | 'ATTENDANCE' {
    if (raw === 'RECITATION') return 'RECITATION';
    if (raw === 'ATTENDANCE') return 'ATTENDANCE';
    return 'MANUAL';
  }

  private labelForSourceType(
    key: 'MANUAL' | 'RECITATION' | 'ATTENDANCE',
  ): string {
    switch (key) {
      case 'RECITATION':
        return 'تسميع';
      case 'ATTENDANCE':
        return 'حضور';
      case 'MANUAL':
      default:
        return 'نقاط خاصة';
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // LEADERBOARD — ◄── FILTERED to active term by default
  // ═══════════════════════════════════════════════════════════════════════
  // ---------------------------------------------------------------
  // MOSQUE RANKING - the single implementation
  //
  // Consumed by the leaderboard, the instructor roster and the student
  // detail screen. Every caller that computes its own copy is a future
  // disagreement about the same student, so there is deliberately only
  // one of these.
  //
  // Denominator: every student with deletedAt = null. Standard
  // competition ranking - ties share a position and the next distinct
  // total resumes after them (1, 2, 2, 4).
  // ---------------------------------------------------------------
  async getMosqueRanking(termId?: number | null): Promise<{
    totals: Map<string, number>;
    ranks: Map<string, number>;
    total: number;
  }> {
    const termWhere = await this.resolveTermWhere(termId);

    const students = await this.prisma.student.findMany({
      where: { deletedAt: null },
      select: { id: true },
    });
    const ids = students.map((s) => s.id);

    // Seed everyone at zero: a student with no points rows still has a
    // rank, and omitting them would silently shrink the denominator.
    const totals = new Map<string, number>();
    for (const id of ids) totals.set(id, 0);

    if (ids.length > 0) {
      const grouped = await this.prisma.pointsLog.groupBy({
        by: ['studentId'],
        where: { ...termWhere, studentId: { in: ids } },
        _sum: { amount: true },
      });
      for (const g of grouped) {
        if (totals.has(g.studentId)) {
          totals.set(g.studentId, Number(g._sum.amount ?? 0));
        }
      }
    }

    const ranks = new Map<string, number>();
    const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    let previous: number | null = null;
    let current = 0;

    sorted.forEach(([id, total], index) => {
      if (previous === null || total !== previous) {
        current = index + 1;
        previous = total;
      }
      ranks.set(id, current);
    });

    return { totals, ranks, total: ids.length };
  }

  // Three figures for one student, so a screen never has to download
  // the leaderboard to display a rank.
  async getStudentRank(studentId: string, termId?: number | null) {
    const { totals, ranks, total } = await this.getMosqueRanking(termId);
    return {
      studentId,
      termId: await this.resolveTermId(termId),
      rank: ranks.get(studentId) ?? null,
      total,
      totalPoints: totals.get(studentId) ?? 0,
    };
  }

  async getLeaderboard(params?: {
    limit?: number;
    instructorId?: string;
    termId?: number | null;
  }) {
    const { limit = 20, instructorId, termId } = params || {};

    // Totals and places come from the one ranking implementation; only the
    // names are added here.
    const [students, ranking, resolvedTermId] = await Promise.all([
      this.prisma.student.findMany({
        where: { deletedAt: null, ...(instructorId && { instructorId }) },
        select: {
          id: true,
          fullName: true,
          instructor: { select: { fullName: true } },
        },
        orderBy: { fullName: 'asc' },
      }),
      this.getMosqueRanking(termId),
      this.resolveTermId(termId),
    ]);

    const board = students
      .map((s) => ({
        id: s.id,
        fullName: s.fullName,
        instructorName: s.instructor.fullName,
        totalPoints: ranking.totals.get(s.id) ?? 0,
      }))
      .sort((a, b) => b.totalPoints - a.totalPoints);

    // Within one حلقة places are counted again among its own students; equal
    // totals share a place either way.
    let place = 0;
    const ranked = board
      .map((s, i) => {
        if (i === 0 || s.totalPoints !== board[i - 1].totalPoints)
          place = i + 1;
        return { ...s, rank: place };
      })
      .slice(0, limit);

    // `termId` is additive — older clients ignore it, newer ones use it to
    // caption the board with the course it actually reflects.
    // `total` is how many students there are, however many were asked for.
    return { data: ranked, termId: resolvedTermId, total: board.length };
  }

  // ─────────────────────────────────────────────────────────────────────
  // DELETE LOG (unchanged)
  // ─────────────────────────────────────────────────────────────────────
  async deleteLog(logId: string) {
    const log = await this.prisma.pointsLog.findUnique({
      where: { id: logId },
    });
    if (!log) throw new NotFoundException('سجل النقاط غير موجود');
    // Maintained by the database (migration points_floor_at_zero): it is
    // re-computed from the rest of the ledger, so deleting it means nothing.
    if (log.sourceType === FLOOR_ADJUST_SOURCE) {
      throw new BadRequestException(
        'هذا سطر تسوية تلقائي يُبقي الرصيد فوق الصفر، ولا يُحذف يدوياً',
      );
    }

    await this.prisma.pointsLog.delete({ where: { id: logId } });
    return { message: 'تم حذف سجل النقاط بنجاح' };
  }

  // ─────────────────────────────────────────────────────────────────────
  // UPDATE CATEGORY (unchanged)
  // ─────────────────────────────────────────────────────────────────────
  async updateCategory(
    id: string,
    data: {
      defaultValue?: number;
      nameAr?: string;
      isActive?: boolean;
      hasRating?: boolean;
    },
  ) {
    const category = await this.prisma.pointCategory.findUnique({
      where: { id },
    });
    if (!category) throw new NotFoundException('الفئة غير موجودة');

    const updateData: Record<string, unknown> = {};

    if (data.defaultValue !== undefined) {
      const numVal = Number(data.defaultValue);
      if (isNaN(numVal) || !Number.isInteger(numVal)) {
        throw new BadRequestException('القيمة الافتراضية يجب أن تكون عدد صحيح');
      }
      updateData.defaultValue = numVal;
    }
    if (data.nameAr !== undefined) updateData.nameAr = String(data.nameAr);
    if (data.isActive !== undefined) {
      updateData.isActive = Boolean(data.isActive);
    }
    if (data.hasRating !== undefined) {
      updateData.hasRating = Boolean(data.hasRating);
    }

    try {
      const updated = await this.prisma.pointCategory.update({
        where: { id },
        data: updateData,
      });
      return { message: 'تم تحديث الفئة بنجاح', data: updated };
    } catch (error: any) {
      console.error('updateCategory Prisma error:', error);
      throw new BadRequestException(
        `فشل تحديث الفئة: ${error.message || error}`,
      );
    }
  }
}
