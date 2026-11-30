import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  learningObjectives,
  questionBanks,
  questionIndicators,
  questionMedia,
  questionOptions,
  questionPairs,
  questionRevisions,
  questions,
  subjects,
} from '@ais/schema';
import { validateQuestionDraft } from '@ais/shared';
import type { Database } from '../../db/client.js';
import { db } from '../../db/client.js';
import { badRequest, notFound } from '../../errors.js';
import type { questionCreateSchema } from './schemas.js';
import type { z } from 'zod';

export type QuestionInput = z.infer<typeof questionCreateSchema>;

interface Snapshot {
  question: Record<string, unknown>;
  options: Array<Record<string, unknown>>;
  pairs: Array<Record<string, unknown>>;
  media: Array<Record<string, unknown>>;
}

function plain(value: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value ?? {})) as Record<string, unknown>;
}

function asExecutor(executor: Database | Parameters<Parameters<Database['transaction']>[0]>[0]): Database {
  return executor as Database;
}

export async function findQuestion(id: string, schoolId: string) {
  const [row] = await db
    .select()
    .from(questions)
    .where(and(eq(questions.id, id), eq(questions.schoolId, schoolId), isNull(questions.deletedAt)))
    .limit(1);
  return row;
}

export async function requireQuestion(id: string, schoolId: string) {
  const row = await findQuestion(id, schoolId);
  if (!row) throw notFound('Soal');
  return row;
}

export async function readSnapshot(
  questionId: string,
  executor: Database | Parameters<Parameters<Database['transaction']>[0]>[0] = db,
): Promise<Snapshot> {
  const tx = asExecutor(executor);
  const [question, options, pairs, media] = await Promise.all([
    tx.select().from(questions).where(eq(questions.id, questionId)).limit(1),
    tx.select().from(questionOptions).where(eq(questionOptions.questionId, questionId)).orderBy(questionOptions.orderIndex),
    tx.select().from(questionPairs).where(eq(questionPairs.questionId, questionId)).orderBy(questionPairs.orderIndex),
    tx.select().from(questionMedia).where(eq(questionMedia.questionId, questionId)),
  ]);
  return {
    question: plain(question[0]),
    options: options.map(plain),
    pairs: pairs.map(plain),
    media: media.map(plain),
  };
}

export async function serializeQuestion(questionId: string) {
  const snapshot = await readSnapshot(questionId);
  const revisions = await db
    .select({
      id: questionRevisions.id,
      revisionNumber: questionRevisions.revisionNumber,
      changeNote: questionRevisions.changeNote,
      changedBy: questionRevisions.changedBy,
      createdAt: questionRevisions.createdAt,
    })
    .from(questionRevisions)
    .where(eq(questionRevisions.questionId, questionId))
    .orderBy(desc(questionRevisions.revisionNumber));
  return { ...snapshot.question, options: snapshot.options, pairs: snapshot.pairs, media: snapshot.media, revisions };
}

export async function serializeQuestions(rows: Array<typeof questions.$inferSelect>) {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [options, pairs, media, revisions] = await Promise.all([
    db.select().from(questionOptions).where(inArray(questionOptions.questionId, ids)),
    db.select().from(questionPairs).where(inArray(questionPairs.questionId, ids)),
    db.select().from(questionMedia).where(inArray(questionMedia.questionId, ids)),
    db.select().from(questionRevisions).where(inArray(questionRevisions.questionId, ids)),
  ]);
  const byId = <T extends { questionId: string }>(list: T[], id: string): T[] =>
    list.filter((item) => item.questionId === id);
  return rows.map((row) => ({
    ...row,
    options: byId(options, row.id).sort((a, b) => a.orderIndex - b.orderIndex),
    pairs: byId(pairs, row.id).sort((a, b) => a.orderIndex - b.orderIndex),
    media: byId(media, row.id),
    revisions: byId(revisions, row.id)
      .sort((a, b) => b.revisionNumber - a.revisionNumber)
      .map((revision) => ({
        id: revision.id,
        revisionNumber: revision.revisionNumber,
        changeNote: revision.changeNote,
        createdAt: revision.createdAt,
      })),
  }));
}

