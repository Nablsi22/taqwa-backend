import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { HijriMonthStart, computedStartOfMonth } from './calendar/hijri';
import { PRAYER_KEYS, PrayerKey } from './calendar/prayer-times';

/**
 * What an admin can correct without shipping a new app. Stored as one JSON
 * value, app_settings.key = 'hub'.
 */
export interface HubSettings {
  /** Syria's month starts where they differ from Umm al-Qura. */
  hijriOverrides: HijriMonthStart[];
  /** Whole minutes added to a computed prayer time (−10 … +10). */
  prayerAdjustMinutes: Partial<Record<PrayerKey, number>>;
  /** Days copied from the ministry's printed timetable: 'YYYY-MM-DD' → 'HH:MM'. */
  officialTimes: Record<string, Record<PrayerKey, string>>;
  /** Syria's civil time, minutes east of UTC (180 since Oct 2022). */
  utcOffsetMinutes: number;
  /** «صلوات المسجد»: the students' shared goal for one day. */
  dhikrDailyGoal: number;
  /** The newest student build (pubspec «+N»); older apps show «تحديث متوفر». */
  latestStudentBuild: number | null;
  updateUrl: string | null;
  updateNote: string | null;
}

export const DEFAULT_HUB_SETTINGS: HubSettings = {
  hijriOverrides: [],
  prayerAdjustMinutes: {},
  officialTimes: {},
  utcOffsetMinutes: 180,
  dhikrDailyGoal: 10_000,
  latestStudentBuild: null,
  updateUrl: null,
  updateNote: null,
};

const SETTINGS_KEY = 'hub';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function int(v: unknown, field: string, min: number, max: number): number {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    throw new BadRequestException(
      `قيمة غير صالحة: ${field} (${min} إلى ${max})`,
    );
  }
  return n;
}

function optionalText(v: unknown, field: string, max: number): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || v.length > max) {
    throw new BadRequestException(`قيمة غير صالحة: ${field}`);
  }
  return v.trim() || null;
}

