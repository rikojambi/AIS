import { describe, expect, it } from 'vitest';
import {
  correctedItemTotal,
  cronbachAlpha,
  difficultyIndex,
  discriminationIndex,
  interpretDifficulty,
  interpretDiscrimination,
  interpretReliability,
  kr20,
  mean,
  median,
  paginate,
  pearsonCorrelation,
  scoreAnswer,
  pointBiserial,
  standardDeviation,
  variance,
} from '../src/index.js';

describe('statistik dasar', () => {
  it('menghitung mean, varians sampel, simpangan baku, dan median', () => {
    expect(mean([2, 4, 6, 8])).toBe(5);
    expect(mean([])).toBeNull();
    expect(variance([2, 4, 6, 8])).toBeCloseTo(6.6667, 3);
    expect(variance([5])).toBeNull();
    expect(standardDeviation([2, 4, 6, 8])).toBeCloseTo(2.582, 3);
    expect(median([8, 2, 6, 4])).toBe(5);
    expect(median([3, 1, 2])).toBe(2);
  });

  it('menghitung korelasi Pearson dan menolak input tidak valid', () => {
    expect(pearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 6);
    expect(pearsonCorrelation([1, 2, 3], [1, 1, 1])).toBeNull();
    expect(pearsonCorrelation([1, 2], [1, 2, 3])).toBeNull();
  });
});

describe('analisis butir soal', () => {
  const itemA = [1, 1, 1, 1, 0, 0, 0, 0];
  const itemB = [1, 1, 0, 0, 1, 1, 0, 0];
  const total = itemA.map((a, index) => a + itemB[index]!);

  it('menghitung indeks kesukaran dan daya pembeda', () => {
    expect(difficultyIndex(4, 8)).toBe(0.5);
    expect(difficultyIndex(1, 0)).toBeNull();
    expect(discriminationIndex(0.8, 0.2)).toBeCloseTo(0.6, 6);
    expect(interpretDifficulty(0.2)).toBe('Sukar');
    expect(interpretDifficulty(0.5)).toBe('Sedang');
    expect(interpretDifficulty(0.9)).toBe('Mudah');
    expect(interpretDiscrimination(-0.1)).toContain('ditinjau');
    expect(interpretDiscrimination(0.5)).toBe('Daya pembeda baik');
  });

  it('menghitung korelasi butir-total dan korelasi point-biserial', () => {
    const point = pointBiserial(itemA, total);
    expect(point).not.toBeNull();
    expect(Math.abs(point!)).toBeLessThanOrEqual(1);
    const corrected = correctedItemTotal(itemA, total);
    expect(corrected).not.toBeNull();
    expect(corrected!).toBeGreaterThan(-1);
    expect(corrected!).toBeLessThanOrEqual(1);
    expect(correctedItemTotal([1, 0], total)).toBeNull();
  });

  it('menghitung KR-20 dan Cronbach alpha', () => {
    const binary = [
      [1, 1, 1, 0, 1, 0],
      [1, 1, 0, 1, 1, 0],
      [1, 0, 1, 1, 0, 1],
      [0, 1, 1, 1, 1, 1],
    ];
    const kr = kr20(binary);
    expect(kr).not.toBeNull();
    expect(kr!).toBeLessThanOrEqual(1);
    expect(kr20([[1, 1], [0, 0]])).toBeNull();
    // Semua responden memiliki total sama => varians nol => KR-20 tidak terdefinisi.
    expect(kr20([[1, 1, 0], [1, 0, 1], [0, 1, 1]])).toBeNull();

    const partial = [
      [2, 3, 1, 4, 2],
      [3, 2, 2, 3, 1],
      [1, 1, 3, 4, 2],
    ];
    const alpha = cronbachAlpha(partial);
    expect(alpha).not.toBeNull();
    expect(alpha!).toBeLessThanOrEqual(1);
    expect(interpretReliability(null)).toContain('Belum dapat dihitung');
    expect(interpretReliability(0.8)).toBe('Reliabilitas baik');
  });
});

describe('utilitas umum', () => {
  it('membagi data untuk pagination dengan aman', () => {
    const result = paginate([1, 2, 3, 4, 5], 2, 2);
    expect(result.items).toEqual([3, 4]);
    expect(result.meta).toMatchObject({ page: 2, perPage: 2, total: 5, totalPages: 3 });
    expect(paginate([1], 0, 999).meta.perPage).toBe(200);
  });
});

describe('penilaian jawaban otomatis', () => {
  it('menilai pilihan ganda dan kompleks secara parsial', () => {
    const mc = {
      type: 'multiple_choice',
      options: [
        { id: 'a', label: 'A', isCorrect: false },
        { id: 'b', label: 'B', isCorrect: true },
      ],
    };
    expect(scoreAnswer(mc, ['b'])).toMatchObject({ isCorrect: true, ratio: 1 });
    expect(scoreAnswer(mc, ['a'])).toMatchObject({ isCorrect: false, ratio: 0 });

    const complex = {
      type: 'multiple_response',
      options: [
        { id: 'a', label: 'A', isCorrect: true },
        { id: 'b', label: 'B', isCorrect: true },
        { id: 'c', label: 'C', isCorrect: false },
      ],
    };
    expect(scoreAnswer(complex, ['a', 'b'])).toMatchObject({ isCorrect: true, ratio: 1 });
    expect(scoreAnswer(complex, ['a'])).toMatchObject({ isCorrect: false, ratio: 0.5 });
    expect(scoreAnswer(complex, ['a', 'c'])).toMatchObject({ isCorrect: false, ratio: 0 });
  });

  it('menilai uraian singkat dan mencocokkan', () => {
    const short = { type: 'short_answer', rubric: { acceptedAnswers: ['5', 'Lima'] } };
    expect(scoreAnswer(short, ' 5. ').isCorrect).toBe(true);
    expect(scoreAnswer(short, '6').isCorrect).toBe(false);

    const matching = {
      type: 'matching',
      pairs: [
        { id: 'p1', leftContent: '2+2', rightContent: '4' },
        { id: 'p2', leftContent: '2+3', rightContent: '5' },
      ],
    };
    expect(scoreAnswer(matching, { p1: '4', p2: '5' })).toMatchObject({ isCorrect: true, ratio: 1 });
    expect(scoreAnswer(matching, { p1: '4', p2: '6' })).toMatchObject({ isCorrect: false, ratio: 0.5 });
  });
});
