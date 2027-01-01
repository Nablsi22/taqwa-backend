import { JUZ_STARTS } from './contest.rules';
import { QUARTER_STARTS } from './quarter-starts';
import { HeardPassage, heldAyat, heldShare, reachedJuz } from './reached-juz';
import {
  Ayah,
  StageQuestion,
  StageQuiz,
  levelRange,
  plain,
  quranText,
} from './stage-quiz';
import {
  judge,
  levelOrder,
  livesAt,
  parseRef,
  stageRef,
  stagesAhead,
  waitLabel,
} from './stage.logic';

// ═══════════════════════════════════════════════════════════════════════════
// «المراحل» — the rules being protected:
//   • a student is asked from the juz he has reached, never from جزء عمّ for
//     a revision he made there;
//   • every question is true to the mushaf, with one right option;
//   • five lives, all back five hours after the last one lost, by the
//     database's clock;
//   • a stage is passed with eight of ten.
// ═══════════════════════════════════════════════════════════════════════════

const DAY = (n: number) =>
  new Date(Date.UTC(2026, 9, 10 + n)).toISOString().slice(0, 10);
const p = (
  day: number,
  surah: number,
  fromAya: number,
  toAya: number,
): HeardPassage => ({ day: DAY(day), surah, fromAya, toAya });
const juz = (...args: Parameters<typeof reachedJuz>) => reachedJuz(...args).juz;

