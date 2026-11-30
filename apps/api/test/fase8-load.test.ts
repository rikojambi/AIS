import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { hash } from 'bcryptjs';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, InjectResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  assessmentParticipants,
  assessmentQuestions,
  assessmentResults,
  assessments,
  classes,
  curricula,
  examSessions,
  learningObjectives,
  learningOutcomes,
  phases,
  questionBanks,
  questionIndicators,
  questions,
  roles as rolesTable,
  semesters,
  studentAnswers,
  students,
  subjects,
  userRoles,
  users,
  academicYears,
  departments,
  schools,
} from '@ais/schema';

// Isolasi penuh: file test ini memakai folder data, rahasia JWT, dan IP sendiri.
const testEnv = vi.hoisted(() => {
  const dir = `./.test-data/api-fase8-load-${Date.now()}`;
  process.env.DATA_DIR = dir;
  process.env.MODE = 'local';
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'fase8-load-access-secret-tests-only';
  process.env.JWT_REFRESH_SECRET = 'fase8-load-refresh-secret-tests-only';
  return { dir };
});

const { buildApp } = await import('../src/app.js');
const { db, closeDatabase } = await import('../src/db/client.js');
const { runMigrations } = await import('../src/db/migrator.js');
const { seedDatabase } = await import('../src/db/seed.js');

interface Session {
  cookie: string;
  csrf: string;
}

const cohorts = [30, 50, 100, 150] as const;
const assessmentBySize = new Map<number, string>();

let app: FastifyInstance;
let session: Session;
let schoolId = '';
let classId = '';

function sessionFrom(response: InjectResponse): Session {
  const raw = response.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookies: Record<string, string> = {};
  for (const entry of list) {
    const pair = entry.split(';')[0] ?? '';
    const index = pair.indexOf('=');
    if (index > 0) cookies[pair.slice(0, index)] = pair.slice(index + 1);
  }
  return {
    cookie: Object.entries(cookies)
      .map(([key, value]) => `${key}=${value}`)
      .join('; '),
    csrf: cookies.ais_csrf ?? '',
  };
}

function headers(ip: string): Record<string, string> {
  return {
    cookie: session.cookie,
    'x-csrf-token': session.csrf,
    'content-type': 'application/json',
    'x-forwarded-for': ip,
    'user-agent': 'AIS-Fase8-Load/1.0',
  };
}

async function seedCohort(size: number, fixture: Fixture): Promise<void> {
  const [assessment] = await db
    .insert(assessments)
    .values({
      schoolId: fixture.schoolId,
      subjectId: fixture.subjectId,
      academicYearId: fixture.yearId,
      semesterId: fixture.semesterId,
      name: `Uji Beban ${size} Siswa`,
      mode: 'summative',
      durationMinutes: 60,
      kktp: 75,
      isPublished: true,
      createdBy: fixture.adminId,
    })
    .returning({ id: assessments.id });
  const assessmentId = assessment!.id;
  assessmentBySize.set(size, assessmentId);

  await db.insert(assessmentQuestions).values({
    assessmentId,
    questionId: fixture.questionId,
    orderIndex: 0,
    points: 10,
    packageLabel: 'A',
  });

  const passwordHash = fixture.passwordHash;
  const userRows = Array.from({ length: size }, (_, index) => ({
    username: `beban-${size}-${index + 1}`,
    email: `beban-${size}-${index + 1}@ais.test`,
    passwordHash,
    fullName: `Siswa Beban ${size} ${index + 1}`,
    schoolId: fixture.schoolId,
    isActive: true,
    mustChangePassword: false,
  }));
  const insertedUsers = await db
    .insert(users)
    .values(userRows)
    .returning({ id: users.id, username: users.username });
  const userIdByName = new Map(insertedUsers.map((row) => [row.username, row.id]));

  await db.insert(userRoles).values(
    insertedUsers.map((row) => ({ userId: row.id, roleId: fixture.studentRoleId, schoolId: fixture.schoolId })),
  );

  const insertedStudents = await db
    .insert(students)
    .values(
      userRows.map((row) => ({
        userId: userIdByName.get(row.username)!,
        schoolId: fixture.schoolId,
        nisn: String(1_000_000_000 + size * 1_000 + Number(row.username.split('-').at(-1))),
        classId: fixture.classId,
        status: 'active',
      })),
    )
    .returning({ id: students.id, userId: students.userId });
  const studentIdByUser = new Map(insertedStudents.map((row) => [row.userId, row.id]));

  const participantRows = userRows.map((row, index) => ({
    assessmentId,
    studentId: studentIdByUser.get(userIdByName.get(row.username)!)!,
    classId: fixture.classId,
    status: 'finished' as const,
    attemptCount: 1,
    startedAt: new Date(Date.now() - 600_000 + index * 1_000),
    finishedAt: new Date(Date.now() - 300_000 + index * 1_000),
    deadlineAt: new Date(Date.now() + 3_600_000),
  }));
  const insertedParticipants = await db
    .insert(assessmentParticipants)
    .values(participantRows)
    .returning({ id: assessmentParticipants.id, studentId: assessmentParticipants.studentId });
  const participantByStudent = new Map(
    insertedParticipants.map((row) => [row.studentId, row.id]),
  );

  const sessions = participantRows.map((row) => ({
    participantId: participantByStudent.get(row.studentId)!,
    assessmentId,
    status: 'finished' as const,
    endedAt: row.finishedAt,
    startedAt: row.startedAt,
    lastSeenAt: row.finishedAt,
    ip: '10.20.0.1',
    clientSeed: `seed-${size}`,
  }));
  const insertedSessions = await db
    .insert(examSessions)
    .values(sessions)
    .returning({ id: examSessions.id, participantId: examSessions.participantId });
  const sessionByParticipant = new Map(insertedSessions.map((row) => [row.participantId, row.id]));

  const answers = participantRows.map((row, index) => {
    const percentage = 50 + (index % 5) * 10;
    const score = percentage / 10;
    return {
      sessionId: sessionByParticipant.get(participantByStudent.get(row.studentId)!)!,
      participantId: participantByStudent.get(row.studentId)!,
      questionId: fixture.questionId,
      answer: { choice: 'A' },
      isCorrect: percentage >= 75,
      score,
      attempt: 1,
      answeredAt: row.finishedAt,
      syncedAt: row.finishedAt,
      clientTimestamp: row.finishedAt,
      timeSpentSeconds: 30 + index,
    };
  });
  await db.insert(studentAnswers).values(answers);

  await db.insert(assessmentResults).values(
    participantRows.map((row, index) => {
      const percentage = 50 + (index % 5) * 10;
      return {
        assessmentId,
        participantId: participantByStudent.get(row.studentId)!,
        totalScore: percentage / 10,
        maxScore: 10,
        percentage,
        passed: percentage >= 75,
        publishedAt: row.finishedAt,
        computedAt: row.finishedAt,
      };
    }),
  );
}

