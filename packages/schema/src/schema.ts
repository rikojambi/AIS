import {
  pgEnum,
  pgTable,
  primaryKey,
  uniqueIndex,
  index,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  real,
  jsonb,
  timestamp,
  date,
} from 'drizzle-orm/pg-core';

/* ------------------------------------------------------------------ */
/* Enums                                                                */
/* ------------------------------------------------------------------ */

export const cognitiveLevelEnum = pgEnum('cognitive_level', [
  'C1',
  'C2',
  'C3',
  'C4',
  'C5',
  'C6',
]);

export const questionTypeEnum = pgEnum('question_type', [
  'multiple_choice',
  'multiple_response',
  'short_answer',
  'matching',
]);

export const assessmentModeEnum = pgEnum('assessment_mode', [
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
]);

export const participantStatusEnum = pgEnum('participant_status', [
  'invited',
  'ready',
  'in_progress',
  'finished',
  'absent',
  'excused',
]);

export const examStatusEnum = pgEnum('exam_status', [
  'active',
  'disconnected',
  'finished',
  'terminated',
]);

export const warningLevelEnum = pgEnum('warning_level', [
  'normal',
  'attention',
  'unusual',
  'review',
]);

/* ------------------------------------------------------------------ */
/* Identitas & akses                                                    */
/* ------------------------------------------------------------------ */

export const schools = pgTable(
  'schools',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    npsn: varchar('npsn', { length: 32 }),
    address: text('address'),
    city: varchar('city', { length: 120 }),
    province: varchar('province', { length: 120 }),
    phone: varchar('phone', { length: 40 }),
    email: varchar('email', { length: 255 }),
    logoUrl: varchar('logo_url', { length: 500 }),
    plan: varchar('plan', { length: 40 }).notNull().default('local'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('schools_npsn_unique').on(t.npsn),
    index('schools_active_idx').on(t.isActive),
  ],
);

export const roles = pgTable(
  'roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 64 }).notNull(),
    description: text('description'),
    isSystem: boolean('is_system').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('roles_name_unique').on(t.name)],
);

export const permissions = pgTable(
  'permissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 100 }).notNull(),
    module: varchar('module', { length: 64 }).notNull(),
    description: text('description'),
  },
  (t) => [uniqueIndex('permissions_code_unique').on(t.code)],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: varchar('username', { length: 100 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    fullName: varchar('full_name', { length: 200 }).notNull(),
    phone: varchar('phone', { length: 40 }),
    avatarUrl: varchar('avatar_url', { length: 500 }),
    schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'set null' }),
    isActive: boolean('is_active').notNull().default(true),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('users_username_unique').on(t.username),
    uniqueIndex('users_email_unique').on(t.email),
    index('users_school_idx').on(t.schoolId),
    index('users_active_idx').on(t.isActive),
  ],
);

export const userRoles = pgTable(
  'user_roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('user_roles_unique').on(t.userId, t.roleId, t.schoolId),
    index('user_roles_user_idx').on(t.userId),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('refresh_tokens_hash_unique').on(t.tokenHash),
    index('refresh_tokens_user_idx').on(t.userId),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'set null' }),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorUsername: varchar('actor_username', { length: 100 }),
    action: varchar('action', { length: 120 }).notNull(),
    entity: varchar('entity', { length: 80 }).notNull(),
    entityId: varchar('entity_id', { length: 100 }),
    before: jsonb('before'),
    after: jsonb('after'),
    ip: varchar('ip', { length: 64 }),
    userAgent: varchar('user_agent', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_school_time_idx').on(t.schoolId, t.createdAt),
    index('audit_logs_actor_idx').on(t.actorId),
    index('audit_logs_action_idx').on(t.action),
  ],
);

/* ------------------------------------------------------------------ */
/* Kurikulum & pembelajaran                                             */
/* ------------------------------------------------------------------ */

export const curricula = pgTable(
  'curricula',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('curricula_code_school_unique').on(t.code, t.schoolId)],
);

export const phases = pgTable(
  'phases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    curriculumId: uuid('curriculum_id')
      .notNull()
      .references(() => curricula.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 32 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    orderIndex: integer('order_index').notNull().default(0),
  },
  (t) => [uniqueIndex('phases_code_unique').on(t.curriculumId, t.code)],
);