@Injectable()
export class HubSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Cached for a minute: every student's page reads it. */
  private cache: { at: number; value: HubSettings } | null = null;

  async get(): Promise<HubSettings> {
    if (this.cache && Date.now() - this.cache.at < 60_000)
      return this.cache.value;
    let stored: unknown = null;
    try {
      const rows = await this.prisma.$queryRaw<{ value: unknown }[]>`
        SELECT "value" FROM "app_settings" WHERE "key" = ${SETTINGS_KEY}`;
      stored = rows[0]?.value ?? null;
    } catch {
      // Table not there yet (migration pending): run on the defaults.
      stored = null;
    }
    const value = this.merge(stored);
    this.cache = { at: Date.now(), value };
    return value;
  }

  /** Validates every field; any mistake rejects the whole save. */
  async save(input: unknown, userId: string): Promise<HubSettings> {
    const value = this.sanitize(input);
    await this.prisma.$executeRaw`
      INSERT INTO "app_settings" ("key", "value", "updated_at", "updated_by")
      VALUES (${SETTINGS_KEY}, ${JSON.stringify(value)}::jsonb, CURRENT_TIMESTAMP, ${userId})
      ON CONFLICT ("key") DO UPDATE
        SET "value" = EXCLUDED."value",
            "updated_at" = CURRENT_TIMESTAMP,
            "updated_by" = EXCLUDED."updated_by"`;
    this.cache = { at: Date.now(), value };
    return value;
  }

  /**
   * Changes one part and leaves the rest as it is stored now. Read from the
   * table, not from the minute-old copy, and any failure to read stops it:
   * the defaults must never be saved over what is there.
   */
  async patch(
    change: (now: HubSettings) => Partial<HubSettings>,
    userId: string,
  ): Promise<HubSettings> {
    const rows = await this.prisma.$queryRaw<{ value: unknown }[]>`
      SELECT "value" FROM "app_settings" WHERE "key" = ${SETTINGS_KEY}`;
    const now = this.sanitize({
      ...DEFAULT_HUB_SETTINGS,
      ...((rows[0]?.value as object | null | undefined) ?? {}),
    });
    return this.save({ ...now, ...change(now) }, userId);
  }

  /** Stored JSON over the defaults; anything malformed is dropped, never thrown. */
  private merge(stored: unknown): HubSettings {
    if (!stored || typeof stored !== 'object')
      return { ...DEFAULT_HUB_SETTINGS };
    try {
      return this.sanitize({ ...DEFAULT_HUB_SETTINGS, ...stored });
    } catch {
      return { ...DEFAULT_HUB_SETTINGS };
    }
  }

  sanitize(input: unknown): HubSettings {
    if (!input || typeof input !== 'object') {
      throw new BadRequestException('الإعدادات غير صالحة');
    }
    const src = input as Record<string, unknown>;

    // ── Hijri month starts ──
    const hijriOverrides: HijriMonthStart[] = [];
    const rawOverrides = src.hijriOverrides ?? [];
    if (!Array.isArray(rawOverrides)) {
      throw new BadRequestException('hijriOverrides يجب أن تكون قائمة');
    }
    const seen = new Set<string>();
    for (const o of rawOverrides) {
      if (!o || typeof o !== 'object') continue;
      const r = o as Record<string, unknown>;
      const year = int(r.year, 'السنة الهجرية', 1440, 1460);
      const month = int(r.month, 'الشهر الهجري', 1, 12);
      if (!isDay(r.start)) {
        throw new BadRequestException(
          'تاريخ بداية الشهر يجب أن يكون بصيغة YYYY-MM-DD',
        );
      }
      const computed = computedStartOfMonth(year, month);
      if (computed) {
        const diff =
          Math.abs(
            Date.parse(`${r.start}T00:00:00Z`) -
              Date.parse(`${computed}T00:00:00Z`),
          ) / 86_400_000;
        if (diff > 3) {
          throw new BadRequestException(
            `بداية الشهر ${month}/${year} بعيدة عن الحساب الفلكي (${computed}) أكثر من ثلاثة أيام`,
          );
        }
      }
      const key = `${year}-${month}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hijriOverrides.push({
        year,
        month,
        start: r.start,
        confirmed: r.confirmed === true,
      });
    }

    // ── Prayer adjustments ──
    const prayerAdjustMinutes: Partial<Record<PrayerKey, number>> = {};
    const adj = (src.prayerAdjustMinutes ?? {}) as Record<string, unknown>;
    if (typeof adj !== 'object' || adj === null) {
      throw new BadRequestException('prayerAdjustMinutes غير صالحة');
    }
    for (const k of PRAYER_KEYS) {
      if (adj[k] === undefined || adj[k] === null || adj[k] === 0) continue;
      prayerAdjustMinutes[k] = int(adj[k], `تعديل ${k}`, -10, 10);
    }

    // ── Official timetable days ──
    const officialTimes: Record<string, Record<PrayerKey, string>> = {};
    const off = (src.officialTimes ?? {}) as Record<string, unknown>;
    if (typeof off !== 'object' || off === null || Array.isArray(off)) {
      throw new BadRequestException('officialTimes غير صالحة');
    }
    const days = Object.keys(off);
    if (days.length > 800) {
      throw new BadRequestException('الجدول الرسمي أكبر من المسموح (800 يوم)');
    }
    for (const day of days) {
      const validDay: boolean = isDay(day);
      if (!validDay)
        throw new BadRequestException(`تاريخ غير صالح في الجدول: ${day}`);
      const t = off[day] as Record<string, unknown>;
      if (!t || typeof t !== 'object')
        throw new BadRequestException(`يوم ناقص في الجدول: ${day}`);
      const row = {} as Record<PrayerKey, string>;
      for (const k of PRAYER_KEYS) {
        const v = t[k];
        if (typeof v !== 'string' || !TIME_RE.test(v)) {
          throw new BadRequestException(`وقت غير صالح (${k}) في يوم ${day}`);
        }
        row[k] = v;
      }
      const order = PRAYER_KEYS.map((k) => row[k]);
      for (let i = 1; i < order.length; i++) {
        if (order[i] <= order[i - 1]) {
          throw new BadRequestException(`ترتيب الأوقات غير صحيح في يوم ${day}`);
        }
      }
      officialTimes[day] = row;
    }

    return {
      hijriOverrides,
      prayerAdjustMinutes,
      officialTimes,
      utcOffsetMinutes: int(
        src.utcOffsetMinutes ?? 180,
        'فرق التوقيت',
        60,
        300,
      ),
      dhikrDailyGoal: int(
        src.dhikrDailyGoal ?? 10_000,
        'هدف الصلوات اليومي',
        100,
        10_000_000,
      ),
      latestStudentBuild:
        src.latestStudentBuild === null ||
        src.latestStudentBuild === undefined ||
        src.latestStudentBuild === ''
          ? null
          : int(src.latestStudentBuild, 'رقم إصدار تطبيق الطالب', 1, 100_000),
      updateUrl: optionalText(src.updateUrl, 'رابط التحديث', 500),
      updateNote: optionalText(src.updateNote, 'رسالة التحديث', 300),
    };
  }
}