export async function assertQuestionInput(input: QuestionInput, schoolId: string): Promise<void> {
  const problems = validateQuestionDraft(input);
  if (problems.length) throw badRequest('Soal belum lengkap.', problems);

  const [bank] = await db
    .select()
    .from(questionBanks)
    .where(and(eq(questionBanks.id, input.bankId), eq(questionBanks.schoolId, schoolId)))
    .limit(1);
  if (!bank) throw badRequest('Bank soal tidak ditemukan di sekolah ini.');

  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, input.subjectId), eq(subjects.schoolId, schoolId)))
    .limit(1);
  if (!subject) throw badRequest('Mata pelajaran tidak ditemukan di sekolah ini.');
  if (subject.id !== bank.subjectId) {
    throw badRequest('Mata pelajaran soal harus sama dengan mata pelajaran bank soal.');
  }

  const [tp] = await db
    .select()
    .from(learningObjectives)
    .where(and(eq(learningObjectives.id, input.tpId), eq(learningObjectives.schoolId, schoolId)))
    .limit(1);
  if (!tp) throw badRequest('TP tidak ditemukan di sekolah ini.');

  if (input.indicatorId) {
    const [indicator] = await db
      .select()
      .from(questionIndicators)
      .where(and(eq(questionIndicators.id, input.indicatorId), eq(questionIndicators.schoolId, schoolId)))
      .limit(1);
    if (!indicator || indicator.tpId !== input.tpId) {
      throw badRequest('Indikator tidak sesuai dengan TP yang dipilih.');
    }
  }
}

async function writeChildren(
  executor: Database,
  questionId: string,
  input: QuestionInput,
): Promise<void> {
  if (input.options?.length) {
    await executor.insert(questionOptions).values(
      input.options.map((option) => ({
        questionId,
        label: option.label,
        content: option.content,
        isCorrect: option.isCorrect,
        score: option.score ?? null,
        feedback: option.feedback ?? null,
        orderIndex: option.orderIndex,
      })),
    );
  }
  if (input.pairs?.length) {
    await executor.insert(questionPairs).values(
      input.pairs.map((pair) => ({
        questionId,
        leftContent: pair.leftContent,
        rightContent: pair.rightContent,
        leftMediaUrl: pair.leftMediaUrl ?? null,
        rightMediaUrl: pair.rightMediaUrl ?? null,
        orderIndex: pair.orderIndex,
      })),
    );
  }
  if (input.media?.length) {
    await executor.insert(questionMedia).values(
      input.media.map((media) => ({
        questionId,
        kind: media.kind,
        url: media.url,
        mimeType: media.mimeType ?? null,
        sizeBytes: media.sizeBytes ?? null,
        durationSeconds: media.durationSeconds ?? null,
        transcript: media.transcript ?? null,
        settings: (media.settings ?? null) as never,
        isPrimary: media.isPrimary,
      })),
    );
  }
}

function questionValues(input: QuestionInput, schoolId: string, createdBy: string | null) {
  return {
    schoolId,
    bankId: input.bankId,
    tpId: input.tpId,
    indicatorId: input.indicatorId ?? null,
    subjectId: input.subjectId,
    type: input.type,
    stem: input.stem,
    stimulus: input.stimulus ?? null,
    cognitiveLevel: input.cognitiveLevel,
    knowledgeDimension: input.knowledgeDimension ?? null,
    difficultyPlanned: input.difficultyPlanned ?? null,
    contextType: input.contextType ?? null,
    weight: input.weight,
    rubric: (input.rubric ?? null) as never,
    explanation: input.explanation ?? null,
    feedback: input.feedback ?? null,
    tags: (input.tags ?? null) as never,
    isFavorite: input.isFavorite,
    isArchived: input.isArchived,
    createdBy,
    deletedAt: null,
  };
}

export async function createQuestion(
  input: QuestionInput,
  schoolId: string,
  actorId: string | null,
): Promise<{ id: string; version: number }> {
  await assertQuestionInput(input, schoolId);
  return db.transaction(async (tx) => {
    const executor = asExecutor(tx);
    const [row] = await executor.insert(questions).values(questionValues(input, schoolId, actorId)).returning();
    await writeChildren(executor, row!.id, input);
    const snapshot = await readSnapshot(row!.id, executor);
    await executor.insert(questionRevisions).values({
      questionId: row!.id,
      revisionNumber: 1,
      snapshot: snapshot as never,
      changeNote: input.changeNote ?? 'Soal dibuat',
      changedBy: actorId,
    });
    return { id: row!.id, version: row!.version };
  });
}

