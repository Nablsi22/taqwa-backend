import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FAJR_RULES } from '../../fajr/fajr.rules';
import { addDays, isCalendarDay } from '../../attendance-stats/meeting-days';
import { getSurahMeta } from '../../quran-metadata/quran-ayat-pages.util';
import { CalendarService } from '../calendar.service';
import { CONTEST_RULES, CONTEST_TIERS, STAGE_KIND } from './contest.rules';
import {
  AttendanceMark,
  FajrStreak,
  Flame,
  RecitedRow,
  SaturdayCell,
  ScoredRow,
  fajrStreak,
  isCounted,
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
import { ContestSettingsDto, StageResultDto } from './contest.dto';

export interface ContestViewer {
  userId: string;
  role: string;
}

export interface ContestSettings {
  enabled: boolean;
  /** First day that counts, 'YYYY-MM-DD'. */
  start: string | null;
  /** Last day that counts; null = until an admin sets one. */
  end: string | null;
}

/** OFF: hidden · SOON: before the first day · RUNNING · ENDED */
export type ContestPhase = 'OFF' | 'SOON' | 'RUNNING' | 'ENDED';

export interface Standing {
  studentId: string;
  fullName: string;
  rank: number;
  /** Places gained since the week began (negative = lost). */
  move: number;
  points: number;
  pages: number;
  weekRank: number;
  weekPoints: number;
  weekPages: number;
  tier: number;
  streak: number;
  flame: Flame;
}

export interface FajrStanding extends FajrStreak {
  studentId: string;
  fullName: string;
  rank: number;
}

interface Snapshot {
  key: string;
  at: number;
  standings: Standing[];
  rows: Map<string, ScoredRow[]>;
  cells: Map<string, SaturdayCell[]>;
  students: Map<string, string>;
}

const SETTINGS_KEY = 'quran_contest';
const OFF: ContestSettings = { enabled: false, start: null, end: null };
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * «المسابقة القرآنية الكبرى», «نار الحماسة», «حماسة الفجر» and the stages.
 * Reads what instructors already record; writes only the contest's dates
 * (app_settings) and a student's finished stage levels (hub_activity).
 */
@Injectable()
export class ContestService {
  private readonly logger = new Logger(ContestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly calendar: CalendarService,
  ) {}

  private settingsCache: { at: number; value: ContestSettings } | null = null;
  private snapshotCache: Snapshot | null = null;
  private snapshotLoading: { key: string; run: Promise<Snapshot> } | null =
    null;
  private fajrCache: {
    at: number;
    day: string;
    list: FajrStanding[];
    heldToday: boolean;
  } | null = null;

  // ───────────────────────────────────────────────────────────────────────
  // Settings
  // ───────────────────────────────────────────────────────────────────────

  async settings(): Promise<ContestSettings> {
    if (this.settingsCache && Date.now() - this.settingsCache.at < 30_000)
      return this.settingsCache.value;
    let value = OFF;
    try {
      const rows = await this.prisma.$queryRaw<{ value: unknown }[]>`
        SELECT "value" FROM "app_settings" WHERE "key" = ${SETTINGS_KEY}`;
      value = this.readSettings(rows[0]?.value);
    } catch {
      value = OFF;
    }
    this.settingsCache = { at: Date.now(), value };
    return value;
  }

  private readSettings(v: unknown): ContestSettings {
    if (!v || typeof v !== 'object') return OFF;
    const r = v as Record<string, unknown>;
    const day = (x: unknown) =>
      typeof x === 'string' && isCalendarDay(x) ? x : null;
    const start = day(r.start);
    return {
      enabled: r.enabled === true && start !== null,
      start,
      end: day(r.end),
    };
  }

  phase(s: ContestSettings, today: string): ContestPhase {
    if (!s.enabled || !s.start) return 'OFF';
    if (today < s.start) return 'SOON';
    if (s.end && today > s.end) return 'ENDED';
    return 'RUNNING';
  }

  async getSettings() {
    const [settings, students] = await Promise.all([
      this.settings(),
      this.prisma.student.count({ where: this.activeStudents() }),
    ]);
    const today = this.calendar.today();
    const phase = this.phase(settings, today);
    const standings =
      phase === 'OFF' || phase === 'SOON'
        ? []
        : (await this.snapshot(settings, today)).standings;
    return {
      settings,
      today,
      phase,
      students,
      participants: standings.length,
    };
  }

  async saveSettings(viewer: ContestViewer, dto: ContestSettingsDto) {
    const start = dto.start ?? null;
    const end = dto.end ?? null;
    if (dto.enabled && !start)
      throw new BadRequestException('حدّد تاريخ بداية المسابقة أولاً');
    if (start && !isCalendarDay(start))
      throw new BadRequestException('تاريخ البداية غير صالح');
    if (end && !isCalendarDay(end))
      throw new BadRequestException('تاريخ النهاية غير صالح');
    if (start && end && end < start)
      throw new BadRequestException('تاريخ النهاية قبل تاريخ البداية');
    const value: ContestSettings = { enabled: dto.enabled, start, end };
    await this.prisma.$executeRaw`
      INSERT INTO "app_settings" ("key", "value", "updated_at", "updated_by")
      VALUES (${SETTINGS_KEY}, ${JSON.stringify(value)}::jsonb, CURRENT_TIMESTAMP, ${viewer.userId})
      ON CONFLICT ("key") DO UPDATE
        SET "value" = EXCLUDED."value",
            "updated_at" = CURRENT_TIMESTAMP,
            "updated_by" = EXCLUDED."updated_by"`;
    this.settingsCache = { at: Date.now(), value };
    this.snapshotCache = null;
    return this.getSettings();
  }

  // ───────────────────────────────────────────────────────────────────────
  // Reading what is recorded
  // ───────────────────────────────────────────────────────────────────────

  /** Real students: not deleted, account active, not in «عزل». */
  private activeStudents() {
    return {
      deletedAt: null,
      user: { isActive: true, deletedAt: null },
      instructor: { isHoldingPool: false },
    };
  }

  private async studentNames(): Promise<Map<string, string>> {
    const rows = await this.prisma.student.findMany({
      where: this.activeStudents(),
      select: { id: true, fullName: true },
    });
    return new Map(rows.map((s) => [s.id, s.fullName]));
  }

  private async myStudentId(viewer: ContestViewer): Promise<string | null> {
    if (viewer.role !== 'STUDENT') return null;
    const s = await this.prisma.student.findUnique({
      where: { userId: viewer.userId },
      select: { id: true, deletedAt: true },
    });
    if (!s || s.deletedAt)
      throw new ForbiddenException('الحساب غير مرتبط بطالب');
    return s.id;
  }

  /** The recitations between two days, oldest first, with their points. */
  private recitations(from: string, to: string, studentId: string | null) {
    return this.prisma.$queryRaw<
      {
        id: string;
        studentId: string;
        day: string;
        rating: string;
        surah: number;
        fromAya: number | null;
        toAya: number | null;
        points: number;
      }[]
    >`
      SELECT r."id",
             r."student_id" AS "studentId",
             to_char(r."date", 'YYYY-MM-DD') AS "day",
             r."rating"::text AS "rating",
             COALESCE(r."startSurah", r."surah_number")::int AS "surah",
             r."startAya"::int AS "fromAya",
             r."endAya"::int AS "toAya",
             COALESCE((
               SELECT SUM(p."amount") FROM "points_log" p
               WHERE p."source_type" = 'RECITATION' AND p."source_id" = r."id"
             ), 0)::float8 AS "points"
      FROM "recitations" r
      WHERE r."date" >= ${from}::date AND r."date" <= ${to}::date
        AND (${studentId}::text IS NULL OR r."student_id" = ${studentId}::text)
        AND r."rating"::text IN ('VERY_GOOD', 'GOOD', 'REPEAT')
      ORDER BY r."date" ASC, r."created_at" ASC`;
  }

  private toRow(
    r: Awaited<ReturnType<ContestService['recitations']>>[number],
  ): RecitedRow {
    const ayas = getSurahMeta(r.surah)?.numAyas ?? 1;
    return {
      id: r.id,
      studentId: r.studentId,
      day: r.day,
      rating: r.rating,
      surah: r.surah,
      // A row older than verse ranges is a whole surah.
      fromAya: r.fromAya ?? 1,
      toAya: r.toAya ?? ayas,
      points: Number(r.points) || 0,
    };
  }

  /** Everything the contest shows, recomputed at most every few seconds. */
  private snapshot(s: ContestSettings, today: string): Promise<Snapshot> {
    const key = `${s.start}|${s.end}|${today}`;
    const hit = this.snapshotCache;
    if (hit && hit.key === key && Date.now() - hit.at < CONTEST_RULES.cacheMs) {
      return Promise.resolve(hit);
    }
    // Many students open the page together: one computation serves them all.
    if (this.snapshotLoading?.key === key) return this.snapshotLoading.run;
    const run = this.compute(s, today, key).finally(() => {
      this.snapshotLoading = null;
    });
    this.snapshotLoading = { key, run };
    return run;
  }

  private async compute(
    s: ContestSettings,
    today: string,
    key: string,
  ): Promise<Snapshot> {
    const start = s.start as string;
    const last = s.end && s.end < today ? s.end : today;
    const [students, recited, marks] = await Promise.all([
      this.studentNames(),
      this.recitations(start, last, null),
      this.prisma.$queryRaw<
        { studentId: string; day: string; status: string; excused: boolean }[]
      >`
        SELECT "student_id" AS "studentId",
               to_char("date", 'YYYY-MM-DD') AS "day",
               "status"::text AS "status",
               "excused"
        FROM "attendance"
        WHERE "date" >= ${start}::date AND "date" <= ${last}::date
          AND EXTRACT(ISODOW FROM "date") = ${CONTEST_RULES.streakDow}`,
    ]);

    const raw = new Map<string, RecitedRow[]>();
    const recitedDays = new Map<string, Set<string>>();
    for (const r of recited) {
      if (!students.has(r.studentId)) continue;
      const row = this.toRow(r);
      const days = recitedDays.get(r.studentId) ?? new Set<string>();
      days.add(r.day);
      recitedDays.set(r.studentId, days);
      if (!isCounted(r.rating)) continue;
      const list = raw.get(r.studentId) ?? [];
      list.push(row);
      raw.set(r.studentId, list);
    }
    const marksOf = new Map<string, Map<string, AttendanceMark>>();
    for (const m of marks) {
      const days =
        marksOf.get(m.studentId) ?? new Map<string, AttendanceMark>();
      days.set(m.day, { status: m.status, excused: m.excused });
      marksOf.set(m.studentId, days);
    }

    const week = weekStart(last);
    const rows = new Map<string, ScoredRow[]>();
    const cells = new Map<string, SaturdayCell[]>();
    const list: (Standing & { before: number })[] = [];
    for (const [studentId, fullName] of students) {
      const c = saturdayCells(
        start,
        s.end,
        today,
        marksOf.get(studentId) ?? new Map<string, AttendanceMark>(),
        recitedDays.get(studentId) ?? new Set<string>(),
      );
      cells.set(studentId, c);
      const mine = raw.get(studentId);
      if (!mine) continue;
      const scored = scoreStudent(mine);
      rows.set(studentId, scored);
      const sum = (pick: (r: ScoredRow) => number, from?: string) =>
        round3(
          scored.reduce(
            (t, r) => (from === undefined || r.day >= from ? t + pick(r) : t),
            0,
          ),
        );
      const points = sum((r) => r.contestPoints);
      const pages = sum((r) => r.newPages);
      const weekPoints = sum((r) => r.contestPoints, week);
      const { streak, flame } = saturdayStreak(c);
      list.push({
        studentId,
        fullName,
        rank: 0,
        move: 0,
        points,
        pages,
        weekRank: 0,
        weekPoints,
        weekPages: sum((r) => r.newPages, week),
        tier: tierIndex(pages),
        streak,
        flame,
        before: round3(points - weekPoints),
      });
    }

    const byName = (a: Standing, b: Standing) =>
      a.fullName.localeCompare(b.fullName, 'ar');
    // Before this week, to say who moved up; meaningless in the first week.
    list.sort((a, b) => b.before - a.before);
    const oldRanks = sharedRanks(list.map((x) => x.before));
    const old = new Map(list.map((x, i) => [x.studentId, oldRanks[i]]));
    const hadBefore = list.some((x) => x.before > 0);

    list.sort((a, b) => b.weekPoints - a.weekPoints || byName(a, b));
    sharedRanks(list.map((x) => x.weekPoints)).forEach(
      (r, i) => (list[i].weekRank = r),
    );
    list.sort(
      (a, b) => b.points - a.points || b.pages - a.pages || byName(a, b),
    );
    sharedRanks(list.map((x) => x.points)).forEach(
      (r, i) => (list[i].rank = r),
    );
    const standings = list.map(({ before, ...x }) => ({
      ...x,
      move:
        hadBefore && before > 0 ? (old.get(x.studentId) ?? x.rank) - x.rank : 0,
    }));

    const value: Snapshot = {
      key,
      at: Date.now(),
      standings,
      rows,
      cells,
      students,
    };
    this.snapshotCache = value;
    return value;
  }

  // ───────────────────────────────────────────────────────────────────────
  // The contest's page
  // ───────────────────────────────────────────────────────────────────────

  private frame(s: ContestSettings, today: string) {
    return {
      phase: this.phase(s, today),
      today,
      start: s.start,
      end: s.end,
      tiers: CONTEST_TIERS,
    };
  }

  async overview(viewer: ContestViewer) {
    const me = await this.myStudentId(viewer);
    const s = await this.settings();
    const today = this.calendar.today();
    const base = this.frame(s, today);
    if (base.phase === 'OFF' || base.phase === 'SOON') {
      return { ...base, me: null, standings: [], cells: [], feed: [] };
    }
    const snap = await this.snapshot(s, today);
    return {
      ...base,
      weekStart: weekStart(s.end && s.end < today ? s.end : today),
      me: me
        ? {
            studentId: me,
            standing: snap.standings.find((x) => x.studentId === me) ?? null,
            ...saturdayStreak(snap.cells.get(me) ?? []),
          }
        : null,
      cells: me ? (snap.cells.get(me) ?? []) : [],
      standings: snap.standings,
      feed: this.feed(snap),
    };
  }

  /** The latest counted recitations, one line per student and day. */
  private feed(snap: Snapshot) {
    const lines: ReturnType<ContestService['sessions']>[number][] = [];
    for (const [studentId, rows] of snap.rows) {
      const name = snap.students.get(studentId) ?? 'طالب';
      for (const d of this.sessions(rows))
        lines.push({ ...d, studentId, fullName: name });
    }
    return lines
      .sort((a, b) => b.day.localeCompare(a.day) || b.points - a.points)
      .slice(0, CONTEST_RULES.feedLimit);
  }

  /** Newest day first. */
  private sessions(rows: readonly ScoredRow[]) {
    const days = new Map<string, ScoredRow[]>();
    for (const r of rows) {
      const d = days.get(r.day) ?? [];
      d.push(r);
      days.set(r.day, d);
    }
    return [...days.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([day, list]) => ({
        studentId: '',
        fullName: '',
        day,
        points: round3(list.reduce((t, r) => t + r.contestPoints, 0)),
        pages: round3(list.reduce((t, r) => t + r.newPages, 0)),
        parts: list.map((r) => ({
          label: passageLabel(r.surah, r.fromAya, r.toAya),
          rating: r.rating,
        })),
      }));
  }

  /** One student's contest: what everyone may see of him. */
  async student(viewer: ContestViewer, studentId: string) {
    const me = await this.myStudentId(viewer);
    const s = await this.settings();
    const today = this.calendar.today();
    const base = this.frame(s, today);
    if (base.phase === 'OFF' || base.phase === 'SOON')
      throw new NotFoundException('لم تبدأ المسابقة بعد');
    const snap = await this.snapshot(s, today);
    const fullName = snap.students.get(studentId);
    if (!fullName) throw new NotFoundException('الطالب غير موجود');
    const cells = snap.cells.get(studentId) ?? [];
    const { list } = await this.fajrBoard();
    // A passage to repeat is between the student and his instructor.
    const repeats =
      studentId === me
        ? (
            await this.recitations(
              s.start as string,
              s.end && s.end < today ? s.end : today,
              studentId,
            )
          )
            .filter((r) => !isCounted(r.rating))
            .map((r) => {
              const row = this.toRow(r);
              return {
                day: row.day,
                label: passageLabel(row.surah, row.fromAya, row.toAya),
              };
            })
            .reverse()
        : [];
    return {
      studentId,
      fullName,
      isMe: studentId === me,
      standing: snap.standings.find((x) => x.studentId === studentId) ?? null,
      cells,
      ...saturdayStreak(cells),
      sessions: this.sessions(snap.rows.get(studentId) ?? []).map(
        ({ day, points, pages, parts }) => ({ day, points, pages, parts }),
      ),
      repeats,
      fajr: list.find((x) => x.studentId === studentId) ?? null,
    };
  }

  // ───────────────────────────────────────────────────────────────────────
  // «حماسة الفجر»
  // ───────────────────────────────────────────────────────────────────────

  private async fajrBoard() {
    const today = this.calendar.today();
    const hit = this.fajrCache;
    if (
      hit &&
      hit.day === today &&
      Date.now() - hit.at < CONTEST_RULES.cacheMs
    ) {
      return hit;
    }
    const since = addDays(today, -CONTEST_RULES.fajrDaysBack);
    const [students, logs] = await Promise.all([
      this.studentNames(),
      this.prisma.pointsLog.findMany({
        where: {
          sourceType: FAJR_RULES.sourceType,
          sourceId: { gte: since, lte: today },
        },
        select: { studentId: true, sourceId: true },
      }),
    ]);
    const days = new Map<string, Set<string>>();
    const held = new Set<string>();
    for (const l of logs) {
      if (!l.sourceId || !isCalendarDay(l.sourceId)) continue;
      held.add(l.sourceId);
      const d = days.get(l.studentId) ?? new Set<string>();
      d.add(l.sourceId);
      days.set(l.studentId, d);
    }
    const order = [...held].sort();
    const list: FajrStanding[] = [];
    for (const [studentId, attended] of days) {
      const fullName = students.get(studentId);
      if (!fullName) continue;
      list.push({
        studentId,
        fullName,
        rank: 0,
        ...fajrStreak(attended, order, today),
      });
    }
    list.sort(
      (a, b) =>
        b.current - a.current ||
        b.best - a.best ||
        b.total - a.total ||
        a.fullName.localeCompare(b.fullName, 'ar'),
    );
    sharedRanks(list.map((x) => x.current)).forEach(
      (r, i) => (list[i].rank = r),
    );
    this.fajrCache = {
      at: Date.now(),
      day: today,
      list,
      heldToday: held.has(today),
    };
    return this.fajrCache;
  }

  async fajrStreaks(viewer: ContestViewer) {
    const me = await this.myStudentId(viewer);
    const { list, day } = await this.fajrBoard();
    return {
      today: day,
      list: list
        .filter((x) => x.current > 0)
        .slice(0, CONTEST_RULES.fajrListLimit),
      mine: me ? (list.find((x) => x.studentId === me) ?? null) : null,
    };
  }

  // ───────────────────────────────────────────────────────────────────────
  // «المراحل»
  // ───────────────────────────────────────────────────────────────────────

  /** Counted recitations of every course: what he has reached. */
  private async path(studentId: string) {
    const rows = await this.prisma.recitation.findMany({
      where: {
        studentId,
        rating: { in: [...CONTEST_RULES.countedRatings] },
      },
      select: {
        surahNumber: true,
        surahNumbers: true,
        startSurah: true,
        startAya: true,
        endAya: true,
      },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });
    return juzPath(
      rows.flatMap((r) => {
        if (r.startSurah != null && r.startAya != null && r.endAya != null) {
          return [
            { surah: r.startSurah, fromAya: r.startAya, toAya: r.endAya },
          ];
        }
        const surahs = r.surahNumbers?.length
          ? r.surahNumbers
          : [r.surahNumber];
        return surahs.flatMap((n) => {
          const meta = getSurahMeta(n);
          return meta ? [{ surah: n, fromAya: 1, toAya: meta.numAyas }] : [];
        });
      }),
    );
  }

  private async bestScores(userId: string): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<{ ref: string; best: number }[]>`
      SELECT "ref", MAX("value")::int AS best FROM "hub_activity"
      WHERE "user_id" = ${userId} AND "kind" = ${STAGE_KIND}
      GROUP BY "ref"`;
    return new Map(rows.map((r) => [r.ref, r.best]));
  }

  private async stageState(viewer: ContestViewer, studentId: string) {
    const [path, best] = await Promise.all([
      this.path(studentId),
      this.bestScores(viewer.userId),
    ]);
    return {
      current: path.current,
      levels: CONTEST_RULES.levelsPerJuz,
      questions: CONTEST_RULES.questionsPerLevel,
      passScore: CONTEST_RULES.passScore,
      opened: path.opened.map((juz) => ({ juz, done: levelsDone(juz, best) })),
      ahead: path.ahead,
    };
  }

  async stages(viewer: ContestViewer) {
    const me = await this.myStudentId(viewer);
    if (!me) throw new ForbiddenException('هذه الميزة لحسابات الطلاب');
    return this.stageState(viewer, me);
  }

  async saveStage(viewer: ContestViewer, dto: StageResultDto) {
    const me = await this.myStudentId(viewer);
    if (!me) throw new ForbiddenException('هذه الميزة لحسابات الطلاب');
    const state = await this.stageState(viewer, me);
    const juz = state.opened.find((j) => j.juz === dto.juz);
    if (!juz)
      throw new ForbiddenException(
        'يُفتح هذا الجزء حين تبدأ تسميعه عند أستاذك',
      );
    if (dto.level > juz.done + 1)
      throw new ForbiddenException('أتمم المرحلة السابقة أولاً');
    const ref = stageRef(dto.juz, dto.level);
    await this.prisma.$executeRaw`
      INSERT INTO "hub_activity" ("id", "user_id", "day", "kind", "ref", "value")
      VALUES (${randomUUID()}, ${viewer.userId}, ${this.calendar.today()}::date, ${STAGE_KIND}, ${ref}, ${dto.score}::int)
      ON CONFLICT ("user_id", "day", "kind", "ref") DO UPDATE
        SET "value" = GREATEST("hub_activity"."value", EXCLUDED."value"),
            "updated_at" = CURRENT_TIMESTAMP`;
    return {
      passed: dto.score >= CONTEST_RULES.passScore,
      ...(await this.stageState(viewer, me)),
    };
  }

  // ───────────────────────────────────────────────────────────────────────
  // For «يومي» — never fails the page
  // ───────────────────────────────────────────────────────────────────────

  async summary(studentId: string | null) {
    try {
      const s = await this.settings();
      const today = this.calendar.today();
      const phase = this.phase(s, today);
      if (phase === 'OFF') return null;
      const base = { phase, today, start: s.start, end: s.end };
      if (phase === 'SOON')
        return {
          ...base,
          participants: 0,
          standing: null,
          streak: 0,
          flame: 'NEW' as Flame,
          ahead: null,
        };
      const snap = await this.snapshot(s, today);
      const i = snap.standings.findIndex((x) => x.studentId === studentId);
      const standing = i >= 0 ? snap.standings[i] : null;
      // The nearest one above him, not one he shares a place with.
      let ahead: { fullName: string; gap: number } | null = null;
      for (let k = i - 1; standing && k >= 0; k--) {
        const o = snap.standings[k];
        if (o.points > standing.points) {
          ahead = {
            fullName: o.fullName,
            gap: round3(o.points - standing.points),
          };
          break;
        }
      }
      const { streak, flame } = saturdayStreak(
        (studentId && snap.cells.get(studentId)) || [],
      );
      return {
        ...base,
        participants: snap.standings.length,
        standing,
        streak,
        flame,
        ahead,
      };
    } catch (e) {
      this.logger.warn(`contest summary failed: ${String(e)}`);
      return null;
    }
  }

  /** The juz of his latest recitation: where the daily quiz asks from. */
  async currentJuz(studentId: string | null): Promise<number | null> {
    if (!studentId) return null;
    try {
      return (await this.path(studentId)).current;
    } catch {
      return null;
    }
  }

  async myFajr(studentId: string | null): Promise<FajrStanding | null> {
    if (!studentId) return null;
    try {
      const { list } = await this.fajrBoard();
      return list.find((x) => x.studentId === studentId) ?? null;
    } catch {
      return null;
    }
  }
}
