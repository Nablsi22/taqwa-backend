import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';
import { FAJR_RULES } from '../fajr/fajr.rules';
import { CalendarService } from './calendar.service';
import { HubSettingsService } from './hub-settings.service';
import { PresenceService } from './presence.service';
import { OccasionsService } from './occasions.service';
import { ContestService } from './contest/contest.service';
import { StagesService } from './contest/stages.service';
import { HUB_RULES, SALAM_MESSAGES } from './hub.rules';
import { DhikrDto, QuizResultDto, SalamDto } from './hub.dto';

export interface Viewer {
  userId: string;
  role: string;
  /** An instructor looking at this student's page (StudentPreviewGuard). */
  preview?: boolean;
}

/** The signed-in student. */
interface Me {
  studentId: string;
  userId: string;
  fullName: string;
  instructorId: string;
}

/** notifications.type of a greeting between students. */
const SALAM_TYPE = 'SALAM';

@Injectable()
export class HubService {
  private readonly logger = new Logger(HubService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly calendar: CalendarService,
    private readonly settings: HubSettingsService,
    private readonly presence: PresenceService,
    private readonly occasions: OccasionsService,
    private readonly contest: ContestService,
    private readonly stages: StagesService,
  ) {}

  private today(): string {
    return this.calendar.today();
  }

  /** The instant the Damascus day began. */
  private async dayStart(day: string): Promise<Date> {
    const s = await this.settings.get();
    return new Date(
      Date.parse(`${day}T00:00:00Z`) - s.utcOffsetMinutes * 60_000,
    );
  }

  private async me(viewer: Viewer): Promise<Me> {
    if (viewer.role !== 'STUDENT') {
      throw new ForbiddenException('هذه الميزة لحسابات الطلاب');
    }
    const s = await this.prisma.student.findUnique({
      where: { userId: viewer.userId },
      select: { id: true, fullName: true, instructorId: true, deletedAt: true },
    });
    if (!s || s.deletedAt)
      throw new ForbiddenException('الحساب غير مرتبط بطالب');
    return {
      studentId: s.id,
      userId: viewer.userId,
      fullName: s.fullName,
      instructorId: s.instructorId,
    };
  }

  private maybeMe(viewer: Viewer): Promise<Me | null> {
    return viewer.role === 'STUDENT' ? this.me(viewer) : Promise.resolve(null);
  }

  private othersOnline(me: Me | null): string[] {
    return this.presence.onlineIds().filter((id) => id !== me?.studentId);
  }

  // ───────────────────────────────────────────────────────────────────────
  // The home page in one request
  // ───────────────────────────────────────────────────────────────────────

  async home(viewer: Viewer) {
    const me = await this.maybeMe(viewer);
    // An instructor looking at his page does not put him «في التطبيق الآن».
    if (me && !viewer.preview) this.presence.touch(me.studentId);
    const day = this.today();
    const [
      s,
      dhikr,
      fajr,
      quiz,
      unreadSalam,
      occasion,
      contest,
      currentJuz,
      fajrStreak,
    ] = await Promise.all([
      this.settings.get(),
      this.dhikrState(me, day),
      this.fajrState(me, day),
      this.quizState(me, day),
      me ? this.unreadCount(me.userId) : Promise.resolve(0),
      this.occasions.active(),
      this.contest.summary(me?.studentId ?? null),
      this.stages.currentJuz(me?.studentId ?? null),
      this.contest.myFajr(me?.studentId ?? null),
    ]);
    return {
      day,
      occasion,
      contest,
      currentJuz,
      fajrStreak,
      onlineCount: this.othersOnline(me).length,
      unreadSalam,
      dhikr,
      // Apps before 1.6.0 list names from «fajr»: a student's has none to
      // list, and without it they leave that section out.
      fajr: me ? null : fajr,
      fajrDay: {
        day,
        count: fajr.count,
        halaqa: fajr.halaqa,
        me: fajr.me,
      },
      quiz,
      update:
        s.latestStudentBuild != null
          ? {
              latestBuild: s.latestStudentBuild,
              url: s.updateUrl,
              note: s.updateNote,
            }
          : null,
    };
  }

