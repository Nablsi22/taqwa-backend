import { randomUUID } from 'crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { getSurahMeta } from '../../quran-metadata/quran-ayat-pages.util';
import type { PriorSelection } from '../../recitation/memorization.logic';
import { CalendarService } from '../calendar.service';
import { CONTEST_RULES, STAGE_KIND } from './contest.rules';
import type { ContestViewer } from './contest.service';
import { HeardPassage, heldAyat, reachedJuz } from './reached-juz';
import { StageQuestion, StageQuiz } from './stage-quiz';
import {
  FORGIVEN,
  Lives,
  Stage,
  judge,
  levelOrder,
  livesAt,
  parseRef,
  stageRef,
  stagesAhead,
  waitLabel,
} from './stage.logic';

type Tx = Prisma.TransactionClient;

interface PlayerRow {
  lives: number | null;
  hurt_at: Date | null;
  juz: number | null;
  now: Date;
}

interface AttemptRow {
  id: string;
  ref: string;
  state: string;
  practice: boolean;
  questions: StageQuestion[];
  picks: number[];
}

interface StudentRecord {
  passages: HeardPassage[];
  prior: PriorSelection | null;
}

/** A fellow student and how many stages he has passed. */
interface Walker {
  studentId: string;
  userId: string;
  fullName: string;
  instructorId: string;
  at: number;
}

const { questionsPerLevel, passScore, levelsPerJuz } = CONTEST_RULES;

/**
 * «المراحل» — the road of stages, run by the server.
 *
 * What a phone may do is ask for its next stage and answer one question at a
 * time. Which juz it is asked from, the questions, the marking, the lives
 * and the clock they wait by are all here, so nothing a phone sends — a
 * score, a juz, a date, the same answer twice — can change them:
 *   • a right answer is told only for a question already answered, and the
 *     first answer stands;
 *   • leaving a stage and coming back finds the same questions, where he
 *     stopped;
 *   • every change runs under one lock per student, so two phones on the same
 *     account, or a request sent again, count once.
 */
