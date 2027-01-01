import { randomInt } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { getSurahMeta } from '../../quran-metadata/quran-ayat-pages.util';
import { QUARTER_STARTS } from './quarter-starts';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * The questions of a stage, made here and nowhere else: a phone receives the
 * question and its four options, and learns which was right only after it
 * has answered.
 *
 * Every question is built from the ayat themselves (quran_verses.json) and
 * the order of the surahs — nothing interpretive, nothing from memory:
 *   • what is quoted identifies its ayah: the whole ayah, when its text
 *     occurs once in the Quran, or enough of its first words to tell it from
 *     every other ayah;
 *   • an ayah too long to show is cut only after those words, marked «…»;
 *   • no wrong option may equal the right one.
 * ═══════════════════════════════════════════════════════════════════════════
 */

export type QuizKind =
  | 'COMPLETE'
  | 'NEXT'
  | 'BEFORE'
  | 'EARLIER'
  | 'WHICH_SURAH'
  | 'OPENING'
  | 'NEXT_SURAH'
  | 'AYAT_COUNT';

export interface StageQuestion {
  kind: QuizKind;
  prompt: string;
  /** Quran text shown with the question. */
  quote: string | null;
  options: string[];
  /** The options are Quran text, shown in the mushaf's font. */
  quran: boolean;
  /** Index of the right option. Never sent with the question. */
  answer: number;
}

/** A whole number from 0 up to, not including, [n]. */
export type Below = (n: number) => number;

/** Cannot be foretold from the questions already seen. */
const secure: Below = (n) => randomInt(n);

// ── The text ──

export interface Ayah {
  surah: number;
  /** 1-based. */
  aya: number;
  text: string;
  /** Its words; a pause mark stays with the word before it. */
  words: string[];
  /** First words that tell it from every other ayah (0 = none do). */
  start: number;
  /** Its text occurs once in the whole Quran. */
  unique: boolean;
}

interface QuranText {
  ayat: Ayah[];
  /** Index of ayah 1 of each surah, by surah number. */
  at: number[];
}

const PAUSE_ONLY = /^[\u06D6-\u06ED]+$/;
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const ALEFS = /[\u0671\u0623\u0625\u0622]/g;

function wordsOf(text: string): string[] {
  const out: string[] = [];
  for (const t of text.split(' ')) {
    if (!t) continue;
    if (PAUSE_ONLY.test(t) && out.length > 0) out[out.length - 1] += ` ${t}`;
    else out.push(t);
  }
  return out;
}

/** Letters only, to tell two options apart. */
export const plain = (s: string): string =>
  s
    .replace(MARKS, '')
    .replace(ALEFS, 'ا')
    .replace(/…/g, '')
    .replace(/\s+/g, ' ')
    .trim();

let text: QuranText | null = null;

/** Read once, on the first stage anyone plays. */
export function quranText(): QuranText {
  if (text) return text;
  const file = path.join(
    __dirname,
    '..',
    '..',
    'quran-metadata',
    'quran_verses.json',
  );
  const json = JSON.parse(fs.readFileSync(file, 'utf-8')) as {
    surahs: string[][];
  };
  const ayat: Ayah[] = [];
  const at = [0];
  json.surahs.forEach((lines, s) => {
    at.push(ayat.length);
    lines.forEach((line, a) => {
      const i = line.indexOf('|');
      const j = line.indexOf('|', i + 1);
      const t = line.slice(j + 1);
      ayat.push({
        surah: s + 1,
        aya: a + 1,
        text: t,
        words: wordsOf(t),
        start: Number(line.slice(0, i)),
        unique: line.slice(i + 1, j) === '1',
      });
    });
  });
  if (ayat.length !== 6236 || at.length !== 115)
    throw new Error('quran_verses.json is not the whole Quran');
  return (text = { ayat, at });
}

/** Where a quarter begins on the line of 6236 ayat; 241 is its end. */
function quarterAt(n: number): number {
  const t = quranText();
  const q = QUARTER_STARTS[n];
  return q ? t.at[q[0]] + q[1] - 1 : t.ayat.length;
}

