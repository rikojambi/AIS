import { z } from 'zod';

const uuid = z.string().uuid();

export const assessmentQuerySchema = z.object({
  schoolId: uuid.optional(),
  assessmentId: uuid,
  questionId: uuid.optional(),
});

export const analyzeSchema = z.object({
  schoolId: uuid.optional(),
  assessmentId: uuid,
});

export const historyParamSchema = z.object({ questionId: uuid });

export const rubricListSchema = z.object({
  schoolId: uuid.optional(),
  assessmentId: uuid.optional(),
  questionId: uuid.optional(),
});

const rubricBase = {
  schoolId: uuid.optional(),
  assessmentId: uuid.optional(),
  questionId: uuid.optional(),
  name: z.string().min(3).max(200),
  criteria: z.array(z.record(z.string(), z.unknown())).min(1),
  levels: z.array(z.record(z.string(), z.unknown())).min(1),
  maxScore: z.number().positive().max(1000),
};

export const rubricCreateSchema = z.object(rubricBase);
export const rubricUpdateSchema = z.object(rubricBase).partial().refine(
  (value) => Object.keys(value).length > 0,
  'Minimal satu field harus diubah.',
);
export const rubricParamSchema = z.object({ rubricId: uuid });

export const remedialQuerySchema = z.object({
  schoolId: uuid.optional(),
  classId: uuid.optional(),
  studentId: uuid.optional(),
});

export type AnalyzeInput = z.infer<typeof analyzeSchema>;
export type RubricListInput = z.infer<typeof rubricListSchema>;
export type RubricCreateInput = z.infer<typeof rubricCreateSchema>;
export type RubricUpdateInput = z.infer<typeof rubricUpdateSchema>;
export type RemedialInput = z.infer<typeof remedialQuerySchema>;