export const subjects = pgTable(
  'subjects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('subjects_code_school_unique').on(t.schoolId, t.code)],
);

export const elements = pgTable(
  'elements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    orderIndex: integer('order_index').notNull().default(0),
  },
  (t) => [uniqueIndex('elements_code_unique').on(t.subjectId, t.code)],
);

export const learningOutcomes = pgTable(
  'learning_outcomes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    curriculumId: uuid('curriculum_id')
      .notNull()
      .references(() => curricula.id, { onDelete: 'restrict' }),
    phaseId: uuid('phase_id').references(() => phases.id, { onDelete: 'set null' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'restrict' }),
    elementId: uuid('element_id').references(() => elements.id, { onDelete: 'set null' }),
    code: varchar('code', { length: 64 }).notNull(),
    description: text('description').notNull(),
    competencies: text('competencies'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex('cp_code_school_unique').on(t.schoolId, t.code)],
);

export const learningObjectives = pgTable(
  'learning_objectives',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    cpId: uuid('cp_id')
      .notNull()
      .references(() => learningOutcomes.id, { onDelete: 'restrict' }),
    code: varchar('code', { length: 64 }).notNull(),
    description: text('description').notNull(),
    material: text('material'),
    indicator: text('indicator'),
    criteria: text('criteria'),
    competency: text('competency'),
    cognitiveLevel: cognitiveLevelEnum('cognitive_level'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex('tp_code_school_unique').on(t.schoolId, t.code),
    index('tp_cp_idx').on(t.cpId),
  ],
);

export const materials = pgTable(
  'materials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 64 }),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    orderIndex: integer('order_index').notNull().default(0),
  },
  (t) => [index('materials_subject_idx').on(t.subjectId)],
);

export const tpMaterials = pgTable(
  'tp_materials',
  {
    tpId: uuid('tp_id')
      .notNull()
      .references(() => learningObjectives.id, { onDelete: 'cascade' }),
    materialId: uuid('material_id')
      .notNull()
      .references(() => materials.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.tpId, t.materialId] })],
);

export const questionIndicators = pgTable(
  'question_indicators',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    tpId: uuid('tp_id')
      .notNull()
      .references(() => learningObjectives.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 64 }).notNull(),
    description: text('description').notNull(),
    cognitiveLevel: cognitiveLevelEnum('cognitive_level'),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [uniqueIndex('indicator_code_school_unique').on(t.schoolId, t.code)],
);

/* ------------------------------------------------------------------ */
/* Master sekolah                                                       */
/* ------------------------------------------------------------------ */

export const academicYears = pgTable(
  'academic_years',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 64 }).notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    isActive: boolean('is_active').notNull().default(false),
  },
  (t) => [uniqueIndex('academic_year_school_name_unique').on(t.schoolId, t.name)],
);

export const semesters = pgTable(
  'semesters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    academicYearId: uuid('academic_year_id')
      .notNull()
      .references(() => academicYears.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 32 }).notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    isActive: boolean('is_active').notNull().default(false),
  },
  (t) => [uniqueIndex('semester_year_name_unique').on(t.academicYearId, t.name)],
);

export const departments = pgTable(
  'departments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [uniqueIndex('department_school_code_unique').on(t.schoolId, t.code)],
);

export const classes = pgTable(
  'classes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    academicYearId: uuid('academic_year_id')
      .notNull()
      .references(() => academicYears.id, { onDelete: 'restrict' }),
    homeroomTeacherId: uuid('homeroom_teacher_id').references(() => teachers.id, {
      onDelete: 'set null',
    }),
    name: varchar('name', { length: 100 }).notNull(),
    gradeLevel: integer('grade_level').notNull(),
    room: varchar('room', { length: 64 }),
    capacity: integer('capacity').notNull().default(40),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [
    uniqueIndex('class_school_year_name_unique').on(t.schoolId, t.academicYearId, t.name),
  ],
);

export const students = pgTable(
  'students',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    nisn: varchar('nisn', { length: 32 }).notNull(),
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'set null' }),
    enrollmentDate: date('enrollment_date'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
  },
  (t) => [
    uniqueIndex('students_user_unique').on(t.userId),
    uniqueIndex('students_nisn_unique').on(t.nisn),
    index('students_school_class_idx').on(t.schoolId, t.classId),
  ],
);