/** First index, and one past the last, of level [level] of [juz]. */
export const levelRange = (juz: number, level: number): [number, number] => {
  const n = (juz - 1) * 8 + level - 1;
  return [quarterAt(n), quarterAt(n + 1)];
};

const nameOf = (surah: number) =>
  getSurahMeta(surah)?.nameAr ?? `سورة ${surah}`;

/** Longest ayah shown whole; longer ones are cut to their beginning. */
const WHOLE = 12;
const CUT = 8;

/** The ayah as shown: whole when short, else its beginning and «…». */
const shown = (v: Ayah): string =>
  v.words.length <= WHOLE
    ? v.text
    : `${v.words.slice(0, Math.max(CUT, v.start)).join(' ')} …`;

/** What [shown] gives points to this ayah and no other. */
const identified = (v: Ayah): boolean =>
  v.words.length <= WHOLE ? v.unique : v.start > 0 && v.start <= WHOLE;

const keyOf = (v: Ayah) => `v${v.surah}:${v.aya}`;

export class StageQuiz {
  private readonly scope: Ayah[];
  /** Where wrong options come from: the juz, so they sound familiar. */
  private readonly around: Ayah[];
  /** Surahs of the quarter, those that begin in it, and the juz's. */
  private readonly surahs: number[];
  private readonly openings: number[];
  private readonly near: number[];
  private readonly used = new Set<string>();

  constructor(
    juz: number,
    level: number,
    /** From the second round on, more is asked about the order of ayat. */
    private readonly round = 1,
    private readonly below: Below = secure,
  ) {
    const all = quranText().ayat;
    this.scope = all.slice(...levelRange(juz, level));
    this.around = all.slice(levelRange(juz, 1)[0], levelRange(juz, 8)[1]);
    this.surahs = [...new Set(this.scope.map((v) => v.surah))];
    this.openings = this.scope.filter((v) => v.aya === 1).map((v) => v.surah);
    this.near = [...new Set(this.around.map((v) => v.surah))];
  }

  build(count: number): StageQuestion[] {
    const out: StageQuestion[] = [];
    for (const kind of this.plan().slice(0, count)) {
      const q = this.attempt(kind, 40);
      if (q) out.push(q);
    }
    // A quarter of long ayat has few of some kinds: fill with the others.
    const fill: QuizKind[] = ['COMPLETE', 'NEXT', 'BEFORE', 'EARLIER'];
    for (let i = 0; out.length < count && i < 80; i++) {
      const q = this.attempt(fill[i % fill.length], 20);
      if (q) out.push(q);
    }
    return out;
  }

  private plan(): QuizKind[] {
    const many = this.openings.length >= 4;
    const again = this.round > 1;
    const plan: QuizKind[] = [
      'COMPLETE',
      'COMPLETE',
      again ? 'BEFORE' : 'COMPLETE',
      'NEXT',
      'NEXT',
      ...(many
        ? ([
            'WHICH_SURAH',
            again ? 'EARLIER' : 'WHICH_SURAH',
            'OPENING',
            'NEXT_SURAH',
            again ? 'BEFORE' : 'AYAT_COUNT',
          ] as const)
        : ([
            'NEXT',
            'EARLIER',
            this.surahs.length > 1 ? 'WHICH_SURAH' : 'COMPLETE',
            this.openings.length > 0 ? 'OPENING' : 'NEXT',
            again || this.openings.length === 0
              ? 'EARLIER'
              : this.below(2) === 0
                ? 'NEXT_SURAH'
                : 'AYAT_COUNT',
          ] as const)),
    ];
    return this.shuffle(plan);
  }

  private attempt(kind: QuizKind, times: number): StageQuestion | null {
    for (let i = 0; i < times; i++) {
      const q = this.make(kind);
      if (q) return q;
    }
    return null;
  }

  private make(kind: QuizKind): StageQuestion | null {
    switch (kind) {
      case 'COMPLETE':
        return this.complete();
      case 'NEXT':
        return this.neighbour(1);
      case 'BEFORE':
        return this.neighbour(-1);
      case 'EARLIER':
        return this.earlier();
      case 'WHICH_SURAH':
        return this.whichSurah();
      case 'OPENING':
        return this.opening();
      case 'NEXT_SURAH':
        return this.nextSurah();
      case 'AYAT_COUNT':
        return this.ayatCount();
    }
  }

