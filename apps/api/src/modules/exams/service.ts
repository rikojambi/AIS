import { createHash, randomBytes } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import {
  academicYears,
  answerEvents,
  assessmentBlueprints,
  assessmentParticipants,
  assessmentQuestions,
  assessmentResults,
  assessments,
  classes,
  examEvents,
  examSessions,
  examWarnings,
  learningObjectives,
  manualScores,
  questionMedia,
  questionOptions,
  questionPairs,
  questions,
  semesters,
  studentAnswers,
  students,
  subjects,
  users,
} from '@ais/schema';
import { integrityRuleFor, scoreAnswer } from '@ais/shared';
import type { AuthContext } from '../../types.js';
import { db } from '../../db/client.js';
import { badRequest, conflict, forbidden, notFound } from '../../errors.js';
import { broadcastToMonitors, broadcastToUsers } from '../../realtime/ws.js';
import type { z } from 'zod';
import type {
  assessmentCreateSchema,
  assessmentQuestionSchema,
  assessmentUpdateSchema,
  blueprintCreateSchema,
  blueprintUpdateSchema,
  examEventsSchema,
  examSyncSchema,
  generateSchema,
  manualScoreSchema,
  participantsSchema,
  participantUpdateSchema,
  setQuestionsSchema,
} from './schemas.js';

type AssessmentInput = z.infer<typeof assessmentCreateSchema>;
type AssessmentPatch = z.infer<typeof assessmentUpdateSchema>;
type BlueprintInput = z.infer<typeof blueprintCreateSchema>;
type BlueprintPatch = z.infer<typeof blueprintUpdateSchema>;
type ParticipantInput = z.infer<typeof participantsSchema>;
type ParticipantPatch = z.infer<typeof participantUpdateSchema>;
type QuestionRef = z.infer<typeof assessmentQuestionSchema>;
type SyncInput = z.infer<typeof examSyncSchema>;
type ManualScoreInput = z.infer<typeof manualScoreSchema>;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function monitoringSettings(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const settings = value as Record<string, unknown>;
  const monitoring = settings.monitoring;
  if (!monitoring || typeof monitoring !== 'object' || Array.isArray(monitoring)) return {};
  return monitoring as Record<string, unknown>;
}

function isKioskRequired(settings: unknown): boolean {
  return monitoringSettings(settings).kioskMode === true;
}

function integrityRuleForEvent(eventType: string) {
  const normalized = eventType === 'tab_blur' ? 'window_blur' : eventType;
  return integrityRuleFor(normalized);
}

function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function plain(value: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value ?? {})) as Record<string, unknown>;
}

export async function requireAssessment(id: string, schoolId: string) {
  const [row] = await db
    .select()
    .from(assessments)
    .where(and(eq(assessments.id, id), eq(assessments.schoolId, schoolId)))
    .limit(1);
  if (!row) throw notFound('Asesmen');
  return row;
}

export async function listAssessments(schoolId: string, query: {
  page: number;
  perPage: number;
  search?: string;
  subjectId?: string;
  isPublished?: 'true' | 'false';
}) {
  const conditions: SQL[] = [eq(assessments.schoolId, schoolId)];
  if (query.subjectId) conditions.push(eq(assessments.subjectId, query.subjectId));
  if (query.isPublished) conditions.push(eq(assessments.isPublished, query.isPublished === 'true'));
  if (query.search) conditions.push(sql`${assessments.name} ilike ${`%${query.search}%`}`);
  const where = and(...conditions);
  const rows = await db
    .select({
      id: assessments.id,
      name: assessments.name,
      mode: assessments.mode,
      subjectId: assessments.subjectId,
      subjectName: subjects.name,
      durationMinutes: assessments.durationMinutes,
      startAt: assessments.startAt,
      endAt: assessments.endAt,
      kktp: assessments.kktp,
      isPublished: assessments.isPublished,
      createdAt: assessments.createdAt,
    })
    .from(assessments)
    .leftJoin(subjects, eq(assessments.subjectId, subjects.id))
    .where(where)
    .orderBy(desc(assessments.createdAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage);
  const [count] = await db.select({ value: sql<number>`count(*)::int` }).from(assessments).where(where);
  const [questionCounts, participantCounts] = await Promise.all([
    db
      .select({ assessmentId: assessmentQuestions.assessmentId, value: sql<number>`count(*)::int` })
      .from(assessmentQuestions)
      .innerJoin(assessments, eq(assessmentQuestions.assessmentId, assessments.id))
      .where(eq(assessments.schoolId, schoolId))
      .groupBy(assessmentQuestions.assessmentId),
    db
      .select({ assessmentId: assessmentParticipants.assessmentId, value: sql<number>`count(*)::int` })
      .from(assessmentParticipants)
      .innerJoin(assessments, eq(assessmentParticipants.assessmentId, assessments.id))
      .where(eq(assessments.schoolId, schoolId))
      .groupBy(assessmentParticipants.assessmentId),
  ]);
  const countOf = (list: Array<{ assessmentId: string; value: number }>, id: string) =>
    list.find((item) => item.assessmentId === id)?.value ?? 0;
  return {
    items: rows.map((row) => ({
      ...row,
      questionCount: countOf(questionCounts, row.id),
      participantCount: countOf(participantCounts, row.id),
    })),
    meta: {
      page: query.page,
      perPage: query.perPage,
      total: count?.value ?? 0,
      totalPages: Math.max(1, Math.ceil((count?.value ?? 0) / query.perPage)),
    },
  };
}

async function assertReferences(input: AssessmentInput | AssessmentPatch, schoolId: string): Promise<void> {
  if (input.subjectId) {
    const [row] = await db
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.id, input.subjectId), eq(subjects.schoolId, schoolId)))
      .limit(1);
    if (!row) throw badRequest('Mata pelajaran tidak ditemukan di sekolah ini.');
  }
  if (input.academicYearId) {
    const [row] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(and(eq(academicYears.id, input.academicYearId), eq(academicYears.schoolId, schoolId)))
      .limit(1);
    if (!row) throw badRequest('Tahun pelajaran tidak ditemukan di sekolah ini.');
  }
  if (input.semesterId) {
    const [row] = await db
      .select({ id: semesters.id })
      .from(semesters)
      .where(and(eq(semesters.id, input.semesterId), eq(semesters.schoolId, schoolId)))
      .limit(1);
    if (!row) throw badRequest('Semester tidak ditemukan di sekolah ini.');
  }
  if (input.startAt && input.endAt && input.startAt >= input.endAt) {
    throw badRequest('Waktu selesai harus setelah waktu mulai.');
  }
}