  // ───────────────────────────────────────────────────────────────────────
  // «في التطبيق الآن»
  // ───────────────────────────────────────────────────────────────────────

  async heartbeat(viewer: Viewer) {
    const me = await this.me(viewer);
    this.presence.touch(me.studentId);
    return {
      ok: true,
      onlineCount: this.othersOnline(me).length,
      unreadSalam: await this.unreadCount(me.userId),
    };
  }

  async leave(viewer: Viewer) {
    const me = await this.me(viewer);
    this.presence.leave(me.studentId);
    return { ok: true };
  }

  async people(viewer: Viewer) {
    const me = await this.maybeMe(viewer);
    if (me && !viewer.preview) this.presence.touch(me.studentId);

    const ids = this.othersOnline(me).slice(0, 300);
    const online = ids.length
      ? await this.prisma.student.findMany({
          where: { id: { in: ids }, deletedAt: null },
          select: {
            id: true,
            fullName: true,
            instructorId: true,
            instructor: { select: { fullName: true, isHoldingPool: true } },
          },
          orderBy: { fullName: 'asc' },
        })
      : [];

    let classmates: { id: string; fullName: string }[] = [];
    if (me) {
      const own = await this.prisma.instructor.findUnique({
        where: { id: me.instructorId },
        select: { isHoldingPool: true },
      });
      if (own && !own.isHoldingPool) {
        classmates = await this.prisma.student.findMany({
          where: {
            instructorId: me.instructorId,
            deletedAt: null,
            id: { not: me.studentId },
            user: { isActive: true, deletedAt: null },
          },
          select: { id: true, fullName: true },
          orderBy: { fullName: 'asc' },
          take: 100,
        });
      }
    }

    return {
      onlineCount: online.length,
      online: online.map((s) => ({
        studentId: s.id,
        fullName: s.fullName,
        halaqa: s.instructor.isHoldingPool ? null : s.instructor.fullName,
        sameHalaqa: !!me && s.instructorId === me.instructorId,
        online: true,
      })),
      classmates: classmates
        .map((s) => ({
          studentId: s.id,
          fullName: s.fullName,
          online: this.presence.isOnline(s.id),
        }))
        .sort((a, b) => Number(b.online) - Number(a.online)),
    };
  }

  // ───────────────────────────────────────────────────────────────────────
  // السلام — fixed greetings only
  // ───────────────────────────────────────────────────────────────────────

