/**
 * ═══════════════════════════════════════════════════════════════════════════
 * «بيت الطالب» — the student's home page: the mosque's day (prayer times,
 * Hijri date, Ramadan), who is in the app, a greeting between students, the
 * day's challenge, the mosque's shared tasbih and the daily quiz.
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
  /** One tasbih report is at most this much (a phone sends every few seconds). */
  dhikrMaxPerReport: 1000,
  /** …and one student's day at most this much. */
  dhikrMaxPerDay: 50_000,
  /** Names listed in «فرسان الفجر اليوم». */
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
  QUIZ: 'جرّب مسابقة اليوم، وأرني نتيجتك!',
};

export type ChallengeAction =
  | 'AZKAR_MORNING'
  | 'AZKAR_EVENING'
  | 'TASBIH'
  | 'QURAN'
  | 'HIZB'
  | 'FAJR'
  | 'FRIENDS'
  | 'NONE';

export interface Challenge {
  code: string;
  title: string;
  hint: string;
  /** Where the app's button takes the student. */
  action: ChallengeAction;
}

/**
 * «تحدّي اليوم» — one a day, in turn, the same for every student. Good deeds
 * only; each is a plain instruction with nothing to cite.
 */
export const DAILY_CHALLENGES: readonly Challenge[] = [
  {
    code: 'MORNING_AZKAR',
    title: 'اقرأ أذكار الصباح كاملة',
    hint: 'من صفحة الأذكار في التطبيق',
    action: 'AZKAR_MORNING',
  },
  {
    code: 'TASBIH_100',
    title: 'سبّح الله مئة تسبيحة',
    hint: 'استعمل عدّاد التسبيح، وتُضاف تسبيحاتك إلى ورد المسجد',
    action: 'TASBIH',
  },
  {
    code: 'QURAN_PAGE',
    title: 'اقرأ صفحة من القرآن الكريم',
    hint: 'من المصحف في التطبيق أو من مصحفك',
    action: 'QURAN',
  },
  {
    code: 'FAJR_MASJID',
    title: 'صلِّ الفجر في المسجد',
    hint: 'وكن من فرسان الفجر',
    action: 'FAJR',
  },
  {
    code: 'REVIEW',
    title: 'راجع آخر ما حفظته من القرآن',
    hint: 'اقرأه غيباً ثم تأكّد من المصحف',
    action: 'QURAN',
  },
  {
    code: 'SALAWAT',
    title: 'صلِّ على النبي ﷺ عشر مرات',
    hint: 'اللهم صلِّ وسلّم على نبينا محمد',
    action: 'TASBIH',
  },
  {
    code: 'PARENTS',
    title: 'ساعد والديك في عمل من أعمال البيت',
    hint: 'دون أن يطلبا منك',
    action: 'NONE',
  },
  {
    code: 'HIZB',
    title: 'اقرأ حزب الإمام النووي',
    hint: 'من صفحة الحزب في التطبيق',
    action: 'HIZB',
  },
  {
    code: 'EVENING_AZKAR',
    title: 'اقرأ أذكار المساء كاملة',
    hint: 'من صفحة الأذكار في التطبيق',
    action: 'AZKAR_EVENING',
  },
  {
    code: 'SALAM_3',
    title: 'ألقِ السلام على ثلاثة من إخوتك في المسجد',
    hint: 'في المسجد أو من صفحة «إخوتي في المسجد»',
    action: 'FRIENDS',
  },
  {
    code: 'SADAQA',
    title: 'تصدّق ولو بشيء يسير',
    hint: 'ولو بابتسامة أو كلمة طيبة',
    action: 'NONE',
  },
  {
    code: 'DARS',
    title: 'احضر درساً أو حلقة في المسجد',
    hint: 'واجلس في الصف الأول',
    action: 'NONE',
  },
  {
    code: 'TASBIH_TAHMID',
    title: 'قل «سبحان الله وبحمده، سبحان الله العظيم» عشر مرات',
    hint: 'بالعدّاد أو على أصابعك',
    action: 'TASBIH',
  },
  {
    code: 'MULK',
    title: 'اقرأ سورة الملك قبل النوم',
    hint: 'من المصحف في التطبيق أو من مصحفك',
    action: 'QURAN',
  },
];

/** The day's challenge: day number since 1970 (Damascus), in turn. */
export function challengeOf(day: string): Challenge {
  const n = Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const i =
    ((n % DAILY_CHALLENGES.length) + DAILY_CHALLENGES.length) %
    DAILY_CHALLENGES.length;
  return DAILY_CHALLENGES[i];
}
