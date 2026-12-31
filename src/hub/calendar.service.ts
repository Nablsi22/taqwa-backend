import { BadRequestException, Injectable } from '@nestjs/common';
import { ATTENDANCE_RULES } from '../attendance-stats/attendance-stats.rules';
import { localToday } from '../attendance-stats/meeting-days';
import { HubSettings, HubSettingsService } from './hub-settings.service';
import {
  DAMASCUS_AWQAF,
  PRAYER_KEYS,
  PrayerKey,
  PrayerMethod,
  hhmm,
  prayerMinutes,
} from './calendar/prayer-times';
import {
  HijriDate,
  HijriMonthStart,
  addDaysIso,
  HIJRI_MONTHS_AR,
  HijriDay,
  computedStartOfMonth,
  hijriChoices,
  isSacredMonth,
  monthStarts,
  occasionsOf,
  startOfMonth,
  toHijri,
  withHijriDay,
} from './calendar/hijri';

const WEEKDAYS_AR = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

export interface CalendarDay {
  date: string;
  weekday: string;
  hijri: HijriDate | null;
  /** 'HH:MM', Syria's civil time. */
  prayers: Record<PrayerKey, string>;
  /** OFFICIAL = copied from the ministry's timetable; CALCULATED = its method. */
  source: 'OFFICIAL' | 'CALCULATED';
  occasions: string[];
  sacredMonth: boolean;
}

export interface RamadanInfo {
  hijriYear: number;
  /** First day of Ramadan, 'YYYY-MM-DD'. */
  start: string;
  /** Announced in Syria (an admin marked it), not just expected. */
  confirmed: boolean;
  inRamadan: boolean;
  /** Day of Ramadan today (1…30), when in Ramadan. */
  day: number | null;
  /** First day of Shawwal (Eid al-Fitr). */
  eidStart: string | null;
  eidConfirmed: boolean;
}

/**
 * The mosque's calendar: Hijri date, prayer times and the days worth marking,
 * for any range of civil days. Everything a student's phone shows about time
 * comes from here, so a correction reaches every phone without a new app.
 */
@Injectable()
export class CalendarService {
  constructor(private readonly settings: HubSettingsService) {}

  today(): string {
    return localToday(ATTENDANCE_RULES.localTimeZone);
  }

  private method(s: HubSettings): PrayerMethod {
    return { ...DAMASCUS_AWQAF, utcOffsetHours: s.utcOffsetMinutes / 60 };
  }

  private dayOf(
    date: string,
    s: HubSettings,
    starts: readonly HijriMonthStart[],
  ): CalendarDay {
    const [y, m, d] = date.split('-').map(Number);
    const hijri = toHijri(date, starts);
    const official = s.officialTimes[date];
    let prayers: Record<PrayerKey, string>;
    if (official) {
      prayers = { ...official };
    } else {
      const mins = prayerMinutes(y, m, d, this.method(s));
      prayers = {} as Record<PrayerKey, string>;
      for (const k of PRAYER_KEYS) {
        prayers[k] = hhmm(mins[k] + (s.prayerAdjustMinutes[k] ?? 0));
      }
    }
    const weekday = WEEKDAYS_AR[new Date(`${date}T00:00:00Z`).getUTCDay()];
    return {
      date,
      weekday,
      hijri,
      prayers,
      source: official ? 'OFFICIAL' : 'CALCULATED',
      occasions: hijri ? occasionsOf(hijri) : [],
      sacredMonth: hijri ? isSacredMonth(hijri.month) : false,
    };
  }

  /** `days` civil days from `from` (default: today), at most 62. */
  async range(from: string | undefined, days: number) {
    const start = from ?? this.today();
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
      Number.isNaN(Date.parse(`${start}T00:00:00Z`))
    ) {
      throw new BadRequestException('التاريخ يجب أن يكون بصيغة YYYY-MM-DD');
    }
    if (!Number.isInteger(days) || days < 1 || days > 62) {
      throw new BadRequestException('عدد الأيام بين 1 و 62');
    }
    const s = await this.settings.get();
    const starts = monthStarts(s.hijriOverrides);
    const list: CalendarDay[] = [];
    for (let i = 0; i < days; i++)
      list.push(this.dayOf(addDaysIso(start, i), s, starts));

    return {
      today: this.today(),
      timeZone: ATTENDANCE_RULES.localTimeZone,
      utcOffsetMinutes: s.utcOffsetMinutes,
      method: {
        name: 'ميقات رابطة العالم الإسلامي — المعتمد من وزارة الأوقاف السورية',
        fajr: 'الفجر: الشمس 18° تحت الأفق',
        isha: 'العشاء: الشمس 17° تحت الأفق',
        asr: 'العصر: ظل الشيء مثله بعد ظل الزوال',
        place: 'دمشق',
      },
      ramadan: this.ramadan(this.today(), starts),
      days: list,
    };
  }

  /** The Ramadan the countdown points at (this one, or the next). */
  ramadan(
    today: string,
    starts: readonly HijriMonthStart[],
  ): RamadanInfo | null {
    const h = toHijri(today, starts);
    if (!h) return null;
    const year = h.month > 9 ? h.year + 1 : h.year;
    const r = startOfMonth(year, 9, starts);
    if (!r) return null;
    const eid = startOfMonth(year, 10, starts);
    const inRamadan = h.month === 9;
    return {
      hijriYear: year,
      start: r.start,
      confirmed: !!r.confirmed,
      inRamadan,
      day: inRamadan ? h.day : null,
      eidStart: eid?.start ?? null,
      eidConfirmed: !!eid?.confirmed,
    };
  }

  /** «التاريخ الهجري» for the admin: today, and the dates it could be. */
  async hijriToday() {
    const s = await this.settings.get();
    const today = this.today();
    return {
      today,
      hijri: toHijri(today, monthStarts(s.hijriOverrides)),
      hijriUmmAlQura: toHijri(today, monthStarts()),
      choices: hijriChoices(today).map((c) => ({
        ...c,
        monthName: HIJRI_MONTHS_AR[c.month - 1],
      })),
    };
  }

  /**
   * The admin says what a day is. [date] is the day he was looking at: a
   * screen opened before midnight still corrects the day it showed.
   */
  async setHijriDay(date: string, said: HijriDay, userId: string) {
    const today = this.today();
    if (date !== today && addDaysIso(date, 1) !== today) {
      throw new BadRequestException('تغيّر اليوم، أعد فتح الصفحة');
    }
    await this.settings.patch((now) => {
      const hijriOverrides = withHijriDay(now.hijriOverrides, date, said);
      if (!hijriOverrides) {
        throw new BadRequestException(
          'هذا التاريخ بعيد عن الحساب الفلكي أكثر من ثلاثة أيام',
        );
      }
      return { hijriOverrides };
    }, userId);
    return this.hijriToday();
  }

  /** For the admin's settings screen: what today looks like, and why. */
  async preview() {
    const s = await this.settings.get();
    const starts = monthStarts(s.hijriOverrides);
    const today = this.today();
    const h = toHijri(today, starts);
    const plain = toHijri(today, monthStarts());
    return {
      today,
      hijri: h,
      hijriUmmAlQura: plain,
      currentMonthComputedStart: h
        ? computedStartOfMonth(h.year, h.month)
        : null,
      ramadan: this.ramadan(today, starts),
      day: this.dayOf(today, s, starts),
    };
  }
}
