/** Utilitas murni yang dipakai bersama API dan frontend. */

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Varians sampel (n-1). */
export function variance(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const m = mean(values)!;
  return values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1);
}

export function standardDeviation(values: readonly number[]): number | null {
  const v = variance(values);
  return v === null ? null : Math.sqrt(v);
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

export function pearsonCorrelation(x: readonly number[], y: readonly number[]): number | null {
  if (x.length !== y.length || x.length < 3) return null;
  const mx = mean(x)!;
  const my = mean(y)!;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < x.length; i++) {
    const dx = x[i]! - mx;
    const dy = y[i]! - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 === 0 || dy2 === 0) return null;
  return num / Math.sqrt(dx2 * dy2);
}

/** Korelasi point-biserial antara jawaban dikotomis (0/1) dan skor total. */
export function pointBiserial(
  dichotomous: readonly number[],
  total: readonly number[],
): number | null {
  return pearsonCorrelation(dichotomous, total);
}

/** Korelasi item-total yang dikoreksi (total dikurangi skor butir ini). */
export function correctedItemTotal(
  item: readonly number[],
  total: readonly number[],
): number | null {
  if (item.length !== total.length) return null;
  const rest = total.map((t, i) => t - item[i]!);
  return pearsonCorrelation(item, rest);
}

/** P = B / N untuk butir dikotomis; untuk skor parsial pakai normalizedScore. */
export function difficultyIndex(correctCount: number, sampleSize: number): number | null {
  if (sampleSize <= 0) return null;
  return correctCount / sampleSize;
}

/** D = PA - PB (kelompok atas vs bawah). */
export function discriminationIndex(upperProportion: number, lowerProportion: number): number {
  return upperProportion - lowerProportion;
}

/** KR-20 untuk butir dikotomis. */
export function kr20(binaryItems: readonly number[][]): number | null {
  const k = binaryItems.length;
  if (k < 2 || binaryItems[0]!.length < 3) return null;
  const n = binaryItems[0]!.length;
  if (binaryItems.some((row) => row.length !== n)) return null;

  const totals = Array.from({ length: n }, (_, i) => binaryItems.reduce((s, row) => s + row[i]!, 0));
  const varTotal = variance(totals);
  if (varTotal === null || varTotal === 0) return null;

  let sumPQ = 0;
  for (const row of binaryItems) {
    const p = mean(row)!;
    sumPQ += p * (1 - p);
  }
  return (k / (k - 1)) * (1 - sumPQ / varTotal);
}

/** Cronbach's Alpha untuk item dengan skor parsial. */
export function cronbachAlpha(items: readonly number[][]): number | null {
  const k = items.length;
  if (k < 2 || items[0]!.length < 3) return null;
  const n = items[0]!.length;
  if (items.some((row) => row.length !== n)) return null;

  const totals = Array.from({ length: n }, (_, i) => items.reduce((s, row) => s + row[i]!, 0));
  const varTotal = variance(totals);
  if (varTotal === null || varTotal === 0) return null;

  const sumVar = items.reduce((s, row) => s + (variance(row) ?? 0), 0);
  return (k / (k - 1)) * (1 - sumVar / varTotal);
}

export function interpretDifficulty(p: number | null): string {
  if (p === null) return 'Belum dapat dihitung';
  if (p <= 0.3) return 'Sukar';
  if (p <= 0.7) return 'Sedang';
  return 'Mudah';
}

export function interpretDiscrimination(d: number): string {
  if (d <= 0) return 'Tidak membedakan / perlu ditinjau';
  if (d < 0.2) return 'Daya pembeda rendah';
  if (d < 0.4) return 'Daya pembeda sedang';
  return 'Daya pembeda baik';
}

export function interpretReliability(r: number | null): string {
  if (r === null) return 'Belum dapat dihitung (minimal 2 butir & 3 responden)';
  if (r < 0.5) return 'Reliabilitas rendah';
  if (r < 0.7) return 'Reliabilitas sedang';
  if (r < 0.9) return 'Reliabilitas baik';
  return 'Reliabilitas sangat baik';
}

export function round(value: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round((value + Number.EPSILON) * f) / f;
}

