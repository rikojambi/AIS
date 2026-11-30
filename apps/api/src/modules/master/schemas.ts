import { z } from 'zod';

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD');
const uuid = z.string().uuid();
const booleanDefaultFalse = z.boolean().default(false);

const dateRange = <T extends { startDate: string; endDate: string }>(value: T) =>
  value.endDate >= value.startDate;

export const schoolCreateSchema = z.object({
  name: z.string().min(2).max(255),
  npsn: z.string().max(32).optional().nullable(),
  address: z.string().max(2000).optional().nullable(),
  city: z.string().max(120).optional().nullable(),
  province: z.string().max(120).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  email: z.union([z.email(), z.literal('')]).optional().nullable(),
  logoUrl: z.string().max(500).optional().nullable(),
  plan: z.string().max(40).default('local'),
  isActive: z.boolean().default(true),
});
export const schoolUpdateSchema = schoolCreateSchema.partial();

const academicYearBase = z.object({
  name: z.string().min(4).max(64),
  startDate: dateString,
  endDate: dateString,
  isActive: booleanDefaultFalse,
});
export const academicYearCreateSchema = academicYearBase.refine(dateRange, {
  message: 'Tanggal akhir tidak boleh sebelum tanggal mulai',
  path: ['endDate'],
});
export const academicYearUpdateSchema = academicYearBase.partial().refine(
  (value) => !value.startDate || !value.endDate || value.endDate >= value.startDate,
  { message: 'Tanggal akhir tidak boleh sebelum tanggal mulai', path: ['endDate'] },
);

const semesterBase = z.object({
  academicYearId: uuid,
  name: z.enum(['Ganjil', 'Genap']),
  startDate: dateString,
  endDate: dateString,
  isActive: booleanDefaultFalse,
});
export const semesterCreateSchema = semesterBase.refine(dateRange, {
  message: 'Tanggal akhir tidak boleh sebelum tanggal mulai',
  path: ['endDate'],
});
export const semesterUpdateSchema = semesterBase.partial().refine(
  (value) => !value.startDate || !value.endDate || value.endDate >= value.startDate,
  { message: 'Tanggal akhir tidak boleh sebelum tanggal mulai', path: ['endDate'] },
);

export const departmentCreateSchema = z.object({
  code: z.string().min(1).max(64),
  name: z.string().min(2).max(200),
  description: z.string().max(2000).optional().nullable(),
  isActive: z.boolean().default(true),
});
export const departmentUpdateSchema = departmentCreateSchema.partial();

export const subjectCreateSchema = z.object({
  code: z.string().min(1).max(64),
  name: z.string().min(2).max(200),
  departmentId: uuid.optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
  isActive: z.boolean().default(true),
});
export const subjectUpdateSchema = subjectCreateSchema.partial();

export const classCreateSchema = z.object({
  name: z.string().min(1).max(100),
  gradeLevel: z.number().int().min(1).max(13),
  departmentId: uuid.optional().nullable(),
  academicYearId: uuid,
  homeroomTeacherId: uuid.optional().nullable(),
  room: z.string().max(64).optional().nullable(),
  capacity: z.number().int().min(1).max(100).default(40),
  isActive: z.boolean().default(true),
});
export const classUpdateSchema = classCreateSchema.partial();

export const studentCreateSchema = z.object({
  username: z.string().min(3).max(100),
  email: z.union([z.email(), z.literal('')]).optional(),
  password: z.string().min(8).max(200).optional(),
  fullName: z.string().min(2).max(200),
  nisn: z.string().min(3).max(32),
  classId: uuid.optional().nullable(),
  enrollmentDate: dateString.optional().nullable(),
  status: z.string().max(32).default('active'),
});
export const studentUpdateSchema = z.object({
  fullName: z.string().min(2).max(200).optional(),
  email: z.union([z.email(), z.literal('')]).optional(),
  nisn: z.string().min(3).max(32).optional(),
  classId: uuid.optional().nullable(),
  enrollmentDate: dateString.optional().nullable(),
  status: z.string().max(32).optional(),
  isActive: z.boolean().optional(),
});

export const teacherCreateSchema = z.object({
  username: z.string().min(3).max(100),
  email: z.union([z.email(), z.literal('')]).optional(),
  password: z.string().min(8).max(200).optional(),
  fullName: z.string().min(2).max(200),
  nip: z.string().max(64).optional().nullable(),
  specialization: z.string().max(200).optional().nullable(),
  status: z.string().max(32).default('active'),
});
export const teacherUpdateSchema = z.object({
  fullName: z.string().min(2).max(200).optional(),
  email: z.union([z.email(), z.literal('')]).optional(),
  nip: z.string().max(64).optional().nullable(),
  specialization: z.string().max(200).optional().nullable(),
  status: z.string().max(32).optional(),
  isActive: z.boolean().optional(),
});

export const resetPasswordSchema = z.object({
  newPassword: z.string().min(10).max(200),
});
