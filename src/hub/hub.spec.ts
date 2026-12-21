/* eslint-disable @typescript-eslint/no-unsafe-argument --
   Hand-rolled doubles are untyped by design. */
import { BadRequestException } from '@nestjs/common';
import {
  DAMASCUS_AWQAF,
  PRAYER_KEYS,
  hhmm,
  prayerMinutes,
} from './calendar/prayer-times';
import {
  computedStartOfMonth,
  monthStarts,
  occasionsOf,
  toHijri,
} from './calendar/hijri';
import { CalendarService } from './calendar.service';
import {
  DEFAULT_HUB_SETTINGS,
  HubSettings,
  HubSettingsService,
} from './hub-settings.service';
import { DAILY_CHALLENGES, SALAM_MESSAGES, challengeOf } from './hub.rules';

// ═══════════════════════════════════════════════════════════════════════════
// «بيت الطالب» — what is being protected:
//   • Damascus prayer times match the Ministry of Awqaf's own timetable;
//   • the Hijri date follows Umm al-Qura until an admin records Syria's
//     sighting, and a mistyped correction can never move a month far;
//   • admin settings are checked field by field before they are saved.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Ministry of Awqaf, Damascus imsakiya for Ramadan 1447 (19 Feb – 19 Mar
 * 2026), published on the ministry's channel t.me/SyMOfE (post 6578).
 * Rows 2026-02-21 and 2026-02-22 repeat the day before (row 21 is identical
 * to row 20 in all six times), so they are kept out of the exact check.
 */
const OFFICIAL_RAMADAN_1447 = `
2026-02-19,05:52,07:14,12:49,15:58,18:25,19:42
2026-02-20,05:51,07:13,12:49,15:59,18:26,19:43
2026-02-21,05:51,07:13,12:49,15:59,18:26,19:43
2026-02-22,05:50,07:12,12:49,15:59,18:27,19:43
2026-02-23,05:47,07:10,12:49,16:00,18:29,19:45
2026-02-24,05:46,07:09,12:48,16:01,18:30,19:46
2026-02-25,05:45,07:08,12:48,16:01,18:30,19:47
2026-02-26,05:44,07:06,12:48,16:02,18:31,19:47
2026-02-27,05:43,07:05,12:48,16:02,18:32,19:48
2026-02-28,05:42,07:04,12:48,16:03,18:33,19:49
2026-03-01,05:41,07:03,12:48,16:03,18:34,19:50
2026-03-02,05:39,07:02,12:47,16:04,18:35,19:51
2026-03-03,05:38,07:00,12:47,16:04,18:35,19:51
2026-03-04,05:37,06:59,12:47,16:05,18:36,19:52
2026-03-05,05:36,06:58,12:47,16:05,18:37,19:53
2026-03-06,05:34,06:57,12:47,16:06,18:38,19:54
2026-03-07,05:33,06:55,12:46,16:06,18:39,19:55
2026-03-08,05:32,06:54,12:46,16:06,18:40,19:55
2026-03-09,05:31,06:53,12:46,16:07,18:40,19:56
2026-03-10,05:29,06:52,12:46,16:07,18:41,19:57
2026-03-11,05:28,06:50,12:45,16:08,18:42,19:58
2026-03-12,05:27,06:49,12:45,16:08,18:43,19:59
2026-03-13,05:25,06:48,12:45,16:08,18:43,19:59
2026-03-14,05:24,06:46,12:44,16:08,18:44,20:00
2026-03-15,05:22,06:45,12:44,16:09,18:45,20:01
2026-03-16,05:21,06:44,12:44,16:09,18:46,20:02
2026-03-17,05:20,06:42,12:44,16:09,18:46,20:03
2026-03-18,05:18,06:41,12:43,16:10,18:47,20:04
2026-03-19,05:17,06:40,12:43,16:10,18:48,20:04`
  .trim()
  .split('\n')
  .map((line) => line.split(','));

const REPEATED_ROWS = new Set(['2026-02-21', '2026-02-22']);