  private complete(): StageQuestion | null {
    const v = this.pick(this.scope);
    const n = v.words.length;
    if (this.used.has(keyOf(v)) || v.start === 0 || n < 4) return null;

    if (n <= 16) {
      // Its first half (or more, if that is what identifies it) → the rest.
      const head = Math.max(v.start, 2, Math.ceil(n / 2));
      if (head >= n) return null;
      const right = v.words.slice(head).join(' ');
      const wrong = this.distinct(
        this.around
          .filter((o) => o !== v && o.words.length >= 3 && o.words.length <= 16)
          .map((o) => o.words.slice(Math.ceil(o.words.length / 2)).join(' ')),
        right,
      );
      if (!wrong) return null;
      this.used.add(keyOf(v));
      return this.question('COMPLETE', 'أكمل الآية الكريمة:', right, wrong, {
        quote: `${v.words.slice(0, head).join(' ')} …`,
      });
    }

    // A long ayah: its beginning → the words right after it.
    const head = Math.max(v.start, 6);
    if (head > 14) return null;
    const five = (o: Ayah) => `${o.words.slice(head, head + 5).join(' ')} …`;
    const right = five(v);
    const wrong = this.distinct(
      this.around
        .filter((o) => o !== v && o.words.length >= head + 6)
        .map(five),
      right,
    );
    if (!wrong) return null;
    this.used.add(keyOf(v));
    return this.question(
      'COMPLETE',
      'ما الكلمات التي تلي قوله تعالى؟',
      right,
      wrong,
      { quote: `${v.words.slice(0, head).join(' ')} …` },
    );
  }

  /** The ayah after ([step] = 1) or before (−1) the one quoted. */
  private neighbour(step: 1 | -1): StageQuestion | null {
    if (this.scope.length < 2) return null;
    const i = this.below(this.scope.length - 1) + (step === -1 ? 1 : 0);
    const v = this.scope[i];
    const asked = this.scope[i + step];
    if (
      this.used.has(keyOf(v)) ||
      asked.surah !== v.surah ||
      !identified(v) ||
      // «الم» says little of what follows, and less of what it is.
      plain(shown(asked)).length < 4
    )
      return null;
    const whole = v.words.length <= WHOLE;
    const right = shown(asked);
    const others = this.around.filter((o) => o !== v && o !== asked);
    const wrong =
      this.distinct(
        others.filter((o) => o.surah === v.surah).map(shown),
        right,
        shown(v),
      ) ?? this.distinct(others.map(shown), right, shown(v));
    if (!wrong) return null;
    this.used.add(keyOf(v));
    const verb = step === 1 ? 'تلي' : 'تسبق';
    return this.question(
      step === 1 ? 'NEXT' : 'BEFORE',
      whole
        ? `ما الآية التي ${verb} قوله تعالى؟`
        : `ما الآية التي ${verb} الآية التي أولها؟`,
      right,
      wrong,
      { quote: shown(v) },
    );
  }

  private earlier(): StageQuestion | null {
    const picked = new Set<number>();
    for (let guard = 0; picked.size < 4 && guard < 40; guard++) {
      const i = this.below(this.scope.length);
      if (identified(this.scope[i])) picked.add(i);
    }
    if (picked.size < 4) return null;
    const order = [...picked].sort((a, b) => a - b);
    const key = `e${keyOf(this.scope[order[0]])}`;
    if (this.used.has(key)) return null;
    const list = order.map((i) => shown(this.scope[i]));
    if (new Set(list.map(plain)).size < 4) return null;
    this.used.add(key);
    return this.question(
      'EARLIER',
      'أيّ هذه الآيات تأتي أولاً في المصحف؟',
      list[0],
      list.slice(1),
    );
  }

