/**
 * ═══════════════════════════════════════════════════════════════════════════
 * Prayer times for Damascus — the Syrian Ministry of Awqaf's method.
 *
 * Method (Ministry of Awqaf, 28 Feb 2025: «اعتماد ميقات رابطة العالم الإسلامي»;
 * 6 Mar 2025: the ministry's own calendar is the reference for every mosque):
 *   Fajr   sun 18° below the horizon        (Muslim World League)
 *   Isha   sun 17° below the horizon        (Muslim World League)
 *   Asr    shadow = object + noon shadow    (standard / Shafi'i)
 *   Sunrise / sunset: sun's upper limb on the horizon, refraction 34′ (−0.8333°)
 *
 * Calibration (verified against the ministry's published Ramadan 1447
 * timetable for Damascus, 19 Feb – 19 Mar 2026): coordinates 33.5° N,
 * 36.3° E; the ministry rounds Fajr and sunrise DOWN, Dhuhr/Asr/Maghrib/Isha
 * UP, and adds 2 minutes after sunset for Maghrib. The few seconds of
 * `shiftSec` absorb the difference between our solar model and theirs.
 *
 * Pure functions, no I/O. All times are minutes after local midnight in
 * Syria's civil time (UTC+03:00 all year since Oct 2022).
 * ═══════════════════════════════════════════════════════════════════════════
 */

const RAD = Math.PI / 180;

export type PrayerKey =
  | 'fajr'
  | 'sunrise'
  | 'dhuhr'
  | 'asr'
  | 'maghrib'
  | 'isha';
export const PRAYER_KEYS: readonly PrayerKey[] = [
  'fajr',
  'sunrise',
  'dhuhr',
  'asr',
  'maghrib',
  'isha',
];

export type Rounding = 'floor' | 'ceil' | 'nearest';

export interface PrayerRule {
  /** Seconds added to the astronomical instant before rounding. */
  shiftSec: number;
  rounding: Rounding;
  /** Whole minutes added after rounding (e.g. Maghrib's tamkin). */
  addMin: number;
}

export interface PrayerMethod {
  latitude: number;
  longitude: number;
  /** Hours east of UTC. Syria: +3 all year. */
  utcOffsetHours: number;
  fajrAngle: number;
  ishaAngle: number;
  /** 1 = standard (Shafi'i), 2 = Hanafi. */
  asrShadowFactor: number;
  /** Altitude of the sun's centre at sunrise/sunset, degrees (negative). */
  horizonAltitude: number;
  rules: Record<PrayerKey, PrayerRule>;
}

export const DAMASCUS_AWQAF: PrayerMethod = {
  latitude: 33.5,
  longitude: 36.3,
  utcOffsetHours: 3,
  fajrAngle: 18,
  ishaAngle: 17,
  asrShadowFactor: 1,
  horizonAltitude: -0.8333,
  rules: {
    fajr: { shiftSec: 13, rounding: 'floor', addMin: 0 },
    sunrise: { shiftSec: -2, rounding: 'floor', addMin: 0 },
    dhuhr: { shiftSec: -1, rounding: 'ceil', addMin: 0 },
    asr: { shiftSec: 8, rounding: 'ceil', addMin: 0 },
    maghrib: { shiftSec: 0, rounding: 'ceil', addMin: 2 },
    isha: { shiftSec: 10, rounding: 'ceil', addMin: 0 },
  },
};

/** Julian Day at 0h UTC of a Gregorian calendar date (Meeus, ch. 7). */
export function julianDay(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return (
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    b -
    1524.5
  );
}

interface SolarPosition {
  /** Declination, degrees. */
  declination: number;
  /** Equation of time, minutes (apparent − mean solar time). */
  equationOfTime: number;
}

/**
 * Sun's apparent declination and the equation of time at Julian Day `jd`
 * (Meeus ch. 25, low accuracy ≈ 0.01°; equation of time per Meeus ch. 28).
 */