describe('the juz he has reached', () => {
  // التوبة, juz 10 from 8:41 to 9:92
  const ten = [p(0, 8, 41, 60), p(3, 8, 61, 75), p(7, 9, 1, 18)];

  it('stays at the tenth when he revises جزء عمّ', () => {
    expect(juz([...ten, p(10, 78, 1, 40)], null)).toBe(10);
    expect(
      juz([...ten, p(10, 78, 1, 40), p(14, 79, 1, 46), p(17, 80, 1, 42)], null),
    ).toBe(10);
    expect(
      juz([p(0, 112, 1, 4), ...ten.map((x) => ({ ...x })), p(9, 87, 1, 19)], {
        juz: [30],
        surahs: [],
      }),
    ).toBe(10);
  });

  it('stays at the tenth when he goes back to the ninth', () => {
    const back = [p(10, 7, 142, 170), p(10, 9, 19, 33)];
    expect(juz([...ten, ...back], null)).toBe(10);
  });

  it('goes on to the next as soon as he starts it', () => {
    const to92 = [...ten, p(10, 9, 19, 59), p(14, 9, 60, 92)];
    expect(juz(to92, null)).toBe(10);
    expect(juz([...to92, p(17, 9, 93, 110)], null)).toBe(11);
    // One passage that ends in the eleventh.
    expect(juz([...ten, p(10, 9, 74, 105)], null)).toBe(11);
  });

  it('follows one who goes backwards from the end of the mushaf', () => {
    const list = [
      p(0, 58, 1, 22),
      p(3, 59, 1, 24),
      p(7, 65, 1, 12),
      p(7, 66, 1, 12),
    ];
    expect(juz(list, { juz: [29, 30], surahs: [] })).toBe(28);
    expect(
      juz([...list, p(10, 51, 31, 60), p(14, 52, 1, 49)], {
        juz: [29, 30],
        surahs: [],
      }),
    ).toBe(27);
  });

  it('is not moved by آية الكرسي or الفاتحة', () => {
    const beginner = [p(0, 1, 1, 7), p(0, 114, 1, 6), p(3, 113, 1, 5)];
    expect(juz(beginner, null)).toBe(30);
    expect(juz([...beginner, p(7, 2, 255, 255)], null)).toBe(30);
  });

  it('uses the old memorization when nothing was recited', () => {
    const before = (...list: number[]) => ({ juz: list, surahs: [] });
    expect(juz([], before(30, 1, 2, 3, 4, 5, 6, 7, 8, 9))).toBe(9);
    expect(juz([], before(30, 29, 28, 27, 26))).toBe(26);
    expect(juz([], before(30))).toBe(30);
    expect(juz([], { juz: [], surahs: [18] })).toBe(15);
    expect(reachedJuz([], null)).toEqual({ juz: 30, by: 'NONE' });
  });

  it('asks where he revises when all he recites he held before', () => {
    const held = { juz: [30, 1, 2, 3, 4, 5, 6, 7, 8, 9], surahs: [] };
    expect(
      reachedJuz([p(0, 5, 82, 108), p(3, 5, 109, 120), p(7, 6, 1, 40)], held),
    ).toEqual({ juz: 7, by: 'REVISED' });
  });

  it('obeys the instructor', () => {
    expect(reachedJuz(ten, null, 4)).toEqual({ juz: 4, by: 'CHOSEN' });
  });

  /**
   * Students of every kind, with revisions mixed in, followed for months.
   * The old rule (the last recitation) sent one in eight of these days to
   * جزء عمّ.
   */
  it('is right for students who revise as they go', () => {
    let seed = 20270101;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const text = quranText();
    const cut = (from: number, to: number, day: number): HeardPassage[] => {
      const out: HeardPassage[] = [];
      for (let i = from; i < to; i++) {
        const a = text.ayat[i];
        const last = out[out.length - 1];
        if (last && last.surah === a.surah) last.toAya = a.aya;
        else out.push(p(day, a.surah, a.aya, a.aya));
      }
      return out;
    };
    let days = 0;
    let right = 0;
    let amma = 0;
    for (let n = 0; n < 240; n++) {
      const forward = n % 2 === 0;
      const order = forward
        ? [30, ...Array.from({ length: 27 }, (_, i) => i + 1)]
        : Array.from({ length: 30 }, (_, i) => 30 - i);
      let step = 1 + Math.floor(rnd() * 14);
      let at = levelRange(order[step], 1)[0];
      const heard: HeardPassage[] = [];
      for (let d = 0; d < 24; d++) {
        const end = levelRange(order[step], 8)[1];
        const to = Math.min(end, at + 8 + Math.floor(rnd() * 20));
        const today = [cut(at, to, d * 4)];
        if (rnd() < 0.4) {
          const old = rnd() < 0.4 ? 30 : order[step - 1];
          const [a, b] = levelRange(old, 1 + Math.floor(rnd() * 8));
          today.push(cut(a, b, d * 4));
        }
        if (rnd() < 0.5) today.reverse();
        heard.push(...today.flat());
        const truth = order[step];
        at = to;
        if (to === end && step + 1 < order.length) {
          step++;
          at = levelRange(order[step], 1)[0];
        }
        if (d < 2) continue;
        const got = juz(heard, null);
        days++;
        if (got === truth) right++;
        if (got >= 28 && truth < 28) amma++;
      }
    }
    expect(right / days).toBeGreaterThan(0.93);
    expect(amma / days).toBeLessThan(0.01);
  });
});

describe('the quarters of a juz', () => {
  it('cover the mushaf once, and begin where the ajza’ begin', () => {
    expect(QUARTER_STARTS).toHaveLength(240);
    JUZ_STARTS.forEach((start, i) =>
      expect(QUARTER_STARTS[i * 8]).toEqual(start),
    );
    let at = 0;
    for (let j = 1; j <= 30; j++)
      for (let l = 1; l <= 8; l++) {
        const [from, to] = levelRange(j, l);
        expect(from).toBe(at);
        expect(to).toBeGreaterThan(from + 3);
        at = to;
      }
    expect(at).toBe(6236);
  });

  it('asks first what he has recited', () => {
    const held = heldAyat([p(0, 9, 34, 75)], null);
    expect(levelOrder(10, held)).toEqual([5, 6, 7, 1, 2, 3, 4, 8]);
    expect(heldShare(held, ...levelRange(10, 5))).toBe(1);
  });

  it('walks جزء عمّ from its short surahs', () => {
    expect(levelOrder(30, heldAyat([], null))).toEqual([
      8, 7, 6, 5, 4, 3, 2, 1,
    ]);
  });
});