export async function createAssessment(input: AssessmentInput, schoolId: string, actorId: string) {
  await assertReferences(input, schoolId);
  const [row] = await db
    .insert(assessments)
    .values({
      ...input,
      schoolId,
      createdBy: actorId,
      settings: (input.settings ?? null) as never,
    })
    .returning();
  return row!;
}

export async function updateAssessment(id: string, patch: AssessmentPatch, schoolId: string) {
  const existing = await requireAssessment(id, schoolId);
  await assertReferences(patch, schoolId);
  const [row] = await db
    .update(assessments)
    .set({ ...patch, settings: patch.settings === undefined ? undefined : (patch.settings as never) })
    .where(eq(assessments.id, existing.id))
    .returning();
  return row!;
}

export async function deleteAssessment(id: string, schoolId: string) {
  const row = await requireAssessment(id, schoolId);
  const [active] = await db
    .select({ id: examSessions.id })
    .from(examSessions)
    .where(and(eq(examSessions.assessmentId, id), eq(examSessions.status, 'active')))
    .limit(1);
  if (active) throw conflict('Asesmen memiliki sesi aktif. Selesaikan atau hentikan sesi terlebih dahulu.');
  await db.delete(assessments).where(eq(assessments.id, row.id));
}

export async function getAssessmentDetail(id: string, schoolId: string) {
  const assessment = await requireAssessment(id, schoolId);
  const [blueprints, questionRows, participants, resultRows] = await Promise.all([
    db.select().from(assessmentBlueprints).where(eq(assessmentBlueprints.assessmentId, id)).orderBy(asc(assessmentBlueprints.id)),
    db.select().from(assessmentQuestions).where(eq(assessmentQuestions.assessmentId, id)).orderBy(asc(assessmentQuestions.orderIndex)),
    db
      .select({
        id: assessmentParticipants.id,
        studentId: assessmentParticipants.studentId,
        status: assessmentParticipants.status,
        attemptCount: assessmentParticipants.attemptCount,
        fullName: users.fullName,
      })
      .from(assessmentParticipants)
      .innerJoin(students, eq(assessmentParticipants.studentId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .where(eq(assessmentParticipants.assessmentId, id)),
    db.select().from(assessmentResults).where(eq(assessmentResults.assessmentId, id)),
  ]);
  return {
    ...assessment,
    blueprints,
    questionCount: questionRows.length,
    participantCount: participants.length,
    publishedResultCount: resultRows.filter((row) => row.publishedAt).length,
  };
}

export async function createBlueprint(assessmentId: string, input: BlueprintInput, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  if (input.tpId) {
    const [tp] = await db
      .select({ id: learningObjectives.id })
      .from(learningObjectives)
      .where(and(eq(learningObjectives.id, input.tpId), eq(learningObjectives.schoolId, schoolId)))
      .limit(1);
    if (!tp) throw badRequest('TP tidak ditemukan di sekolah ini.');
  }
  const [row] = await db
    .insert(assessmentBlueprints)
    .values({ ...input, assessmentId })
    .returning();
  return row!;
}

export async function updateBlueprint(assessmentId: string, blueprintId: string, patch: BlueprintPatch, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  const [row] = await db
    .update(assessmentBlueprints)
    .set(patch)
    .where(and(eq(assessmentBlueprints.id, blueprintId), eq(assessmentBlueprints.assessmentId, assessmentId)))
    .returning();
  if (!row) throw notFound('Blueprint');
  return row;
}

export async function deleteBlueprint(assessmentId: string, blueprintId: string, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  await db
    .delete(assessmentBlueprints)
    .where(and(eq(assessmentBlueprints.id, blueprintId), eq(assessmentBlueprints.assessmentId, assessmentId)));
}

async function questionMap(ids: string[]) {
  if (ids.length === 0) return new Map<string, Record<string, unknown>>();
  const [rows, options, pairs, media] = await Promise.all([
    db.select().from(questions).where(inArray(questions.id, ids)),
    db.select().from(questionOptions).where(inArray(questionOptions.questionId, ids)),
    db.select().from(questionPairs).where(inArray(questionPairs.questionId, ids)),
    db.select().from(questionMedia).where(inArray(questionMedia.questionId, ids)),
  ]);
  const result = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    result.set(row.id, {
      ...row,
      options: options.filter((item) => item.questionId === row.id).sort((a, b) => a.orderIndex - b.orderIndex),
      pairs: pairs.filter((item) => item.questionId === row.id).sort((a, b) => a.orderIndex - b.orderIndex),
      media: media.filter((item) => item.questionId === row.id),
    });
  }
  return result;
}

export async function listAssessmentQuestions(assessmentId: string, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  const refs = await db
    .select()
    .from(assessmentQuestions)
    .where(eq(assessmentQuestions.assessmentId, assessmentId))
    .orderBy(asc(assessmentQuestions.orderIndex));
  const map = await questionMap(refs.map((ref) => ref.questionId));
  return refs
    .map((ref, index) => ({
      id: ref.id,
      questionId: ref.questionId,
      orderIndex: ref.orderIndex ?? index,
      points: ref.points,
      packageLabel: ref.packageLabel,
      question: map.get(ref.questionId) ?? null,
    }))
    .filter((item) => item.question);
}

export async function setAssessmentQuestions(
  assessmentId: string,
  input: z.infer<typeof setQuestionsSchema>,
  schoolId: string,
) {
  const assessment = await requireAssessment(assessmentId, schoolId);
  const ids = [...new Set(input.items.map((item) => item.questionId))];
  const valid = await db
    .select({ id: questions.id })
    .from(questions)
    .where(and(inArray(questions.id, ids), eq(questions.schoolId, schoolId), eq(questions.subjectId, assessment.subjectId)));
  if (valid.length !== ids.length) throw badRequest('Sebagian soal tidak ditemukan atau beda mata pelajaran.');
  await db.transaction(async (tx) => {
    if (input.replace) await tx.delete(assessmentQuestions).where(eq(assessmentQuestions.assessmentId, assessmentId));
    const [count] = await tx
      .select({ value: sql<number>`count(*)::int` })
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.assessmentId, assessmentId));
    for (const [index, item] of input.items.entries()) {
      const existing = await tx
        .select({ id: assessmentQuestions.id })
        .from(assessmentQuestions)
        .where(and(eq(assessmentQuestions.assessmentId, assessmentId), eq(assessmentQuestions.questionId, item.questionId)))
        .limit(1);
      if (existing.length) {
        await tx
          .update(assessmentQuestions)
          .set({ points: item.points, packageLabel: item.packageLabel })
          .where(eq(assessmentQuestions.id, existing[0]!.id));
      } else {
        await tx.insert(assessmentQuestions).values({
          assessmentId,
          questionId: item.questionId,
          points: item.points,
          packageLabel: item.packageLabel,
          orderIndex: (count?.value ?? 0) + index,
        });
      }
    }
  });
  return listAssessmentQuestions(assessmentId, schoolId);
}