export function solarPosition(jd: number): SolarPosition {
  const t = (jd - 2451545.0) / 36525;
  const l0 = norm360(280.46646 + t * (36000.76983 + t * 0.0003032));
  const m = norm360(357.52911 + t * (35999.05029 - t * 0.0001537));
  const e = 0.016708634 - t * (0.000042037 + t * 0.0000001267);
  const mr = m * RAD;
  const c =
    (1.914602 - t * (0.004817 + t * 0.000014)) * Math.sin(mr) +
    (0.019993 - t * 0.000101) * Math.sin(2 * mr) +
    0.000289 * Math.sin(3 * mr);
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 =
    23 +
    (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const declination =
    Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) / RAD;

  const y = Math.tan((eps * RAD) / 2) ** 2;
  const l0r = l0 * RAD;
  const eot =
    y * Math.sin(2 * l0r) -
    2 * e * Math.sin(mr) +
    4 * e * y * Math.sin(mr) * Math.cos(2 * l0r) -
    0.5 * y * y * Math.sin(4 * l0r) -
    1.25 * e * e * Math.sin(2 * mr);
  return { declination, equationOfTime: (4 * eot) / RAD };
}

function norm360(x: number): number {
  const r = x % 360;
  return r < 0 ? r + 360 : r;
}

/** Raw (unrounded) times, in minutes after local midnight. */
export type RawTimes = Record<PrayerKey, number>;

/**
 * The astronomical instants for one civil date. Each event is solved by
 * iteration so the sun's position is taken at the event itself.
 */
export function rawPrayerTimes(
  year: number,
  month: number,
  day: number,
  method: PrayerMethod = DAMASCUS_AWQAF,
): RawTimes {
  const jd0 = julianDay(year, month, day); // 0h UTC
  const lon = method.longitude;
  const lat = method.latitude * RAD;
  const offsetMin = method.utcOffsetHours * 60;

  // Solar noon, UTC minutes.
  let noon = 720 - 4 * lon;
  for (let i = 0; i < 4; i++) {
    noon = 720 - 4 * lon - solarPosition(jd0 + noon / 1440).equationOfTime;
  }

  /** UTC minutes at which the sun's centre reaches `altitude` (deg). */
  const at = (altitude: number, evening: boolean): number => {
    let t = noon + (evening ? 360 : -360);
    for (let i = 0; i < 6; i++) {
      const sp = solarPosition(jd0 + t / 1440);
      const d = sp.declination * RAD;
      const cosH =
        (Math.sin(altitude * RAD) - Math.sin(lat) * Math.sin(d)) /
        (Math.cos(lat) * Math.cos(d));
      const h = Math.acos(Math.max(-1, Math.min(1, cosH))) / RAD;
      t = 720 - 4 * lon - sp.equationOfTime + (evening ? 4 * h : -4 * h);
    }
    return t;
  };

  const noonDecl = solarPosition(jd0 + noon / 1440).declination;
  const asrAltitude =
    Math.atan(
      1 /
        (method.asrShadowFactor +
          Math.tan(Math.abs(method.latitude - noonDecl) * RAD)),
    ) / RAD;

  return {
    fajr: at(-method.fajrAngle, false) + offsetMin,
    sunrise: at(method.horizonAltitude, false) + offsetMin,
    dhuhr: noon + offsetMin,
    asr: at(asrAltitude, true) + offsetMin,
    maghrib: at(method.horizonAltitude, true) + offsetMin,
    isha: at(-method.ishaAngle, true) + offsetMin,
  };
}

/** Rounded civil times (whole minutes after midnight) per the method's rules. */
export function prayerMinutes(
  year: number,
  month: number,
  day: number,
  method: PrayerMethod = DAMASCUS_AWQAF,
): Record<PrayerKey, number> {
  const raw = rawPrayerTimes(year, month, day, method);
  const out = {} as Record<PrayerKey, number>;
  for (const k of PRAYER_KEYS) {
    const r = method.rules[k];
    // Round on whole seconds first, so 4:59.9999 does not flip a minute
    // because of floating-point noise.
    const sec = Math.round(raw[k] * 60) + r.shiftSec;
    const min =
      r.rounding === 'floor'
        ? Math.floor(sec / 60)
        : r.rounding === 'ceil'
          ? Math.ceil(sec / 60)
          : Math.round(sec / 60);
    out[k] = min + r.addMin;
  }
  return out;
}

/** 'HH:MM' (24-hour) for minutes after midnight. */
export function hhmm(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
