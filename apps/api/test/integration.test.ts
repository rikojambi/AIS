import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { hash } from 'bcryptjs';
import { eq } from 'drizzle-orm';
import {
  assessmentParticipants,
  assessmentResults,
  assessments,
  examSessions,
  manualScores,
  roles as rolesTable,
  studentAnswers,
  userRoles,
  users,
} from '@ais/schema';
import type { FastifyInstance, InjectResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Isolasi database pengujian sebelum modul API (yang membaca env saat import) dimuat.
const testEnv = vi.hoisted(() => {
  const dir = `./.test-data/api-${Date.now()}`;
  process.env.DATA_DIR = dir;
  process.env.MODE = 'local';
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'integration-access-secret-for-tests-only';
  process.env.JWT_REFRESH_SECRET = 'integration-refresh-secret-for-tests-only';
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
let session: Session;
let studentSession: Session | null = null;
let schoolId = '';
const phase2 = { bankId: '', questionId: '', subjectId: '', tpId: '', indicatorId: '' };
const phase3 = {
  assessmentId: '',
  participantId: '',
  questionId: '',
  wrongQuestionId: '',
  sessionId: '',
  token: '',
  classId: '',
  studentId: '',
};
const phase4 = { warningId: '', studentId: '', sessionId: '', token: '' };

function extractCookies(response: InjectResponse): Record<string, string> {
  const raw = response.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const result: Record<string, string> = {};
  for (const entry of list) {
    const pair = entry.split(';')[0] ?? '';
    const index = pair.indexOf('=');
    if (index > 0) result[pair.slice(0, index)] = pair.slice(index + 1);
  }
  return result;
}

function sessionFrom(response: InjectResponse): Session {
  const cookies = extractCookies(response);
  return {
    cookie: Object.entries(cookies)
      .map(([key, value]) => `${key}=${value}`)
      .join('; '),
    csrf: cookies.ais_csrf ?? '',
  };
}

function headersFor(auth: Session, extra: Record<string, string> = {}): Record<string, string> {
  return {
    cookie: auth.cookie,
    'x-csrf-token': auth.csrf,
    'content-type': 'application/json',
    ...extra,
  };
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return headersFor(session, extra);
}

async function login(username: string, password: string): Promise<InjectResponse> {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'content-type': 'application/json' },
    payload: JSON.stringify({ username, password }),
  });
}

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  await closeDatabase();
  rmSync(resolve(process.cwd(), testEnv.dir), { recursive: true, force: true });
});

/** DOCX minimal (satu entri ZIP tersimpan) untuk menguji impor tanpa dependensi baru. */
function makeDocxBase64(lines: string[]): string {
  const escapeXml = (value: string) =>
    value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    lines.map((line) => `<w:p><w:r><w:t>${escapeXml(line)}</w:t></w:r></w:p>`).join('') +
    '</w:body></w:document>';
  const data = Buffer.from(xml, 'utf8');
  const name = Buffer.from('word/document.xml', 'utf8');

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length + name.length + data.length, 16);

  return Buffer.concat([local, name, data, central, name, eocd]).toString('base64');
}