export async function removeAssessmentQuestion(assessmentId: string, questionId: string, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  await db
    .delete(assessmentQuestions)
    .where(and(eq(assessmentQuestions.assessmentId, assessmentId), eq(assessmentQuestions.questionId, questionId)));
}

export async function generateQuestions(assessmentId: string, input: z.infer<typeof generateSchema>, schoolId: string) {
  const assessment = await requireAssessment(assessmentId, schoolId);
  const blueprints = await db
    .select()
    .from(assessmentBlueprints)
    .where(eq(assessmentBlueprints.assessmentId, assessmentId));
  if (blueprints.length === 0) throw badRequest('Tambahkan blueprint terlebih dahulu.');
  const random = seededRandom(`${assessmentId}:generate:${Date.now()}`);
  const chosen: QuestionRef[] = [];
  for (const blueprint of blueprints) {
    const conditions: SQL[] = [
      eq(questions.schoolId, schoolId),
      eq(questions.subjectId, assessment.subjectId),
      eq(questions.isArchived, false),
      isNull(questions.deletedAt),
    ];
    if (blueprint.tpId) conditions.push(eq(questions.tpId, blueprint.tpId));
    if (blueprint.cognitiveLevel) conditions.push(eq(questions.cognitiveLevel, blueprint.cognitiveLevel));
    if (blueprint.difficulty) conditions.push(eq(questions.difficultyPlanned, blueprint.difficulty));
    const candidates = await db
      .select({ id: questions.id })
      .from(questions)
      .where(and(...conditions))
      .orderBy(desc(questions.createdAt))
      .limit(300);
    const picked = shuffle(candidates, random)
      .filter((item) => !chosen.some((ref) => ref.questionId === item.id))
      .slice(0, blueprint.targetCount);
    for (const item of picked) {
      chosen.push({ questionId: item.id, points: input.pointsPerQuestion, packageLabel: 'A' });
    }
  }
  if (chosen.length === 0) throw badRequest('Tidak ada soal yang cocok dengan blueprint.');
  const items: QuestionRef[] = chosen.map((item) => ({ ...item, packageLabel: input.packageLabel }));
  return setAssessmentQuestions(assessmentId, { items, replace: input.replace }, schoolId);
}

export async function listParticipants(assessmentId: string, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  return db
    .select({
      id: assessmentParticipants.id,
      studentId: assessmentParticipants.studentId,
      classId: assessmentParticipants.classId,
      className: classes.name,
      studentName: users.fullName,
      nisn: students.nisn,
      status: assessmentParticipants.status,
      attemptCount: assessmentParticipants.attemptCount,
      startedAt: assessmentParticipants.startedAt,
      finishedAt: assessmentParticipants.finishedAt,
      deadlineAt: assessmentParticipants.deadlineAt,
    })
    .from(assessmentParticipants)
    .innerJoin(students, eq(assessmentParticipants.studentId, students.id))
    .innerJoin(users, eq(students.userId, users.id))
    .leftJoin(classes, eq(assessmentParticipants.classId, classes.id))
    .where(eq(assessmentParticipants.assessmentId, assessmentId))
    .orderBy(asc(students.nisn));
}

export async function addParticipants(assessmentId: string, input: ParticipantInput, schoolId: string) {
  const assessment = await requireAssessment(assessmentId, schoolId);
  const studentIds = new Set(input.studentIds ?? []);
  if (input.classIds?.length) {
    const members = await db
      .select({ studentId: students.id, classId: students.classId })
      .from(students)
      .where(and(inArray(students.classId, input.classIds), eq(students.schoolId, schoolId)));
    for (const member of members) studentIds.add(member.studentId);
  }
  if (studentIds.size === 0) throw badRequest('Tidak ada siswa yang cocok dengan pilihan tersebut.');
  const valid = await db
    .select({ id: students.id, classId: students.classId })
    .from(students)
    .where(and(inArray(students.id, [...studentIds]), eq(students.schoolId, schoolId)));
  if (valid.length !== studentIds.size) throw badRequest('Sebagian siswa tidak ditemukan di sekolah ini.');
  const existing = await db
    .select({ studentId: assessmentParticipants.studentId })
    .from(assessmentParticipants)
    .where(eq(assessmentParticipants.assessmentId, assessmentId));
  const known = new Set(existing.map((row) => row.studentId));
  let added = 0;
  for (const student of valid) {
    if (known.has(student.id)) continue;
    await db.insert(assessmentParticipants).values({
      assessmentId,
      studentId: student.id,
      classId: student.classId,
      status: assessment.isPublished ? 'ready' : 'invited',
    });
    added += 1;
  }
  return { added, total: known.size + added };
}

export async function updateParticipant(
  assessmentId: string,
  participantId: string,
  patch: ParticipantPatch,
  schoolId: string,
) {
  await requireAssessment(assessmentId, schoolId);
  const [row] = await db
    .update(assessmentParticipants)
    .set(patch)
    .where(and(eq(assessmentParticipants.id, participantId), eq(assessmentParticipants.assessmentId, assessmentId)))
    .returning();
  if (!row) throw notFound('Peserta');
  return row;
}

export async function removeParticipant(assessmentId: string, participantId: string, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  const [active] = await db
    .select({ id: examSessions.id })
    .from(examSessions)
    .where(and(eq(examSessions.participantId, participantId), eq(examSessions.status, 'active')))
    .limit(1);
  if (active) throw conflict('Peserta sedang mengerjakan ujian.');
  await db
    .delete(assessmentParticipants)
    .where(and(eq(assessmentParticipants.id, participantId), eq(assessmentParticipants.assessmentId, assessmentId)));
}

