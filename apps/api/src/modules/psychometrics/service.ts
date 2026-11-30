import { and, asc, desc, eq, inArray, or, type SQL } from 'drizzle-orm';
import {
  assessmentParticipants,
  assessmentQuestions,
  assessmentResults,
  assessments,
  classes,
  itemAnalyses,
  learningObjectives,
  manualScores,
  questionOptions,
  questions,
  reliabilityAnalyses,
  scoringRubrics,
  studentProgress,
  studentAnswers,
  students,
  subjects,
  users,
} from '@ais/schema';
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
  pointBiserial,
  round as roundShared,
} from '@ais/shared';
import { db } from '../../db/client.js';
import { badRequest, notFound } from '../../errors.js';
import { resolveSchoolId } from '../../services/scope.js';
import type { AuthContext } from '../../types.js';
import type {
  AnalyzeInput,
  RemedialInput,
  RubricCreateInput,
  RubricListInput,
  RubricUpdateInput,
} from './schemas.js';

const ANALYSIS_METHOD = 'klasik-2026-1';

function combine(...conditions: Array<SQL | undefined>): SQL | undefined {
  const list = conditions.filter((condition): condition is SQL => Boolean(condition));
  if (!list.length) return undefined;
  return list.reduce((current, next) => and(current, next)!);
}

function round(value: number, digits = 3): number {
  return roundShared(value, digits);
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-ax * ax);
  return sign * y;
}

function normalCdf(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

function significanceOf(r: number | null, sampleSize: number): number | null {
  if (r === null || !Number.isFinite(r) || Math.abs(r) >= 1 || sampleSize <= 2) return null;
  const t = Math.abs(r) * Math.sqrt((sampleSize - 2) / (1 - r * r));
  return round(Math.max(0, Math.min(1, 2 * (1 - normalCdf(t)))), 4);
}

function answerKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === 'string') return [value.trim()].filter(Boolean);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['optionIds', 'labels', 'answers', 'value']) {
      const candidate = record[key];
      const list = Array.isArray(candidate)
        ? candidate
        : candidate === undefined
          ? []
          : [candidate];
      const strings = list.map((item) => String(item).trim()).filter(Boolean);
      if (strings.length) return strings;
    }
  }
  return [];
}

async function loadAssessment(schoolId: string, assessmentId: string) {
  const [assessment] = await db
    .select({
      id: assessments.id,
      name: assessments.name,
      mode: assessments.mode,
      schoolId: assessments.schoolId,
      subjectName: subjects.name,
    })
    .from(assessments)
    .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
    .where(and(eq(assessments.id, assessmentId), eq(assessments.schoolId, schoolId)))
    .limit(1);
  if (!assessment) throw notFound('Asesmen');
  return assessment;
}

export async function listAssessments(ctx: AuthContext, schoolId?: string) {
  const resolved = resolveSchoolId(ctx, schoolId);
  return db
    .select({
      id: assessments.id,
      name: assessments.name,
      mode: assessments.mode,
      subjectName: subjects.name,
    })
    .from(assessments)
    .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
    .where(eq(assessments.schoolId, resolved))
    .orderBy(desc(assessments.createdAt));
}

