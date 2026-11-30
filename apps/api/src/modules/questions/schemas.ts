import { z } from 'zod';

export const bankCreateSchema = z.object({
  subjectId: z.string().uuid(),
  name: z.string().min(2).max(200),
  description: z.string().max(2000).optional().nullable(),
  isActive: z.boolean().default(true),
});

export const bankUpdateSchema = bankCreateSchema.partial();

const optionSchema = z.object({
  label: z.string().min(1).max(8),
  content: z.string().min(1).max(2000),
  isCorrect: z.boolean().default(false),
  score: z.number().min(-100).max(100).optional().nullable(),
  feedback: z.string().max(2000).optional().nullable(),
  orderIndex: z.number().int().min(0).max(100).default(0),
});

const pairSchema = z.object({
  leftContent: z.string().min(1).max(2000),
  rightContent: z.string().min(1).max(2000),
  leftMediaUrl: z.string().max(500).optional().nullable(),
  rightMediaUrl: z.string().max(500).optional().nullable(),
  orderIndex: z.number().int().min(0).max(200).default(0),
});

const mediaSchema = z.object({
  kind: z.enum(['image', 'audio', 'video', 'document']),
  url: z.string().min(1).max(500),
  mimeType: z.string().max(120).optional().nullable(),
  sizeBytes: z.number().int().min(0).optional().nullable(),
  durationSeconds: z.number().int().min(0).optional().nullable(),
  transcript: z.string().max(10000).optional().nullable(),
  settings: z.record(z.string(), z.unknown()).optional().nullable(),
  isPrimary: z.boolean().default(false),
});

export const rubricSchema = z
  .object({
    acceptedAnswers: z.array(z.string().min(1).max(500)).max(50).optional(),
    caseSensitive: z.boolean().optional(),
    criteria: z.string().max(5000).optional(),
    maxScore: z.number().min(0).max(1000).optional(),
    levels: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
  })
  .passthrough();

export const questionCreateSchema = z.object({
  bankId: z.string().uuid(),
  tpId: z.string().uuid(),
  indicatorId: z.string().uuid().optional().nullable(),
  subjectId: z.string().uuid(),
  type: z.enum(['multiple_choice', 'multiple_response', 'short_answer', 'matching']),
  stem: z.string().min(3).max(20000),
  stimulus: z.string().max(20000).optional().nullable(),
  cognitiveLevel: z.enum(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']),
  knowledgeDimension: z.string().max(48).optional().nullable(),
  difficultyPlanned: z.string().max(24).optional().nullable(),
  contextType: z.string().max(80).optional().nullable(),
  weight: z.number().min(0).max(1000).default(1),
  rubric: rubricSchema.optional().nullable(),
  explanation: z.string().max(20000).optional().nullable(),
  feedback: z.string().max(20000).optional().nullable(),
  tags: z.array(z.string().min(1).max(60)).max(30).optional(),
  isFavorite: z.boolean().default(false),
  isArchived: z.boolean().default(false),
  options: z.array(optionSchema).max(8).optional(),
  pairs: z.array(pairSchema).max(50).optional(),
  media: z.array(mediaSchema).max(20).optional(),
  changeNote: z.string().max(500).optional(),
});

export const questionUpdateSchema = questionCreateSchema.partial().omit({ changeNote: true }).extend({
  changeNote: z.string().max(500).optional(),
});

export const docxPreviewSchema = z.object({
  filename: z.string().max(255),
  contentBase64: z.string().min(16).max(30_000_000),
});

/** Draft hasil parsing DOCX yang masih menunggu persetujuan guru. */
export const docxDraftSchema = questionCreateSchema
  .pick({
    type: true,
    stem: true,
    stimulus: true,
    cognitiveLevel: true,
    explanation: true,
    weight: true,
    options: true,
    pairs: true,
    rubric: true,
  })
  .extend({ warnings: z.array(z.string().max(200)).default([]) });

export const docxCommitSchema = z.object({
  bankId: z.string().uuid(),
  tpId: z.string().uuid(),
  subjectId: z.string().uuid(),
  indicatorId: z.string().uuid().optional().nullable(),
  cognitiveLevel: z.enum(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']).default('C2'),
  items: z.array(docxDraftSchema).min(1).max(200),
});

export const importSchema = z.object({
  items: z.array(questionCreateSchema).min(1).max(200),
});

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(200).default(20),
  search: z.string().max(120).optional(),
  bankId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  tpId: z.string().uuid().optional(),
  type: z.enum(['multiple_choice', 'multiple_response', 'short_answer', 'matching']).optional(),
  isArchived: z.enum(['true', 'false']).optional(),
  isFavorite: z.enum(['true', 'false']).optional(),
  schoolId: z.string().uuid().optional(),
});
