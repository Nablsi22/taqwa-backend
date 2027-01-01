/**
 * ═══════════════════════════════════════════════════════════════════════════
 * «بيت الطالب» — the student's home page: the mosque's day (prayer times,
 * Hijri date, Ramadan), who is in the app, a greeting between students and
 * «صلوات المسجد»: the salawat all the students say together in a day.
 *
 * None of it earns or deducts points. Students talk to each other only in
 * the fixed phrases below — there is no free text anywhere — so nothing can
 * be written to a child that the mosque has not chosen.
 * ═══════════════════════════════════════════════════════════════════════════
 */

export const HUB_RULES = {
  /** A student counts as «في التطبيق الآن» for this long after his last beat. */
  onlineWindowMs: 120_000,
  /** Greetings one student may send in a day (Damascus calendar). */
  salamPerDay: 40,
  /** …and to the same classmate. */
  salamPerRecipientPerDay: 5,
  /** Only the first greeting from a classmate in a day rings his phone. */
  pushFirstSalamOnly: true,
  /** How long the inbox looks back. */
  inboxDays: 30,
  inboxLimit: 60,
  /** One student's salawat in a day, at most: no one fills the day alone. */
  dhikrMaxPerDay: 10_000,
  /**
   * One report adds at most this much, and no more than hands could have
   * tapped since the last one: [dhikrBurst] and [dhikrPerSecond] for each
   * second between them. What is over stays on the phone for the next one.
   */
  dhikrMaxPerReport: 500,
  dhikrBurst: 40,
  dhikrPerSecond: 10,
  /** Phones (or reinstalls) one student may count on in a day. */
  dhikrStreamsPerDay: 24,
  /** Names an instructor sees in «فرسان الفجر اليوم». */
  fajrNamesLimit: 60,
  quizBoardLimit: 10,
} as const;

/** The only things a student can send another. */
export const SALAM_MESSAGES: Readonly<Record<string, string>> = {
  SALAM: 'السلام عليكم ورحمة الله وبركاته',
  REPLY: 'وعليكم السلام ورحمة الله وبركاته',
  JAZAK: 'جزاك الله خيراً',
  BARAK: 'بارك الله فيك',
  FAJR: 'نلتقي في صلاة الفجر إن شاء الله',
  DUA: 'لا تنسني من دعائك',
  TAQABBAL: 'تقبّل الله منا ومنك',
  QUIZ: 'هيّا نتنافس في حفظ كتاب الله',
};