export async function analyzeAssessment(ctx: AuthContext, input: AnalyzeInput) {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  const assessment = await loadAssessment(schoolId, input.assessmentId);

  const [aqueous, resultRows, questionRows] = await Promise.all([
    db
      .select({ questionId: assessmentQuestions.questionId, points: assessmentQuestions.points })
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.assessmentId, assessment.id))
      .orderBy(asc(assessmentQuestions.orderIndex)),
    db
      .select({
        participantId: assessmentResults.participantId,
        totalScore: assessmentResults.totalScore,
        percentage: assessmentResults.percentage,
      })
      .from(assessmentResults)
      .innerJoin(assessmentParticipants, eq(assessmentResults.participantId, assessmentParticipants.id))
      .where(eq(assessmentParticipants.assessmentId, assessment.id)),
    db
      .select({
        id: questions.id,
        stem: questions.stem,
        type: questions.type,
        cognitiveLevel: questions.cognitiveLevel,
        tpId: questions.tpId,
        rubric: questions.rubric,
      })
      .from(questions)
      .where(eq(questions.schoolId, schoolId))
      .orderBy(asc(questions.stem)),
  ]);

  const questionIds = aqueous.map((row) => row.questionId);
  if (!questionIds.length) throw badRequest('Asesmen ini belum memiliki soal.');
  if (resultRows.length < 3) throw badRequest('Analisis memerlukan minimal 3 partisipan dengan hasil.');

  const participantIds = resultRows.map((row) => row.participantId);
  const answers = await db
    .select({
      participantId: studentAnswers.participantId,
      questionId: studentAnswers.questionId,
      score: studentAnswers.score,
      isCorrect: studentAnswers.isCorrect,
      answer: studentAnswers.answer,
    })
    .from(studentAnswers)
    .where(
      and(
        inArray(studentAnswers.participantId, participantIds),
        inArray(studentAnswers.questionId, questionIds),
      ),
    );

  const manual = await db
    .select({
      participantId: manualScores.participantId,
      questionId: manualScores.questionId,
      score: manualScores.score,
    })
    .from(manualScores)
    .where(
      and(
        inArray(manualScores.participantId, participantIds),
        inArray(manualScores.questionId, questionIds),
      ),
    );

  const options = await db
    .select({
      questionId: questionOptions.questionId,
      id: questionOptions.id,
      label: questionOptions.label,
      content: questionOptions.content,
      isCorrect: questionOptions.isCorrect,
    })
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, questionIds))
    .orderBy(asc(questionOptions.orderIndex));

  const answerMap = new Map<string, (typeof answers)[number]>();
  for (const answer of answers) answerMap.set(`${answer.participantId}:${answer.questionId}`, answer);
  const manualMap = new Map<string, number>();
  for (const row of manual) manualMap.set(`${row.participantId}:${row.questionId}`, row.score);
  const optionsByQuestion = new Map<string, typeof options>();
  for (const option of options) {
    const list = optionsByQuestion.get(option.questionId) ?? [];
    list.push(option);
    optionsByQuestion.set(option.questionId, list);
  }

  const sortedResults = [...resultRows].sort((a, b) => b.totalScore - a.totalScore);
  const groupSize = Math.max(1, Math.floor(sortedResults.length * 0.27));
  const upperIds = new Set(sortedResults.slice(0, groupSize).map((row) => row.participantId));
  const lowerIds = new Set(sortedResults.slice(-groupSize).map((row) => row.participantId));
  const totals = sortedResults.map((row) => row.totalScore);
  const binaryMatrix: number[][] = [];
  const partialMatrix: number[][] = [];

  for (const aq of aqueous) {
    const points = aq.points > 0 ? aq.points : 1;
    const binary: number[] = [];
    const partial: number[] = [];
    for (const result of sortedResults) {
      const key = `${result.participantId}:${aq.questionId}`;
      const answer = answerMap.get(key);
      const manualScore = manualMap.get(key);
      const ratio =
        manualScore !== undefined
          ? clamp(manualScore / points)
          : answer
            ? clamp((answer.score ?? (answer.isCorrect ? points : 0)) / points)
            : 0;
      partial.push(ratio);
      binary.push(ratio >= 0.5 ? 1 : 0);
    }
    binaryMatrix.push(binary);
    partialMatrix.push(partial);
  }

  const kr = kr20(binaryMatrix);
  const alpha = cronbachAlpha(partialMatrix);
  const coefficient = kr ?? alpha ?? 0;
  const computedAt = new Date();
  const values = aqueous.map((aq, index) => {
    const binary = binaryMatrix[index]!;
    const partial = partialMatrix[index]!;
    const p = difficultyIndex(binary.reduce((sum, value) => sum + value, 0), binary.length) ?? 0;
    const upperRate = mean(binary.filter((_, participantIndex) => upperIds.has(sortedResults[participantIndex]!.participantId))) ?? 0;
    const lowerRate = mean(binary.filter((_, participantIndex) => lowerIds.has(sortedResults[participantIndex]!.participantId))) ?? 0;
    const discrimination = discriminationIndex(upperRate, lowerRate);
    const rpb = pointBiserial(binary, totals);
    const corrected = correctedItemTotal(binary, totals);
    const significance = significanceOf(rpb, binary.length);

    const question = questionRows.find((row) => row.id === aq.questionId);
    const questionOptionsForItem = optionsByQuestion.get(aq.questionId) ?? [];
    const distractorAnalysis =
      question?.type === 'multiple_choice' || question?.type === 'multiple_response'
        ? questionOptionsForItem.map((option) => {
            const keys = new Set([option.id, option.label, option.content]);
            const all = sortedResults.reduce((count, result) => {
              const answer = answerMap.get(`${result.participantId}:${aq.questionId}`);
              return count + (answer && answerKeys(answer.answer).some((key) => keys.has(key)) ? 1 : 0);
            }, 0);
            const upper = sortedResults.reduce((count, result, participantIndex) => {
              if (!upperIds.has(result.participantId)) return count;
              const answer = answerMap.get(`${result.participantId}:${aq.questionId}`);
              return count + (answer && answerKeys(answer.answer).some((key) => keys.has(key)) ? 1 : 0);
            }, 0);
            const lower = sortedResults.reduce((count, result, participantIndex) => {
              if (!lowerIds.has(result.participantId)) return count;
              const answer = answerMap.get(`${result.participantId}:${aq.questionId}`);
              return count + (answer && answerKeys(answer.answer).some((key) => keys.has(key)) ? 1 : 0);
            }, 0);
            return {
              optionId: option.id,
              label: option.label,
              content: option.content,
              isCorrect: option.isCorrect,
              all,
              upper,
              lower,
              flagged: !option.isCorrect && upper > lower,
            };
          })
        : [];

    let recommendation = 'pertahankan';
    if (discrimination < 0) recommendation = 'buang-butir';
    else if (p < 0.3 && discrimination < 0.2) recommendation = 'revisi-sukar';
    else if (p > 0.85 && discrimination < 0.2) recommendation = 'perbaiki-pengecoh';

    return {
      assessmentId: assessment.id,
      questionId: aq.questionId,
      method: ANALYSIS_METHOD,
      sampleSize: binary.length,
      difficultyIndex: round(p),
      discriminationIndex: round(discrimination),
      itemTotalCorrelation: roundShared(rpb ?? 0, 4),
      correctedItemTotal: roundShared(corrected ?? 0, 4),
      coefficient: roundShared(coefficient, 4),
      significance,
      distractorAnalysis,
      interpretation: `${interpretDifficulty(p)}; ${interpretDiscrimination(discrimination)}`,
      recommendation,
      computedAt,
    };
  });

  await db.transaction(async (tx) => {
    await tx.insert(itemAnalyses).values(values);
    await tx.insert(reliabilityAnalyses).values({
      assessmentId: assessment.id,
      method: kr !== null ? 'KR-20' : 'Cronbach-alpha',
      itemCount: aqueous.length,
      sampleSize: resultRows.length,
      coefficient: roundShared(coefficient, 4),
      interpretation: interpretReliability(coefficient),
      note: `KR-20 = ${kr === null ? 'tidak dapat dihitung' : roundShared(kr, 4)}; Cronbach alpha = ${alpha === null ? 'tidak dapat dihitung' : roundShared(alpha, 4)}`,
      computedAt,
    });
  });

  return {
    assessment,
    sampleSize: resultRows.length,
    itemCount: aqueous.length,
    coefficient: roundShared(coefficient, 4),
    interpretation: interpretReliability(coefficient),
    items: values.map((item) => ({
      questionId: item.questionId,
      stem: questionRows.find((row) => row.id === item.questionId)?.stem ?? '',
      difficultyIndex: item.difficultyIndex,
      discriminationIndex: item.discriminationIndex,
      itemTotalCorrelation: item.itemTotalCorrelation,
      correctedItemTotal: item.correctedItemTotal,
      significance: item.significance,
      distractorAnalysis: item.distractorAnalysis,
      interpretation: item.interpretation,
      recommendation: item.recommendation,
    })),
    computedAt,
  };
}