export async function publishAssessment(id: string, published: boolean, schoolId: string) {
  const assessment = await requireAssessment(id, schoolId);
  if (published) {
    const [count] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.assessmentId, id));
    if ((count?.value ?? 0) === 0) throw badRequest('Asesmen belum memiliki soal.');
    await db
      .update(assessmentParticipants)
      .set({ status: 'ready' })
      .where(and(eq(assessmentParticipants.assessmentId, id), eq(assessmentParticipants.status, 'invited')));
  }
  await db.update(assessments).set({ isPublished: published }).where(eq(assessments.id, assessment.id));
  return { id: assessment.id, isPublished: published };
}

/* ------------------------------------------------------------------ */
/* Penilaian                                                           */
/* ------------------------------------------------------------------ */

async function recomputeResult(assessmentId: string, participantId: string): Promise<Record<string, unknown>> {
  const refs = await db
    .select()
    .from(assessmentQuestions)
    .where(eq(assessmentQuestions.assessmentId, assessmentId));
  const answers = await db.select().from(studentAnswers).where(eq(studentAnswers.participantId, participantId));
  const manual = await db.select().from(manualScores).where(eq(manualScores.participantId, participantId));
  const map = await questionMap(refs.map((ref) => ref.questionId));
  const manualByQuestion = new Map(manual.map((row) => [row.questionId, row.score]));
  const answerByQuestion = new Map(answers.map((row) => [row.questionId, row]));
  let total = 0;
  let max = 0;
  for (const ref of refs) {
    const points = Number(ref.points ?? 0);
    max += points;
    const override = manualByQuestion.get(ref.questionId);
    if (override !== undefined) total += Number(override);
    else total += Number(answerByQuestion.get(ref.questionId)?.score ?? 0);
  }
  const percentage = max > 0 ? (total / max) * 100 : 0;
  const [assessment] = await db.select().from(assessments).where(eq(assessments.id, assessmentId)).limit(1);
  const passed = percentage >= Number(assessment?.kktp ?? 75);
  const existing = await db
    .select({ id: assessmentResults.id, publishedAt: assessmentResults.publishedAt })
    .from(assessmentResults)
    .where(and(eq(assessmentResults.assessmentId, assessmentId), eq(assessmentResults.participantId, participantId)))
    .limit(1);
  const publishedAt =
    assessment?.resultPolicy === 'manual' ? (existing[0]?.publishedAt ?? null) : new Date();
  if (existing.length) {
    await db
      .update(assessmentResults)
      .set({ totalScore: total, maxScore: max, percentage, passed, publishedAt, computedAt: new Date() })
      .where(eq(assessmentResults.id, existing[0]!.id));
  } else {
    await db.insert(assessmentResults).values({
      assessmentId,
      participantId,
      totalScore: total,
      maxScore: max,
      percentage,
      passed,
      publishedAt,
    });
  }
  const [row] = await db
    .select()
    .from(assessmentResults)
    .where(and(eq(assessmentResults.assessmentId, assessmentId), eq(assessmentResults.participantId, participantId)))
    .limit(1);
  return { ...row!, questions: refs.length, manualScores: manual.length, answered: answers.length, map };
}

export async function listResults(assessmentId: string, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  return db
    .select({
      id: assessmentResults.id,
      participantId: assessmentResults.participantId,
      studentId: assessmentParticipants.studentId,
      studentName: users.fullName,
      nisn: students.nisn,
      totalScore: assessmentResults.totalScore,
      maxScore: assessmentResults.maxScore,
      percentage: assessmentResults.percentage,
      passed: assessmentResults.passed,
      publishedAt: assessmentResults.publishedAt,
      computedAt: assessmentResults.computedAt,
    })
    .from(assessmentResults)
    .innerJoin(assessmentParticipants, eq(assessmentResults.participantId, assessmentParticipants.id))
    .innerJoin(students, eq(assessmentParticipants.studentId, students.id))
    .innerJoin(users, eq(students.userId, users.id))
    .where(eq(assessmentResults.assessmentId, assessmentId))
    .orderBy(desc(assessmentResults.percentage));
}

export async function manualScore(
  assessmentId: string,
  participantId: string,
  input: ManualScoreInput,
  schoolId: string,
  reviewerId: string,
) {
  await requireAssessment(assessmentId, schoolId);
  const [participant] = await db
    .select({ id: assessmentParticipants.id })
    .from(assessmentParticipants)
    .where(and(eq(assessmentParticipants.id, participantId), eq(assessmentParticipants.assessmentId, assessmentId)))
    .limit(1);
  if (!participant) throw notFound('Peserta');
  const [question] = await db
    .select({ id: assessmentQuestions.id })
    .from(assessmentQuestions)
    .where(and(eq(assessmentQuestions.assessmentId, assessmentId), eq(assessmentQuestions.questionId, input.questionId)))
    .limit(1);
  if (!question) throw badRequest('Soal tidak termasuk dalam asesmen ini.');
  await db.insert(manualScores).values({
    participantId,
    questionId: input.questionId,
    score: input.score,
    reviewerId,
    note: input.note ?? null,
  });
  const result = await recomputeResult(assessmentId, participantId);
  delete result.map;
  return result;
}

export async function publishResults(assessmentId: string, published: boolean, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  const rows = await db
    .select({ id: assessmentResults.id })
    .from(assessmentResults)
    .where(eq(assessmentResults.assessmentId, assessmentId));
  for (const row of rows) {
    await db
      .update(assessmentResults)
      .set({ publishedAt: published ? new Date() : null })
      .where(eq(assessmentResults.id, row.id));
  }
  return { updated: rows.length, published };
}

/* ------------------------------------------------------------------ */
/* Antarmuka siswa                                                     */
/* ------------------------------------------------------------------ */

async function studentOf(ctx: AuthContext) {
  if (!ctx.schoolId) throw forbidden('Akun siswa tidak memiliki sekolah aktif.');
  const [row] = await db
    .select()
    .from(students)
    .where(and(eq(students.userId, ctx.userId), eq(students.schoolId, ctx.schoolId)))
    .limit(1);
  if (!row) throw forbidden('Akun ini tidak terhubung dengan data siswa.');
  return row;
}