interface Fixture {
  schoolId: string;
  classId: string;
  subjectId: string;
  yearId: string;
  semesterId: string;
  questionId: string;
  studentRoleId: string;
  adminId: string;
  passwordHash: string;
}

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp();
  await app.ready();

  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.20.0.2' },
    payload: JSON.stringify({ username: 'superadmin', password: 'SuperAdmin123!' }),
  });
  expect(login.statusCode).toBe(200);
  session = sessionFrom(login);

  const passwordHash = await hash('Fase8Load123!', 12);
  const [school] = await db
    .insert(schools)
    .values({ name: 'SMA Uji Beban Fase 8', npsn: 'FASE8001', city: 'Bandung', plan: 'local', isActive: true })
    .returning({ id: schools.id });
  schoolId = school!.id;

  const [year] = await db
    .insert(academicYears)
    .values({ schoolId, name: '2026/2027', startDate: '2026-07-01', endDate: '2027-06-30', isActive: true })
    .returning({ id: academicYears.id });
  const [semester] = await db
    .insert(semesters)
    .values({
      schoolId,
      academicYearId: year!.id,
      name: 'Ganjil',
      startDate: '2026-07-01',
      endDate: '2026-12-31',
      isActive: true,
    })
    .returning({ id: semesters.id });
  const [department] = await db
    .insert(departments)
    .values({ schoolId, code: 'IPA', name: 'Ilmu Pengetahuan Alam', isActive: true })
    .returning({ id: departments.id });
  const [subject] = await db
    .insert(subjects)
    .values({ schoolId, departmentId: department!.id, code: 'MTK', name: 'Matematika', isActive: true })
    .returning({ id: subjects.id });
  const [classRow] = await db
    .insert(classes)
    .values({
      schoolId,
      departmentId: department!.id,
      academicYearId: year!.id,
      name: 'XII IPA 1',
      gradeLevel: 12,
      room: 'R-8',
      capacity: 200,
      isActive: true,
    })
    .returning({ id: classes.id });
  classId = classRow!.id;

  const curriculum = await db.query.curricula.findFirst();
  const phase = await db.query.phases.findFirst();
  const superadmin = await db.query.users.findFirst({ where: eq(users.username, 'superadmin') });
  const [cp] = await db
    .insert(learningOutcomes)
    .values({
      schoolId,
      curriculumId: curriculum!.id,
      phaseId: phase!.id,
      subjectId: subject!.id,
      code: 'CP.BEBAN.1',
      description: 'Kompetensi uji beban',
      isActive: true,
    })
    .returning({ id: learningOutcomes.id });
  const [tp] = await db
    .insert(learningObjectives)
    .values({
      schoolId,
      cpId: cp!.id,
      code: 'TP.BEBAN.1',
      description: 'Siswa dapat menyelesaikan soal uji beban',
      cognitiveLevel: 'C3',
      isActive: true,
    })
    .returning({ id: learningObjectives.id });
  const [indicator] = await db
    .insert(questionIndicators)
    .values({
      schoolId,
      tpId: tp!.id,
      code: 'IND.BEBAN.1',
      description: 'Menjawab soal dengan benar',
      cognitiveLevel: 'C3',
      isActive: true,
    })
    .returning({ id: questionIndicators.id });
  const [bank] = await db
    .insert(questionBanks)
    .values({ schoolId, subjectId: subject!.id, name: 'Bank Uji Beban', isActive: true })
    .returning({ id: questionBanks.id });
  const [question] = await db
    .insert(questions)
    .values({
      schoolId,
      bankId: bank!.id,
      tpId: tp!.id,
      indicatorId: indicator!.id,
      subjectId: subject!.id,
      type: 'multiple_choice',
      stem: 'Berapakah 8 + 2?',
      cognitiveLevel: 'C3',
      difficultyPlanned: 'sedang',
      weight: 1,
      version: 1,
      createdBy: superadmin!.id,
    })
    .returning({ id: questions.id });

  const studentRole = await db.query.roles.findFirst({ where: eq(rolesTable.name, 'student') });
  const admin = superadmin!;
  const fixture: Fixture = {
    schoolId,
    classId,
    subjectId: subject!.id,
    yearId: year!.id,
    semesterId: semester!.id,
    questionId: question!.id,
    studentRoleId: studentRole!.id,
    adminId: admin!.id,
    passwordHash,
  };

  for (const size of cohorts) {
    await seedCohort(size, fixture);
  }
});

