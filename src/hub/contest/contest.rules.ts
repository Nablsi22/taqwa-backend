/**
 * ═══════════════════════════════════════════════════════════════════════════
 * «المسابقة القرآنية الكبرى» — the rules agreed for the mosque, in one place.
 *
 *   • A separate counter that starts at zero on the contest's first day. No
 *     student's balance or earlier recitation is touched.
 *   • Any recitation from that day on counts, whatever the weekday (some
 *     students recite after Fajr). Its points go to the student's balance as
 *     always, and the same points count in the contest.
 *   • Only «جيد جداً» and «جيد» count. A repeat («إعادة») has no part in it,
 *     and an ayah counts once: reciting the same passage again in the contest
 *     adds nothing to it (the balance keeps its usual points).
 *   • «نار الحماسة» is Saturday's alone. Coming keeps it burning, an absence
 *     puts it out, «غائب بعذر» and a Saturday with no record leave it as it is.
 *   • «حماسة الفجر» counts Fajr prayers in the mosque on consecutive days.
 *   • «المراحل» ask each student from the juz he has reached (reached-juz.ts)
 *     and from no other. Every wrong answer costs one of his five lives; they
 *     all come back five hours after the last one lost, by the database's
 *     clock. The questions and the marking are the server's (stage-quiz.ts).
 *
 * Nothing here writes a point: every number is read from the recitations,
 * attendance and points already recorded.
 * ═══════════════════════════════════════════════════════════════════════════
 */
export const CONTEST_RULES = {
  /** Recitation ratings that count. */
  countedRatings: ['VERY_GOOD', 'GOOD'] as const,
  /** ISO weekday of «نار الحماسة»: Saturday. */
  streakDow: 6,
  /** The feed on the contest's page. */
  feedLimit: 40,
  /** Fajr ranking: names listed, at most (everyone, in practice). */
  fajrListLimit: 2000,
  /** How far back Fajr records are read. */
  fajrDaysBack: 400,
  /** Standings are recomputed at most this often. */
  cacheMs: 20_000,
  /** Stages: levels in a juz (its eight quarters) and the score that passes. */
  levelsPerJuz: 8,
  questionsPerLevel: 10,
  passScore: 8,
  /** «الأرواح»: one lost with each wrong answer… */
  lives: 5,
  /** …and all back this long after the last one lost. */
  livesBackHours: 5,
  /** Fellow students sent with the road, at most: his حلقة, then the nearest. */
  roadFriends: 150,
} as const;

/** hub_activity.kind of a passed stage. */
export const STAGE_KIND = 'STAGE';

/** «المراتب» — by pages memorised in the contest. */
export const CONTEST_TIERS: readonly { name: string; pages: number }[] = [
  { name: 'ناشئ', pages: 0 },
  { name: 'مُثابر', pages: 10 },
  { name: 'سبّاق', pages: 25 },
  { name: 'مُتقن', pages: 45 },
  { name: 'فارس القرآن', pages: 80 },
];

/**
 * First ayah of each juz, [surah, ayah] — Madinah mushaf, Hafs. Taken from
 * the quran-meta tables and checked against the quarter marks (۞) printed in
 * the mushaf's own text.
 */
export const JUZ_STARTS: readonly (readonly [number, number])[] = [
  [1, 1],
  [2, 142],
  [2, 253],
  [3, 93],
  [4, 24],
  [4, 148],
  [5, 82],
  [6, 111],
  [7, 88],
  [8, 41],
  [9, 93],
  [11, 6],
  [12, 53],
  [15, 1],
  [17, 1],
  [18, 75],
  [21, 1],
  [23, 1],
  [25, 21],
  [27, 56],
  [29, 46],
  [33, 31],
  [36, 28],
  [39, 32],
  [41, 47],
  [46, 1],
  [51, 31],
  [58, 1],
  [67, 1],
  [78, 1],
];