export async function availableAssessments(ctx: AuthContext) {
  const student = await studentOf(ctx);
  const rows = await db
    .select({
      id: assessments.id,
      name: assessments.name,
      mode: assessments.mode,
      subjectName: subjects.name,
      durationMinutes: assessments.durationMinutes,
      startAt: assessments.startAt,
      endAt: assessments.endAt,
      isPublished: assessments.isPublished,
      participantId: assessmentParticipants.id,
      participantStatus: assessmentParticipants.status,
      finishedAt: assessmentParticipants.finishedAt,
      settings: assessments.settings,
    })
    .from(assessmentParticipants)
    .innerJoin(assessments, eq(assessmentParticipants.assessmentId, assessments.id))
    .leftJoin(subjects, eq(assessments.subjectId, subjects.id))
    .where(eq(assessmentParticipants.studentId, student.id))
    .orderBy(desc(assessments.startAt));
  const now = Date.now();
  return rows
    .filter((row) => row.isPublished)
    .map(({ settings, ...row }) => ({
      ...row,
      kioskRequired: isKioskRequired(settings),
      canStart:
        row.participantStatus !== 'absent' &&
        row.participantStatus !== 'excused' &&
        (!row.startAt || row.startAt.getTime() <= now) &&
        (!row.endAt || row.endAt.getTime() >= now),
    }));
}

function sanitizeQuestion(question: Record<string, unknown>) {
  const options = (Array.isArray(question.options) ? question.options : []).map((option) => {
    const { isCorrect: _correct, feedback: _feedback, ...rest } = plain(option);
    return rest;
  });
  const rubricRaw = question.rubric;
  const rubric = rubricRaw && typeof rubricRaw === 'object' ? { ...(rubricRaw as Record<string, unknown>) } : null;
  if (rubric) delete rubric.acceptedAnswers;
  const { explanation: _explanation, feedback: _feedback, ...rest } = question;
  return { ...rest, options, rubric, explanation: null, feedback: null };
}

async function sessionPayload(sessionId: string) {
  const [session] = await db.select().from(examSessions).where(eq(examSessions.id, sessionId)).limit(1);
  if (!session) throw notFound('Sesi ujian');
  const [participant] = await db
    .select()
    .from(assessmentParticipants)
    .where(eq(assessmentParticipants.id, session.participantId))
    .limit(1);
  if (!participant) throw notFound('Peserta');
  const [assessment] = await db.select().from(assessments).where(eq(assessments.id, session.assessmentId)).limit(1);
  if (!assessment) throw notFound('Asesmen');
  const refs = await db
    .select()
    .from(assessmentQuestions)
    .where(eq(assessmentQuestions.assessmentId, session.assessmentId))
    .orderBy(asc(assessmentQuestions.orderIndex));
  const map = await questionMap(refs.map((ref) => ref.questionId));
  const random = seededRandom(`${session.clientSeed ?? session.id}:order`);
  const ordered = assessment.shuffleQuestions ? shuffle(refs, random) : refs;
  const questionsOut = ordered.flatMap((ref) => {
    const question = map.get(ref.questionId);
    if (!question) return [];
    const safe = sanitizeQuestion(question);
    const optionRandom = seededRandom(`${session.clientSeed ?? session.id}:${ref.questionId}`);
    const options = assessment.shuffleOptions ? shuffle(safe.options as unknown[], optionRandom) : safe.options;
    return [{
      questionId: ref.questionId,
      orderIndex: ref.orderIndex,
      points: ref.points,
      packageLabel: ref.packageLabel,
      question: { ...safe, options },
    }];
  });
  const answers = await db.select().from(studentAnswers).where(eq(studentAnswers.sessionId, sessionId));
  const warnings = await db
    .select({
      id: examWarnings.id,
      level: examWarnings.level,
      ruleCode: examWarnings.ruleCode,
      message: examWarnings.message,
      createdAt: examWarnings.createdAt,
    })
    .from(examWarnings)
    .where(and(eq(examWarnings.sessionId, sessionId), isNull(examWarnings.acknowledgedAt)))
    .orderBy(desc(examWarnings.createdAt))
    .limit(20);
  const deadline = Math.min(
    session.startedAt.getTime() + assessment.durationMinutes * 60_000,
    participant.deadlineAt?.getTime() ?? Number.MAX_SAFE_INTEGER,
    assessment.endAt?.getTime() ?? Number.MAX_SAFE_INTEGER,
  );
  const monitoring = monitoringSettings(assessment.settings);
  return {
    session: {
      id: session.id,
      status: session.status,
      startedAt: session.startedAt,
      lastSeenAt: session.lastSeenAt,
      endedAt: session.endedAt,
      deadlineAt: new Date(deadline).toISOString(),
      syncState: session.syncState,
    },
    assessment: {
      id: assessment.id,
      name: assessment.name,
      durationMinutes: assessment.durationMinutes,
      shuffleQuestions: assessment.shuffleQuestions,
      fullscreenRequired: assessment.fullscreenRequired,
      resultPolicy: assessment.resultPolicy,
      monitoring: {
        warnOnTabSwitch: monitoring.warnOnTabSwitch !== false,
        blockCopyPaste: monitoring.blockCopyPaste !== false,
        kioskMode: monitoring.kioskMode === true,
      },
    },
    questions: questionsOut,
    answers: answers.map((row) => ({
      questionId: row.questionId,
      answer: row.answer,
      isCorrect: row.isCorrect,
      score: row.score,
      attempt: row.attempt,
      flagged: row.flagged,
      timeSpentSeconds: row.timeSpentSeconds,
      answeredAt: row.answeredAt,
      updatedAt: row.updatedAt,
    })),
    warnings,
  };
}