export async function listItemAnalyses(ctx: AuthContext, input: { schoolId?: string; assessmentId: string; questionId?: string }) {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  await loadAssessment(schoolId, input.assessmentId);
  const rows = await db
    .select({
      id: itemAnalyses.id,
      questionId: itemAnalyses.questionId,
      stem: questions.stem,
      method: itemAnalyses.method,
      sampleSize: itemAnalyses.sampleSize,
      difficultyIndex: itemAnalyses.difficultyIndex,
      discriminationIndex: itemAnalyses.discriminationIndex,
      itemTotalCorrelation: itemAnalyses.itemTotalCorrelation,
      correctedItemTotal: itemAnalyses.correctedItemTotal,
      coefficient: itemAnalyses.coefficient,
      significance: itemAnalyses.significance,
      distractorAnalysis: itemAnalyses.distractorAnalysis,
      interpretation: itemAnalyses.interpretation,
      recommendation: itemAnalyses.recommendation,
      computedAt: itemAnalyses.computedAt,
    })
    .from(itemAnalyses)
    .innerJoin(questions, eq(itemAnalyses.questionId, questions.id))
    .where(
      and(
        eq(itemAnalyses.assessmentId, input.assessmentId),
        input.questionId ? eq(itemAnalyses.questionId, input.questionId) : undefined,
      ),
    )
    .orderBy(desc(itemAnalyses.computedAt), asc(questions.stem));
  return rows;
}