export function formatIndonesianNumber(value: number, digits = 2): string {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** Aturan kelengkapan butir soal; dipakai API saat menyimpan dan UI saat pratinjau. */
export function validateQuestionDraft(draft: {
  type: string;
  stem: string;
  tpId?: string | null;
  options?: ReadonlyArray<{ isCorrect?: boolean }>;
  pairs?: ReadonlyArray<unknown>;
  rubric?: unknown;
}): string[] {
  const errors: string[] = [];
  if (!draft.stem || draft.stem.trim().length < 3) errors.push('Stem soal minimal 3 karakter.');
  if (!draft.tpId) errors.push('Setiap soal wajib terhubung ke Tujuan Pembelajaran (TP).');

  if (draft.type === 'multiple_choice' || draft.type === 'multiple_response') {
    const options = draft.options ?? [];
    if (options.length < 2) errors.push('Pilihan ganda memerlukan minimal 2 opsi jawaban.');
    if (options.length > 6) errors.push('Pilihan ganda maksimal 6 opsi jawaban.');
    const correct = options.filter((option) => option.isCorrect).length;
    if (draft.type === 'multiple_choice' && correct !== 1) {
      errors.push('Pilihan ganda harus memiliki tepat satu kunci jawaban.');
    }
    if (draft.type === 'multiple_response' && correct < 2) {
      errors.push('Pilihan ganda kompleks harus memiliki minimal dua kunci jawaban.');
    }
  }

  if (draft.type === 'matching' && (draft.pairs?.length ?? 0) < 2) {
    errors.push('Soal pencocokan memerlukan minimal 2 pasangan.');
  }

  if (draft.type === 'short_answer') {
    const rubric = draft.rubric as { acceptedAnswers?: unknown } | null | undefined;
    const answers = Array.isArray(rubric?.acceptedAnswers)
      ? rubric!.acceptedAnswers!.filter((value) => typeof value === 'string' && value.trim())
      : [];
    if (answers.length === 0) errors.push('Soal uraian singkat memerlukan minimal satu jawaban accepted pada rubrik.');
  }

  return errors;
}

export function paginate<T>(items: readonly T[], page: number, perPage: number) {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safePerPage = Math.min(200, Math.max(1, Math.floor(perPage) || 20));
  const start = (safePage - 1) * safePerPage;
  return {
    items: items.slice(start, start + safePerPage),
    meta: {
      page: safePage,
      perPage: safePerPage,
      total: items.length,
      totalPages: Math.max(1, Math.ceil(items.length / safePerPage)),
    },
  };
}

export interface ScoringOption {
  id?: string | null;
  label?: string | null;
  content?: string | null;
  isCorrect?: boolean | null;
  score?: number | null;
}

export interface ScoringPair {
  id?: string | null;
  leftContent?: string | null;
  rightContent?: string | null;
}

export interface ScoringQuestion {
  type: string;
  options?: ReadonlyArray<ScoringOption> | null;
  pairs?: ReadonlyArray<ScoringPair> | null;
  rubric?: { acceptedAnswers?: unknown; maxScore?: number } | null;
}

export interface AnswerScore {
  isCorrect: boolean;
  /** Proporsi nilai 0..1; dikalikan poin butir oleh API. */
  ratio: number;
  matched: number;
  total: number;
}

export function normalizeAnswerText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase('id-ID')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:!?]+$/g, '');
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item ?? '').trim()).filter(Boolean);
  if (typeof value === 'string') return [value.trim()].filter(Boolean);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const list = record.optionIds ?? record.labels ?? record.answers ?? record.value;
    if (Array.isArray(list)) return list.map((item) => String(item ?? '').trim()).filter(Boolean);
    if (list !== undefined) return asStringList(list);
  }
  return [];
}

/**
 * Penilaian otomatis untuk pilihan ganda, pilihan ganda kompleks (parsial),
 * uraian singkat, dan mencocokkan. Jawaban dikirim sebagai id/label opsi,
 * teks, atau peta pasangan `{ [pairId]: rightContent }`.
 */