/** Kembalikan input lengkap dari baris yang sudah ada (untuk update/duplikat/restore). */
export async function loadQuestionInput(id: string): Promise<QuestionInput> {
  const snapshot = await readSnapshot(id);
  const row = snapshot.question;
  return {
    bankId: String(row.bankId),
    tpId: String(row.tpId),
    indicatorId: (row.indicatorId as string | null) ?? null,
    subjectId: String(row.subjectId),
    type: row.type as QuestionInput['type'],
    stem: String(row.stem),
    stimulus: (row.stimulus as string | null) ?? null,
    cognitiveLevel: row.cognitiveLevel as QuestionInput['cognitiveLevel'],
    knowledgeDimension: (row.knowledgeDimension as string | null) ?? null,
    difficultyPlanned: (row.difficultyPlanned as string | null) ?? null,
    contextType: (row.contextType as string | null) ?? null,
    weight: Number(row.weight ?? 1),
    rubric: (row.rubric ?? null) as QuestionInput['rubric'],
    explanation: (row.explanation as string | null) ?? null,
    feedback: (row.feedback as string | null) ?? null,
    tags: (row.tags as string[] | null) ?? [],
    isFavorite: Boolean(row.isFavorite),
    isArchived: Boolean(row.isArchived),
    options: snapshot.options.map((option) => ({
      label: String(option.label),
      content: String(option.content),
      isCorrect: Boolean(option.isCorrect),
      score: (option.score as number | null) ?? null,
      feedback: (option.feedback as string | null) ?? null,
      orderIndex: Number(option.orderIndex ?? 0),
    })),
    pairs: snapshot.pairs.map((pair) => ({
      leftContent: String(pair.leftContent),
      rightContent: String(pair.rightContent),
      leftMediaUrl: (pair.leftMediaUrl as string | null) ?? null,
      rightMediaUrl: (pair.rightMediaUrl as string | null) ?? null,
      orderIndex: Number(pair.orderIndex ?? 0),
    })),
    media: snapshot.media.map((media) => ({
      kind: media.kind as 'image' | 'audio' | 'video' | 'document',
      url: String(media.url),
      mimeType: (media.mimeType as string | null) ?? null,
      sizeBytes: (media.sizeBytes as number | null) ?? null,
      durationSeconds: (media.durationSeconds as number | null) ?? null,
      transcript: (media.transcript as string | null) ?? null,
      settings: (media.settings as Record<string, unknown> | null) ?? null,
      isPrimary: Boolean(media.isPrimary),
    })),
  };
}

