import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { hash } from 'bcryptjs';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, InjectResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { roles as rolesTable, schools, userRoles, users } from '@ais/schema';

// File ini memakai DATA_DIR, rahasia JWT, dan alamat IP yang berbeda dari file test lain.
const testEnv = vi.hoisted(() => {
  const dir = `./.test-data/api-fase8-security-${Date.now()}`;
  process.env.DATA_DIR = dir;
  process.env.MODE = 'local';
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'fase8-security-access-secret-tests-only';
  process.env.JWT_REFRESH_SECRET = 'fase8-security-refresh-secret-tests-only';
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

let app: FastifyInstance;
let superAdmin: Session;
let adminA: Session;
let adminB: Session;
let teacherA: Session;
let studentA: Session;
let schoolA = '';
let schoolB = '';
let studentAId = '';
let studentBId = '';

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

function headersFor(auth: Session, ip: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    cookie: auth.cookie,
    'x-csrf-token': auth.csrf,
    'content-type': 'application/json',
    'x-forwarded-for': ip,
    'user-agent': 'AIS-Fase8-Security/1.0',
    ...extra,
  };
}

async function login(username: string, password: string, ip: string): Promise<InjectResponse> {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip,
      'user-agent': 'AIS-Fase8-Security/1.0',
    },
    payload: JSON.stringify({ username, password }),
  });
}

async function createSchool(npsn: string, name: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/schools',
    headers: headersFor(superAdmin, '10.50.0.10'),
    payload: JSON.stringify({ name, npsn, city: 'Jakarta', plan: 'local', isActive: true }),
  });
  expect(response.statusCode).toBe(200);
  return response.json<{ id: string }>().id;
}

async function createStaff(username: string, roleName: string, schoolId: string): Promise<void> {
  const passwordHash = await hash('Fase8Security123!', 12);
  const [user] = await db
    .insert(users)
    .values({
      username,
      email: `${username}@ais.test`,
      passwordHash,
      fullName: username.replace('.', ' '),
      schoolId,
      isActive: true,
      mustChangePassword: false,
    })
    .returning({ id: users.id });
  const role = await db.query.roles.findFirst({ where: eq(rolesTable.name, roleName) });
  await db.insert(userRoles).values({ userId: user!.id, roleId: role!.id, schoolId });
}

async function createStudent(username: string, nisn: string, schoolId: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: `/api/students?schoolId=${schoolId}`,
    headers: headersFor(superAdmin, '10.50.0.11'),
    payload: JSON.stringify({
      username,
      password: 'Fase8Siswa123!',
      fullName: username.replace('.', ' '),
      nisn,
    }),
  });
  expect(response.statusCode).toBe(200);
  return response.json<{ id: string }>().id;
}

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp();
  await app.ready();

  const root = await login('superadmin', 'SuperAdmin123!', '10.50.0.1');
  expect(root.statusCode).toBe(200);
  superAdmin = sessionFrom(root);

  schoolA = await createSchool('SECU001', 'SMA Keamanan A');
  schoolB = await createSchool('SECU002', 'SMA Keamanan B');
  await createStaff('admin.a', 'school_admin', schoolA);
  await createStaff('admin.b', 'school_admin', schoolB);
  await createStaff('guru.a', 'teacher', schoolA);
  studentAId = await createStudent('siswa.a', '7000000001', schoolA);
  studentBId = await createStudent('siswa.b', '7000000002', schoolB);

  const adminALogin = await login('admin.a', 'Fase8Security123!', '10.50.0.2');
  const adminBLogin = await login('admin.b', 'Fase8Security123!', '10.50.0.3');
  const teacherLogin = await login('guru.a', 'Fase8Security123!', '10.50.0.4');
  const studentLogin = await login('siswa.a', 'Fase8Siswa123!', '10.50.0.5');
  for (const response of [adminALogin, adminBLogin, teacherLogin, studentLogin]) {
    expect(response.statusCode).toBe(200);
  }
  adminA = sessionFrom(adminALogin);
  adminB = sessionFrom(adminBLogin);
  teacherA = sessionFrom(teacherLogin);
  studentA = sessionFrom(studentLogin);
});

afterAll(async () => {
  await app?.close();
  await closeDatabase();
  rmSync(resolve(process.cwd(), testEnv.dir), { recursive: true, force: true });
});