export const teachers = pgTable(
  'teachers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    nip: varchar('nip', { length: 64 }),
    specialization: varchar('specialization', { length: 200 }),
    status: varchar('status', { length: 32 }).notNull().default('active'),
  },
  (t) => [
    uniqueIndex('teachers_user_unique').on(t.userId),
    index('teachers_school_idx').on(t.schoolId),
  ],
);

export const teacherSubjects = pgTable(
  'teacher_subjects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    teacherId: uuid('teacher_id')
      .notNull()
      .references(() => teachers.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'cascade' }),
    academicYearId: uuid('academic_year_id')
      .notNull()
      .references(() => academicYears.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('teacher_subject_unique').on(
      t.teacherId,
      t.subjectId,
      t.classId,
      t.academicYearId,
    ),
  ],
);

export const classMembers = pgTable(
  'class_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    academicYearId: uuid('academic_year_id')
      .notNull()
      .references(() => academicYears.id, { onDelete: 'cascade' }),
    joinedAt: date('joined_at'),
    leftAt: date('left_at'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
  },
  (t) => [
    uniqueIndex('class_member_unique').on(t.classId, t.studentId, t.academicYearId),
  ],
);

/* ------------------------------------------------------------------ */
/* Bank soal                                                            */
/* ------------------------------------------------------------------ */

export const questionBanks = pgTable(
  'question_banks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('question_banks_school_idx').on(t.schoolId)],
);

export const questions = pgTable(
  'questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    bankId: uuid('bank_id')
      .notNull()
      .references(() => questionBanks.id, { onDelete: 'cascade' }),
    tpId: uuid('tp_id')
      .notNull()
      .references(() => learningObjectives.id, { onDelete: 'restrict' }),
    indicatorId: uuid('indicator_id').references(() => questionIndicators.id, {
      onDelete: 'set null',
    }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'restrict' }),
    type: questionTypeEnum('type').notNull(),
    stem: text('stem').notNull(),
    stimulus: text('stimulus'),
    cognitiveLevel: cognitiveLevelEnum('cognitive_level').notNull(),
    knowledgeDimension: varchar('knowledge_dimension', { length: 48 }),
    difficultyPlanned: varchar('difficulty_planned', { length: 24 }),
    contextType: varchar('context_type', { length: 80 }),
    weight: real('weight').notNull().default(1),
    rubric: jsonb('rubric'),
    explanation: text('explanation'),
    feedback: text('feedback'),
    tags: jsonb('tags'),
    isFavorite: boolean('is_favorite').notNull().default(false),
    isArchived: boolean('is_archived').notNull().default(false),
    version: integer('version').notNull().default(1),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('questions_bank_idx').on(t.bankId),
    index('questions_tp_idx').on(t.tpId),
    index('questions_subject_idx').on(t.subjectId),
    index('questions_level_idx').on(t.cognitiveLevel),
  ],
);

export const questionOptions = pgTable(
  'question_options',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    label: varchar('label', { length: 8 }).notNull(),
    content: text('content').notNull(),
    isCorrect: boolean('is_correct').notNull().default(false),
    score: real('score'),
    feedback: text('feedback'),
    orderIndex: integer('order_index').notNull().default(0),
  },
  (t) => [index('question_options_question_idx').on(t.questionId)],
);

export const questionPairs = pgTable(
  'question_pairs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    leftContent: text('left_content').notNull(),
    rightContent: text('right_content').notNull(),
    leftMediaUrl: varchar('left_media_url', { length: 500 }),
    rightMediaUrl: varchar('right_media_url', { length: 500 }),
    orderIndex: integer('order_index').notNull().default(0),
  },
  (t) => [index('question_pairs_question_idx').on(t.questionId)],
);

export const questionMedia = pgTable(
  'question_media',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 16 }).notNull(),
    url: varchar('url', { length: 500 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }),
    sizeBytes: integer('size_bytes'),
    durationSeconds: integer('duration_seconds'),
    transcript: text('transcript'),
    settings: jsonb('settings'),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (t) => [index('question_media_question_idx').on(t.questionId)],
);

