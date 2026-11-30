import { z } from 'zod';

const uuid = z.string().uuid();
const cognitive = z.enum(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']);

export const curriculumCreateSchema = z.object({
  code: z.string().min(1).max(64),
  name: z.string().min(2).max(200),
  description: z.string().max(2000).optional().nullable(),
  isActive: z.boolean().default(true),
});
export const curriculumUpdateSchema = curriculumCreateSchema.partial();

export const phaseCreateSchema = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(2).max(120),
  description: z.string().max(2000).optional().nullable(),
  orderIndex: z.number().int().min(0).default(0),
});
export const phaseUpdateSchema = phaseCreateSchema.partial();

export const cpCreateSchema = z.object({
  curriculumId: uuid,
  phaseId: uuid.optional().nullable(),
  subjectId: uuid,
  elementId: uuid.optional().nullable(),
  code: z.string().min(1).max(64),
  description: z.string().min(5),
  competencies: z.string().max(4000).optional().nullable(),
  isActive: z.boolean().default(true),
});
export const cpUpdateSchema = cpCreateSchema.partial();

export const tpCreateSchema = z.object({
  cpId: uuid,
  code: z.string().min(1).max(64),
  description: z.string().min(5),
  material: z.string().max(4000).optional().nullable(),
  indicator: z.string().max(4000).optional().nullable(),
  criteria: z.string().max(4000).optional().nullable(),
  competency: z.string().max(4000).optional().nullable(),
  cognitiveLevel: cognitive.optional().nullable(),
  isActive: z.boolean().default(true),
});
export const tpUpdateSchema = tpCreateSchema.partial();

export const materialCreateSchema = z.object({
  subjectId: uuid,
  code: z.string().max(64).optional().nullable(),
  name: z.string().min(1).max(200),
  description: z.string().max(4000).optional().nullable(),
  orderIndex: z.number().int().min(0).default(0),
});
export const materialUpdateSchema = materialCreateSchema.partial();

export const indicatorCreateSchema = z.object({
  tpId: uuid,
  code: z.string().min(1).max(64),
  description: z.string().min(3),
  cognitiveLevel: cognitive.optional().nullable(),
  isActive: z.boolean().default(true),
});
export const indicatorUpdateSchema = indicatorCreateSchema.partial();

export const tpMaterialSchema = z.object({
  tpId: uuid,
  materialId: uuid,
});