export async function startSession(ctx: AuthContext, assessmentId: string, input: {
  clientSeed?: string;
  deviceInfo?: Record<string, unknown>;
  sebKey?: string;
  ip?: string;
}) {
  const student = await studentOf(ctx);
  const [assessment] = await db
    .select()
    .from(assessments)
    .where(and(eq(assessments.id, assessmentId), eq(assessments.schoolId, student.schoolId)))
    .limit(1);
  if (!assessment || !assessment.isPublished) throw notFound('Asesmen yang tersedia');
  const monitoring = monitoringSettings(assessment.settings);
  const kioskKey = typeof monitoring.sebKey === 'string' ? monitoring.sebKey : '';
  if (
    monitoring.kioskMode === true &&
    (!kioskKey || !input.sebKey || input.sebKey !== kioskKey)
  ) {
    throw forbidden('Ujian ini memakai mode kiosk/SEB. Masukkan kunci kiosk yang diberikan pengawas.', {
      ruleCode: 'seb_key_mismatch',
    });
  }
  const [participant] = await db
    .select()
    .from(assessmentParticipants)
    .where(and(eq(assessmentParticipants.assessmentId, assessmentId), eq(assessmentParticipants.studentId, student.id)))
    .limit(1);
  if (!participant) throw forbidden('Anda tidak terdaftar sebagai peserta asesmen ini.');
  if (participant.status === 'absent' || participant.status === 'excused') throw forbidden('Anda tidak diizinkan mengikuti asesmen ini.');
  const now = Date.now();
  if (assessment.startAt && assessment.startAt.getTime() > now) throw badRequest('Asesmen belum dibuka.');
  if (assessment.endAt && assessment.endAt.getTime() < now) throw badRequest('Waktu asesmen sudah berakhir.');
  const [active] = await db
    .select()
    .from(examSessions)
    .where(and(eq(examSessions.participantId, participant.id), eq(examSessions.status, 'active')))
    .limit(1);
  if (active) {
    const token = randomBytes(32).toString('hex');
    await db.update(examSessions).set({ tokenHash: hashToken(token) }).where(eq(examSessions.id, active.id));
    broadcastToMonitors(
      'exam:event',
      { assessmentId, sessionId: active.id, participantId: participant.id, eventType: 'session:resume' },
      assessment.schoolId,
    );
    return { ...(await sessionPayload(active.id)), token, resumed: true };
  }
  if (participant.status === 'finished') throw badRequest('Asesmen ini sudah selesai dikerjakan.');
  const token = randomBytes(32).toString('hex');
  const clientSeed = input.clientSeed ?? randomBytes(8).toString('hex');
  const [session] = await db
    .insert(examSessions)
    .values({
      participantId: participant.id,
      assessmentId,
      tokenHash: hashToken(token),
      clientSeed,
      deviceInfo: (input.deviceInfo ?? null) as never,
      ip: input.ip ?? null,
      status: 'active',
      syncState: 'synced',
    })
    .returning();
  await db
    .update(assessmentParticipants)
    .set({ status: 'in_progress', attemptCount: sql`${assessmentParticipants.attemptCount} + 1`, startedAt: new Date() })
    .where(eq(assessmentParticipants.id, participant.id));
  await db.insert(examEvents).values({
    sessionId: session!.id,
    eventType: 'session:start',
    payload: { clientSeed } as never,
    clientTimestamp: new Date(),
  });
  broadcastToMonitors(
    'exam:event',
    { assessmentId, sessionId: session!.id, participantId: participant.id, eventType: 'session:start' },
    assessment.schoolId,
  );
  return { ...(await sessionPayload(session!.id)), token, resumed: false };
}

async function assertSessionOwner(ctx: AuthContext, sessionId: string, token?: string) {
  const student = await studentOf(ctx);
  const [session] = await db.select().from(examSessions).where(eq(examSessions.id, sessionId)).limit(1);
  if (!session) throw notFound('Sesi ujian');
  if (token && session.tokenHash && session.tokenHash !== hashToken(token)) throw forbidden('Token sesi tidak valid.');
  const [participant] = await db
    .select()
    .from(assessmentParticipants)
    .where(eq(assessmentParticipants.id, session.participantId))
    .limit(1);
  if (!participant || participant.studentId !== student.id) throw forbidden('Sesi ini bukan milik Anda.');
  if (session.status !== 'active') throw badRequest('Sesi ujian sudah berakhir.');
  return { session, participant, student };
}

export async function getSession(ctx: AuthContext, sessionId: string, token?: string) {
  await assertSessionOwner(ctx, sessionId, token);
  await db.update(examSessions).set({ lastSeenAt: new Date() }).where(eq(examSessions.id, sessionId));
  return sessionPayload(sessionId);
}

export async function heartbeat(ctx: AuthContext, sessionId: string, token?: string) {
  const { session } = await assertSessionOwner(ctx, sessionId, token);
  const at = new Date();
  await db.update(examSessions).set({ lastSeenAt: at, syncState: 'synced' }).where(eq(examSessions.id, sessionId));
  const [assessment] = await db
    .select({ schoolId: assessments.schoolId })
    .from(assessments)
    .where(eq(assessments.id, session.assessmentId))
    .limit(1);
  if (assessment) {
    broadcastToMonitors(
      'exam:heartbeat',
      { assessmentId: session.assessmentId, sessionId, lastSeenAt: at.toISOString() },
      assessment.schoolId,
    );
  }
  return { ok: true, serverTime: at.toISOString() };
}

export async function syncAnswers(ctx: AuthContext, sessionId: string, input: SyncInput, token?: string) {
  const { session, participant } = await assertSessionOwner(ctx, sessionId, token);
  const [assessment] = await db
    .select()
    .from(assessments)
    .where(eq(assessments.id, session.assessmentId))
    .limit(1);
  const refs = await db
    .select()
    .from(assessmentQuestions)
    .where(eq(assessmentQuestions.assessmentId, session.assessmentId));
  const allowed = new Map(refs.map((ref) => [ref.questionId, ref.points]));
  const deadline = Math.min(
    session.startedAt.getTime() + (assessment?.durationMinutes ?? 60) * 60_000,
    participant.deadlineAt?.getTime() ?? Number.MAX_SAFE_INTEGER,
    assessment?.endAt?.getTime() ?? Number.MAX_SAFE_INTEGER,
  );
  if (Date.now() > deadline) throw badRequest('Waktu ujian sudah habis.');
  const map = await questionMap([...allowed.keys()]);
  let saved = 0;
  for (const item of input.answers) {
    const points = allowed.get(item.questionId);
    if (points === undefined) throw badRequest('Soal tidak termasuk dalam asesmen ini.');
    const question = map.get(item.questionId);
    const scored = question ? scoreAnswer(question as never, item.answer) : { isCorrect: false, ratio: 0, matched: 0, total: 0 };
    const existing = await db
      .select()
      .from(studentAnswers)
      .where(and(eq(studentAnswers.sessionId, sessionId), eq(studentAnswers.questionId, item.questionId)))
      .limit(1);
    const values = {
      answer: (item.answer ?? null) as never,
      isCorrect: scored.isCorrect,
      score: scored.ratio * Number(points),
      attempt: (existing[0]?.attempt ?? 0) + 1,
      answeredAt: existing[0]?.answeredAt ?? new Date(),
      updatedAt: new Date(),
      syncedAt: new Date(),
      clientTimestamp: item.clientTimestamp ?? null,
      flagged: item.flagged ?? existing[0]?.flagged ?? false,
      timeSpentSeconds: item.timeSpentSeconds ?? existing[0]?.timeSpentSeconds ?? 0,
    };
    let answerId = existing[0]?.id;
    if (answerId) {
      await db.update(studentAnswers).set(values).where(eq(studentAnswers.id, answerId));
    } else {
      const [inserted] = await db
        .insert(studentAnswers)
        .values({ ...values, sessionId, participantId: participant.id, questionId: item.questionId })
        .returning();
      answerId = inserted!.id;
    }
    await db.insert(answerEvents).values({
      answerId: answerId!,
      eventType: 'answer:set',
      payload: { questionId: item.questionId, flagged: values.flagged } as never,
      clientTimestamp: item.clientTimestamp ?? null,
    });
    saved += 1;
  }
  await db
    .update(examSessions)
    .set({ lastSeenAt: new Date(), syncState: 'synced', deviceInfo: (input.deviceInfo ?? null) as never })
    .where(eq(examSessions.id, sessionId));
  if (assessment) {
    broadcastToMonitors(
      'exam:answer',
      {
        assessmentId: session.assessmentId,
        sessionId,
        saved,
        questionIds: input.answers.map((item) => item.questionId),
      },
      assessment.schoolId,
    );
  }
  return { saved, serverTime: new Date().toISOString() };
}