export const questionRevisions = pgTable(
  'question_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    revisionNumber: integer('revision_number').notNull(),
    snapshot: jsonb('snapshot').notNull(),
    changeNote: text('change_note'),
    changedBy: uuid('changed_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('question_revisions_question_idx').on(t.questionId)],
);

/* ------------------------------------------------------------------ */
/* Asesmen & ujian                                                      */
/* ------------------------------------------------------------------ */

export const assessments = pgTable(
  'assessments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'restrict' }),
    academicYearId: uuid('academic_year_id').references(() => academicYears.id, {
      onDelete: 'restrict',
    }),
    semesterId: uuid('semester_id').references(() => semesters.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 200 }).notNull(),
    mode: assessmentModeEnum('mode').notNull(),
    description: text('description'),
    durationMinutes: integer('duration_minutes').notNull().default(60),
    startAt: timestamp('start_at', { withTimezone: true }),
    endAt: timestamp('end_at', { withTimezone: true }),
    kktp: real('kktp').notNull().default(75),
    weight: real('weight').notNull().default(1),
    shuffleQuestions: boolean('shuffle_questions').notNull().default(false),
    shuffleOptions: boolean('shuffle_options').notNull().default(false),
    fullscreenRequired: boolean('fullscreen_required').notNull().default(false),
    resultPolicy: varchar('result_policy', { length: 32 }).notNull().default('after_finish'),
    blueprint: jsonb('blueprint'),
    settings: jsonb('settings'),
    isPublished: boolean('is_published').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('assessments_school_idx').on(t.schoolId)],
);

export const assessmentBlueprints = pgTable(
  'assessment_blueprints',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    tpId: uuid('tp_id').references(() => learningObjectives.id, { onDelete: 'set null' }),
    cognitiveLevel: cognitiveLevelEnum('cognitive_level'),
    difficulty: varchar('difficulty', { length: 24 }),
    targetCount: integer('target_count').notNull().default(0),
    note: text('note'),
  },
  (t) => [index('blueprint_assessment_idx').on(t.assessmentId)],
);

export const assessmentQuestions = pgTable(
  'assessment_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'restrict' }),
    orderIndex: integer('order_index').notNull().default(0),
    points: real('points').notNull().default(1),
    packageLabel: varchar('package_label', { length: 32 }).notNull().default('A'),
    randomSeed: varchar('random_seed', { length: 64 }),
    optionOrder: jsonb('option_order'),
  },
  (t) => [
    uniqueIndex('assessment_question_unique').on(t.assessmentId, t.questionId),
    index('assessment_question_order_idx').on(t.assessmentId, t.orderIndex),
  ],
);

export const assessmentParticipants = pgTable(
  'assessment_participants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'restrict' }),
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'set null' }),
    status: participantStatusEnum('status').notNull().default('invited'),
    attemptCount: integer('attempt_count').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    deadlineAt: timestamp('deadline_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('assessment_participant_unique').on(t.assessmentId, t.studentId),
    index('assessment_participant_status_idx').on(t.assessmentId, t.status),
  ],
);

export const examSessions = pgTable(
  'exam_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => assessmentParticipants.id, { onDelete: 'cascade' }),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 128 }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    status: examStatusEnum('status').notNull().default('active'),
    deviceInfo: jsonb('device_info'),
    ip: varchar('ip', { length: 64 }),
    syncState: varchar('sync_state', { length: 32 }).notNull().default('synced'),
    clientSeed: varchar('client_seed', { length: 64 }),
  },
  (t) => [index('exam_sessions_assessment_idx').on(t.assessmentId, t.status)],
);

export const studentAnswers = pgTable(
  'student_answers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => examSessions.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => assessmentParticipants.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'restrict' }),
    answer: jsonb('answer'),
    isCorrect: boolean('is_correct'),
    score: real('score'),
    attempt: integer('attempt').notNull().default(1),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    clientTimestamp: timestamp('client_timestamp', { withTimezone: true }),
    flagged: boolean('flagged').notNull().default(false),
    timeSpentSeconds: integer('time_spent_seconds').notNull().default(0),
  },
  (t) => [
    uniqueIndex('student_answer_unique').on(t.sessionId, t.questionId),
    index('student_answer_participant_idx').on(t.participantId),
  ],
);

export const answerEvents = pgTable(
  'answer_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    answerId: uuid('answer_id')
      .notNull()
      .references(() => studentAnswers.id, { onDelete: 'cascade' }),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    payload: jsonb('payload'),
    clientTimestamp: timestamp('client_timestamp', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('answer_events_answer_idx').on(t.answerId)],
);

