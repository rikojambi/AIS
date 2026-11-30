import { z } from 'zod';

export const analyticsFilterSchema = z.object({
  schoolId: z.string().uuid().optional(),
  assessmentId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  academicYearId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
});

export const studentParamSchema = z.object({ studentId: z.string().uuid() });

export type AnalyticsFilterInput = z.infer<typeof analyticsFilterSchema>;