export function scoreAnswer(question: ScoringQuestion, answer: unknown): AnswerScore {
  const options = question.options ?? [];
  const pairs = question.pairs ?? [];

  if (question.type === 'multiple_choice' || question.type === 'multiple_response') {
    const correct = options.filter((option) => option.isCorrect);
    const total = Math.max(1, correct.length);
    const keys = new Set(
      correct.flatMap((option) => [option.id, option.label, option.content].filter(Boolean) as string[]),
    );
    const selected = asStringList(answer);
    const hits = selected.filter((item) => keys.has(item)).length;
    const wrong = selected.length - hits;
    if (question.type === 'multiple_choice') {
      const correctOne = selected.length === 1 && hits === 1 && wrong === 0;
      return { isCorrect: correctOne, ratio: correctOne ? 1 : 0, matched: hits, total: 1 };
    }
    const exact = selected.length === correct.length && hits === correct.length && wrong === 0;
    const ratio = Math.max(0, Math.min(1, (hits - wrong) / total));
    return { isCorrect: exact, ratio: exact ? 1 : ratio, matched: hits, total: correct.length };
  }

  if (question.type === 'short_answer') {
    const accepted = Array.isArray(question.rubric?.acceptedAnswers)
      ? question.rubric!.acceptedAnswers!.map((item) => normalizeAnswerText(item)).filter(Boolean)
      : [];
    const raw =
      answer && typeof answer === 'object' && 'text' in (answer as Record<string, unknown>)
        ? (answer as Record<string, unknown>).text
        : answer;
    const given = normalizeAnswerText(raw);
    const ok = Boolean(given) && accepted.includes(given);
    return { isCorrect: ok, ratio: ok ? 1 : 0, matched: ok ? 1 : 0, total: accepted.length || 1 };
  }

  if (question.type === 'matching') {
    const correct = pairs.filter((pair) => pair.rightContent);
    if (correct.length === 0) return { isCorrect: false, ratio: 0, matched: 0, total: 0 };
    const given: Record<string, string> =
      answer && typeof answer === 'object' && !Array.isArray(answer)
        ? Object.fromEntries(
            Object.entries(answer as Record<string, unknown>).map(([key, value]) => [key, normalizeAnswerText(value)]),
          )
        : {};
    let hits = 0;
    for (const pair of correct) {
      const key = pair.id ?? pair.leftContent ?? '';
      const value = given[key] ?? given[String(pair.leftContent)] ?? '';
      if (value && value === normalizeAnswerText(pair.rightContent)) hits += 1;
    }
    const exact = hits === correct.length;
    return { isCorrect: exact, ratio: hits / correct.length, matched: hits, total: correct.length };
  }

  return { isCorrect: false, ratio: 0, matched: 0, total: 0 };
}

/** Aturan integritas ujian: memetakan event browser ke peringatan pengawas. */
export interface ExamIntegrityRule {
  ruleCode: string;
  level: 'normal' | 'attention' | 'unusual' | 'review';
  message: string;
}

export const EXAM_INTEGRITY_RULES: Readonly<Record<string, ExamIntegrityRule>> = {
  window_blur: {
    ruleCode: 'tab_switch',
    level: 'attention',
    message: 'Siswa meninggalkan jendela ujian (blur).',
  },
  visibility_hidden: {
    ruleCode: 'tab_switch',
    level: 'attention',
    message: 'Tab ujian kehilangan fokus atau disembunyikan.',
  },
  fullscreen_exit: {
    ruleCode: 'fullscreen_exit',
    level: 'review',
    message: 'Siswa keluar dari mode layar penuh saat ujian.',
  },
  copy_attempt: {
    ruleCode: 'copy_attempt',
    level: 'unusual',
    message: 'Siswa mencoba menyalin teks saat ujian.',
  },
  paste_attempt: {
    ruleCode: 'paste_attempt',
    level: 'unusual',
    message: 'Siswa mencoba menempelkan teks saat ujian.',
  },
  context_menu: {
    ruleCode: 'context_menu',
    level: 'attention',
    message: 'Siswa membuka menu konteks browser saat ujian.',
  },
  devtools_attempt: {
    ruleCode: 'devtools_attempt',
    level: 'review',
    message: 'Siswa mencoba membuka alat pengembang browser.',
  },
  seb_key_mismatch: {
    ruleCode: 'seb_key_mismatch',
    level: 'review',
    message: 'Percobaan memulai ujian tanpa kunci kiosk/SEB yang valid.',
  },
};

export function integrityRuleFor(eventType: string): ExamIntegrityRule | null {
  return EXAM_INTEGRITY_RULES[eventType] ?? null;
}