function settingsDouble(over: Partial<HubSettings> = {}) {
  const value: HubSettings = { ...DEFAULT_HUB_SETTINGS, ...over };
  return {
    get: jest.fn().mockResolvedValue(value),
  } as unknown as HubSettingsService;
}

describe('Damascus prayer times (Ministry of Awqaf method)', () => {
  it('matches the ministry timetable to the minute, ±1 at most', () => {
    let exact = 0;
    let compared = 0;
    for (const [date, ...official] of OFFICIAL_RAMADAN_1447) {
      if (REPEATED_ROWS.has(date)) continue;
      const [y, m, d] = date.split('-').map(Number);
      const mins = prayerMinutes(y, m, d, DAMASCUS_AWQAF);
      PRAYER_KEYS.forEach((k, i) => {
        const [h, mm] = official[i].split(':').map(Number);
        const diff = mins[k] - (h * 60 + mm);
        compared++;
        if (diff === 0) exact++;
        expect(Math.abs(diff)).toBeLessThanOrEqual(1);
      });
    }
    expect(compared).toBe(162);
    expect(exact).toBeGreaterThanOrEqual(160);
  });

  it('keeps the prayers in order all year', () => {
    for (let doy = 0; doy < 366; doy++) {
      const date = new Date(Date.UTC(2027, 0, 1 + doy));
      const mins = prayerMinutes(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
        DAMASCUS_AWQAF,
      );
      for (let i = 1; i < PRAYER_KEYS.length; i++) {
        expect(mins[PRAYER_KEYS[i]]).toBeGreaterThan(mins[PRAYER_KEYS[i - 1]]);
      }
    }
  });

  it('formats minutes as HH:MM', () => {
    expect(hhmm(5 * 60 + 7)).toBe('05:07');
    expect(hhmm(20 * 60 + 4)).toBe('20:04');
  });
});

describe('Hijri calendar', () => {
  it('follows Umm al-Qura with no correction', () => {
    const h = toHijri('2026-12-21', monthStarts());
    expect(h).toMatchObject({
      year: 1448,
      month: 7,
      day: 12,
      monthName: 'رجب',
    });
    expect(h?.adjusted).toBe(false);
    expect(computedStartOfMonth(1448, 9)).toBe('2027-02-08');
  });

  it("applies Syria's sighting when an admin records it", () => {
    const starts = monthStarts([
      { year: 1447, month: 9, start: '2026-02-19', confirmed: true },
      { year: 1448, month: 7, start: '2026-12-11', confirmed: true },
    ]);
    expect(toHijri('2026-02-19', starts)).toMatchObject({
      month: 9,
      day: 1,
      confirmed: true,
    });
    expect(toHijri('2026-02-18', starts)).toMatchObject({ month: 8, day: 30 });
    expect(toHijri('2026-12-21', starts)).toMatchObject({ month: 7, day: 11 });
  });

  it('ignores a correction more than three days from the computed start', () => {
    const starts = monthStarts([{ year: 1448, month: 9, start: '2027-02-20' }]);
    expect(toHijri('2027-02-08', starts)).toMatchObject({ month: 9, day: 1 });
  });

  it('marks only days defined by the date itself', () => {
    const base = {
      year: 1448,
      monthName: '',
      adjusted: false,
      confirmed: false,
    };
    expect(occasionsOf({ ...base, month: 12, day: 9 })).toContain('يوم عرفة');
    expect(occasionsOf({ ...base, month: 12, day: 13 })).not.toContain(
      'من الأيام البيض',
    );
    expect(occasionsOf({ ...base, month: 7, day: 14 })).toEqual([
      'من الأيام البيض',
    ]);
  });
});

