/**
 * ═══════════════════════════════════════════════════════════════════════════
 * Hijri dates — Umm al-Qura month starts, corrected by the mosque's admin.
 *
 * Syria begins its months by sighting (the National Moon-Sighting Committee,
 * presidential decree 36 of 2026), so a computed calendar can be a day off:
 * Ramadan 1447 began in Syria on Thursday 19 Feb 2026 while Umm al-Qura had
 * Wednesday 18 Feb. The table below is only the starting point; an admin
 * override for a month (from «إعدادات التقويم») always wins.
 *
 * The admin says «اليوم هو كذا» (withHijriDay) and the month's start follows.
 *
 * Table: the first day of every month, 1440–1460 AH, Umm al-Qura calendar
 * (King Abdulaziz City for Science and Technology), generated from the
 * `hijri-converter` reference data and checked day by day for 2019–2038.
 * Pure functions, no I/O. Days are 'YYYY-MM-DD' civil dates.
 * ═══════════════════════════════════════════════════════════════════════════
 */

export const HIJRI_MONTHS_AR: readonly string[] = [
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

/** First day of each month (index 0 = محرم), per Umm al-Qura. */
const UMM_AL_QURA: Record<number, readonly string[]> = {
  1440: [
    '2018-09-11',
    '2018-10-10',
    '2018-11-09',
    '2018-12-08',
    '2019-01-07',
    '2019-02-06',
    '2019-03-08',
    '2019-04-06',
    '2019-05-06',
    '2019-06-04',
    '2019-07-04',
    '2019-08-02',
  ],
  1441: [
    '2019-08-31',
    '2019-09-30',
    '2019-10-29',
    '2019-11-28',
    '2019-12-27',
    '2020-01-26',
    '2020-02-25',
    '2020-03-25',
    '2020-04-24',
    '2020-05-24',
    '2020-06-22',
    '2020-07-22',
  ],
  1442: [
    '2020-08-20',
    '2020-09-18',
    '2020-10-18',
    '2020-11-16',
    '2020-12-16',
    '2021-01-14',
    '2021-02-13',
    '2021-03-14',
    '2021-04-13',
    '2021-05-13',
    '2021-06-11',
    '2021-07-11',
  ],
  1443: [
    '2021-08-09',
    '2021-09-08',
    '2021-10-07',
    '2021-11-06',
    '2021-12-05',
    '2022-01-04',
    '2022-02-02',
    '2022-03-04',
    '2022-04-02',
    '2022-05-02',
    '2022-05-31',
    '2022-06-30',
  ],
  1444: [
    '2022-07-30',
    '2022-08-28',
    '2022-09-27',
    '2022-10-26',
    '2022-11-25',
    '2022-12-25',
    '2023-01-23',
    '2023-02-21',
    '2023-03-23',
    '2023-04-21',
    '2023-05-21',
    '2023-06-19',
  ],
  1445: [
    '2023-07-19',
    '2023-08-17',
    '2023-09-16',
    '2023-10-16',
    '2023-11-15',
    '2023-12-14',
    '2024-01-13',
    '2024-02-11',
    '2024-03-11',
    '2024-04-10',
    '2024-05-09',
    '2024-06-07',
  ],
  1446: [
    '2024-07-07',
    '2024-08-05',
    '2024-09-04',
    '2024-10-04',
    '2024-11-03',
    '2024-12-02',
    '2025-01-01',
    '2025-01-31',
    '2025-03-01',
    '2025-03-30',
    '2025-04-29',
    '2025-05-28',
  ],
  1447: [
    '2025-06-26',
    '2025-07-26',
    '2025-08-24',
    '2025-09-23',
    '2025-10-23',
    '2025-11-22',
    '2025-12-21',
    '2026-01-20',
    '2026-02-18',
    '2026-03-20',
    '2026-04-18',
    '2026-05-18',
  ],
  1448: [
    '2026-06-16',
    '2026-07-15',
    '2026-08-14',
    '2026-09-12',
    '2026-10-12',
    '2026-11-11',
    '2026-12-10',
    '2027-01-09',
    '2027-02-08',
    '2027-03-09',
    '2027-04-08',
    '2027-05-07',
  ],
  1449: [
    '2027-06-06',
    '2027-07-05',
    '2027-08-03',
    '2027-09-02',
    '2027-10-01',
    '2027-10-31',
    '2027-11-29',
    '2027-12-29',
    '2028-01-28',
    '2028-02-26',
    '2028-03-27',
    '2028-04-26',
  ],
  1450: [
    '2028-05-25',
    '2028-06-24',
    '2028-07-23',
    '2028-08-22',
    '2028-09-20',
    '2028-10-19',
    '2028-11-18',
    '2028-12-17',
    '2029-01-16',
    '2029-02-14',
    '2029-03-16',
    '2029-04-15',
  ],
  1451: [
    '2029-05-14',
    '2029-06-13',
    '2029-07-13',
    '2029-08-11',
    '2029-09-10',
    '2029-10-09',
    '2029-11-07',
    '2029-12-07',
    '2030-01-05',
    '2030-02-04',
    '2030-03-05',
    '2030-04-04',
  ],
  1452: [
    '2030-05-03',
    '2030-06-02',
    '2030-07-02',
    '2030-08-01',
    '2030-08-30',
    '2030-09-29',
    '2030-10-28',
    '2030-11-26',
    '2030-12-26',
    '2031-01-24',
    '2031-02-23',
    '2031-03-24',
  ],
  1453: [
    '2031-04-23',
    '2031-05-22',
    '2031-06-21',
    '2031-07-21',
    '2031-08-20',
    '2031-09-18',
    '2031-10-17',
    '2031-11-16',
    '2031-12-15',
    '2032-01-14',
    '2032-02-12',
    '2032-03-13',
  ],
  1454: [
    '2032-04-11',
    '2032-05-10',
    '2032-06-09',
    '2032-07-09',
    '2032-08-08',
    '2032-09-06',
    '2032-10-06',
    '2032-11-04',
    '2032-12-04',
    '2033-01-02',
    '2033-02-01',
    '2033-03-02',
  ],
  1455: [
    '2033-04-01',
    '2033-04-30',
    '2033-05-29',
    '2033-06-28',
    '2033-07-28',
    '2033-08-26',
    '2033-09-25',
    '2033-10-24',
    '2033-11-23',
    '2033-12-23',
    '2034-01-21',
    '2034-02-20',
  ],
  1456: [
    '2034-03-21',
    '2034-04-20',
    '2034-05-19',
    '2034-06-17',
    '2034-07-17',
    '2034-08-15',
    '2034-09-14',
    '2034-10-13',
    '2034-11-12',
    '2034-12-12',
    '2035-01-11',
    '2035-02-09',
  ],
  1457: [
    '2035-03-11',
    '2035-04-09',
    '2035-05-09',
    '2035-06-07',
    '2035-07-06',
    '2035-08-05',
    '2035-09-03',
    '2035-10-02',
    '2035-11-01',
    '2035-12-01',
    '2035-12-30',
    '2036-01-29',
  ],
  1458: [
    '2036-02-28',
    '2036-03-29',
    '2036-04-27',
    '2036-05-27',
    '2036-06-25',
    '2036-07-24',
    '2036-08-23',
    '2036-09-21',
    '2036-10-20',
    '2036-11-19',
    '2036-12-19',
    '2037-01-17',
  ],
  1459: [
    '2037-02-16',
    '2037-03-18',
    '2037-04-17',
    '2037-05-16',
    '2037-06-15',
    '2037-07-14',
    '2037-08-12',
    '2037-09-11',
    '2037-10-10',
    '2037-11-08',
    '2037-12-08',
    '2038-01-07',
  ],
  1460: [
    '2038-02-05',
    '2038-03-07',
    '2038-04-06',
    '2038-05-05',
    '2038-06-04',
    '2038-07-03',
    '2038-08-02',
    '2038-08-31',
    '2038-09-30',
    '2038-10-29',
    '2038-11-27',
    '2038-12-27',
  ],
};
/** The day after ذو الحجة 1460. */
const TABLE_END = '2039-01-26';
export const TABLE_FIRST_YEAR = 1440;
export const TABLE_LAST_YEAR = 1460;

export interface HijriMonthStart {
  year: number;
  /** 1–12. */
  month: number;
  /** 'YYYY-MM-DD'. */
  start: string;
  /** Announced officially (Syria) — not just computed. */
  confirmed?: boolean;
}

export interface HijriDate {
  year: number;
  month: number;
  day: number;
  monthName: string;
  /** The month's start came from an admin override. */
  adjusted: boolean;
  /** …and that override was marked as officially announced. */
  confirmed: boolean;
}

function dayNumber(iso: string): number {
  return Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
}

export function isoFromDayNumber(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

export function addDaysIso(iso: string, delta: number): string {
  return isoFromDayNumber(dayNumber(iso) + delta);
}

/** Months counted in one line, so neighbours differ by 1 across years. */
const monthIndex = (m: { year: number; month: number }) =>
  m.year * 12 + m.month - 1;

/** The furthest a sighting may move a month from its computed start. */
export const MAX_SHIFT_DAYS = 3;

const shiftOf = (start: string, base: string) =>
  Math.abs(dayNumber(start) - dayNumber(base));

/**
 * Every month start known to the table, with overrides applied, in order.
 * An override must stay within 3 days of the computed start (anything else
 * is a typing mistake and is ignored).
 *
 * A Hijri month has 29 or 30 days. When a corrected start would make the
 * month beside it longer or shorter than that, the neighbour that nobody
 * corrected moves with it, only as far as it must.
 */
export function monthStarts(
  overrides: readonly HijriMonthStart[] = [],
): HijriMonthStart[] {
  const list: HijriMonthStart[] = [];
  const at = new Map<number, number>();
  for (let y = TABLE_FIRST_YEAR; y <= TABLE_LAST_YEAR; y++) {
    UMM_AL_QURA[y].forEach((start, i) => {
      at.set(monthIndex({ year: y, month: i + 1 }), list.length);
      list.push({ year: y, month: i + 1, start });
    });
  }
  const said = new Set<number>();
  for (const o of overrides) {
    const i = at.get(monthIndex(o));
    if (i === undefined || o.month < 1 || o.month > 12) continue;
    const base = UMM_AL_QURA[o.year][o.month - 1];
    if (shiftOf(o.start, base) > MAX_SHIFT_DAYS) continue;
    said.add(i);
    list[i] = {
      year: o.year,
      month: o.month,
      start: o.start,
      confirmed: !!o.confirmed,
    };
  }
  // One pass forward, then one back: the second only narrows the first.
  const settle = (i: number, from: number, to: number): boolean => {
    const n = dayNumber(list[i].start);
    const fit = Math.min(Math.max(n, from), to);
    if (fit === n) return false;
    list[i] = { ...list[i], start: isoFromDayNumber(fit) };
    return true;
  };
  for (const i of [...said].sort((a, b) => a - b)) {
    for (let j = i + 1; j < list.length && !said.has(j); j++) {
      const before = dayNumber(list[j - 1].start);
      if (!settle(j, before + 29, before + 30)) break;
    }
  }
  for (const i of [...said].sort((a, b) => b - a)) {
    for (let j = i - 1; j >= 0 && !said.has(j); j--) {
      const after = dayNumber(list[j + 1].start);
      if (!settle(j, after - 30, after - 29)) break;
    }
  }
  return list;
}

export interface HijriDay {
  year: number;
  month: number;
  /** 1–30. */
  day: number;
}

/**
 * The Hijri dates a civil day can carry: up to three days either side of
 * Umm al-Qura, in order. Around the end of a month both «30» and «1» are
 * there — which of them it is, is what the sighting decides.
 */
export function hijriChoices(iso: string): HijriDay[] {
  const t = dayNumber(iso);
  const all = monthStarts();
  const out: HijriDay[] = [];
  all.forEach((m, i) => {
    const base = dayNumber(m.start);
    for (let day = 1; day <= 30; day++) {
      if (Math.abs(t - (day - 1) - base) > MAX_SHIFT_DAYS) continue;
      // «30» also says that the next month begins the day after.
      const next = all[i + 1];
      if (
        day === 30 &&
        next &&
        Math.abs(t + 1 - dayNumber(next.start)) > MAX_SHIFT_DAYS
      )
        continue;
      out.push({ year: m.year, month: m.month, day });
    }
  });
  return out;
}

/**
 * «اليوم هو 21 رجب» — the overrides after an admin says what a civil day is.
 * What he says wins: an older correction that cannot stand beside it (a month
 * of 28 or 31 days) is dropped. Null when the date is not one of
 * [hijriChoices].
 */
export function withHijriDay(
  overrides: readonly HijriMonthStart[],
  iso: string,
  said: HijriDay,
): HijriMonthStart[] | null {
  const possible = hijriChoices(iso).some(
    (c) => c.year === said.year && c.month === said.month && c.day === said.day,
  );
  if (!possible) return null;

  const { year, month } = said;
  const anchors: HijriMonthStart[] = [
    { year, month, start: addDaysIso(iso, 1 - said.day), confirmed: true },
  ];
  if (said.day === 30) {
    anchors.push({
      year: month === 12 ? year + 1 : year,
      month: month === 12 ? 1 : month + 1,
      start: addDaysIso(iso, 1),
      confirmed: true,
    });
  }
  const stands = (o: HijriMonthStart) =>
    anchors.every((a) => {
      const months = Math.abs(monthIndex(o) - monthIndex(a));
      const days =
        (dayNumber(o.start) - dayNumber(a.start)) *
        Math.sign(monthIndex(o) - monthIndex(a));
      return months > 0 && days >= 29 * months && days <= 30 * months;
    });
  return [...overrides.filter(stands), ...anchors].sort(
    (a, b) => monthIndex(a) - monthIndex(b),
  );
}

/** Hijri date of a civil day, or null outside 1440–1460 AH. */
export function toHijri(
  iso: string,
  starts: readonly HijriMonthStart[],
): HijriDate | null {
  const n = dayNumber(iso);
  if (
    n >= dayNumber(TABLE_END) ||
    starts.length === 0 ||
    n < dayNumber(starts[0].start)
  ) {
    return null;
  }
  // Binary search for the last start ≤ n.
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (dayNumber(starts[mid].start) <= n) lo = mid;
    else hi = mid - 1;
  }
  const s = starts[lo];
  const base = UMM_AL_QURA[s.year]?.[s.month - 1];
  return {
    year: s.year,
    month: s.month,
    day: n - dayNumber(s.start) + 1,
    monthName: HIJRI_MONTHS_AR[s.month - 1],
    adjusted: base !== undefined && base !== s.start,
    confirmed: !!s.confirmed,
  };
}

/** The civil day a Hijri month begins on, or null outside the table. */
export function startOfMonth(
  year: number,
  month: number,
  starts: readonly HijriMonthStart[],
): HijriMonthStart | null {
  return starts.find((s) => s.year === year && s.month === month) ?? null;
}

/** Umm al-Qura's own start for a month (no overrides). */
export function computedStartOfMonth(
  year: number,
  month: number,
): string | null {
  return UMM_AL_QURA[year]?.[month - 1] ?? null;
}

/**
 * Days worth marking, by Hijri date only — each is defined by the date itself
 * (no disputed anniversaries).
 */
export function occasionsOf(h: HijriDate): string[] {
  const out: string[] = [];
  const { month: m, day: d } = h;
  if (m === 1 && d === 1) out.push('رأس السنة الهجرية');
  if (m === 1 && d === 10) out.push('يوم عاشوراء');
  if (m === 9 && d === 1) out.push('أول أيام رمضان');
  if (m === 9 && d === 21) out.push('بداية العشر الأواخر');
  if (m === 10 && d === 1) out.push('عيد الفطر');
  if (m === 12 && d >= 1 && d <= 8) out.push('العشر الأوائل من ذي الحجة');
  if (m === 12 && d === 9) out.push('يوم عرفة');
  if (m === 12 && d === 10) out.push('عيد الأضحى');
  if (m === 12 && d >= 11 && d <= 13) out.push('أيام التشريق');
  if (d >= 13 && d <= 15 && !(m === 12 && d === 13))
    out.push('من الأيام البيض');
  return out;
}

/** The four sacred months: محرم، رجب، ذو القعدة، ذو الحجة. */
export function isSacredMonth(month: number): boolean {
  return month === 1 || month === 7 || month === 11 || month === 12;
}