export async function recordEvents(ctx: AuthContext, sessionId: string, input: z.infer<typeof examEventsSchema>, token?: string) {
  const { session, participant, student } = await assertSessionOwner(ctx, sessionId, token);
  const [assessment] = await db
    .select({ schoolId: assessments.schoolId, settings: assessments.settings })
    .from(assessments)
    .where(eq(assessments.id, session.assessmentId))
    .limit(1);
  const monitoring = assessment ? monitoringSettings(assessment.settings) : {};
  const warnings: Array<{ id: string; level: string; ruleCode: string; message: string }> = [];

  for (const event of input.events) {
    await db.insert(examEvents).values({
      sessionId,
      eventType: event.eventType,
      payload: (event.payload ?? null) as never,
      clientTimestamp: event.clientTimestamp ?? null,
    });
    const rule = integrityRuleForEvent(event.eventType);
    if (!rule) {
      broadcastToMonitors(
        'exam:event',
        { assessmentId: session.assessmentId, sessionId, participantId: participant.id, eventType: event.eventType },
        assessment?.schoolId,
      );
      continue;
    }
    if (rule.ruleCode === 'tab_switch' && monitoring.warnOnTabSwitch === false) continue;
    const [warning] = await db
      .insert(examWarnings)
      .values({
        sessionId,
        level: rule.level,
        ruleCode: rule.ruleCode,
        message: rule.message,
      })
      .returning();
    warnings.push({
      id: warning!.id,
      level: warning!.level,
      ruleCode: warning!.ruleCode,
      message: warning!.message,
    });
    const eventPayload = {
      assessmentId: session.assessmentId,
      sessionId,
      participantId: participant.id,
      studentName: ctx.fullName ?? ctx.username,
      eventType: event.eventType,
      warningId: warning!.id,
      level: warning!.level,
      ruleCode: warning!.ruleCode,
      message: warning!.message,
    };
    broadcastToMonitors('exam:warning', eventPayload, assessment?.schoolId);
    broadcastToUsers('exam:warning', eventPayload, [student.userId]);
  }

  return { saved: input.events.length, warnings };
}

export async function finishSession(ctx: AuthContext, sessionId: string, token?: string) {
  const { session, participant } = await assertSessionOwner(ctx, sessionId, token);
  await db
    .update(examSessions)
    .set({ status: 'finished', endedAt: new Date(), lastSeenAt: new Date() })
    .where(eq(examSessions.id, sessionId));
  await db
    .update(assessmentParticipants)
    .set({ status: 'finished', finishedAt: new Date() })
    .where(eq(assessmentParticipants.id, participant.id));
  await db.insert(examEvents).values({ sessionId, eventType: 'session:finish' });
  const result = await recomputeResult(session.assessmentId, participant.id);
  delete result.map;
  const [assessment] = await db
    .select({ resultPolicy: assessments.resultPolicy, schoolId: assessments.schoolId })
    .from(assessments)
    .where(eq(assessments.id, session.assessmentId))
    .limit(1);
  broadcastToMonitors(
    'exam:event',
    { assessmentId: session.assessmentId, sessionId, participantId: participant.id, eventType: 'session:finish' },
    assessment?.schoolId,
  );
  return {
    status: 'finished',
    showResult: assessment?.resultPolicy !== 'manual',
    result: assessment?.resultPolicy === 'manual' ? null : result,
  };
}

export async function studentResult(ctx: AuthContext, assessmentId: string) {
  const student = await studentOf(ctx);
  const [participant] = await db
    .select()
    .from(assessmentParticipants)
    .where(and(eq(assessmentParticipants.assessmentId, assessmentId), eq(assessmentParticipants.studentId, student.id)))
    .limit(1);
  if (!participant) throw notFound('Hasil asesmen');
  const [row] = await db
    .select()
    .from(assessmentResults)
    .where(and(eq(assessmentResults.assessmentId, assessmentId), eq(assessmentResults.participantId, participant.id)))
    .limit(1);
  if (!row || !row.publishedAt) return { available: false, result: null };
  return { available: true, result: row };
}

export async function assessmentEvents(assessmentId: string, schoolId: string, limit = 200) {
  await requireAssessment(assessmentId, schoolId);
  return db
    .select({
      id: examEvents.id,
      sessionId: examEvents.sessionId,
      eventType: examEvents.eventType,
      payload: examEvents.payload,
      createdAt: examEvents.createdAt,
    })
    .from(examEvents)
    .innerJoin(examSessions, eq(examEvents.sessionId, examSessions.id))
    .where(eq(examSessions.assessmentId, assessmentId))
    .orderBy(desc(examEvents.createdAt))
    .limit(limit);
}