@Injectable()
export class StagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calendar: CalendarService,
  ) {}

  private walkersCache: { at: number; run: Promise<Walker[]> } | null = null;

  private async me(
    viewer: ContestViewer,
  ): Promise<{ id: string; instructorId: string }> {
    if (viewer.role !== 'STUDENT')
      throw new ForbiddenException('هذه الميزة لحسابات الطلاب');
    const s = await this.prisma.student.findUnique({
      where: { userId: viewer.userId },
      select: { id: true, instructorId: true, deletedAt: true },
    });
    if (!s || s.deletedAt)
      throw new ForbiddenException('الحساب غير مرتبط بطالب');
    return { id: s.id, instructorId: s.instructorId };
  }

  // ───────────────────────────────────────────────────────────────────────
  // Where he is
  // ───────────────────────────────────────────────────────────────────────

  /** His counted recitations of every course, oldest first. */
  private async passages(studentId: string): Promise<HeardPassage[]> {
    const rows = await this.prisma.recitation.findMany({
      where: {
        studentId,
        rating: { in: [...CONTEST_RULES.countedRatings] },
      },
      select: {
        date: true,
        surahNumber: true,
        surahNumbers: true,
        startSurah: true,
        startAya: true,
        endAya: true,
      },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.flatMap((r) => {
      const day = r.date.toISOString().slice(0, 10);
      if (r.startSurah != null && r.startAya != null && r.endAya != null)
        return [
          { day, surah: r.startSurah, fromAya: r.startAya, toAya: r.endAya },
        ];
      // A row older than verse ranges is whole surahs.
      const surahs = r.surahNumbers?.length ? r.surahNumbers : [r.surahNumber];
      return surahs.flatMap((surah) => {
        const ayat = getSurahMeta(surah)?.numAyas;
        return ayat ? [{ day, surah, fromAya: 1, toAya: ayat }] : [];
      });
    });
  }

  private async prior(studentId: string): Promise<PriorSelection | null> {
    const rows = await this.prisma.$queryRaw<
      { juz: number[] | null; surahs: number[] | null }[]
    >`
      SELECT "juz", "surahs" FROM "prior_memorization"
      WHERE "student_id" = ${studentId}`;
    return rows[0]
      ? { juz: rows[0].juz ?? [], surahs: rows[0].surahs ?? [] }
      : null;
  }

  /** His lives and the juz set for him, with the database's time. */
  private async player(db: Tx, studentId: string): Promise<PlayerRow> {
    const rows = await db.$queryRaw<PlayerRow[]>`
      SELECT p."lives", p."hurt_at", p."juz", now() AS "now"
      FROM (SELECT 1) AS one
      LEFT JOIN "stage_players" p ON p."student_id" = ${studentId}`;
    return rows[0];
  }

  /** What an instructor recorded of him: no phone can change it. */
  private async record(studentId: string): Promise<StudentRecord> {
    const [passages, prior] = await Promise.all([
      this.passages(studentId),
      this.prior(studentId),
    ]);
    return { passages, prior };
  }

  private lives(p: PlayerRow): Lives {
    return livesAt(
      p.lives === null ? null : { lives: p.lives, hurtAt: p.hurt_at },
      p.now,
    );
  }

  /** The stages he passed, first passed first, with his best in each. */
  private async passed(
    db: Tx,
    userId: string,
  ): Promise<(Stage & { ref: string; score: number })[]> {
    const rows = await db.$queryRaw<{ ref: string; best: number }[]>`
      SELECT "ref", MAX("value")::int AS "best" FROM "hub_activity"
      WHERE "user_id" = ${userId} AND "kind" = ${STAGE_KIND}
        AND "value" >= ${passScore}::int
      GROUP BY "ref"
      ORDER BY MIN("created_at") ASC, "ref" ASC`;
    return rows.flatMap((r) => {
      const stage = parseRef(r.ref);
      return stage ? [{ ...stage, ref: r.ref, score: r.best }] : [];
    });
  }

  /** Everything his next stage depends on. */
  private async standing(
    db: Tx,
    studentId: string,
    userId: string,
    { passages, prior }: StudentRecord,
  ) {
    const player = await this.player(db, studentId);
    const passed = await this.passed(db, userId);
    const { juz } = reachedJuz(passages, prior, player.juz);
    const order = levelOrder(juz, heldAyat(passages, prior));
    const ahead = stagesAhead(juz, order, new Set(passed.map((s) => s.ref)));
    return { juz, passed, ahead, lives: this.lives(player) };
  }

  /** For the home page: never fails it. */
  async currentJuz(studentId: string | null): Promise<number | null> {
    if (!studentId) return null;
    try {
      const [{ passages, prior }, player] = await Promise.all([
        this.record(studentId),
        this.player(this.prisma, studentId),
      ]);
      return reachedJuz(passages, prior, player.juz).juz;
    } catch {
      return null;
    }
  }

  // ───────────────────────────────────────────────────────────────────────
  // The road
  // ───────────────────────────────────────────────────────────────────────

  /** Every student who has passed a stage; one reading serves everyone. */
  private walkers(): Promise<Walker[]> {
    const hit = this.walkersCache;
    if (hit && Date.now() - hit.at < CONTEST_RULES.cacheMs) return hit.run;
    const run = this.readWalkers();
    this.walkersCache = { at: Date.now(), run };
    run.catch(() => (this.walkersCache = null));
    return run;
  }

  private async readWalkers(): Promise<Walker[]> {
    const rows = await this.prisma.$queryRaw<{ user_id: string; n: number }[]>`
      SELECT "user_id", COUNT(DISTINCT "ref")::int AS "n" FROM "hub_activity"
      WHERE "kind" = 'STAGE' AND "value" >= ${passScore}::int
      GROUP BY "user_id"`;
    if (rows.length === 0) return [];
    const at = new Map(rows.map((r) => [r.user_id, r.n]));
    const students = await this.prisma.student.findMany({
      where: {
        userId: { in: [...at.keys()] },
        deletedAt: null,
        user: { isActive: true, deletedAt: null },
        instructor: { isHoldingPool: false },
      },
      select: { id: true, userId: true, fullName: true, instructorId: true },
    });
    return students.map((s) => ({
      studentId: s.id,
      userId: s.userId,
      fullName: s.fullName,
      instructorId: s.instructorId,
      at: at.get(s.userId) ?? 0,
    }));
  }

  async road(viewer: ContestViewer) {
    const me = await this.me(viewer);
    return this.roadOf(me, viewer.userId);
  }

  private async roadOf(
    me: { id: string; instructorId: string },
    userId: string,
  ) {
    const [standing, walkers, open] = await Promise.all([
      this.record(me.id).then((r) =>
        this.standing(this.prisma, me.id, userId, r),
      ),
      this.walkers(),
      this.openAttempt(this.prisma, me.id),
    ]);
    const { juz, passed, ahead, lives } = standing;
    const here = passed.length;
    const others = walkers
      .filter((w) => w.studentId !== me.id)
      .map((w) => ({
        studentId: w.studentId,
        fullName: w.fullName,
        at: w.at,
        mate: w.instructorId === me.instructorId,
      }))
      .sort(
        (a, b) =>
          Number(b.mate) - Number(a.mate) ||
          Math.abs(a.at - here) - Math.abs(b.at - here),
      );
    return {
      juz,
      here,
      lives,
      rules: {
        questions: questionsPerLevel,
        passScore,
        forgiven: FORGIVEN,
        backHours: CONTEST_RULES.livesBackHours,
        levels: levelsPerJuz,
      },
      passed,
      ahead: ahead.map((s) => ({ ...s, ref: stageRef(s) })),
      /** The stage he left half way: its next question. */
      resume:
        open && parseRef(open.ref)?.juz === juz && open.picks.length > 0
          ? { ref: open.ref, answered: open.picks.length }
          : null,
      friends: others.slice(0, CONTEST_RULES.roadFriends),
    };
  }

  /**
   * What apps before 1.6.0 read. They marked the answers themselves, so they
   * can look and no longer save.
   */
  async legacyStages(viewer: ContestViewer) {
    const me = await this.me(viewer);
    const { juz, passed } = await this.standing(
      this.prisma,
      me.id,
      viewer.userId,
      await this.record(me.id),
    );
    const refs = new Set(passed.map((s) => s.ref));
    let done = 0;
    while (
      done < levelsPerJuz &&
      refs.has(stageRef({ juz, level: done + 1, round: 1 }))
    )
      done++;
    return {
      current: juz,
      levels: levelsPerJuz,
      questions: questionsPerLevel,
      passScore,
      opened: [{ juz, done }],
      ahead: [],
    };
  }

  // ───────────────────────────────────────────────────────────────────────
  // Playing
  // ───────────────────────────────────────────────────────────────────────

  /** One change at a time for a student. */
  private async lock(tx: Tx, studentId: string): Promise<void> {
    const key = `stage:${studentId}`;
    await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS l`;
  }

  private async openAttempt(
    db: Tx,
    studentId: string,
  ): Promise<AttemptRow | null> {
    const rows = await db.$queryRaw<AttemptRow[]>`
      SELECT "id", "ref", "state", "practice", "questions", "picks"
      FROM "stage_attempts"
      WHERE "student_id" = ${studentId} AND "practice" = false
        AND "state" = 'OPEN'`;
    return rows[0] ?? null;
  }

  /**
   * His next stage, or the one he left half way. [ref]: one he has passed,
   * to revise: it costs no lives and moves him nowhere, but a better score
   * is kept.
   */
  async start(viewer: ContestViewer, ref?: string) {
    const me = await this.me(viewer);
    const record = await this.record(me.id);
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, me.id);
      const at = await this.standing(tx, me.id, viewer.userId, record);

      let stage: Stage;
      const practice = ref !== undefined;
      if (practice) {
        const old = at.passed.find((s) => s.ref === ref);
        if (!old) throw new ForbiddenException('أتمم المرحلة أولاً ثم راجعها');
        stage = old;
      } else {
        const open = await this.openAttempt(tx, me.id);
        const left = open && parseRef(open.ref);
        if (
          open &&
          left?.juz === at.juz &&
          !at.passed.some((s) => s.ref === open.ref)
        )
          return this.sent(open, left, at.lives);
        if (at.lives.left === 0)
          throw new ConflictException(
            `انتهت أرواحك، وتعود كلها بعد ${waitLabel(at.lives.backIn)}`,
          );
        stage = at.ahead[0];
      }

      const questions = new StageQuiz(
        stage.juz,
        stage.level,
        stage.round,
      ).build(questionsPerLevel);
      const row: AttemptRow = {
        id: randomUUID(),
        ref: stageRef(stage),
        state: 'OPEN',
        practice,
        questions,
        picks: [],
      };
      await tx.$executeRaw`
        INSERT INTO "stage_attempts" ("id", "student_id", "practice", "ref", "questions")
        VALUES (${row.id}::uuid, ${me.id}, ${practice}, ${row.ref}, ${JSON.stringify(questions)}::jsonb)
        ON CONFLICT ("student_id", "practice") DO UPDATE
          SET "id" = EXCLUDED."id", "ref" = EXCLUDED."ref", "state" = 'OPEN',
              "questions" = EXCLUDED."questions", "picks" = '{}',
              "created_at" = CURRENT_TIMESTAMP`;
      return this.sent(row, stage, at.lives);
    });
  }

  /** An attempt as a phone may see it: no answer before its question. */
  private sent(a: AttemptRow, stage: Stage, lives: Lives) {
    const { score, misses } = judge(
      a.questions.map((q) => q.answer),
      a.picks,
      a.practice,
      lives.left,
    );
    return {
      attempt: a.id,
      ref: a.ref,
      juz: stage.juz,
      level: stage.level,
      round: stage.round,
      practice: a.practice,
      answered: a.picks.length,
      /** How those went, in order. */
      marks: a.picks.map((p, i) => p === a.questions[i].answer),
      score,
      misses,
      lives,
      questions: a.questions.map(({ kind, prompt, quote, options, quran }) => ({
        kind,
        prompt,
        quote,
        options,
        quran,
      })),
    };
  }

  /**
   * Marks one answer. Sent again after a lost connection, it returns what it
   * returned the first time and counts nothing twice.
   */
  async answer(
    viewer: ContestViewer,
    dto: { attempt: string; index: number; pick: number },
  ) {
    const me = await this.me(viewer);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, me.id);
      const rows = await tx.$queryRaw<AttemptRow[]>`
        SELECT "id", "ref", "state", "practice", "questions", "picks"
        FROM "stage_attempts"
        WHERE "id" = ${dto.attempt}::uuid AND "student_id" = ${me.id}`;
      const a = rows[0];
      if (!a) throw new NotFoundException('انتهت هذه المرحلة، ابدأها من جديد');
      const answers = a.questions.map((q) => q.answer);
      const player = await this.player(tx, me.id);
      let lives = this.lives(player);

      const again = dto.index < a.picks.length;
      const picks = again ? a.picks : [...a.picks, dto.pick];
      if (!again) {
        if (a.state !== 'OPEN' || dto.index > a.picks.length)
          throw new ConflictException('انتهت هذه المرحلة، ابدأها من جديد');
        if (!a.practice && lives.left === 0)
          throw new ConflictException(
            `انتهت أرواحك، وتعود كلها بعد ${waitLabel(lives.backIn)}`,
          );
        if (!a.practice && dto.pick !== answers[dto.index])
          lives = await this.hurt(tx, me.id);
      }

      const now = judge(answers, picks, a.practice, lives.left);
      if (!again) {
        await tx.$executeRaw`
          UPDATE "stage_attempts"
          SET "picks" = ${picks}::smallint[], "state" = ${now.state}
          WHERE "id" = ${a.id}::uuid`;
        if (now.state === 'PASSED')
          await this.keep(tx, viewer.userId, a.ref, now.score);
      }
      const state = again ? a.state : now.state;
      return {
        index: dto.index,
        pick: picks[dto.index],
        right: answers[dto.index],
        correct: picks[dto.index] === answers[dto.index],
        answered: picks.length,
        score: now.score,
        misses: now.misses,
        state,
        practice: a.practice,
        lives,
      };
    });
    if (result.state === 'OPEN') return { ...result, road: null };
    return { ...result, road: await this.roadOf(me, viewer.userId) };
  }

  /** One life less, by the database's clock. */
  private async hurt(tx: Tx, studentId: string): Promise<Lives> {
    const max = CONTEST_RULES.lives;
    const hours = CONTEST_RULES.livesBackHours;
    const rows = await tx.$queryRaw<PlayerRow[]>`
      INSERT INTO "stage_players" AS p ("student_id", "lives", "hurt_at")
      VALUES (${studentId}, ${max - 1}::smallint, now())
      ON CONFLICT ("student_id") DO UPDATE
        SET "lives" = GREATEST(
              CASE WHEN p."hurt_at" IS NULL
                     OR p."hurt_at" <= now() - make_interval(hours => ${hours}::int)
                   THEN ${max}::smallint ELSE p."lives" END - 1, 0),
            "hurt_at" = now()
      RETURNING "lives", "hurt_at", "juz", now() AS "now"`;
    return this.lives(rows[0]);
  }

  /** A passed stage, once a day at most; the better score stays. */
  private async keep(tx: Tx, userId: string, ref: string, score: number) {
    await tx.$executeRaw`
      INSERT INTO "hub_activity" ("id", "user_id", "day", "kind", "ref", "value")
      VALUES (${randomUUID()}, ${userId}, ${this.calendar.today()}::date, ${STAGE_KIND}, ${ref}, ${score}::int)
      ON CONFLICT ("user_id", "day", "kind", "ref") DO UPDATE
        SET "value" = GREATEST("hub_activity"."value", EXCLUDED."value"),
            "updated_at" = CURRENT_TIMESTAMP`;
  }

  // ───────────────────────────────────────────────────────────────────────
  // «جزء المسابقة» — an instructor has the last word
  // ───────────────────────────────────────────────────────────────────────

  async juzOf(studentId: string) {
    await this.requireStudent(studentId);
    const [{ passages, prior }, player] = await Promise.all([
      this.record(studentId),
      this.player(this.prisma, studentId),
    ]);
    const auto = reachedJuz(passages, prior);
    return {
      studentId,
      juz: player.juz ?? auto.juz,
      chosen: player.juz,
      auto: auto.juz,
      by: auto.by,
    };
  }

  /** [juz] null: back to what his recitations say. */
  async setJuz(viewer: ContestViewer, studentId: string, juz: number | null) {
    await this.requireStudent(studentId);
    await this.prisma.$executeRaw`
      INSERT INTO "stage_players" ("student_id", "juz", "juz_by")
      VALUES (${studentId}, ${juz}::smallint, ${viewer.userId})
      ON CONFLICT ("student_id") DO UPDATE
        SET "juz" = EXCLUDED."juz", "juz_by" = EXCLUDED."juz_by"`;
    return this.juzOf(studentId);
  }

  private async requireStudent(studentId: string): Promise<void> {
    const s = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: { deletedAt: true },
    });
    if (!s || s.deletedAt) throw new NotFoundException('الطالب غير موجود');
  }
}