  private whichSurah(): StageQuestion | null {
    if (this.surahs.length < 2) return null;
    const v = this.pick(this.scope);
    if (this.used.has(keyOf(v)) || !identified(v) || v.words.length < 3)
      return null;
    // An ayah that names its own surah would give the answer away.
    const name = nameOf(v.surah);
    if (plain(v.text).includes(plain(name).replace('ال', ''))) return null;
    this.used.add(keyOf(v));
    return this.question(
      'WHICH_SURAH',
      'من أيّ سورة هذه الآية؟',
      name,
      this.otherSurahs([v.surah], v.surah),
      { quote: shown(v), quran: false },
    );
  }

  private opening(): StageQuestion | null {
    if (this.openings.length === 0) return null;
    const s = this.pick(this.openings);
    const key = `f${s}`;
    if (this.used.has(key)) return null;
    const t = quranText();
    const first = (n: number) => shown(t.ayat[t.at[n]]);
    const right = first(s);
    const wrong = this.distinct(
      this.nearby(s, 14)
        .filter((n) => n !== s)
        .map(first),
      right,
    );
    if (!wrong) return null;
    this.used.add(key);
    return this.question(
      'OPENING',
      `بأيّ آية تبدأ سورة ${nameOf(s)}؟`,
      right,
      wrong,
    );
  }

  private nextSurah(): StageQuestion | null {
    if (this.openings.length === 0) return null;
    const n = this.pick(this.openings);
    const key = `s${n}`;
    if (n >= 114 || this.used.has(key)) return null;
    this.used.add(key);
    return this.question(
      'NEXT_SURAH',
      `ما السورة التي تأتي بعد سورة ${nameOf(n)} في المصحف؟`,
      nameOf(n + 1),
      this.otherSurahs([n, n + 1], n),
      { quran: false },
    );
  }

  private ayatCount(): StageQuestion | null {
    if (this.openings.length === 0) return null;
    const s = this.pick(this.openings);
    const key = `c${s}`;
    if (this.used.has(key)) return null;
    const count = getSurahMeta(s)?.numAyas ?? 0;
    const wrong = new Set<number>();
    for (let guard = 0; wrong.size < 3 && guard < 50; guard++) {
      const d = 1 + this.below(5);
      const v = this.below(2) === 0 ? count - d : count + d;
      if (v >= 3 && v !== count) wrong.add(v);
    }
    if (wrong.size < 3) return null;
    this.used.add(key);
    return this.question(
      'AYAT_COUNT',
      `كم عدد آيات سورة ${nameOf(s)}؟`,
      `${count}`,
      [...wrong].map(String),
      { quran: false },
    );
  }

  // ── Options ──

  /**
   * Three from [pool], different from [right], from [avoid] and from each
   * other; null when the pool has too few.
   */
  private distinct(
    pool: readonly string[],
    right: string,
    avoid?: string,
  ): string[] | null {
    if (pool.length < 3) return null;
    const seen = new Set([plain(right)]);
    if (avoid !== undefined) seen.add(plain(avoid));
    const out: string[] = [];
    for (let guard = 0; out.length < 3 && guard < 200; guard++) {
      const c = this.pick(pool);
      const p = plain(c);
      if (seen.has(p)) continue;
      seen.add(p);
      out.push(c);
    }
    return out.length === 3 ? out : null;
  }

  /** The juz's surahs and those within [reach] of [s] in the mushaf. */
  private nearby(s: number, reach: number): number[] {
    const out = new Set(this.near);
    for (let n = Math.max(1, s - reach); n <= Math.min(114, s + reach); n++)
      out.add(n);
    return [...out];
  }

  private otherSurahs(exclude: readonly number[], near: number): string[] {
    const pool = this.nearby(near, 4).filter((n) => !exclude.includes(n));
    return this.shuffle(pool).slice(0, 3).map(nameOf);
  }

  private question(
    kind: QuizKind,
    prompt: string,
    right: string,
    wrong: readonly string[],
    more: { quote?: string; quran?: boolean } = {},
  ): StageQuestion {
    const options = this.shuffle([right, ...wrong]);
    return {
      kind,
      prompt,
      quote: more.quote ?? null,
      options,
      quran: more.quran ?? true,
      answer: options.indexOf(right),
    };
  }

  private pick<T>(list: readonly T[]): T {
    return list[this.below(list.length)];
  }

  private shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.below(i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
}