export async function listReliability(ctx: AuthContext, input: { schoolId?: string; assessmentId: string }) {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  await loadAssessment(schoolId, input.assessmentId);
  return db
    .select()
    .from(reliabilityAnalyses)
    .where(eq(reliabilityAnalyses.assessmentId, input.assessmentId))
    .orderBy(desc(reliabilityAnalyses.computedAt));
}

export async function reliabilityHistory(ctx: AuthContext, schoolId?: string) {
  const resolved = resolveSchoolId(ctx, schoolId);
  return db
    .select({
      id: reliabilityAnalyses.id,
      assessmentId: reliabilityAnalyses.assessmentId,
      assessmentName: assessments.name,
      method: reliabilityAnalyses.method,
      itemCount: reliabilityAnalyses.itemCount,
      sampleSize: reliabilityAnalyses.sampleSize,
      coefficient: reliabilityAnalyses.coefficient,
      interpretation: reliabilityAnalyses.interpretation,
      note: reliabilityAnalyses.note,
      computedAt: reliabilityAnalyses.computedAt,
    })
    .from(reliabilityAnalyses)
    .innerJoin(assessments, eq(reliabilityAnalyses.assessmentId, assessments.id))
    .where(eq(assessments.schoolId, resolved))
    .orderBy(desc(reliabilityAnalyses.computedAt))
    .limit(50);
}

