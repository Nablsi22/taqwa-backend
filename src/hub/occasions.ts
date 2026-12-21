import { randomUUID } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { HijriDate } from './calendar/hijri';

// ═══════════════════════════════════════════════════════════════════════════
// «المناسبات» — a greeting and decorations on the student's page for a span
// of days (Ramadan, the two Eids, a khatma party…), set by an admin and
// shown without a new app. The decorations themselves ship inside the app;
// the server only says which one, with which words and colours, and when.
// ═══════════════════════════════════════════════════════════════════════════

/** Animated decorations built into the app. */
export const OCCASION_DECORS = [
  'RAMADAN', // hanging lanterns, crescent and stars
  'EID', // bunting and rising balloons
  'STARS', // a crescent and twinkling stars
  'CELEBRATION', // bunting and falling confetti
  'HIJRI_YEAR', // a large crescent over a starry night
  'NONE', // words only
] as const;
export type OccasionDecor = (typeof OCCASION_DECORS)[number];

/** Colour schemes built into the app. */
export const OCCASION_PALETTES = [
  'NIGHT',
  'GOLD',
  'EMERALD',
  'ROSE',
  'VIOLET',
  'SKY',
] as const;
export type OccasionPalette = (typeof OCCASION_PALETTES)[number];

export interface HijriDayOfYear {
  month: number;
  day: number;
}

export interface Occasion {
  id: string;
  enabled: boolean;
  decor: OccasionDecor;
  palette: OccasionPalette;
  title: string;
  message: string | null;
  /** HIJRI repeats every year; GREGORIAN is one span of civil days. */
  dateMode: 'HIJRI' | 'GREGORIAN';
  hijriFrom: HijriDayOfYear | null;
  hijriTo: HijriDayOfYear | null;
  from: string | null;
  to: string | null;
  /** Set by the server when a picture is stored; bumps on every change. */
  imageVersion: number | null;
}

/** What the student's page receives. */
export interface ActiveOccasion {
  id: string;
  decor: OccasionDecor;
  palette: OccasionPalette;
  title: string;
  message: string | null;
  imageVersion: number | null;
}

export const MAX_OCCASIONS = 30;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;

function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function int(v: unknown, label: string, min: number, max: number): number {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    throw new BadRequestException(`${label}: قيمة غير صالحة`);
  }
  return n;
}

function text(
  v: unknown,
  label: string,
  max: number,
  required: boolean,
): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  if (v !== null && v !== undefined && typeof v !== 'string') {
    throw new BadRequestException(`${label}: قيمة غير صالحة`);
  }
  if (!s) {
    if (required) throw new BadRequestException(`${label} مطلوب`);
    return null;
  }
  if (s.length > max) {
    throw new BadRequestException(`${label} أطول من ${max} حرفاً`);
  }
  return s;
}

function hijriDay(v: unknown, label: string): HijriDayOfYear {
  if (!v || typeof v !== 'object') {
    throw new BadRequestException(`${label} مطلوب`);
  }
  const r = v as Record<string, unknown>;
  return {
    month: int(r.month, `${label} (الشهر)`, 1, 12),
    day: int(r.day, `${label} (اليوم)`, 1, 30),
  };
}

/**
 * Checks every occasion; any mistake rejects the whole list. Picture
 * versions come from [stored], never from the client.
 */