export async function monitorOverview(assessmentId: string, schoolId: string) {
  await requireAssessment(assessmentId, schoolId);
  const sessions = await db
    .select({
      sessionId: examSessions.id,
      status: examSessions.status,
      startedAt: examSessions.startedAt,
      lastSeenAt: examSessions.lastSeenAt,
      endedAt: examSessions.endedAt,
      syncState: examSessions.syncState,
      ip: examSessions.ip,
      deviceInfo: examSessions.deviceInfo,
      participantId: examSessions.participantId,
      studentId: students.id,
      studentName: users.fullName,
      username: users.username,
      className: classes.name,
    })
    .from(examSessions)
    .innerJoin(assessmentParticipants, eq(examSessions.participantId, assessmentParticipants.id))
    .leftJoin(students, eq(assessmentParticipants.studentId, students.id))
    .leftJoin(users, eq(students.userId, users.id))
    .leftJoin(classes, eq(students.classId, classes.id))
    .where(eq(examSessions.assessmentId, assessmentId))
    .orderBy(desc(examSessions.lastSeenAt));

  const answerCounts = await db
    .select({ sessionId: studentAnswers.sessionId, value: count() })
    .from(studentAnswers)
    .innerJoin(examSessions, eq(studentAnswers.sessionId, examSessions.id))
    .where(eq(examSessions.assessmentId, assessmentId))
    .groupBy(studentAnswers.sessionId);
  const answerMap = new Map(answerCounts.map((row) => [row.sessionId, Number(row.value)]));

  const warningRows = await db
    .select({
      id: examWarnings.id,
      sessionId: examWarnings.sessionId,
      level: examWarnings.level,
      ruleCode: examWarnings.ruleCode,
      message: examWarnings.message,
      acknowledgedAt: examWarnings.acknowledgedAt,
      createdAt: examWarnings.createdAt,
    })
    .from(examWarnings)
    .innerJoin(examSessions, eq(examWarnings.sessionId, examSessions.id))
    .where(eq(examSessions.assessmentId, assessmentId))
    .orderBy(desc(examWarnings.createdAt));
  const warningsBySession = new Map<string, typeof warningRows>();
  for (const warning of warningRows) {
    const list = warningsBySession.get(warning.sessionId) ?? [];
    list.push(warning);
    warningsBySession.set(warning.sessionId, list);
  }

  const now = Date.now();
  return sessions.map((row) => {
    const warnings = warningsBySession.get(row.sessionId) ?? [];
    const stale = now - row.lastSeenAt.getTime() > 90_000;
    return {
      ...row,
      answered: answerMap.get(row.sessionId) ?? 0,
      warnings,
      unacknowledgedWarnings: warnings.filter((warning) => !warning.acknowledgedAt).length,
      connection: row.status === 'active' && stale ? 'disconnected' : row.status,
      device: asRecordDevice(row.deviceInfo),
    };
  });
}

function asRecordDevice(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function assessmentWarnings(assessmentId: string, schoolId: string, limit = 200) {
  await requireAssessment(assessmentId, schoolId);
  return db
    .select({
      id: examWarnings.id,
      sessionId: examWarnings.sessionId,
      level: examWarnings.level,
      ruleCode: examWarnings.ruleCode,
      message: examWarnings.message,
      acknowledgedBy: examWarnings.acknowledgedBy,
      acknowledgedAt: examWarnings.acknowledgedAt,
      createdAt: examWarnings.createdAt,
      studentId: students.id,
      studentName: users.fullName,
      username: users.username,
    })
    .from(examWarnings)
    .innerJoin(examSessions, eq(examWarnings.sessionId, examSessions.id))
    .innerJoin(assessmentParticipants, eq(examSessions.participantId, assessmentParticipants.id))
    .leftJoin(students, eq(assessmentParticipants.studentId, students.id))
    .leftJoin(users, eq(students.userId, users.id))
    .where(eq(examSessions.assessmentId, assessmentId))
    .orderBy(desc(examWarnings.createdAt))
    .limit(limit);
}

export async function acknowledgeWarning(warningId: string, schoolId: string, actorId: string) {
  const [owned] = await db
    .select({ id: examWarnings.id, schoolId: assessments.schoolId })
    .from(examWarnings)
    .innerJoin(examSessions, eq(examWarnings.sessionId, examSessions.id))
    .innerJoin(assessments, eq(examSessions.assessmentId, assessments.id))
    .where(eq(examWarnings.id, warningId))
    .limit(1);
  if (!owned || owned.schoolId !== schoolId) throw notFound('Peringatan');
  const [row] = await db
    .update(examWarnings)
    .set({ acknowledgedBy: actorId, acknowledgedAt: new Date() })
    .where(eq(examWarnings.id, warningId))
    .returning();
  return row!;
}

export async function terminateSession(
  assessmentId: string,
  sessionId: string,
  schoolId: string,
  actorId: string,
  reason: string,
) {
  await requireAssessment(assessmentId, schoolId);
  const [session] = await db
    .select()
    .from(examSessions)
    .where(and(eq(examSessions.id, sessionId), eq(examSessions.assessmentId, assessmentId)))
    .limit(1);
  if (!session) throw notFound('Sesi ujian');
  if (session.status !== 'active') return { status: session.status, terminated: false };

  await db
    .update(examSessions)
    .set({ status: 'terminated', endedAt: new Date(), lastSeenAt: new Date() })
    .where(eq(examSessions.id, sessionId));
  await db
    .update(assessmentParticipants)
    .set({ status: 'finished', finishedAt: new Date() })
    .where(eq(assessmentParticipants.id, session.participantId));
  await db.insert(examEvents).values({
    sessionId,
    eventType: 'session:terminate',
    payload: { reason, actorId } as never,
    clientTimestamp: new Date(),
  });
  const result = await recomputeResult(assessmentId, session.participantId);
  delete result.map;
  const [student] = await db
    .select({ userId: students.userId })
    .from(students)
    .innerJoin(assessmentParticipants, eq(students.id, assessmentParticipants.studentId))
    .where(eq(assessmentParticipants.id, session.participantId))
    .limit(1);
  const [assessment] = await db
    .select({ schoolId: assessments.schoolId, resultPolicy: assessments.resultPolicy })
    .from(assessments)
    .where(eq(assessments.id, assessmentId))
    .limit(1);
  const payload = {
    assessmentId,
    sessionId,
    participantId: session.participantId,
    eventType: 'session:terminate',
    reason,
  };
  broadcastToMonitors('exam:event', payload, assessment?.schoolId);
  if (student) broadcastToUsers('exam:terminated', payload, [student.userId]);
  return {
    status: 'terminated',
    terminated: true,
    showResult: assessment?.resultPolicy !== 'manual',
    result: assessment?.resultPolicy === 'manual' ? null : result,
  };
}