export async function hotsAnalysis(ctx: AuthContext, input: { schoolId?: string; assessmentId: string }) {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  const assessment = await loadAssessment(schoolId, input.assessmentId);
  const rows = await db
    .select({
      questionId: questions.id,
      stem: questions.stem,
      type: questions.type,
      cognitiveLevel: questions.cognitiveLevel,
      knowledgeDimension: questions.knowledgeDimension,
      indicatorId: questions.indicatorId,
      rubric: questions.rubric,
      points: assessmentQuestions.points,
    })
    .from(assessmentQuestions)
    .innerJoin(questions, eq(assessmentQuestions.questionId, questions.id))
    .where(eq(assessmentQuestions.assessmentId, assessment.id))
    .orderBy(asc(assessmentQuestions.orderIndex));

  const levels = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'] as const;
  const distribution = levels.map((level) => ({
    level,
    count: rows.filter((row) => row.cognitiveLevel === level).length,
  }));
  const hotsCount = rows.filter((row) => ['C4', 'C5', 'C6'].includes(row.cognitiveLevel ?? '')).length;
  const issues = rows
    .filter(
      (row) =>
        !row.cognitiveLevel ||
        !row.indicatorId ||
        (row.type === 'short_answer' && (!row.rubric || !Object.keys(row.rubric as object).length)),
    )
    .map((row) => ({
      questionId: row.questionId,
      stem: row.stem,
      reasons: [
        !row.cognitiveLevel ? 'level kognitif belum diisi' : null,
        !row.indicatorId ? 'indikator belum dipetakan' : null,
        row.type === 'short_answer' && !row.rubric ? 'rubrik uraian belum diisi' : null,
      ].filter((reason): reason is string => Boolean(reason)),
    }));

  return {
    assessment,
    total: rows.length,
    distribution,
    hotsCount,
    hotsPercentage: rows.length ? roundShared((hotsCount / rows.length) * 100, 2) : 0,
    authenticCount: rows.filter((row) => row.type === 'short_answer' && row.rubric).length,
    issues,
    recommendation:
      (rows.length ? (hotsCount / rows.length) * 100 : 0) < 40
        ? 'Tambahkan soal C4-C6 dan petakan indikator untuk meningkatkan dimensi HOTS.'
        : 'Komposisi HOTS sudah memadai; pertahankan dan periksa rubrik uraian.',
  };
}

export async function listRubrics(ctx: AuthContext, input: RubricListInput) {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  const conditions = [or(eq(assessments.schoolId, schoolId), eq(questions.schoolId, schoolId))];
  if (input.assessmentId) conditions.push(eq(scoringRubrics.assessmentId, input.assessmentId));
  if (input.questionId) conditions.push(eq(scoringRubrics.questionId, input.questionId));
  return db
    .select({
      id: scoringRubrics.id,
      assessmentId: scoringRubrics.assessmentId,
      assessmentName: assessments.name,
      questionId: scoringRubrics.questionId,
      questionStem: questions.stem,
      name: scoringRubrics.name,
      criteria: scoringRubrics.criteria,
      levels: scoringRubrics.levels,
      maxScore: scoringRubrics.maxScore,
    })
    .from(scoringRubrics)
    .leftJoin(assessments, eq(scoringRubrics.assessmentId, assessments.id))
    .leftJoin(questions, eq(scoringRubrics.questionId, questions.id))
    .where(and(...conditions))
    .orderBy(desc(scoringRubrics.id));
}

async function verifyRubricScope(schoolId: string, input: { assessmentId?: string; questionId?: string }) {
  if (input.assessmentId) await loadAssessment(schoolId, input.assessmentId);
  if (input.questionId) {
    const [question] = await db
      .select({ id: questions.id })
      .from(questions)
      .where(and(eq(questions.id, input.questionId), eq(questions.schoolId, schoolId)))
      .limit(1);
    if (!question) throw notFound('Soal');
  }
}

export async function createRubric(ctx: AuthContext, input: RubricCreateInput) {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  await verifyRubricScope(schoolId, input);
  const [row] = await db
    .insert(scoringRubrics)
    .values({
      assessmentId: input.assessmentId ?? null,
      questionId: input.questionId ?? null,
      name: input.name,
      criteria: input.criteria,
      levels: input.levels,
      maxScore: input.maxScore,
    })
    .returning();
  return row!;
}

export async function updateRubric(ctx: AuthContext, rubricId: string, input: RubricUpdateInput) {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  await verifyRubricScope(schoolId, input);
  const [existing] = await db
    .select({ id: scoringRubrics.id })
    .from(scoringRubrics)
    .leftJoin(assessments, eq(scoringRubrics.assessmentId, assessments.id))
    .leftJoin(questions, eq(scoringRubrics.questionId, questions.id))
    .where(
      and(
        eq(scoringRubrics.id, rubricId),
        or(eq(assessments.schoolId, schoolId), eq(questions.schoolId, schoolId)),
      ),
    )
    .limit(1);
  if (!existing) throw notFound('Rubrik');
  const [row] = await db
    .update(scoringRubrics)
    .set({
      name: input.name,
      criteria: input.criteria,
      levels: input.levels,
      maxScore: input.maxScore,
    })
    .where(eq(scoringRubrics.id, rubricId))
    .returning();
  return row!;
}