export function sanitizeOccasions(
  input: unknown,
  stored: readonly Occasion[],
): Occasion[] {
  if (!Array.isArray(input)) {
    throw new BadRequestException('قائمة المناسبات غير صالحة');
  }
  if (input.length > MAX_OCCASIONS) {
    throw new BadRequestException(`الحد الأقصى ${MAX_OCCASIONS} مناسبة`);
  }
  const before = new Map(stored.map((o) => [o.id, o]));
  const seen = new Set<string>();
  const out: Occasion[] = [];
  input.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') {
      throw new BadRequestException(`المناسبة رقم ${i + 1} غير صالحة`);
    }
    const r = raw as Record<string, unknown>;
    const title = text(r.title, 'عنوان المناسبة', 60, true)!;
    const where = `«${title}»`;

    let id = typeof r.id === 'string' && ID_RE.test(r.id) ? r.id : '';
    if (!id || seen.has(id)) id = randomUUID();
    seen.add(id);

    const decor = OCCASION_DECORS.includes(r.decor as OccasionDecor)
      ? (r.decor as OccasionDecor)
      : 'NONE';
    const palette = OCCASION_PALETTES.includes(r.palette as OccasionPalette)
      ? (r.palette as OccasionPalette)
      : 'NIGHT';
    const dateMode = r.dateMode === 'GREGORIAN' ? 'GREGORIAN' : 'HIJRI';

    let hijriFrom: HijriDayOfYear | null = null;
    let hijriTo: HijriDayOfYear | null = null;
    let from: string | null = null;
    let to: string | null = null;
    if (dateMode === 'HIJRI') {
      hijriFrom = hijriDay(r.hijriFrom, `بداية ${where}`);
      hijriTo = hijriDay(r.hijriTo, `نهاية ${where}`);
    } else {
      if (!isDay(r.from) || !isDay(r.to)) {
        throw new BadRequestException(
          `تاريخا ${where} يجب أن يكونا YYYY-MM-DD`,
        );
      }
      if (r.to < r.from) {
        throw new BadRequestException(`نهاية ${where} قبل بدايتها`);
      }
      const span =
        (Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) /
        86_400_000;
      if (span > 366) {
        throw new BadRequestException(`مدة ${where} أطول من سنة`);
      }
      from = r.from;
      to = r.to;
    }

    out.push({
      id,
      enabled: r.enabled !== false,
      decor,
      palette,
      title,
      message: text(r.message, `نص ${where}`, 300, false),
      dateMode,
      hijriFrom,
      hijriTo,
      from,
      to,
      imageVersion: before.get(id)?.imageVersion ?? null,
    });
  });
  return out;
}

/** Stored JSON, read leniently: anything malformed is dropped. */
export function readStoredOccasions(stored: unknown): Occasion[] {
  if (!Array.isArray(stored)) return [];
  const out: Occasion[] = [];
  for (const raw of stored) {
    try {
      const [o] = sanitizeOccasions([raw], []);
      const v = (raw as Record<string, unknown>).imageVersion;
      o.imageVersion =
        typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
      out.push(o);
    } catch {
      // skip
    }
  }
  return out;
}

const key = (d: HijriDayOfYear) => d.month * 100 + d.day;

/** Is [o] on today? Hijri spans may run past the year's end. */
export function occasionIsOn(
  o: Occasion,
  today: string,
  hijri: HijriDate | null,
): boolean {
  if (!o.enabled) return false;
  if (o.dateMode === 'GREGORIAN') {
    return !!o.from && !!o.to && o.from <= today && today <= o.to;
  }
  if (!hijri || !o.hijriFrom || !o.hijriTo) return false;
  const now = key(hijri);
  const a = key(o.hijriFrom);
  const b = key(o.hijriTo);
  return a <= b ? a <= now && now <= b : now >= a || now <= b;
}

/** Days an occasion lasts: the shorter one is the more specific. */
export function spanDays(o: Occasion): number {
  if (o.dateMode === 'GREGORIAN' && o.from && o.to) {
    return (
      Math.round(
        (Date.parse(`${o.to}T00:00:00Z`) - Date.parse(`${o.from}T00:00:00Z`)) /
          86_400_000,
      ) + 1
    );
  }
  if (o.hijriFrom && o.hijriTo) {
    const ord = (d: HijriDayOfYear) => (d.month - 1) * 30 + d.day;
    return ((ord(o.hijriTo) - ord(o.hijriFrom) + 360) % 360) + 1;
  }
  return Number.MAX_SAFE_INTEGER;
}

/**
 * Today's occasion: of those on today, the shortest (so «العشر الأواخر»
 * wins over «رمضان»); on a tie, the first in the admin's list.
 */
export function activeOccasion(
  list: readonly Occasion[],
  today: string,
  hijri: HijriDate | null,
): ActiveOccasion | null {
  let o: Occasion | null = null;
  for (const x of list) {
    if (!occasionIsOn(x, today, hijri)) continue;
    if (!o || spanDays(x) < spanDays(o)) o = x;
  }
  if (!o) return null;
  return {
    id: o.id,
    decor: o.decor,
    palette: o.palette,
    title: o.title,
    message: o.message,
    imageVersion: o.imageVersion,
  };
}