  private unreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({
      where: { type: SALAM_TYPE, recipientId: userId, readAt: null },
    });
  }

  async sendSalam(viewer: Viewer, dto: SalamDto) {
    const me = await this.me(viewer);
    const text = SALAM_MESSAGES[dto.code];
    if (!text) throw new BadRequestException('رسالة غير معروفة');
    if (dto.toStudentId === me.studentId) {
      throw new BadRequestException('لا يمكنك إرسال السلام إلى نفسك');
    }

    const to = await this.prisma.student.findUnique({
      where: { id: dto.toStudentId },
      select: {
        id: true,
        userId: true,
        fullName: true,
        deletedAt: true,
        user: { select: { isActive: true, deletedAt: true } },
      },
    });
    if (!to || to.deletedAt || !to.user.isActive || to.user.deletedAt) {
      throw new NotFoundException('الطالب غير موجود');
    }

    const since = await this.dayStart(this.today());
    const [sentToday, sentToPair] = await Promise.all([
      this.prisma.notification.count({
        where: {
          type: SALAM_TYPE,
          senderId: me.userId,
          createdAt: { gte: since },
        },
      }),
      this.prisma.notification.count({
        where: {
          type: SALAM_TYPE,
          senderId: me.userId,
          recipientId: to.userId,
          createdAt: { gte: since },
        },
      }),
    ]);
    if (sentToday >= HUB_RULES.salamPerDay) {
      throw new HttpException(
        'أرسلت كثيراً اليوم، تابع غداً إن شاء الله',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (sentToPair >= HUB_RULES.salamPerRecipientPerDay) {
      throw new HttpException(
        `وصلت رسائلك اليوم إلى ${to.fullName}، تابع غداً إن شاء الله`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await this.prisma.notification.create({
      data: {
        senderId: me.userId,
        recipientId: to.userId,
        title: dto.code,
        body: text,
        type: SALAM_TYPE,
      },
    });
    this.presence.touch(me.studentId);

    if (!HUB_RULES.pushFirstSalamOnly || sentToPair === 0) {
      // A push that fails never fails the greeting.
      this.notifications
        .notifyUser(to.userId, `رسالة من ${me.fullName}`, text, {
          type: SALAM_TYPE,
          fromStudentId: me.studentId,
        })
        .catch((e: unknown) =>
          this.logger.warn(
            `salam push failed: ${e instanceof Error ? e.message : String(e)}`,
          ),
        );
    }

    return {
      ok: true,
      message: `وصلت رسالتك إلى ${to.fullName}`,
      remainingToday: HUB_RULES.salamPerDay - sentToday - 1,
    };
  }

  async inbox(viewer: Viewer) {
    const me = await this.me(viewer);
    const since = new Date(Date.now() - HUB_RULES.inboxDays * 86_400_000);
    const rows = await this.prisma.notification.findMany({
      where: {
        type: SALAM_TYPE,
        recipientId: me.userId,
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'desc' },
      take: HUB_RULES.inboxLimit,
      select: {
        id: true,
        senderId: true,
        title: true,
        body: true,
        readAt: true,
        createdAt: true,
      },
    });
    const senders = rows.length
      ? await this.prisma.student.findMany({
          where: { userId: { in: [...new Set(rows.map((r) => r.senderId))] } },
          select: { id: true, userId: true, fullName: true, deletedAt: true },
        })
      : [];
    const byUser = new Map(senders.map((s) => [s.userId, s]));

    const items = rows.flatMap((r) => {
      const s = byUser.get(r.senderId);
      if (!s || s.deletedAt) return [];
      return [
        {
          id: r.id,
          code: r.title,
          text: r.body,
          at: r.createdAt.toISOString(),
          read: r.readAt != null,
          from: {
            studentId: s.id,
            fullName: s.fullName,
            online: this.presence.isOnline(s.id),
          },
        },
      ];
    });
    return { unread: items.filter((i) => !i.read).length, items };
  }

  async markRead(viewer: Viewer) {
    const me = await this.me(viewer);
    const r = await this.prisma.notification.updateMany({
      where: { type: SALAM_TYPE, recipientId: me.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { ok: true, updated: r.count };
  }

  // ───────────────────────────────────────────────────────────────────────
  // «صلوات المسجد» — the salawat of all the students, one goal a day
  // ───────────────────────────────────────────────────────────────────────

  private async dhikrState(me: Me | null, day: string) {
    const s = await this.settings.get();
    const userId = me?.userId ?? '';
    const [row] = await this.prisma.$queryRaw<
      {
        total: number;
        people: number;
        mine: number;
        streams: Record<string, number> | null;
      }[]
    >`
      SELECT COALESCE(SUM("value"), 0)::int AS "total",
             COUNT(DISTINCT "user_id")::int AS "people",
             COALESCE(SUM("value") FILTER (WHERE "user_id" = ${userId}), 0)::int AS "mine",
             (SELECT "meta" FROM "hub_activity"
              WHERE "user_id" = ${userId} AND "day" = ${day}::date
                AND "kind" = 'DHIKR' AND "ref" = 'salawat') AS "streams"
      FROM "hub_activity"
      WHERE "day" = ${day}::date AND "kind" = 'DHIKR'`;
    return {
      day,
      total: row?.total ?? 0,
      goal: s.dhikrDailyGoal,
      people: row?.people ?? 0,
      mine: me ? (row?.mine ?? 0) : null,
      /** How much of each of his phones' counts is in [total]. */
      streams: me ? (row?.streams ?? {}) : null,
    };
  }

  async dhikr(viewer: Viewer) {
    return this.dhikrState(await this.maybeMe(viewer), this.today());
  }

  async addDhikr(viewer: Viewer, dto: DhikrDto) {
    const me = await this.me(viewer);
    const day = this.today();
    if (dto.count !== undefined) await this.countOld(me, day, dto.count);
    // Counted on a day that is over: the phone is told the new one, and
    // begins its count again.
    else if (dto.day === day)
      await this.countTo(me, day, dto.stream ?? '', dto.total ?? 0);
    this.presence.touch(me.studentId);
    return this.dhikrState(me, day);
  }

  /**
   * Brings the day's row up to [total] on one phone's count. One statement,
   * so two reports at the same moment are both right.
   */
  private async countTo(me: Me, day: string, stream: string, total: number) {
    if (total <= 0) return;
    const r = HUB_RULES;
    await this.prisma.$executeRaw`
      INSERT INTO "hub_activity" AS h
        ("id", "user_id", "day", "kind", "ref", "value", "meta")
      VALUES (${randomUUID()}, ${me.userId}, ${day}::date, 'DHIKR', 'salawat',
              LEAST(${total}::int, ${r.dhikrMaxPerReport}::int),
              jsonb_build_object(${stream}::text, LEAST(${total}::int, ${r.dhikrMaxPerReport}::int)))
      ON CONFLICT ("user_id", "day", "kind", "ref") DO UPDATE
        SET ("value", "meta", "updated_at") = (
          SELECT LEAST(h."value" + n."add", ${r.dhikrMaxPerDay}::int),
                 COALESCE(h."meta", '{}'::jsonb)
                   || jsonb_build_object(${stream}::text, n."had" + n."add"),
                 CURRENT_TIMESTAMP
          FROM (
            SELECT o."had",
                   LEAST(
                     GREATEST(${total}::int - o."had", 0),
                     ${r.dhikrMaxPerReport}::int,
                     ${r.dhikrBurst}::int + ${r.dhikrPerSecond}::int * GREATEST(
                       EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP::timestamp - h."updated_at")), 0)::int
                   ) AS "add"
            FROM (SELECT COALESCE((h."meta" ->> ${stream}::text)::int, 0) AS "had") AS o
          ) AS n
        )
        WHERE h."meta" -> ${stream}::text IS NOT NULL
           OR (SELECT COUNT(*) FROM jsonb_object_keys(COALESCE(h."meta", '{}'::jsonb)))
              < ${r.dhikrStreamsPerDay}::int`;
  }

  /** Apps before 1.6.0 send what is new since their last report. */
  private async countOld(me: Me, day: string, count: number) {
    await this.prisma.$executeRaw`
      INSERT INTO "hub_activity" ("id", "user_id", "day", "kind", "ref", "value")
      VALUES (${randomUUID()}, ${me.userId}, ${day}::date, 'DHIKR', 'tasbih', ${count}::int)
      ON CONFLICT ("user_id", "day", "kind", "ref") DO UPDATE
        SET "value" = LEAST("hub_activity"."value" + EXCLUDED."value", ${HUB_RULES.dhikrMaxPerDay}::int),
            "updated_at" = CURRENT_TIMESTAMP`;
  }

  // ───────────────────────────────────────────────────────────────────────
  // مسابقة اليوم
  // ───────────────────────────────────────────────────────────────────────

  private async quizState(me: Me | null, day: string) {
    const rows = await this.prisma.$queryRaw<
      { user_id: string; score: number; total: number; duration: number }[]
    >`
      SELECT "user_id",
             "value" AS score,
             COALESCE(("meta"->>'total')::int, 0) AS total,
             COALESCE(("meta"->>'durationMs')::int, 0) AS duration
      FROM "hub_activity"
      WHERE "day" = ${day}::date AND "kind" = 'QUIZ' AND "ref" = 'daily'
      ORDER BY "value" DESC, duration ASC, "created_at" ASC`;

    const top = rows.slice(0, HUB_RULES.quizBoardLimit);
    const mineIndex = me ? rows.findIndex((r) => r.user_id === me.userId) : -1;
    const needed = [
      ...new Set([...top.map((r) => r.user_id), ...(me ? [me.userId] : [])]),
    ];
    const students = needed.length
      ? await this.prisma.student.findMany({
          where: { userId: { in: needed } },
          select: { id: true, userId: true, fullName: true },
        })
      : [];
    const byUser = new Map(students.map((s) => [s.userId, s]));
    const entry = (r: (typeof rows)[number], i: number) => ({
      rank: i + 1,
      studentId: byUser.get(r.user_id)?.id ?? null,
      fullName: byUser.get(r.user_id)?.fullName ?? 'طالب',
      score: r.score,
      total: r.total,
      durationMs: r.duration,
    });

    return {
      day,
      participants: rows.length,
      top: top.map(entry),
      mine: mineIndex >= 0 ? entry(rows[mineIndex], mineIndex) : null,
    };
  }

  async quiz(viewer: Viewer) {
    return this.quizState(await this.maybeMe(viewer), this.today());
  }

  async saveQuiz(viewer: Viewer, dto: QuizResultDto) {
    const me = await this.me(viewer);
    if (dto.score > dto.total) {
      throw new BadRequestException('النتيجة أكبر من عدد الأسئلة');
    }
    const day = this.today();
    const meta = JSON.stringify({
      total: dto.total,
      durationMs: dto.durationMs,
    });
    const inserted = await this.prisma.$executeRaw`
      INSERT INTO "hub_activity" ("id", "user_id", "day", "kind", "ref", "value", "meta")
      VALUES (${randomUUID()}, ${me.userId}, ${day}::date, 'QUIZ', 'daily', ${dto.score}::int, ${meta}::jsonb)
      ON CONFLICT ("user_id", "day", "kind", "ref") DO NOTHING`;
    this.presence.touch(me.studentId);
    return { recorded: inserted > 0, ...(await this.quizState(me, day)) };
  }

  // ───────────────────────────────────────────────────────────────────────
  // فرسان الفجر اليوم
  // ───────────────────────────────────────────────────────────────────────

  /**
   * Who prayed Fajr in the mosque today. A student is told how many, and how
   * many of them are of his own حلقة; the names are for his instructors.
   */
  private async fajrState(me: Me | null, day: string) {
    const logs = await this.prisma.pointsLog.findMany({
      where: {
        sourceType: FAJR_RULES.sourceType,
        sourceId: day,
        student: { deletedAt: null },
      },
      select: {
        studentId: true,
        student: { select: { fullName: true, instructorId: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return {
      day,
      count: logs.length,
      me: me ? logs.some((l) => l.studentId === me.studentId) : null,
      halaqa: me
        ? logs.filter((l) => l.student.instructorId === me.instructorId).length
        : null,
      knights: me
        ? []
        : logs.slice(0, HUB_RULES.fajrNamesLimit).map((l) => ({
            studentId: l.studentId,
            fullName: l.student.fullName,
          })),
    };
  }

  async fajrToday(viewer: Viewer) {
    return this.fajrState(await this.maybeMe(viewer), this.today());
  }

  // ───────────────────────────────────────────────────────────────────────
  // Admin
  // ───────────────────────────────────────────────────────────────────────

  async getSettings() {
    const [settings, preview] = await Promise.all([
      this.settings.get(),
      this.calendar.preview(),
    ]);
    return { settings, preview };
  }

  async saveSettings(viewer: Viewer, input: Record<string, unknown>) {
    const settings = await this.settings.save(input, viewer.userId);
    return { settings, preview: await this.calendar.preview() };
  }
}