describe('Fase 8 — pengujian keamanan', () => {
  it('menolak semua endpoint sensitif tanpa autentikasi', async () => {
    const urls = [
      '/api/auth/me',
      `/api/analytics/overview?schoolId=${schoolA}`,
      `/api/reports/export?schoolId=${schoolA}&format=pdf`,
      '/api/system/backup-schedule',
      `/api/audit-logs?schoolId=${schoolA}`,
    ];
    for (const [index, url] of urls.entries()) {
      const response = await app.inject({
        method: 'GET',
        url,
        headers: { 'x-forwarded-for': `10.51.0.${index + 1}` },
      });
      expect(response.statusCode).toBe(401);
    }
  });

  it('menolak mutasi tanpa CSRF dan menerima mutasi dengan CSRF', async () => {
    const without = await app.inject({
      method: 'POST',
      url: `/api/analytics/progress/recompute?schoolId=${schoolA}`,
      headers: { cookie: adminA.cookie, 'content-type': 'application/json', 'x-forwarded-for': '10.52.0.1' },
      payload: '{}',
    });
    expect(without.statusCode).toBe(401);
    expect(without.json().error.message).toContain('CSRF');

    const withToken = await app.inject({
      method: 'POST',
      url: `/api/analytics/progress/recompute?schoolId=${schoolA}`,
      headers: headersFor(adminA, '10.52.0.2'),
      payload: '{}',
    });
    expect(withToken.statusCode).toBe(200);
  });

  it('menolak kata sandi salah, token rusak, dan login bruteforce berdasar IP', async () => {
    const wrong = await login('admin.a', 'PasswordSalah123!', '10.53.0.1');
    expect(wrong.statusCode).toBe(401);

    const forged = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: `ais_access=tidak-valid; ais_csrf=${adminA.csrf}`, 'x-forwarded-for': '10.53.0.2' },
    });
    expect(forged.statusCode).toBe(401);

    const codes: number[] = [];
    for (let attempt = 1; attempt <= 11; attempt += 1) {
      const response = await login('pengguna.tidak.ada', `Salah${attempt}!`, '10.53.0.3');
      codes.push(response.statusCode);
    }
    expect(codes).toContain(429);
  });

  it('memutar refresh token dan menolak pemakaian ulang token lama', async () => {
    const oldCookie = adminB.cookie;
    const rotated = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: oldCookie, 'content-type': 'application/json', 'x-forwarded-for': '10.54.0.1' },
      payload: '{}',
    });
    expect(rotated.statusCode).toBe(200);
    expect(sessionFrom(rotated).cookie).not.toBe(oldCookie);

    const reused = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: oldCookie, 'content-type': 'application/json', 'x-forwarded-for': '10.54.0.2' },
      payload: '{}',
    });
    expect(reused.statusCode).toBe(401);
  });

  it('menegakkan RBAC untuk siswa dan guru', async () => {
    const studentReport = await app.inject({
      method: 'GET',
      url: `/api/reports/export?schoolId=${schoolA}&format=csv`,
      headers: headersFor(studentA, '10.55.0.1'),
    });
    expect(studentReport.statusCode).toBe(403);

    const studentBackup = await app.inject({
      method: 'GET',
      url: '/api/system/backup-schedule',
      headers: headersFor(studentA, '10.55.0.2'),
    });
    expect(studentBackup.statusCode).toBe(403);

    const otherStudent = await app.inject({
      method: 'GET',
      url: `/api/analytics/students/${studentBId}?schoolId=${schoolA}`,
      headers: headersFor(studentA, '10.55.0.3'),
    });
    expect(otherStudent.statusCode).toBe(404);

    const teacherBackup = await app.inject({
      method: 'GET',
      url: '/api/system/backup-schedule',
      headers: headersFor(teacherA, '10.55.0.4'),
    });
    expect(teacherBackup.statusCode).toBe(403);

    const teacherReport = await app.inject({
      method: 'GET',
      url: `/api/reports/export?schoolId=${schoolA}&format=csv`,
      headers: headersFor(teacherA, '10.55.0.5'),
    });
    expect(teacherReport.statusCode).toBe(200);
  });

  it('mengunci scope sekolah meskipun klien mengirim schoolId lain', async () => {
    const analytics = await app.inject({
      method: 'GET',
      url: `/api/analytics/overview?schoolId=${schoolB}`,
      headers: headersFor(adminA, '10.56.0.1'),
    });
    expect(analytics.statusCode).toBe(403);

    const report = await app.inject({
      method: 'GET',
      url: `/api/reports/export?schoolId=${schoolB}&format=csv`,
      headers: headersFor(adminA, '10.56.0.2'),
    });
    expect(report.statusCode).toBe(403);

    const audit = await app.inject({
      method: 'GET',
      url: `/api/audit-logs?schoolId=${schoolB}`,
      headers: headersFor(adminA, '10.56.0.3'),
    });
    expect(audit.statusCode).toBe(403);

    const students = await app.inject({
      method: 'GET',
      url: `/api/students?schoolId=${schoolA}`,
      headers: headersFor(adminB, '10.56.0.4'),
    });
    expect(students.statusCode).toBe(403);
  });

  it('menolak input yang tidak valid tanpa mengubah data', async () => {
    const badSchool = await app.inject({
      method: 'GET',
      url: `/api/students?schoolId=${schoolA}; DROP TABLE students;--`,
      headers: headersFor(adminA, '10.57.0.1'),
    });
    expect(badSchool.statusCode).toBe(400);

    const badAssessment = await app.inject({
      method: 'POST',
      url: `/api/analytics/progress/recompute?schoolId=${schoolA}&assessmentId=${encodeURIComponent("00000000-0000-0000-0000-000000000000' OR 1=1 --")}`,
      headers: headersFor(adminA, '10.57.0.2'),
      payload: '{}',
    });
    expect(badAssessment.statusCode).toBe(400);

    const check = await app.inject({
      method: 'GET',
      url: `/api/students?schoolId=${schoolA}`,
      headers: headersFor(adminA, '10.57.0.3'),
    });
    expect(check.statusCode).toBe(200);
    expect(check.json<{ meta: { total: number } }>().meta.total).toBe(1);
  });

  it('menyimpan IP dan user agent pada audit login gagal', async () => {
    const logs = await app.inject({
      method: 'GET',
      url: '/api/audit-logs?action=auth.login_failed',
      headers: headersFor(superAdmin, '10.58.0.1'),
    });
    expect(logs.statusCode).toBe(200);
    const items = logs.json<{ items: Array<{ ip: string | null; userAgent: string | null }> }>().items;
    expect(items.some((row) => row.ip === '10.53.0.1')).toBe(true);
    expect(items.some((row) => row.userAgent === 'AIS-Fase8-Security/1.0')).toBe(true);
  });
});
