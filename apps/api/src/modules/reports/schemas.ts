import { z } from 'zod';

export const reportFilterSchema = z.object({
  schoolId: z.string().uuid().optional(),
  assessmentId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  academicYearId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
});

export const reportQuerySchema = reportFilterSchema.extend({
  format: z.enum(['pdf', 'xlsx', 'csv', 'docx']).default('pdf'),
});

export type ReportFilterInput = z.infer<typeof reportFilterSchema>;
export type ReportQueryInput = z.infer<typeof reportQuerySchema>;