export async function deleteRubric(ctx: AuthContext, rubricId: string, schoolId?: string) {
  const resolved = resolveSchoolId(ctx, schoolId);
  const [existing] = await db
    .select({ id: scoringRubrics.id, name: scoringRubrics.name })
    .from(scoringRubrics)
    .leftJoin(assessments, eq(scoringRubrics.assessmentId, assessments.id))
    .leftJoin(questions, eq(scoringRubrics.questionId, questions.id))
    .where(
      and(
        eq(scoringRubrics.id, rubricId),
        or(eq(assessments.schoolId, resolved), eq(questions.schoolId, resolved)),
      ),
    )
    .limit(1);
  if (!existing) throw notFound('Rubrik');
  await db.delete(scoringRubrics).where(eq(scoringRubrics.id, rubricId));
  return existing;
}

export async function authenticAssessment(ctx: AuthContext, input: { schoolId?: string; assessmentId: string }) {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  const assessment = await loadAssessment(schoolId, input.assessmentId);
  const [rubrics, manual] = await Promise.all([
    db
      .select({
        id: scoringRubrics.id,
        name: scoringRubrics.name,
        questionId: scoringRubrics.questionId,
        stem: questions.stem,
        criteria: scoringRubrics.criteria,
        levels: scoringRubrics.levels,
        maxScore: scoringRubrics.maxScore,
      })
      .from(scoringRubrics)
      .leftJoin(questions, eq(scoringRubrics.questionId, questions.id))
      .where(eq(scoringRubrics.assessmentId, assessment.id))
      .orderBy(asc(scoringRubrics.name)),
    db
      .select({
        rubricId: manualScores.rubricId,
        score: manualScores.score,
        note: manualScores.note,
        studentName: users.fullName,
      })
      .from(manualScores)
      .innerJoin(assessmentParticipants, eq(manualScores.participantId, assessmentParticipants.id))
      .innerJoin(students, eq(assessmentParticipants.studentId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .where(eq(assessmentParticipants.assessmentId, assessment.id))
      .orderBy(desc(manualScores.createdAt)),
  ]);
  return { assessment, rubrics, manualScores: manual };
}

export async function remedialRecommendations(ctx: AuthContext, input: RemedialInput) {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  const rows = await db
    .select({
      studentId: students.id,
      studentName: users.fullName,
      className: classes.name,
      tpId: learningObjectives.id,
      tpCode: learningObjectives.code,
      tpDescription: learningObjectives.description,
      score: studentProgress.score,
      masteryLevel: studentProgress.masteryLevel,
      trend: studentProgress.trend,
      evidence: studentProgress.evidence,
      computedAt: studentProgress.computedAt,
    })
    .from(studentProgress)
    .innerJoin(students, eq(studentProgress.studentId, students.id))
    .innerJoin(users, eq(students.userId, users.id))
    .innerJoin(learningObjectives, eq(studentProgress.tpId, learningObjectives.id))
    .leftJoin(classes, eq(students.classId, classes.id))
    .where(
      combine(
        eq(studentProgress.schoolId, schoolId),
        input.classId ? eq(students.classId, input.classId) : undefined,
        input.studentId ? eq(students.id, input.studentId) : undefined,
      ),
    )
    .orderBy(asc(studentProgress.score), asc(users.fullName));
  return rows.map((row) => ({
    ...row,
    action: row.score < 50 ? 'remedial' : 'pengayaan',
    note:
      row.score < 50
        ? `Ketercapaian ${row.tpCode} masih rendah; berikan latihan remedial terarah.`
        : `Ketercapaian ${row.tpCode} cukup; berikan pengayaan untuk memperkuat pemahaman.`,
  }));
}