describe('CalendarService', () => {
  it('prefers a day copied from the official timetable', async () => {
    const official = {
      fajr: '05:10',
      sunrise: '06:40',
      dhuhr: '12:00',
      asr: '15:00',
      maghrib: '17:00',
      isha: '18:30',
    };
    const svc = new CalendarService(
      settingsDouble({ officialTimes: { '2027-01-01': official } }),
    );
    const res = await svc.range('2027-01-01', 2);
    expect(res.days[0]).toMatchObject({
      source: 'OFFICIAL',
      prayers: official,
    });
    expect(res.days[1].source).toBe('CALCULATED');
  });

  it('applies whole-minute adjustments to calculated times', async () => {
    const plain = await new CalendarService(settingsDouble()).range(
      '2027-01-01',
      1,
    );
    const moved = await new CalendarService(
      settingsDouble({ prayerAdjustMinutes: { isha: 2 } }),
    ).range('2027-01-01', 1);
    const toMin = (t: string) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    };
    expect(toMin(moved.days[0].prayers.isha)).toBe(
      toMin(plain.days[0].prayers.isha) + 2,
    );
    expect(moved.days[0].prayers.fajr).toBe(plain.days[0].prayers.fajr);
  });

  it('counts down to the next Ramadan, expected until confirmed', () => {
    const svc = new CalendarService(settingsDouble());
    expect(svc.ramadan('2026-12-21', monthStarts())).toMatchObject({
      hijriYear: 1448,
      start: '2027-02-08',
      confirmed: false,
      inRamadan: false,
    });
    expect(svc.ramadan('2027-02-10', monthStarts())).toMatchObject({
      inRamadan: true,
      day: 3,
    });
  });

  it('refuses a range it cannot serve', async () => {
    const svc = new CalendarService(settingsDouble());
    await expect(svc.range('2027-13-01', 5)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(svc.range('2027-01-01', 100)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('HubSettingsService.sanitize', () => {
  const svc = new HubSettingsService({} as any);

  it('accepts a sighting within three days and keeps the flag', () => {
    const s = svc.sanitize({
      hijriOverrides: [
        { year: 1448, month: 7, start: '2026-12-11', confirmed: true },
      ],
    });
    expect(s.hijriOverrides).toEqual([
      { year: 1448, month: 7, start: '2026-12-11', confirmed: true },
    ]);
    expect(s.utcOffsetMinutes).toBe(180);
  });

  it('rejects a month start far from the computed one', () => {
    expect(() =>
      svc.sanitize({
        hijriOverrides: [{ year: 1448, month: 9, start: '2027-03-01' }],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects a malformed or out-of-order official day', () => {
    const good = {
      fajr: '05:10',
      sunrise: '06:40',
      dhuhr: '12:00',
      asr: '15:00',
      maghrib: '17:00',
      isha: '18:30',
    };
    expect(() =>
      svc.sanitize({
        officialTimes: { '2027-01-01': { ...good, asr: '5pm' } },
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      svc.sanitize({
        officialTimes: { '2027-01-01': { ...good, isha: '16:00' } },
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      svc.sanitize({ officialTimes: { '2027-02-30': good } }),
    ).toThrow(BadRequestException);
  });

  it('caps prayer adjustments at ten minutes', () => {
    expect(() => svc.sanitize({ prayerAdjustMinutes: { fajr: 15 } })).toThrow(
      BadRequestException,
    );
    expect(
      svc.sanitize({ prayerAdjustMinutes: { fajr: -2 } }).prayerAdjustMinutes,
    ).toEqual({ fajr: -2 });
  });
});

describe('Daily challenge and greetings', () => {
  it('gives every student the same challenge on a day, a new one the next', () => {
    expect(challengeOf('2027-01-01')).toBe(challengeOf('2027-01-01'));
    expect(challengeOf('2027-01-01').code).not.toBe(
      challengeOf('2027-01-02').code,
    );
  });

  it('cycles through every challenge', () => {
    const seen = new Set<string>();
    for (let i = 0; i < DAILY_CHALLENGES.length; i++) {
      const d = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
      seen.add(challengeOf(d).code);
    }
    expect(seen.size).toBe(DAILY_CHALLENGES.length);
  });

  it('offers only fixed greetings', () => {
    for (const text of Object.values(SALAM_MESSAGES)) {
      expect(text.trim().length).toBeGreaterThan(0);
    }
    expect(Object.keys(SALAM_MESSAGES)).toContain('SALAM');
  });
});