export const examEvents = pgTable(
  'exam_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => examSessions.id, { onDelete: 'cascade' }),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    payload: jsonb('payload'),
    clientTimestamp: timestamp('client_timestamp', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('exam_events_session_idx').on(t.sessionId, t.createdAt)],
);

export const examWarnings = pgTable(
  'exam_warnings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => examSessions.id, { onDelete: 'cascade' }),
    level: warningLevelEnum('level').notNull().default('attention'),
    ruleCode: varchar('rule_code', { length: 64 }).notNull(),
    message: text('message').notNull(),
    acknowledgedBy: uuid('acknowledged_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('exam_warnings_session_idx').on(t.sessionId)],
);

export const scoringRubrics = pgTable(
  'scoring_rubrics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id').references(() => assessments.id, {
      onDelete: 'cascade',
    }),
    questionId: uuid('question_id').references(() => questions.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 200 }).notNull(),
    criteria: jsonb('criteria').notNull(),
    levels: jsonb('levels').notNull(),
    maxScore: real('max_score').notNull().default(100),
  },
  (t) => [index('scoring_rubrics_assessment_idx').on(t.assessmentId)],
);

export const manualScores = pgTable(
  'manual_scores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => assessmentParticipants.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'restrict' }),
    rubricId: uuid('rubric_id').references(() => scoringRubrics.id, { onDelete: 'set null' }),
    score: real('score').notNull(),
    reviewerId: uuid('reviewer_id').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('manual_scores_participant_idx').on(t.participantId)],
);

export const assessmentResults = pgTable(
  'assessment_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => assessmentParticipants.id, { onDelete: 'cascade' }),
    totalScore: real('total_score').notNull().default(0),
    maxScore: real('max_score').notNull().default(0),
    percentage: real('percentage').notNull().default(0),
    passed: boolean('passed').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('assessment_result_unique').on(t.assessmentId, t.participantId)],
);

export const itemAnalyses = pgTable(
  'item_analyses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    method: varchar('method', { length: 64 }).notNull(),
    sampleSize: integer('sample_size').notNull(),
    difficultyIndex: real('difficulty_index'),
    discriminationIndex: real('discrimination_index'),
    itemTotalCorrelation: real('item_total_correlation'),
    correctedItemTotal: real('corrected_item_total'),
    coefficient: real('coefficient'),
    significance: real('significance'),
    distractorAnalysis: jsonb('distractor_analysis'),
    interpretation: text('interpretation'),
    recommendation: varchar('recommendation', { length: 48 }),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('item_analysis_question_idx').on(t.questionId, t.computedAt)],
);

export const reliabilityAnalyses = pgTable(
  'reliability_analyses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    method: varchar('method', { length: 64 }).notNull(),
    itemCount: integer('item_count').notNull(),
    sampleSize: integer('sample_size').notNull(),
    coefficient: real('coefficient').notNull(),
    interpretation: text('interpretation'),
    note: text('note'),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('reliability_assessment_idx').on(t.assessmentId, t.computedAt)],
);

export const studentProgress = pgTable(
  'student_progress',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    tpId: uuid('tp_id')
      .notNull()
      .references(() => learningObjectives.id, { onDelete: 'cascade' }),
    assessmentId: uuid('assessment_id').references(() => assessments.id, {
      onDelete: 'set null',
    }),
    masteryLevel: varchar('mastery_level', { length: 48 }).notNull(),
    score: real('score').notNull().default(0),
    trend: varchar('trend', { length: 24 }),
    evidence: jsonb('evidence'),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('student_progress_student_idx').on(t.studentId, t.tpId)],
);

export const backups = pgTable(
  'backups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    filename: varchar('filename', { length: 255 }).notNull(),
    kind: varchar('kind', { length: 32 }).notNull().default('full'),
    sizeBytes: integer('size_bytes').notNull().default(0),
    checksum: varchar('checksum', { length: 128 }).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    restoredAt: timestamp('restored_at', { withTimezone: true }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('backups_created_idx').on(t.createdAt)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    body: text('body'),
    type: varchar('type', { length: 40 }).notNull().default('info'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
);
