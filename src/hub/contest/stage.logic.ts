import { CONTEST_RULES } from './contest.rules';
import { Held, heldShare } from './reached-juz';
import { levelRange } from './stage-quiz';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * «المراحل» — pure functions, no I/O.
 *
 * Everyone walks one road: a student stands as many stages along it as he
 * has passed, whatever juz they came from, so friends at different ajza' can
 * be seen side by side. What a stage asks about is his own: a quarter of the
 * juz he has reached. Its eight quarters make a round; until he starts the
 * next juz with his instructor another round follows, asking more about the
 * order of the ayat.
 * ═══════════════════════════════════════════════════════════════════════════
 */

const { levelsPerJuz, passScore, questionsPerLevel, lives } = CONTEST_RULES;
const WAIT_MS = CONTEST_RULES.livesBackHours * 3_600_000;

export interface Stage {
  juz: number;
  /** The quarter of it, 1 … 8. */
  level: number;
  round: number;
}

/** 'j16l2', and 'j16l2r3' from the second round on. */
export const stageRef = ({ juz, level, round }: Stage): string =>
  `j${juz}l${level}${round > 1 ? `r${round}` : ''}`;

export const STAGE_REF =
  /^j([1-9]|[12]\d|30)l([1-8])(?:r([2-9]|[1-9]\d{1,2}))?$/;

export function parseRef(ref: string): Stage | null {
  const m = STAGE_REF.exec(ref);
  return m
    ? { juz: Number(m[1]), level: Number(m[2]), round: Number(m[3] ?? 1) }
    : null;
}

/**
 * The quarters of his juz in the order he meets them: those he has recited
 * first. جزء عمّ is memorized from its short surahs, so it is walked from
 * its end.
 */
export function levelOrder(juz: number, held: Held): number[] {
  const all = Array.from({ length: levelsPerJuz }, (_, i) =>
    juz === 30 ? levelsPerJuz - i : i + 1,
  );
  const mine = (l: number) => heldShare(held, ...levelRange(juz, l)) >= 0.5;
  return [...all.filter(mine), ...all.filter((l) => !mine(l))];
}

/** His next stage and those after it in the same round. */
export function stagesAhead(
  juz: number,
  order: readonly number[],
  passed: ReadonlySet<string>,
): Stage[] {
  for (let round = 1; ; round++) {
    const left = order
      .map((level) => ({ juz, level, round }))
      .filter((s) => !passed.has(stageRef(s)));
    if (left.length > 0) return left;
  }
}

// ── Lives ──

export interface Lives {
  left: number;
  max: number;
  /** Seconds until they are all back; 0 when none is missing. */
  backIn: number;
}

/** [now] and [hurtAt] both by the database's clock. */
export function livesAt(
  stored: { lives: number; hurtAt: Date | null } | null,
  now: Date,
): Lives {
  const full = { left: lives, max: lives, backIn: 0 };
  if (!stored?.hurtAt) return full;
  const wait = stored.hurtAt.getTime() + WAIT_MS - now.getTime();
  if (wait <= 0) return full;
  return {
    left: Math.min(Math.max(stored.lives, 0), lives),
    max: lives,
    backIn: Math.ceil(Math.min(wait, WAIT_MS) / 1000),
  };
}

// ── An attempt ──

export type AttemptState = 'OPEN' | 'PASSED' | 'FAILED';

/** Wrong answers a stage forgives. */
export const FORGIVEN = questionsPerLevel - passScore;

/** How an attempt stands after these answers. */
export function judge(
  answers: readonly number[],
  picks: readonly number[],
  practice: boolean,
  livesLeft: number,
): { score: number; misses: number; state: AttemptState } {
  let score = 0;
  picks.forEach((p, i) => (score += p === answers[i] ? 1 : 0));
  const misses = picks.length - score;
  let state: AttemptState = 'OPEN';
  if (picks.length >= answers.length)
    state = score >= passScore ? 'PASSED' : 'FAILED';
  // It cannot be passed any more: going on would only cost him lives.
  else if (!practice && (misses > FORGIVEN || livesLeft <= 0)) state = 'FAILED';
  return { score, misses, state };
}

/** 'ساعتين و10 دقائق' */
export function waitLabel(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const say = (
    n: number,
    one: string,
    two: string,
    few: string,
    many: string,
  ) =>
    n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`;
  const parts = [
    ...(h > 0 ? [say(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')] : []),
    ...(m > 0 ? [say(m, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')] : []),
  ];
  return parts.join(' و');
}