export async function updateQuestion(
  id: string,
  patch: Partial<QuestionInput>,
  schoolId: string,
  actorId: string | null,
): Promise<{ id: string; version: number }> {
  const existing = await requireQuestion(id, schoolId);
  const current = await loadQuestionInput(id);
  const next = { ...current, ...patch } as QuestionInput;
  delete (next as { changeNote?: string }).changeNote;
  await assertQuestionInput(next, schoolId);

  return db.transaction(async (tx) => {
    const executor = asExecutor(tx);
    await executor.delete(questionOptions).where(eq(questionOptions.questionId, id));
    await executor.delete(questionPairs).where(eq(questionPairs.questionId, id));
    await executor.delete(questionMedia).where(eq(questionMedia.questionId, id));
    const [row] = await executor
      .update(questions)
      .set({
        ...questionValues(next, existing.schoolId, existing.createdBy),
        version: sql`${questions.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(questions.id, id))
      .returning();
    await writeChildren(executor, id, next);
    const snapshot = await readSnapshot(id, executor);
    const [revision] = await executor
      .insert(questionRevisions)
      .values({
        questionId: id,
        revisionNumber: row!.version,
        snapshot: snapshot as never,
        changeNote: patch.changeNote ?? 'Soal diperbarui',
        changedBy: actorId,
      })
      .returning();
    return { id, version: row!.version, revisionId: revision!.id };
  });
}

export async function duplicateQuestion(id: string, schoolId: string, actorId: string | null) {
  const source = await loadQuestionInput(id);
  source.stem = `${source.stem} (Salinan)`;
  source.isFavorite = false;
  source.isArchived = false;
  source.changeNote = `Duplikat dari soal ${id}`;
  return createQuestion(source, schoolId, actorId);
}

export async function restoreRevision(
  id: string,
  revisionId: string,
  schoolId: string,
  actorId: string | null,
) {
  await requireQuestion(id, schoolId);
  const [revision] = await db
    .select()
    .from(questionRevisions)
    .where(and(eq(questionRevisions.id, revisionId), eq(questionRevisions.questionId, id)))
    .limit(1);
  if (!revision) throw notFound('Revisi soal');
  const snapshot = revision.snapshot as Snapshot;
  const snapshotQuestion = snapshot.question ?? {};
  const patch: Partial<QuestionInput> = {
    bankId: String(snapshotQuestion.bankId),
    tpId: String(snapshotQuestion.tpId),
    indicatorId: (snapshotQuestion.indicatorId as string | null) ?? null,
    subjectId: String(snapshotQuestion.subjectId),
    type: snapshotQuestion.type as QuestionInput['type'],
    stem: String(snapshotQuestion.stem),
    stimulus: (snapshotQuestion.stimulus as string | null) ?? null,
    cognitiveLevel: snapshotQuestion.cognitiveLevel as QuestionInput['cognitiveLevel'],
    knowledgeDimension: (snapshotQuestion.knowledgeDimension as string | null) ?? null,
    difficultyPlanned: (snapshotQuestion.difficultyPlanned as string | null) ?? null,
    contextType: (snapshotQuestion.contextType as string | null) ?? null,
    weight: Number(snapshotQuestion.weight ?? 1),
    rubric: (snapshotQuestion.rubric ?? null) as QuestionInput['rubric'],
    explanation: (snapshotQuestion.explanation as string | null) ?? null,
    feedback: (snapshotQuestion.feedback as string | null) ?? null,
    tags: (snapshotQuestion.tags as string[] | null) ?? [],
    isFavorite: Boolean(snapshotQuestion.isFavorite),
    isArchived: Boolean(snapshotQuestion.isArchived),
    options: (snapshot.options ?? []) as QuestionInput['options'],
    pairs: (snapshot.pairs ?? []) as QuestionInput['pairs'],
    media: (snapshot.media ?? []) as QuestionInput['media'],
    changeNote: `Dipulihkan dari revisi ${revision.revisionNumber}`,
  };
  return updateQuestion(id, patch, schoolId, actorId);
}

export async function toggleQuestionFlag(id: string, schoolId: string, flag: 'isArchived' | 'isFavorite') {
  const row = await requireQuestion(id, schoolId);
  const [updated] = await db
    .update(questions)
    .set({ [flag]: !row[flag], updatedAt: new Date() })
    .where(eq(questions.id, id))
    .returning();
  return updated!;
}

export async function softDeleteQuestion(id: string, schoolId: string) {
  await requireQuestion(id, schoolId);
  await db.update(questions).set({ deletedAt: new Date() }).where(eq(questions.id, id));
}

export async function exportQuestions(schoolId: string, bankId?: string) {
  const conditions = [eq(questions.schoolId, schoolId), isNull(questions.deletedAt)];
  if (bankId) conditions.push(eq(questions.bankId, bankId));
  const rows = await db.select().from(questions).where(and(...conditions)).orderBy(desc(questions.createdAt));
  const items = await serializeQuestions(rows);
  return {
    format: 'ais-question-export-v1',
    exportedAt: new Date().toISOString(),
    count: items.length,
    items,
  };
}

export async function importQuestions(items: QuestionInput[], schoolId: string, actorId: string | null) {
  for (const item of items) await assertQuestionInput(item, schoolId);
  const created: string[] = [];
  for (const item of items) {
    const result = await createQuestion(item, schoolId, actorId);
    created.push(result.id);
  }
  return { created: created.length, ids: created };
}