afterAll(async () => {
  await app?.close();
  await closeDatabase();
  rmSync(resolve(process.cwd(), testEnv.dir), { recursive: true, force: true });
});

describe('Fase 8 — pengujian beban 30/50/100/150 siswa', () => {
  for (const size of cohorts) {
    it(`kohort ${size} siswa melayani analitik dan ekspor secara paralel`, async () => {
      const assessmentId = assessmentBySize.get(size)!;
      const base = `/api/analytics/overview?schoolId=${schoolId}&assessmentId=${assessmentId}`;
      const classesUrl = `/api/analytics/classes?schoolId=${schoolId}&assessmentId=${assessmentId}`;
      const reportUrl = `/api/reports/export?schoolId=${schoolId}&assessmentId=${assessmentId}&format=csv`;

      const started = performance.now();
      const responses = await Promise.all([
        ...Array.from({ length: 6 }, (_, index) =>
          app.inject({ method: 'GET', url: base, headers: headers(`10.30.${size}.${index}`) }),
        ),
        ...Array.from({ length: 2 }, (_, index) =>
          app.inject({ method: 'GET', url: classesUrl, headers: headers(`10.31.${size}.${index}`) }),
        ),
        ...Array.from({ length: 2 }, (_, index) =>
          app.inject({ method: 'GET', url: reportUrl, headers: headers(`10.32.${size}.${index}`) }),
        ),
      ]);
      const elapsed = performance.now() - started;

      expect(responses.map((response) => response.statusCode)).toEqual(Array(10).fill(200));
      for (const response of responses.slice(0, 6)) {
        const body = response.json<{ summary: { participants: number; completed: number; assessments: number } }>();
        expect(body.summary).toMatchObject({ participants: size, completed: size, assessments: 1 });
      }
      for (const response of responses.slice(8)) {
        expect(String(response.headers['content-type'])).toContain('text/csv');
        expect(response.rawPayload.length).toBeGreaterThan(100);
      }
      expect(elapsed).toBeLessThan(20_000);
    });
  }

  it('total 330 siswa tetap terhitung dan keempat format laporan berhasil pada kohort terbesar', async () => {
    const all = await app.inject({
      method: 'GET',
      url: `/api/analytics/overview?schoolId=${schoolId}`,
      headers: headers('10.40.0.1'),
    });
    expect(all.statusCode).toBe(200);
    expect(all.json<{ summary: { participants: number } }>().summary.participants).toBe(330);

    const assessmentId = assessmentBySize.get(150)!;
    for (const format of ['pdf', 'xlsx', 'csv', 'docx'] as const) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/reports/export?schoolId=${schoolId}&assessmentId=${assessmentId}&format=${format}`,
        headers: headers(`10.41.0.${format.length}`),
      });
      expect(response.statusCode).toBe(200);
      expect(response.rawPayload.length).toBeGreaterThan(100);
    }
  });
});
