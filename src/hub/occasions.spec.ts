import { BadRequestException } from '@nestjs/common';
import { HijriDate } from './calendar/hijri';
import {
  Occasion,
  activeOccasion,
  occasionIsOn,
  readStoredOccasions,
  sanitizeOccasions,
} from './occasions';

const h = (month: number, day: number): HijriDate => ({
  year: 1448,
  month,
  day,
  monthName: '',
  adjusted: false,
  confirmed: false,
});

const ramadan = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'رمضان كريم',
  message: 'أهلاً بشهر القرآن',
  decor: 'RAMADAN',
  palette: 'NIGHT',
  dateMode: 'HIJRI',
  hijriFrom: { month: 9, day: 1 },
  hijriTo: { month: 9, day: 30 },
};

describe('«المناسبات»', () => {
  it('keeps a valid Hijri occasion and fills defaults', () => {
    const [o] = sanitizeOccasions([ramadan], []);
    expect(o.enabled).toBe(true);
    expect(o.decor).toBe('RAMADAN');
    expect(o.imageVersion).toBeNull();
    expect(o.from).toBeNull();
  });

  it('shows Ramadan on every day of the month, and not after it', () => {
    const [o] = sanitizeOccasions([ramadan], []);
    expect(occasionIsOn(o, '2027-02-08', h(9, 1))).toBe(true);
    expect(occasionIsOn(o, '2027-03-09', h(9, 30))).toBe(true);
    expect(occasionIsOn(o, '2027-03-10', h(10, 1))).toBe(false);
    expect(occasionIsOn(o, '2027-02-07', h(8, 29))).toBe(false);
  });

  it('runs a Hijri span across the year end', () => {
    const [o] = sanitizeOccasions(
      [
        {
          ...ramadan,
          hijriFrom: { month: 12, day: 28 },
          hijriTo: { month: 1, day: 2 },
        },
      ],
      [],
    );
    expect(occasionIsOn(o, 'x', h(12, 29))).toBe(true);
    expect(occasionIsOn(o, 'x', h(1, 2))).toBe(true);
    expect(occasionIsOn(o, 'x', h(1, 3))).toBe(false);
  });

  it('honours Gregorian spans and the on/off switch', () => {
    const [o] = sanitizeOccasions(
      [
        {
          title: 'ختمة الحلقة',
          dateMode: 'GREGORIAN',
          from: '2027-01-10',
          to: '2027-01-12',
          decor: 'CELEBRATION',
          palette: 'GOLD',
        },
      ],
      [],
    );
    expect(o.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(occasionIsOn(o, '2027-01-10', null)).toBe(true);
    expect(occasionIsOn(o, '2027-01-13', null)).toBe(false);
    expect(occasionIsOn({ ...o, enabled: false }, '2027-01-11', null)).toBe(
      false,
    );
  });

  it('picks the most specific occasion, whatever the order', () => {
    const list = sanitizeOccasions(
      [
        ramadan,
        {
          ...ramadan,
          id: undefined,
          title: 'العشر الأواخر',
          hijriFrom: { month: 9, day: 21 },
        },
      ],
      [],
    );
    expect(activeOccasion(list, 'x', h(9, 25))?.title).toBe('العشر الأواخر');
    expect(activeOccasion(list, 'x', h(9, 5))?.title).toBe('رمضان كريم');
    expect(activeOccasion(list, 'x', h(10, 5))).toBeNull();
  });

  it('rejects bad input', () => {
    const bad = (x: unknown) => () => sanitizeOccasions([x], []);
    expect(bad({ ...ramadan, title: '  ' })).toThrow(BadRequestException);
    expect(bad({ ...ramadan, hijriFrom: { month: 13, day: 1 } })).toThrow(
      BadRequestException,
    );
    expect(
      bad({
        title: 'x',
        dateMode: 'GREGORIAN',
        from: '2027-02-10',
        to: '2027-02-01',
      }),
    ).toThrow(BadRequestException);
    expect(bad({ ...ramadan, message: 'ي'.repeat(301) })).toThrow(
      BadRequestException,
    );
    expect(() => sanitizeOccasions('x', [])).toThrow(BadRequestException);
  });

  it('keeps picture versions from the server, not the client', () => {
    const stored = sanitizeOccasions([ramadan], []).map(
      (o): Occasion => ({ ...o, imageVersion: 42 }),
    );
    const [o] = sanitizeOccasions([{ ...ramadan, imageVersion: 7 }], stored);
    expect(o.imageVersion).toBe(42);
    const [fresh] = sanitizeOccasions(
      [{ ...ramadan, id: undefined, imageVersion: 7 }],
      stored,
    );
    expect(fresh.imageVersion).toBeNull();
  });

  it('reads stored JSON leniently', () => {
    const list = readStoredOccasions([
      { ...ramadan, imageVersion: 5 },
      { nonsense: true },
      'x',
    ]);
    expect(list).toHaveLength(1);
    expect(list[0].imageVersion).toBe(5);
    expect(readStoredOccasions(null)).toEqual([]);
  });
});
