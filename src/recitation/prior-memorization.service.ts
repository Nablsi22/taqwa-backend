import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PriorMemorizationDto } from './dto/prior-memorization.dto';
import {
  PriorSelection,
  heldQuran,
  mosqueRecord,
  selectionTotals,
} from './memorization.logic';

interface Row {
  student_id: string;
  juz: number[] | null;
  surahs: number[] | null;
  updated_at: Date;
  updated_by: string | null;
}

const EMPTY: PriorSelection = { juz: [], surahs: [] };
const sorted = (list: readonly number[] | null) =>
  [...new Set(list ?? [])].sort((a, b) => a - b);

/**
 * «محفوظات قديمة» — what a student had memorized before the mosque began
 * recording him. It touches one table and nothing else: no recitation row is
 * made, so no points, no contest and no «آخر تسميع» can come from it.
 */
@Injectable()
export class PriorMemorizationService {
  constructor(private readonly prisma: PrismaService) {}

  /** One student's selection, empty when nothing was recorded. */
  async selection(studentId: string): Promise<PriorSelection> {
    return (await this.selections([studentId])).get(studentId) ?? EMPTY;
  }

  /** The selections of several students; those without one are absent. */
  async selections(
    studentIds: readonly string[],
  ): Promise<Map<string, PriorSelection>> {
    if (studentIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT "student_id", "juz", "surahs", "updated_at", "updated_by"
      FROM "prior_memorization"
      WHERE "student_id" = ANY(${[...studentIds]}::text[])`;
    const out = new Map<string, PriorSelection>();
    for (const r of rows) {
      const juz = sorted(r.juz);
      const surahs = sorted(r.surahs);
      if (juz.length > 0 || surahs.length > 0)
        out.set(r.student_id, { juz, surahs });
    }
    return out;
  }

  /**
   * For the instructor's screen: the selection, its size and who saved it,
   * and beside it [mosque], what he recited here in every course, this one
   * included. [total] is the two together, as his own page counts them.
   */
  async view(studentId: string) {
    await this.requireStudent(studentId);
    const [rows, recitations] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`
        SELECT "student_id", "juz", "surahs", "updated_at", "updated_by"
        FROM "prior_memorization" WHERE "student_id" = ${studentId}`,
      // The same rows, in the same order, as getStudentProgress.
      this.prisma.recitation.findMany({
        where: { studentId },
        orderBy: { date: 'asc' },
      }),
    ]);
    const row = rows[0];
    const selection = row
      ? { juz: sorted(row.juz), surahs: sorted(row.surahs) }
      : EMPTY;
    const held = heldQuran(recitations, selection);
    return {
      studentId,
      ...selection,
      ...selectionTotals(selection),
      updatedAt: row?.updated_at ?? null,
      updatedByName: await this.nameOf(row?.updated_by ?? null),
      mosque: mosqueRecord(recitations),
      total: {
        pages: held.totalPagesMemorized,
        completedSuras: held.completedSuras,
      },
    };
  }

  /** Replaces the selection; two empty lists clear it. */
  async save(studentId: string, dto: PriorMemorizationDto, userId: string) {
    await this.requireStudent(studentId);
    const juz = sorted(dto.juz);
    const surahs = sorted(dto.surahs);
    if (juz.length === 0 && surahs.length === 0) {
      await this.prisma.$executeRaw`
        DELETE FROM "prior_memorization" WHERE "student_id" = ${studentId}`;
    } else {
      await this.prisma.$executeRaw`
        INSERT INTO "prior_memorization"
          ("student_id", "juz", "surahs", "updated_at", "updated_by")
        VALUES (${studentId}, ${juz}::int[], ${surahs}::int[], CURRENT_TIMESTAMP, ${userId})
        ON CONFLICT ("student_id") DO UPDATE
          SET "juz" = EXCLUDED."juz",
              "surahs" = EXCLUDED."surahs",
              "updated_at" = CURRENT_TIMESTAMP,
              "updated_by" = EXCLUDED."updated_by"`;
    }
    return this.view(studentId);
  }

  private async requireStudent(studentId: string): Promise<void> {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: { deletedAt: true },
    });
    if (!student || student.deletedAt)
      throw new NotFoundException('الطالب غير موجود');
  }

  private async nameOf(userId: string | null): Promise<string | null> {
    if (!userId) return null;
    const instructor = await this.prisma.instructor.findFirst({
      where: { userId },
      select: { fullName: true },
    });
    return instructor?.fullName ?? null;
  }
}