describe('Fase 1 — fondasi sistem', () => {
  it('melayani health check tanpa autentikasi', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', service: 'ais-api' });
  });

  it('menolak login dengan password salah', async () => {
    const response = await login('superadmin', 'PasswordSalah123!');
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHORIZED');
  });

  it('login superadmin menghasilkan cookie dan CSRF token', async () => {
    const response = await login('superadmin', 'SuperAdmin123!');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.user.roles).toContain('super_admin');
    expect(body.user.permissions).toContain('*');
    expect(body.user.mustChangePassword).toBe(true);
    expect(body.csrfToken).toMatch(/^[a-f0-9]{32}$/);
    session = sessionFrom(response);
    expect(session.cookie).toContain('ais_access=');
    expect(session.cookie).toContain('ais_refresh=');
  });

  it('melindungi endpoint dengan autentikasi', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(anonymous.statusCode).toBe(401);

    const authenticated = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: session.cookie },
    });
    expect(authenticated.statusCode).toBe(200);
    expect(authenticated.json().user.username).toBe('superadmin');
  });

  it('menolak mutasi tanpa CSRF token', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/schools',
      headers: { cookie: session.cookie, 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 'Sekolah Tanpa CSRF' }),
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toContain('CSRF');
  });

  it('superadmin membuat sekolah baru', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/schools',
      headers: headers(),
      payload: JSON.stringify({
        name: 'SMA Penguji Integrasi',
        npsn: 'TEST001',
        city: 'Jakarta',
        plan: 'local',
        isActive: true,
      }),
    });
    expect(response.statusCode).toBe(200);
    const row = response.json();
    expect(row.id).toBeTruthy();
    expect(row.name).toBe('SMA Penguji Integrasi');
    schoolId = row.id;

    const list = await app.inject({
      method: 'GET',
      url: `/api/schools?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().meta.total).toBe(1);
  });

  it('menolak duplikat NPSN dengan konflik', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/schools',
      headers: headers(),
      payload: JSON.stringify({ name: 'SMA Duplikat', npsn: 'TEST001' }),
    });
    expect(response.statusCode).toBe(409);
  });

  it('mengelola data pokok sekolah (tahun, semester, jurusan, mapel, kelas)', async () => {
    const post = async (url: string, body: unknown) =>
      app.inject({
        method: 'POST',
        url: `${url}?schoolId=${schoolId}`,
        headers: headers(),
        payload: JSON.stringify(body),
      });

    const yearResponse = await post('/api/academic-years', {
      name: '2026/2027',
      startDate: '2026-07-01',
      endDate: '2027-06-30',
      isActive: true,
    });
    expect(yearResponse.statusCode).toBe(200);
    const yearId = yearResponse.json().id as string;

    const badYear = await post('/api/academic-years', {
      name: '2027/2028',
      startDate: '2027-07-01',
      endDate: '2027-01-01',
    });
    expect(badYear.statusCode).toBe(400);

    const semester = await post('/api/semesters', {
      academicYearId: yearId,
      name: 'Ganjil',
      startDate: '2026-07-01',
      endDate: '2026-12-31',
      isActive: true,
    });
    expect(semester.statusCode).toBe(200);

    const invalidSemester = await post('/api/semesters', {
      academicYearId: yearId,
      name: 'Tengah',
      startDate: '2026-07-01',
      endDate: '2026-12-31',
    });
    expect(invalidSemester.statusCode).toBe(400);

    const department = await post('/api/departments', { code: 'TKJ', name: 'Teknik Komputer' });
    expect(department.statusCode).toBe(200);
    const departmentId = department.json().id as string;

    const subject = await post('/api/subjects', {
      code: 'MTK',
      name: 'Matematika',
      departmentId,
    });
    expect(subject.statusCode).toBe(200);

    const teacher = await post('/api/teachers', {
      username: 'guru.integrasi',
      fullName: 'Guru Integrasi',
      nip: '19800101201001001',
      specialization: 'Matematika',
    });
    expect(teacher.statusCode).toBe(200);
    expect(teacher.json().initialPassword).toBeTruthy();
    const teacherId = teacher.json().id as string;

    const classResponse = await post('/api/classes', {
      name: 'XII TKJ 1',
      gradeLevel: 12,
      academicYearId: yearId,
      departmentId,
      homeroomTeacherId: teacherId,
      room: 'R-1',
      capacity: 36,
    });
    expect(classResponse.statusCode).toBe(200);
    const classId = classResponse.json().id as string;

    const student = await post('/api/students', {
      username: 'siswa.integrasi',
      fullName: 'Siswa Integrasi',
      nisn: '1234567890',
      classId,
      password: 'SiswaIntegrasi123!',
    });
    expect(student.statusCode).toBe(200);
    expect(student.json().nisn).toBe('1234567890');
    expect(student.json().initialPassword).toBeUndefined();

    const students = await app.inject({
      method: 'GET',
      url: `/api/students?schoolId=${schoolId}&search=Siswa Integrasi`,
      headers: headers(),
    });
    expect(students.statusCode).toBe(200);
    expect(students.json().meta.total).toBe(1);
    expect(students.json().items[0].className).toBe('XII TKJ 1');

    // Uji update dan penghapusan (soft delete).
    const update = await app.inject({
      method: 'PATCH',
      url: `/api/students/${student.json().id}?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ fullName: 'Siswa Integrasi Diubah' }),
    });
    expect(update.statusCode).toBe(200);

    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/students/${student.json().id}?schoolId=${schoolId}`,
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrf },
    });
    expect(remove.statusCode).toBe(200);
    const afterDelete = await app.inject({
      method: 'GET',
      url: `/api/students?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(afterDelete.json().meta.total).toBe(0);
  });

  it('mengelola CP, TP, materi, dan indikator serta peta kurikulum', async () => {
    const curricula = await app.inject({
      method: 'GET',
      url: `/api/curricula?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(curricula.statusCode).toBe(200);
    const curriculumId = curricula.json().items[0].id as string;

    const phase = await app.inject({
      method: 'GET',
      url: '/api/phases?page=1&perPage=10',
      headers: headers(),
    });
    expect(phase.json().items.length).toBeGreaterThan(0);
    const phaseId = phase.json().items[0].id as string;

    const subjects = await app.inject({
      method: 'GET',
      url: `/api/subjects?schoolId=${schoolId}`,
      headers: headers(),
    });
    const subjectId = subjects.json().items[0].id as string;

    const cp = await app.inject({
      method: 'POST',
      url: `/api/learning-outcomes?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        schoolId,
        curriculumId,
        phaseId,
        subjectId,
        code: 'CP.MTK.1',
        description: 'Memahami konsep bilangan dan operasinya',
      }),
    });
    expect(cp.statusCode).toBe(200);
    const cpId = cp.json().id as string;

    const tp = await app.inject({
      method: 'POST',
      url: `/api/learning-objectives?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        schoolId,
        cpId,
        code: 'TP.MTK.1',
        description: 'Siswa dapat menjumlahkan bilangan bulat',
        cognitiveLevel: 'C2',
      }),
    });
    expect(tp.statusCode).toBe(200);
    const tpId = tp.json().id as string;

    const material = await app.inject({
      method: 'POST',
      url: `/api/materials?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ schoolId, subjectId, code: 'M.1', name: 'Bilangan Bulat' }),
    });
    expect(material.statusCode).toBe(200);

    const indicator = await app.inject({
      method: 'POST',
      url: `/api/question-indicators?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        schoolId,
        tpId,
        code: 'IND.1',
        description: 'Menjumlahkan dua bilangan bulat',
        cognitiveLevel: 'C2',
      }),
    });
    expect(indicator.statusCode).toBe(200);

    const map = await app.inject({
      method: 'GET',
      url: `/api/curriculum/map?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(map.statusCode).toBe(200);
    expect(map.json().outcomes.some((row: { id: string }) => row.id === cpId)).toBe(true);
    expect(map.json().objectives.some((row: { id: string }) => row.id === tpId)).toBe(true);
  });

  it('menyajikan ringkasan dashboard dan audit log', async () => {
    const summary = await app.inject({
      method: 'GET',
      url: `/api/dashboard/summary?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(summary.statusCode).toBe(200);
    const body = summary.json();
    expect(body.counts.students).toBe(1);
    expect(body.counts.teachers).toBe(1);
    expect(body.counts.learningObjectives).toBe(1);
    expect(body.recentAudit.length).toBeGreaterThan(0);

    const audit = await app.inject({
      method: 'GET',
      url: `/api/audit-logs?schoolId=${schoolId}&action=student`,
      headers: headers(),
    });
    expect(audit.statusCode).toBe(200);
    expect(audit.json().items.some((row: { action: string }) => row.action === 'student:create')).toBe(true);
  });

  it('mengelola bank soal dan butir soal empat jenis', async () => {
    const subjects = await app.inject({ method: 'GET', url: `/api/subjects?schoolId=${schoolId}`, headers: headers() });
    const tps = await app.inject({ method: 'GET', url: `/api/learning-objectives?schoolId=${schoolId}`, headers: headers() });
    const indicators = await app.inject({ method: 'GET', url: `/api/question-indicators?schoolId=${schoolId}`, headers: headers() });
    phase2.subjectId = subjects.json().items[0].id;
    phase2.tpId = tps.json().items[0].id;
    phase2.indicatorId = indicators.json().items[0].id;

    const bank = await app.inject({
      method: 'POST',
      url: `/api/question-banks?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ subjectId: phase2.subjectId, name: 'Bank MTK Integrasi', isActive: true }),
    });
    expect(bank.statusCode).toBe(200);
    phase2.bankId = bank.json().id;

    const base = {
      bankId: phase2.bankId,
      tpId: phase2.tpId,
      indicatorId: phase2.indicatorId,
      subjectId: phase2.subjectId,
      cognitiveLevel: 'C2',
      weight: 1,
    };
    const create = await app.inject({
      method: 'POST',
      url: `/api/questions?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        ...base,
        type: 'multiple_choice',
        stem: 'Berapakah hasil dari 2 + 3?',
        changeNote: 'Soal pertama',
        options: [
          { label: 'A', content: '4', isCorrect: false, orderIndex: 0 },
          { label: 'B', content: '5', isCorrect: true, orderIndex: 1 },
          { label: 'C', content: '6', isCorrect: false, orderIndex: 2 },
          { label: 'D', content: '7', isCorrect: false, orderIndex: 3 },
        ],
      }),
    });
    expect(create.statusCode).toBe(200);
    phase2.questionId = create.json().id;
    expect(create.json().options).toHaveLength(4);
    expect(create.json().revisions).toHaveLength(1);
    expect(create.json().version).toBe(1);

    const invalid = await app.inject({
      method: 'POST',
      url: `/api/questions?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        ...base,
        type: 'multiple_choice',
        stem: 'Soal dengan dua kunci',
        options: [
          { label: 'A', content: '1', isCorrect: true, orderIndex: 0 },
          { label: 'B', content: '2', isCorrect: true, orderIndex: 1 },
        ],
      }),
    });
    expect(invalid.statusCode).toBe(400);
    expect(JSON.stringify(invalid.json())).toContain('tepat satu kunci');

    const update = await app.inject({
      method: 'PATCH',
      url: `/api/questions/${phase2.questionId}?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ stem: 'Berapakah jumlah 2 dan 3?', changeNote: 'Perbaikan kata' }),
    });
    expect(update.statusCode).toBe(200);
    expect(update.json().version).toBe(2);
    expect(update.json().revisions).toHaveLength(2);

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/questions/${phase2.questionId}/duplicate?schoolId=${schoolId}`,
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrf },
    });
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json().id).not.toBe(phase2.questionId);
    expect(duplicate.json().stem).toContain('Salinan');

    const archive = await app.inject({
      method: 'POST',
      url: `/api/questions/${duplicate.json().id}/archive?schoolId=${schoolId}`,
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrf, 'content-type': 'application/json' },
      payload: JSON.stringify({ isArchived: true }),
    });
    expect(archive.statusCode).toBe(200);
    expect(archive.json().isArchived).toBe(true);

    const list = await app.inject({ method: 'GET', url: `/api/questions?schoolId=${schoolId}`, headers: headers() });
    expect(list.json().items.some((row: { id: string }) => row.id === duplicate.json().id)).toBe(false);
    const archivedList = await app.inject({
      method: 'GET',
      url: `/api/questions?schoolId=${schoolId}&isArchived=true`,
      headers: headers(),
    });
    expect(archivedList.json().items.some((row: { id: string }) => row.id === duplicate.json().id)).toBe(true);

    const shortAnswer = await app.inject({
      method: 'POST',
      url: `/api/questions?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        ...base,
        type: 'short_answer',
        stem: 'Sebutkan hasil 2 + 3.',
        rubric: { acceptedAnswers: ['5'], maxScore: 1 },
      }),
    });
    expect(shortAnswer.statusCode).toBe(200);

    const matching = await app.inject({
      method: 'POST',
      url: `/api/questions?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        ...base,
        type: 'matching',
        stem: 'Pasangkan bilangan dengan hasilnya.',
        pairs: [
          { leftContent: '2 + 2', rightContent: '4', orderIndex: 0 },
          { leftContent: '2 + 3', rightContent: '5', orderIndex: 1 },
        ],
      }),
    });
    expect(matching.statusCode).toBe(200);
    expect(matching.json().pairs).toHaveLength(2);
  });

  it('mengekspor, mengimpor, dan memulihkan revisi soal', async () => {
    const exported = await app.inject({
      method: 'GET',
      url: `/api/questions/export?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.json().format).toBe('ais-question-export-v1');
    expect(exported.json().count).toBeGreaterThan(1);

    const sample = exported.json().items.find((item: { id: string }) => item.id === phase2.questionId);
    const imported = await app.inject({
      method: 'POST',
      url: `/api/questions/import?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        items: [
          {
            bankId: sample.bankId,
            tpId: sample.tpId,
            subjectId: sample.subjectId,
            type: sample.type,
            stem: 'Soal hasil impor JSON',
            cognitiveLevel: sample.cognitiveLevel,
            weight: 1,
            options: sample.options.map((option: { label: string; content: string; isCorrect: boolean; orderIndex: number }) => ({
              label: option.label,
              content: option.content,
              isCorrect: option.isCorrect,
              orderIndex: option.orderIndex,
            })),
          },
        ],
      }),
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json().created).toBe(1);

    const docxLines = [
      '1. Berapa hasil 2 + 3?',
      'A. 4',
      'B. 5',
      'C. 6',
      'D. 7',
      'Jawaban: B',
      'Pembahasan: 2 + 3 = 5.',
    ];
    const preview = await app.inject({
      method: 'POST',
      url: '/api/questions/import/docx',
      headers: headers(),
      payload: JSON.stringify({ filename: 'soal.docx', contentBase64: makeDocxBase64(docxLines) }),
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().items).toHaveLength(1);
    expect(preview.json().items[0].stem).toContain('2 + 3');
    expect(preview.json().items[0].options).toHaveLength(4);
    expect(preview.json().items[0].options.filter((option: { isCorrect: boolean }) => option.isCorrect)).toHaveLength(1);

    const commit = await app.inject({
      method: 'POST',
      url: `/api/questions/import/docx/commit?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        bankId: phase2.bankId,
        tpId: phase2.tpId,
        subjectId: phase2.subjectId,
        cognitiveLevel: 'C2',
        items: preview.json().items,
      }),
    });
    expect(commit.statusCode).toBe(200);
    expect(commit.json().created).toBe(1);

    const revisions = await app.inject({
      method: 'GET',
      url: `/api/questions/${phase2.questionId}/revisions?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(revisions.statusCode).toBe(200);
    expect(revisions.json().length).toBeGreaterThanOrEqual(2);
    const firstRevision = revisions.json().find((row: { revisionNumber: number }) => row.revisionNumber === 1);
    expect(firstRevision).toBeTruthy();

    const restored = await app.inject({
      method: 'POST',
      url: `/api/questions/${phase2.questionId}/revisions/${firstRevision.id}/restore?schoolId=${schoolId}`,
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrf },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().version).toBe(3);
    expect(restored.json().stem).toBe('Berapakah hasil dari 2 + 3?');

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/questions/${imported.json().ids[0]}?schoolId=${schoolId}`,
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrf },
    });
    expect(removed.statusCode).toBe(200);
    const detail = await app.inject({
      method: 'GET',
      url: `/api/questions/${imported.json().ids[0]}?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(detail.statusCode).toBe(404);
  });

  it('membuat dan mencadangkan database', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/system/backups',
      headers: headers(),
      payload: JSON.stringify({ note: 'backup integrasi' }),
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().filename).toMatch(/^ais-backup-\d+\.json$/);

    const list = await app.inject({ method: 'GET', url: '/api/system/backups', headers: headers() });
    expect(list.statusCode).toBe(200);
    expect(list.json().items.length).toBeGreaterThan(0);

    const restored = await app.inject({
      method: 'POST',
      url: `/api/system/backups/${created.json().id}/restore`,
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrf },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ success: true, filename: created.json().filename });

    const summary = await app.inject({
      method: 'GET',
      url: `/api/dashboard/summary?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(summary.json().counts).toMatchObject({ schools: 1, teachers: 1, learningObjectives: 1 });

    const afterRestore = await app.inject({ method: 'GET', url: '/api/system/backups', headers: headers() });
    expect(afterRestore.json().items.some((row: { id: string }) => row.id === created.json().id)).toBe(true);
  });

});

describe('Fase 3 — Exam Engine', () => {
  it('menyusun asesmen, blueprint, kisi-kisi, dan penempatan soal otomatis', async () => {
    const years = await app.inject({
      method: 'GET',
      url: `/api/academic-years?schoolId=${schoolId}`,
      headers: headers(),
    });
    const semesters = await app.inject({
      method: 'GET',
      url: `/api/semesters?schoolId=${schoolId}`,
      headers: headers(),
    });
    const created = await app.inject({
      method: 'POST',
      url: `/api/assessments?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        subjectId: phase2.subjectId,
        academicYearId: years.json().items[0].id,
        semesterId: semesters.json().items[0].id,
        name: 'Ulangan Harian Penjumlahan',
        mode: 'formative',
        durationMinutes: 30,
        startAt: new Date(Date.now() - 60_000).toISOString(),
        endAt: new Date(Date.now() + 3_600_000).toISOString(),
        kktp: 75,
        shuffleQuestions: true,
        shuffleOptions: true,
        resultPolicy: 'after_finish',
      }),
    });
    expect(created.statusCode).toBe(200);
    phase3.assessmentId = created.json().id;
    expect(created.json().isPublished).toBe(false);

    const blueprint = await app.inject({
      method: 'POST',
      url: `/api/assessments/${phase3.assessmentId}/blueprints?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ tpId: phase2.tpId, cognitiveLevel: 'C2', targetCount: 2 }),
    });
    expect(blueprint.statusCode).toBe(200);
    expect(blueprint.json().targetCount).toBe(2);

    const generated = await app.inject({
      method: 'POST',
      url: `/api/assessments/${phase3.assessmentId}/generate?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ packageLabel: 'A', pointsPerQuestion: 2, replace: true }),
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json()).toHaveLength(2);

    const second = await app.inject({
      method: 'POST',
      url: `/api/questions?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        bankId: phase2.bankId,
        tpId: phase2.tpId,
        subjectId: phase2.subjectId,
        type: 'multiple_choice',
        stem: 'Berapakah hasil dari 4 + 6?',
        cognitiveLevel: 'C2',
        weight: 1,
        options: [
          { label: 'A', content: '9', isCorrect: false, orderIndex: 0 },
          { label: 'B', content: '11', isCorrect: false, orderIndex: 1 },
          { label: 'C', content: '10', isCorrect: true, orderIndex: 2 },
          { label: 'D', content: '12', isCorrect: false, orderIndex: 3 },
        ],
      }),
    });
    expect(second.statusCode).toBe(200);
    phase3.wrongQuestionId = second.json().id;
    phase3.questionId = phase2.questionId;

    const placed = await app.inject({
      method: 'POST',
      url: `/api/assessments/${phase3.assessmentId}/questions?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        replace: true,
        items: [
          { questionId: phase3.questionId, points: 2, packageLabel: 'A' },
          { questionId: phase3.wrongQuestionId, points: 2, packageLabel: 'A' },
        ],
      }),
    });
    expect(placed.statusCode).toBe(200);
    expect(placed.json()).toHaveLength(2);
  });

  it('mendaftarkan peserta melalui kelas dan menerbitkan jadwal ujian', async () => {
    const years = await app.inject({
      method: 'GET',
      url: `/api/academic-years?schoolId=${schoolId}`,
      headers: headers(),
    });
    const departments = await app.inject({
      method: 'GET',
      url: `/api/departments?schoolId=${schoolId}`,
      headers: headers(),
    });
    const classroom = await app.inject({
      method: 'POST',
      url: `/api/classes?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        name: 'XII TKJ Ujian',
        gradeLevel: 12,
        academicYearId: years.json().items[0].id,
        departmentId: departments.json().items[0].id,
        capacity: 36,
      }),
    });
    expect(classroom.statusCode).toBe(200);
    phase3.classId = classroom.json().id;

    const student = await app.inject({
      method: 'POST',
      url: `/api/students?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        username: 'siswa.ujian',
        fullName: 'Siswa Ujian',
        nisn: '9876543210',
        classId: phase3.classId,
        password: 'SiswaUjian123!',
      }),
    });
    expect(student.statusCode).toBe(200);
    phase3.studentId = student.json().id;

    const added = await app.inject({
      method: 'POST',
      url: `/api/assessments/${phase3.assessmentId}/participants?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ classIds: [phase3.classId] }),
    });
    expect(added.statusCode).toBe(200);
    expect(added.json().added).toBe(1);

    const published = await app.inject({
      method: 'POST',
      url: `/api/assessments/${phase3.assessmentId}/publish?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ isPublished: true }),
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().isPublished).toBe(true);

    const participants = await app.inject({
      method: 'GET',
      url: `/api/assessments/${phase3.assessmentId}/participants?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(participants.json()).toHaveLength(1);
    phase3.participantId = participants.json()[0].id;
    expect(participants.json()[0].status).toBe('ready');
  });

  it('menjalankan ujian siswa dengan jawaban tersembunyi dan penyimpanan otomatis', async () => {
    const response = await login('siswa.ujian', 'SiswaUjian123!');
    expect(response.statusCode).toBe(200);
    const studentAuth = sessionFrom(response);
    studentSession = studentAuth;
    const studentHeaders = headersFor(studentAuth);

    const available = await app.inject({
      method: 'GET',
      url: '/api/exam/available',
      headers: studentHeaders,
    });
    expect(available.statusCode).toBe(200);
    const item = available.json().find((row: { id: string }) => row.id === phase3.assessmentId);
    expect(item).toBeTruthy();
    expect(item.canStart).toBe(true);

    const forbiddenTeacherEndpoint = await app.inject({
      method: 'GET',
      url: `/api/assessments?schoolId=${schoolId}`,
      headers: studentHeaders,
    });
    expect(forbiddenTeacherEndpoint.statusCode).toBe(403);

    const started = await app.inject({
      method: 'POST',
      url: `/api/exam/${phase3.assessmentId}/start`,
      headers: studentHeaders,
      payload: JSON.stringify({ clientSeed: 'integrasi-seed' }),
    });
    expect(started.statusCode).toBe(200);
    phase3.sessionId = started.json().session.id;
    phase3.token = started.json().token;
    expect(started.json().questions).toHaveLength(2);
    expect(started.json().resumed).toBe(false);
    const leakedKey = started.json().questions.some((question: { question: { options: Record<string, unknown>[] } }) =>
      question.question.options.some((option) => 'isCorrect' in option),
    );
    expect(leakedKey).toBe(false);

    const examHeaders = headersFor(studentAuth, { 'x-exam-token': phase3.token });
    const synced = await app.inject({
      method: 'POST',
      url: `/api/exam/sessions/${phase3.sessionId}/answers`,
      headers: examHeaders,
      payload: JSON.stringify({
        answers: [
          { questionId: phase3.questionId, answer: ['B'], flagged: false, timeSpentSeconds: 12 },
          { questionId: phase3.wrongQuestionId, answer: ['A'], flagged: true, timeSpentSeconds: 20 },
        ],
      }),
    });
    expect(synced.statusCode).toBe(200);
    expect(synced.json().saved).toBe(2);

    const events = await app.inject({
      method: 'POST',
      url: `/api/exam/sessions/${phase3.sessionId}/events`,
      headers: examHeaders,
      payload: JSON.stringify({ events: [{ eventType: 'tab_blur', payload: { note: 'uji' } }] }),
    });
    expect(events.statusCode).toBe(200);
    expect(events.json().saved).toBe(1);
    expect(events.json().warnings).toHaveLength(1);
    expect(events.json().warnings[0]).toMatchObject({ ruleCode: 'tab_switch', level: 'attention' });
    phase4.warningId = events.json().warnings[0].id;

    const heartbeat = await app.inject({
      method: 'POST',
      url: `/api/exam/sessions/${phase3.sessionId}/heartbeat`,
      headers: examHeaders,
      payload: JSON.stringify({}),
    });
    expect(heartbeat.statusCode).toBe(200);

    const resumed = await app.inject({
      method: 'GET',
      url: `/api/exam/sessions/${phase3.sessionId}`,
      headers: examHeaders,
    });
    expect(resumed.statusCode).toBe(200);
    expect(resumed.json().answers).toHaveLength(2);
    expect(resumed.json().answers.find((row: { questionId: string }) => row.questionId === phase3.questionId).score).toBe(2);
    expect(resumed.json().answers.find((row: { questionId: string }) => row.questionId === phase3.wrongQuestionId).score).toBe(0);
  });

  it('menilai otomatis, menerbitkan hasil, dan mengoreksi manual', async () => {
    const response = await login('siswa.ujian', 'SiswaUjian123!');
    const studentAuth = sessionFrom(response);
    const examHeaders = headersFor(studentAuth, { 'x-exam-token': phase3.token });

    const finished = await app.inject({
      method: 'POST',
      url: `/api/exam/sessions/${phase3.sessionId}/finish`,
      headers: examHeaders,
      payload: JSON.stringify({}),
    });
    expect(finished.statusCode).toBe(200);
    expect(finished.json().status).toBe('finished');
    expect(finished.json().showResult).toBe(true);
    expect(finished.json().result).toMatchObject({ totalScore: 2, maxScore: 4, percentage: 50, passed: false });

    const results = await app.inject({
      method: 'GET',
      url: `/api/assessments/${phase3.assessmentId}/results?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(results.statusCode).toBe(200);
    expect(results.json()).toHaveLength(1);
    expect(results.json()[0].percentage).toBe(50);

    const published = await app.inject({
      method: 'POST',
      url: `/api/assessments/${phase3.assessmentId}/results/publish?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ published: true }),
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().updated).toBe(1);

    const studentResult = await app.inject({
      method: 'GET',
      url: `/api/exam/results/${phase3.assessmentId}`,
      headers: headersFor(studentAuth),
    });
    expect(studentResult.statusCode).toBe(200);
    expect(studentResult.json().available).toBe(true);
    expect(studentResult.json().result.publishedAt).toBeTruthy();

    const corrected = await app.inject({
      method: 'POST',
      url: `/api/assessment-participants/${phase3.participantId}/manual-score?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ questionId: phase3.wrongQuestionId, score: 2, note: 'Koreksi Guru' }),
    });
    expect(corrected.statusCode).toBe(200);
    expect(corrected.json()).toMatchObject({ totalScore: 4, maxScore: 4, percentage: 100, passed: true });

    const eventLog = await app.inject({
      method: 'GET',
      url: `/api/assessments/${phase3.assessmentId}/events?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(eventLog.statusCode).toBe(200);
    expect(eventLog.json().length).toBeGreaterThanOrEqual(3);
  });

  it('mengganti password dan mencatat perubahan', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: headers(),
      payload: JSON.stringify({ oldPassword: 'SuperAdmin123!', newPassword: 'SuperAdminBaru123!' }),
    });
    expect(response.statusCode).toBe(200);
    session = sessionFrom(response);

    const relogin = await login('superadmin', 'SuperAdminBaru123!');
    expect(relogin.statusCode).toBe(200);
    expect(relogin.json().user.mustChangePassword).toBe(false);
    session = sessionFrom(relogin);
  });

  it('menegakkan RBAC dan batas sekolah untuk admin sekolah', async () => {
    const adminRole = await db.query.roles.findFirst({ where: eq(rolesTable.name, 'school_admin') });
    expect(adminRole).toBeTruthy();
    const [admin] = await db
      .insert(users)
      .values({
        username: 'admin.sekolah',
        email: 'admin.sekolah@ais.local',
        passwordHash: await hash('AdminSekolah123!', 10),
        fullName: 'Admin Sekolah',
        schoolId,
      })
      .returning();
    await db.insert(userRoles).values({ userId: admin!.id, roleId: adminRole!.id, schoolId });

    const response = await login('admin.sekolah', 'AdminSekolah123!');
    expect(response.statusCode).toBe(200);
    const adminSession = sessionFrom(response);
    const adminHeaders = {
      cookie: adminSession.cookie,
      'x-csrf-token': adminSession.csrf,
      'content-type': 'application/json',
    };

    const createSchool = await app.inject({
      method: 'POST',
      url: '/api/schools',
      headers: adminHeaders,
      payload: JSON.stringify({ name: 'Sekolah Lewat RBAC' }),
    });
    expect(createSchool.statusCode).toBe(403);

    const otherSchool = '00000000-0000-4000-8000-000000000001';
    const crossScope = await app.inject({
      method: 'GET',
      url: `/api/students?schoolId=${otherSchool}`,
      headers: adminHeaders,
    });
    expect(crossScope.statusCode).toBe(403);

    const ownScope = await app.inject({
      method: 'GET',
      url: `/api/students?schoolId=${schoolId}`,
      headers: adminHeaders,
    });
    expect(ownScope.statusCode).toBe(200);
  });
});

describe('Fase 4 — Server & Monitoring', () => {
  it('menyajikan dashboard pengawas dan mengelola peringatan integritas', async () => {
    const monitor = await app.inject({
      method: 'GET',
      url: `/api/assessments/${phase3.assessmentId}/monitor?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(monitor.statusCode).toBe(200);
    const session = monitor.json().find((row: { sessionId: string }) => row.sessionId === phase3.sessionId);
    expect(session).toBeTruthy();
    expect(session.unacknowledgedWarnings).toBeGreaterThanOrEqual(1);
    expect(session.warnings[0].ruleCode).toBe('tab_switch');

    const warningList = await app.inject({
      method: 'GET',
      url: `/api/assessments/${phase3.assessmentId}/warnings?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(warningList.statusCode).toBe(200);
    const warning = warningList.json().find((row: { id: string }) => row.id === phase4.warningId);
    expect(warning).toMatchObject({ ruleCode: 'tab_switch', level: 'attention', username: 'siswa.ujian' });

    const acknowledged = await app.inject({
      method: 'POST',
      url: `/api/exam-warnings/${phase4.warningId}/acknowledge?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({}),
    });
    expect(acknowledged.statusCode).toBe(200);
    expect(acknowledged.json().acknowledgedAt).toBeTruthy();

    const studentAuth = sessionFrom(await login('siswa.ujian', 'SiswaUjian123!'));
    const forbiddenMonitor = await app.inject({
      method: 'GET',
      url: `/api/assessments/${phase3.assessmentId}/monitor?schoolId=${schoolId}`,
      headers: headersFor(studentAuth),
    });
    expect(forbiddenMonitor.statusCode).toBe(403);
  });

  it('menegakkan kunci kiosk dan menghentikan sesi dari dashboard pengawas', async () => {
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/assessments/${phase3.assessmentId}?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        settings: {
          monitoring: {
            warnOnTabSwitch: true,
            blockCopyPaste: true,
            kioskMode: true,
            sebKey: 'kunci-kiosk-uji',
          },
        },
      }),
    });
    expect(patched.statusCode).toBe(200);

    const student = await app.inject({
      method: 'POST',
      url: `/api/students?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        username: 'siswa.kiosk',
        fullName: 'Siswa Kiosk',
        nisn: '9876543211',
        classId: phase3.classId,
        password: 'SiswaKiosk123!',
      }),
    });
    expect(student.statusCode).toBe(200);
    phase4.studentId = student.json().id;

    const added = await app.inject({
      method: 'POST',
      url: `/api/assessments/${phase3.assessmentId}/participants?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ studentIds: [phase4.studentId] }),
    });
    expect(added.statusCode).toBe(200);

    const studentAuth = sessionFrom(await login('siswa.kiosk', 'SiswaKiosk123!'));
    const available = await app.inject({
      method: 'GET',
      url: '/api/exam/available',
      headers: headersFor(studentAuth),
    });
    expect(available.statusCode).toBe(200);
    expect(available.json().find((row: { id: string }) => row.id === phase3.assessmentId).kioskRequired).toBe(true);

    const withoutKey = await app.inject({
      method: 'POST',
      url: `/api/exam/${phase3.assessmentId}/start`,
      headers: headersFor(studentAuth),
      payload: JSON.stringify({ clientSeed: 'kiosk-tanpa-kunci' }),
    });
    expect(withoutKey.statusCode).toBe(403);
    const kioskAudit = await app.inject({
      method: 'GET',
      url: `/api/audit-logs?action=exam:kiosk_reject&schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(kioskAudit.statusCode).toBe(200);
    expect(kioskAudit.json().items.some((row: { entityId: string }) => row.entityId === phase3.assessmentId)).toBe(true);

    const started = await app.inject({
      method: 'POST',
      url: `/api/exam/${phase3.assessmentId}/start`,
      headers: headersFor(studentAuth),
      payload: JSON.stringify({ clientSeed: 'kiosk-dengan-kunci', sebKey: 'kunci-kiosk-uji' }),
    });
    expect(started.statusCode).toBe(200);
    phase4.sessionId = started.json().session.id;
    phase4.token = started.json().token;
    expect(started.json().assessment.monitoring.kioskMode).toBe(true);

    const examHeaders = headersFor(studentAuth, { 'x-exam-token': phase4.token });
    const event = await app.inject({
      method: 'POST',
      url: `/api/exam/sessions/${phase4.sessionId}/events`,
      headers: examHeaders,
      payload: JSON.stringify({ events: [{ eventType: 'fullscreen_exit', payload: {} }] }),
    });
    expect(event.statusCode).toBe(200);
    expect(event.json().warnings[0]).toMatchObject({ ruleCode: 'fullscreen_exit', level: 'review' });

    const terminated = await app.inject({
      method: 'POST',
      url: `/api/assessments/${phase3.assessmentId}/sessions/${phase4.sessionId}/terminate?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ reason: 'Siswa keluar dari mode kiosk.' }),
    });
    expect(terminated.statusCode).toBe(200);
    expect(terminated.json()).toMatchObject({ status: 'terminated', terminated: true });

    const monitor = await app.inject({
      method: 'GET',
      url: `/api/assessments/${phase3.assessmentId}/monitor?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(monitor.json().find((row: { sessionId: string }) => row.sessionId === phase4.sessionId).status).toBe('terminated');

    const restart = await app.inject({
      method: 'POST',
      url: `/api/exam/${phase3.assessmentId}/start`,
      headers: headersFor(studentAuth),
      payload: JSON.stringify({ clientSeed: 'kiosk-ulang', sebKey: 'kunci-kiosk-uji' }),
    });
    expect(restart.statusCode).toBe(400);
  });
});

describe('Fase 5 — Analytics', () => {
  it('menghitung ringkasan, statistik kelas, dan ketercapaian TP dari hasil ujian', async () => {
    const overview = await app.inject({
      method: 'GET',
      url: `/api/analytics/overview?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(overview.statusCode).toBe(200);
    const body = overview.json();
    expect(body.summary.completed).toBeGreaterThanOrEqual(2);
    expect(body.summary.averageScore).toBeGreaterThan(0);
    expect(body.distribution.reduce((total: number, row: { count: number }) => total + row.count, 0)).toBe(body.summary.completed);
    expect(body.trend.length).toBeGreaterThanOrEqual(1);

    const classRows = await app.inject({
      method: 'GET',
      url: `/api/analytics/classes?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(classRows.statusCode).toBe(200);
    expect(classRows.json().some((row: { classId: string }) => row.classId === phase3.classId)).toBe(true);

    const objectives = await app.inject({
      method: 'GET',
      url: `/api/analytics/objectives?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(objectives.statusCode).toBe(200);
    expect(objectives.json().some((row: { tpId: string }) => row.tpId === phase2.tpId && row.answered > 0)).toBe(true);
  });

  it('menyediakan drill-down siswa dan membatasi akses siswa pada data dirinya', async () => {
    const detail = await app.inject({
      method: 'GET',
      url: `/api/analytics/students/${phase3.studentId}?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().student.id).toBe(phase3.studentId);
    expect(detail.json().results.length).toBeGreaterThanOrEqual(1);

    const studentAuth = sessionFrom(await login('siswa.ujian', 'SiswaUjian123!'));
    const own = await app.inject({
      method: 'GET',
      url: `/api/analytics/overview?schoolId=${schoolId}&studentId=${phase4.studentId}`,
      headers: headersFor(studentAuth),
    });
    expect(own.statusCode).toBe(200);
    expect(own.json().summary.completed).toBeGreaterThanOrEqual(1);
    expect(own.json().summary.completed).toBeLessThanOrEqual(own.json().summary.participants);

    const otherStudent = await app.inject({
      method: 'GET',
      url: `/api/analytics/students/${phase4.studentId}?schoolId=${schoolId}`,
      headers: headersFor(studentAuth),
    });
    expect(otherStudent.statusCode).toBe(404);
  });

  it('menyimpan progres TP dan mengaudit penghitungan ulang', async () => {
    const recompute = await app.inject({
      method: 'POST',
      url: `/api/analytics/progress/recompute?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({}),
    });
    expect(recompute.statusCode).toBe(200);
    expect(recompute.json().rows).toBeGreaterThan(0);

    const auditLog = await app.inject({
      method: 'GET',
      url: `/api/audit-logs?action=analytics:progress_recompute&schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(auditLog.statusCode).toBe(200);
    expect(auditLog.json().items.length).toBeGreaterThanOrEqual(1);
  });

  it('membandingkan hasil pretest dan posttest untuk siswa yang sama', async () => {
    const [pretest] = await db.insert(assessments).values({
      schoolId,
      subjectId: phase2.subjectId,
      name: 'Pretest Analitik Uji',
      mode: 'pretest',
      isPublished: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    }).returning({ id: assessments.id });
    const [posttest] = await db.insert(assessments).values({
      schoolId,
      subjectId: phase2.subjectId,
      name: 'Posttest Analitik Uji',
      mode: 'posttest',
      isPublished: true,
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    }).returning({ id: assessments.id });

    for (const [assessmentId, percentage] of [[pretest!.id, 40], [posttest!.id, 80]] as const) {
      const [participant] = await db.insert(assessmentParticipants).values({
        assessmentId,
        studentId: phase3.studentId,
        classId: phase3.classId,
        status: 'finished',
      }).returning({ id: assessmentParticipants.id });
      await db.insert(assessmentResults).values({
        assessmentId,
        participantId: participant!.id,
        totalScore: percentage / 100,
        maxScore: 1,
        percentage,
        passed: percentage >= 75,
      });
    }

    const response = await app.inject({
      method: 'GET',
      url: `/api/analytics/pretest-posttest?schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(response.statusCode).toBe(200);
    const pair = response.json().find((row: { pretestId: string }) => row.pretestId === pretest!.id);
    expect(pair).toMatchObject({ posttestId: posttest!.id, matchedStudents: 1, pretestAverage: 40, posttestAverage: 80, gain: 40 });
  });
});

describe('Fase 6 — Psikometrik & Asesmen Lanjutan', () => {
  it('menghitung dan menyimpan analisis butir, reliabilitas, serta riwayatnya', async () => {
    const newStudent = await app.inject({
      method: 'POST',
      url: `/api/students?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({
        username: 'siswa.psi',
        password: 'SiswaPsi123!',
        fullName: 'Siswa Psikometrik',
        nisn: '9988776655',
        classId: phase3.classId,
      }),
    });
    expect(newStudent.statusCode).toBe(200);
    const [participant] = await db.insert(assessmentParticipants).values({
      assessmentId: phase3.assessmentId,
      studentId: newStudent.json().id,
      classId: phase3.classId,
      status: 'finished',
    }).returning({ id: assessmentParticipants.id });
    const [examSession] = await db.insert(examSessions).values({
      participantId: participant!.id,
      assessmentId: phase3.assessmentId,
      status: 'finished',
    }).returning({ id: examSessions.id });
    await db.insert(studentAnswers).values([
      {
        sessionId: examSession!.id,
        participantId: participant!.id,
        questionId: phase3.questionId,
        answer: '10',
        isCorrect: true,
        score: 2,
      },
      {
        sessionId: examSession!.id,
        participantId: participant!.id,
        questionId: phase3.wrongQuestionId,
        answer: '9',
        isCorrect: false,
        score: 0,
      },
    ]);
    await db.insert(manualScores).values({
      participantId: participant!.id,
      questionId: phase3.wrongQuestionId,
      score: 2,
      note: 'Nilai manual dihitung sebagai butir benar',
    });
    await db.insert(assessmentResults).values({
      assessmentId: phase3.assessmentId,
      participantId: participant!.id,
      totalScore: 2,
      maxScore: 4,
      percentage: 50,
      passed: false,
    });

    const analysis = await app.inject({
      method: 'POST',
      url: `/api/psychometrics/analyze?schoolId=${schoolId}`,
      headers: headers(),
      payload: JSON.stringify({ assessmentId: phase3.assessmentId }),
    });
    expect(analysis.statusCode).toBe(200);
    const body = analysis.json();
    expect(body.sampleSize).toBeGreaterThanOrEqual(3);
    expect(body.itemCount).toBe(2);
    expect(body.items).toHaveLength(2);
    expect(body.items[0].difficultyIndex).toBeGreaterThanOrEqual(0);
    expect(body.items[1].difficultyIndex).toBeGreaterThan(0);
    expect(body.items[0].interpretation).toContain('Daya pembeda');

    const items = await app.inject({
      method: 'GET',
      url: `/api/psychometrics/items?schoolId=${schoolId}&assessmentId=${phase3.assessmentId}`,
      headers: headers(),
    });
    expect(items.statusCode).toBe(200);
    expect(items.json().length).toBeGreaterThanOrEqual(2);

    const history = await app.inject({
      method: 'GET',
      url: `/api/psychometrics/items/${phase3.questionId}/history?schoolId=${schoolId}&assessmentId=${phase3.assessmentId}`,
      headers: headers(),
    });
    expect(history.statusCode).toBe(200);
    expect(history.json().length).toBeGreaterThanOrEqual(1);

    const reliability = await app.inject({
      method: 'GET',
      url: `/api/psychometrics/reliability?schoolId=${schoolId}&assessmentId=${phase3.assessmentId}`,
      headers: headers(),
    });
    expect(reliability.statusCode).toBe(200);
    expect(reliability.json()[0]).toMatchObject({ itemCount: 2, method: 'KR-20' });

    const auditLog = await app.inject({
      method: 'GET',
      url: `/api/audit-logs?action=psychometrics:analyze&schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(auditLog.json().items.length).toBeGreaterThanOrEqual(1);
  });

  it('menyediakan pemeriksaan HOTS dan asesmen autentik', async () => {
    const hots = await app.inject({
      method: 'GET',
      url: `/api/psychometrics/hots?schoolId=${schoolId}&assessmentId=${phase3.assessmentId}`,
      headers: headers(),
    });
    expect(hots.statusCode).toBe(200);
    expect(hots.json().distribution).toHaveLength(6);
    expect(hots.json().total).toBe(2);
    expect(hots.json().hotsPercentage).toBeGreaterThanOrEqual(0);

    const authentic = await app.inject({
      method: 'GET',
      url: `/api/psychometrics/authentic?schoolId=${schoolId}&assessmentId=${phase3.assessmentId}`,
      headers: headers(),
    });
    expect(authentic.statusCode).toBe(200);
    expect(Array.isArray(authentic.json().rubrics)).toBe(true);
  });

  it('mengelola rubrik dengan audit dan menolak akses siswa', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/psychometrics/rubrics',
      headers: headers(),
      payload: JSON.stringify({
        schoolId,
        assessmentId: phase3.assessmentId,
        questionId: phase3.wrongQuestionId,
        name: 'Rubrik Uraian Uji',
        criteria: [{ code: 'K1', description: 'Ketepatan', weight: 100 }],
        levels: [{ score: 4, label: 'Baik', description: 'Memenuhi' }],
        maxScore: 100,
      }),
    });
    expect(created.statusCode).toBe(200);
    const rubricId = created.json().id as string;

    const list = await app.inject({
      method: 'GET',
      url: `/api/psychometrics/rubrics?schoolId=${schoolId}&assessmentId=${phase3.assessmentId}`,
      headers: headers(),
    });
    expect(list.json().some((row: { id: string }) => row.id === rubricId)).toBe(true);

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/psychometrics/rubrics/${rubricId}`,
      headers: headers(),
      payload: JSON.stringify({ schoolId, name: 'Rubrik Uraian Revisi' }),
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().name).toBe('Rubrik Uraian Revisi');

    const studentAuth = sessionFrom(await login('siswa.ujian', 'SiswaUjian123!'));
    const denied = await app.inject({
      method: 'GET',
      url: `/api/psychometrics/rubrics?schoolId=${schoolId}&assessmentId=${phase3.assessmentId}`,
      headers: headersFor(studentAuth),
    });
    expect(denied.statusCode).toBe(403);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/psychometrics/rubrics/${rubricId}?schoolId=${schoolId}`,
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrf },
    });
    expect(deleted.statusCode).toBe(200);

    const auditLog = await app.inject({
      method: 'GET',
      url: `/api/audit-logs?action=rubric:delete&schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(auditLog.json().items.length).toBeGreaterThanOrEqual(1);
  });

  it('memberikan rekomendasi remedial dan pengayaan dari progres TP', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/psychometrics/remedial?schoolId=${schoolId}&studentId=${phase3.studentId}`,
      headers: headers(),
    });
    expect(response.statusCode).toBe(200);
    const rows = response.json();
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows[0]).toMatchObject({ tpId: phase2.tpId });
    expect(['remedial', 'pengayaan']).toContain(rows[0].action);
  });
});

