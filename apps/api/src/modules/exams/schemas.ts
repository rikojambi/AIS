import { z } from 'zod';

const uuid = z.string().uuid();
const date = z.coerce.date();

export const assessmentCreateSchema = z.object({
  subjectId: uuid,
  academicYearId: uuid.optional().nullable(),
  semesterId: uuid.optional().nullable(),
  name: z.string().min(3).max(200),
  mode: z.enum([
    'diagnostic',
    'formative',
    'summative',
    'midterm',
    'final',
    'practice',
    'remedial',
    'enrichment',
    'pretest',
    'posttest',
  ]),
  description: z.string().max(5000).optional().nullable(),
  durationMinutes: z.number().int().min(1).max(600).default(60),
  startAt: date.optional().nullable(),
  endAt: date.optional().nullable(),
  kktp: z.number().min(0).max(100).default(75),
  weight: z.number().min(0).max(100).default(1),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  fullscreenRequired: z.boolean().default(false),
  resultPolicy: z.enum(['after_finish', 'immediate', 'manual']).default('after_finish'),
  settings: z.record(z.string(), z.unknown()).optional().nullable(),
});

export const assessmentUpdateSchema = assessmentCreateSchema.partial().extend({ isPublished: z.boolean().optional() });

export const assessmentListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(200).default(20),
  search: z.string().max(120).optional(),
  subjectId: uuid.optional(),
  isPublished: z.enum(['true', 'false']).optional(),
  schoolId: uuid.optional(),
});

export const blueprintCreateSchema = z.object({
  tpId: uuid.optional().nullable(),
  cognitiveLevel: z.enum(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']).optional().nullable(),
  difficulty: z.string().max(24).optional().nullable(),
  targetCount: z.number().int().min(1).max(200),
  note: z.string().max(1000).optional().nullable(),
});
export const blueprintUpdateSchema = blueprintCreateSchema.partial();

export const assessmentQuestionSchema = z.object({
  questionId: uuid,
  points: z.number().min(0).max(1000).default(1),
  packageLabel: z.string().min(1).max(32).default('A'),
});

export const setQuestionsSchema = z.object({
  items: z.array(assessmentQuestionSchema).min(1).max(300),
  replace: z.boolean().default(false),
});

export const generateSchema = z.object({
  packageLabel: z.string().min(1).max(32).default('A'),
  pointsPerQuestion: z.number().min(0).max(1000).default(1),
  replace: z.boolean().default(true),
});

export const participantsSchema = z.object({
  classIds: z.array(uuid).max(50).optional(),
  studentIds: z.array(uuid).max(300).optional(),
}).refine((value) => Boolean(value.classIds?.length || value.studentIds?.length), {
  message: 'Pilih minimal satu kelas atau siswa.',
});

export const participantUpdateSchema = z.object({
  status: z.enum(['invited', 'ready', 'absent', 'excused']).optional(),
  deadlineAt: date.optional().nullable(),
});

export const manualScoreSchema = z.object({
  questionId: uuid,
  score: z.number().min(0).max(1000),
  note: z.string().max(2000).optional().nullable(),
});

export const publishResultsSchema = z.object({
  published: z.boolean(),
});

export const examStartSchema = z.object({
  clientSeed: z.string().min(4).max(64).optional(),
  deviceInfo: z.record(z.string(), z.unknown()).optional(),
  sebKey: z.string().max(200).optional(),
});

export const examAnswerSchema = z.object({
  questionId: uuid,
  answer: z.unknown(),
  flagged: z.boolean().optional(),
  timeSpentSeconds: z.number().int().min(0).max(86400).optional(),
  clientTimestamp: date.optional(),
});

export const examSyncSchema = z.object({
  answers: z.array(examAnswerSchema).max(300),
  deviceInfo: z.record(z.string(), z.unknown()).optional(),
});

export const examEventsSchema = z.object({
  events: z.array(
    z.object({
      eventType: z.string().min(1).max(64),
      payload: z.record(z.string(), z.unknown()).optional(),
      clientTimestamp: date.optional(),
    }),
  ).min(1).max(200),
});