describe('the questions', () => {
  const text = quranText();
  const same = (a: string, b: string) => plain(a) === plain(b);
  const lines = text.ayat.map((v) => ({ v, words: v.text.split(' ') }));
  /** Ayat whose text begins with (or is) what is shown. */
  const matching = (shown: string): Ayah[] => {
    const cut = shown.endsWith(' …');
    const words = (cut ? shown.slice(0, -2) : shown).split(' ');
    return lines
      .filter(
        (o) =>
          (cut || o.words.length === words.length) &&
          words.every((w, i) => o.words[i] === w),
      )
      .map((o) => o.v);
  };
  const next = (v: Ayah, step: number) =>
    text.ayat[text.at[v.surah] + v.aya - 1 + step];

  it('hold the whole Quran', () => {
    expect(text.ayat).toHaveLength(6236);
    expect(plain(text.ayat[6235].text)).toBe('من الجنة والناس');
  });

  const check = (q: StageQuestion, from: number, to: number) => {
    expect(q.options).toHaveLength(4);
    expect(new Set(q.options.map(plain)).size).toBe(4);
    const right = q.options[q.answer];
    const inScope = (v: Ayah) => {
      const i = text.at[v.surah] + v.aya - 1;
      return i >= from && i < to;
    };
    switch (q.kind) {
      case 'COMPLETE': {
        const [v, more] = matching(q.quote as string);
        expect(more).toBeUndefined();
        expect(inScope(v)).toBe(true);
        const head = (q.quote as string).slice(0, -2);
        const rest = v.text.slice(head.length + 1);
        const cut = right.endsWith(' …');
        if (cut) expect(rest.startsWith(right.slice(0, -2))).toBe(true);
        else expect(rest).toBe(right);
        break;
      }
      case 'NEXT':
      case 'BEFORE': {
        const [v, more] = matching(q.quote as string);
        expect(more).toBeUndefined();
        expect(inScope(v)).toBe(true);
        const asked = next(v, q.kind === 'NEXT' ? 1 : -1);
        expect(asked.surah).toBe(v.surah);
        expect(matching(right)).toContain(asked);
        break;
      }
      case 'EARLIER': {
        const places = q.options.map((o) => {
          const [v, more] = matching(o);
          expect(more).toBeUndefined();
          return text.at[v.surah] + v.aya - 1;
        });
        expect(Math.min(...places)).toBe(places[q.answer]);
        break;
      }
      case 'WHICH_SURAH': {
        const [v, more] = matching(q.quote as string);
        expect(more).toBeUndefined();
        expect(same(right, nameOf(v.surah))).toBe(true);
        break;
      }
      case 'OPENING': {
        const s = surahIn(q.prompt, /سورة (.+)؟$/);
        expect(matching(right)).toContain(text.ayat[text.at[s]]);
        break;
      }
      case 'NEXT_SURAH': {
        const s = surahIn(q.prompt, /بعد سورة (.+) في المصحف؟$/);
        expect(right).toBe(nameOf(s + 1));
        break;
      }
      case 'AYAT_COUNT': {
        const s = surahIn(q.prompt, /سورة (.+)؟$/);
        const n = text.ayat.filter((v) => v.surah === s).length;
        expect(right).toBe(`${n}`);
        break;
      }
    }
  };

  const names = new Map<number, string>();
  const nameOf = (s: number) => {
    if (names.size === 0) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const {
        getSurahMeta,
      } = require('../../quran-metadata/quran-ayat-pages.util');
      for (let n = 1; n <= 114; n++) names.set(n, getSurahMeta(n).nameAr);
    }
    return names.get(s) ?? '';
  };
  const surahIn = (prompt: string, re: RegExp) => {
    nameOf(1);
    const name = re.exec(prompt)?.[1] ?? '';
    const hit = [...names].find(([, n]) => n === name);
    expect(hit).toBeDefined();
    return hit?.[0] ?? 0;
  };

  it('are ten, distinct and right, in every quarter and round', () => {
    for (let j = 1; j <= 30; j++)
      for (let l = 1; l <= 8; l++)
        for (const round of [1, 2]) {
          const list = new StageQuiz(j, l, round).build(10);
          expect(list).toHaveLength(10);
          const asked = list.map((q) => `${q.kind}|${q.quote}|${q.prompt}`);
          const unique = new Set(
            asked.map((a, i) => (list[i].quote ? a : a + list[i].options[0])),
          );
          expect(unique.size).toBeGreaterThanOrEqual(9);
          const [from, to] = levelRange(j, l);
          for (const q of list) check(q, from, to);
        }
  });

  it('put the right answer in every place alike', () => {
    const at = [0, 0, 0, 0];
    for (let i = 0; i < 150; i++)
      for (const q of new StageQuiz(10, 1 + (i % 8)).build(10)) at[q.answer]++;
    for (const n of at) expect(n / 1500).toBeGreaterThan(0.2);
  });
});