describe('Fase 7 — Reporting & Deployment', () => {
  it('mengekspor laporan PDF, XLSX, CSV, dan DOCX dari data tersimpan', async () => {
    const expected: Record<string, { type: string; prefix?: string; contains?: string }> = {
      pdf: { type: 'application/pdf', prefix: '%PDF' },
      xlsx: { type: 'spreadsheetml.sheet', prefix: 'PK' },
      csv: { type: 'text/csv', contains: 'Siswa' },
      docx: { type: 'wordprocessingml.document', prefix: 'PK' },
    };

    for (const [format, rule] of Object.entries(expected)) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/reports/export?schoolId=${schoolId}&assessmentId=${phase3.assessmentId}&format=${format}`,
        headers: headers(),
      });
      expect(response.statusCode).toBe(200);
      expect(String(response.headers['content-type'])).toContain(rule.type);
      expect(String(response.headers['content-disposition'])).toContain(`laporan-ais-${format}-`);
      expect(response.rawPayload.length).toBeGreaterThan(100);
      if (rule.prefix) expect(response.rawPayload.subarray(0, rule.prefix.length).toString()).toContain(rule.prefix);
      if (rule.contains) expect(response.rawPayload.toString('utf8')).toContain(rule.contains);
    }
  });

  it('mencatat ekspor di audit log dan menolak akses siswa', async () => {
    expect(studentSession).not.toBeNull();
    const denied = await app.inject({
      method: 'GET',
      url: `/api/reports/export?schoolId=${schoolId}&format=pdf`,
      headers: headersFor(studentSession!),
    });
    expect(denied.statusCode).toBe(403);

    const auditLog = await app.inject({
      method: 'GET',
      url: `/api/audit-logs?action=report:export&schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(auditLog.statusCode).toBe(200);
    expect(auditLog.json().items.length).toBeGreaterThanOrEqual(1);
    expect(auditLog.json().items[0].after.format).toBeTruthy();
  });

  it('menyimpan jadwal backup otomatis dan menjalankannya sesuai permintaan', async () => {
    const initial = await app.inject({
      method: 'GET',
      url: '/api/system/backup-schedule',
      headers: headers(),
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toMatchObject({ enabled: false, intervalHours: 24, retentionDays: 30 });

    const saved = await app.inject({
      method: 'PATCH',
      url: '/api/system/backup-schedule',
      headers: headers(),
      payload: JSON.stringify({ enabled: true, intervalHours: 1, retentionDays: 7 }),
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ enabled: true, intervalHours: 1, retentionDays: 7 });
    expect(saved.json().nextRunAt).toBeTruthy();

    const run = await app.inject({
      method: 'POST',
      url: '/api/system/backup-schedule/run',
      headers: headers(),
      payload: JSON.stringify({}),
    });
    expect(run.statusCode).toBe(200);
    expect(run.json().filename).toMatch(/^ais-backup-\d+\.json$/);

    const afterRun = await app.inject({
      method: 'GET',
      url: '/api/system/backup-schedule',
      headers: headers(),
    });
    expect(afterRun.json().lastRunAt).toBeTruthy();
    expect(afterRun.json().nextRunAt).toBeTruthy();

    const auditLog = await app.inject({
      method: 'GET',
      url: `/api/audit-logs?action=system.backup_auto&schoolId=${schoolId}`,
      headers: headers(),
    });
    expect(auditLog.json().items.length).toBeGreaterThanOrEqual(1);

    const disabled = await app.inject({
      method: 'PATCH',
      url: '/api/system/backup-schedule',
      headers: headers(),
      payload: JSON.stringify({ enabled: false, intervalHours: 24, retentionDays: 30 }),
    });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json().nextRunAt).toBeNull();
  });
});