describe('the road', () => {
  it('writes and reads a stage', () => {
    for (const s of [
      { juz: 1, level: 1, round: 1 },
      { juz: 30, level: 8, round: 12 },
    ])
      expect(parseRef(stageRef(s))).toEqual(s);
    // As stored before rounds existed.
    expect(parseRef('j16l2')).toEqual({ juz: 16, level: 2, round: 1 });
    for (const bad of ['', 'j0l1', 'j31l1', 'j1l9', 'j1l1r1', "j1l1'--"])
      expect(parseRef(bad)).toBeNull();
  });

  it('goes round again until he starts another juz', () => {
    const order = [1, 2, 3, 4, 5, 6, 7, 8];
    const first = stagesAhead(10, order, new Set(['j10l1', 'j10l2', 'j30l1']));
    expect(first[0]).toEqual({ juz: 10, level: 3, round: 1 });
    expect(first).toHaveLength(6);
    const all = new Set(order.map((l) => `j10l${l}`));
    expect(stagesAhead(10, order, all)[0]).toEqual({
      juz: 10,
      level: 1,
      round: 2,
    });
  });
});

describe('the lives', () => {
  const at = (h: number, m = 0) => new Date(Date.UTC(2027, 0, 1, h, m));

  it('come back together five hours after the last one lost', () => {
    const hurt = { lives: 2, hurtAt: at(10) };
    expect(livesAt(hurt, at(10))).toEqual({ left: 2, max: 5, backIn: 18000 });
    expect(livesAt(hurt, at(14, 59))).toEqual({ left: 2, max: 5, backIn: 60 });
    expect(livesAt(hurt, at(15))).toEqual({ left: 5, max: 5, backIn: 0 });
    expect(livesAt(null, at(10))).toEqual({ left: 5, max: 5, backIn: 0 });
  });

  it('never ask for a longer wait than the rule', () => {
    expect(livesAt({ lives: 0, hurtAt: at(20) }, at(10)).backIn).toBe(18000);
  });

  it('say how long in words', () => {
    expect(waitLabel(18000)).toBe('5 ساعات');
    expect(waitLabel(3600 + 120)).toBe('ساعة ودقيقتين');
    expect(waitLabel(7200 + 660)).toBe('ساعتين و11 دقيقة');
    expect(waitLabel(10)).toBe('دقيقة');
  });
});

describe('marking', () => {
  const answers = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1];
  const wrong = (n: number) => answers.map((a, i) => (i < n ? (a + 1) % 4 : a));

  it('passes with eight of ten', () => {
    expect(judge(answers, wrong(2), false, 3)).toEqual({
      score: 8,
      misses: 2,
      state: 'PASSED',
    });
  });

  it('stops at the third mistake, and when the lives are gone', () => {
    expect(judge(answers, wrong(3).slice(0, 3), false, 2).state).toBe('FAILED');
    expect(judge(answers, wrong(1).slice(0, 1), false, 0).state).toBe('FAILED');
    expect(judge(answers, wrong(1).slice(0, 1), false, 4).state).toBe('OPEN');
  });

  it('lets a revision go to its end', () => {
    expect(judge(answers, wrong(5).slice(0, 5), true, 0).state).toBe('OPEN');
    expect(judge(answers, wrong(5), true, 0).state).toBe('FAILED');
  });
});
