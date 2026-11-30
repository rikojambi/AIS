import { and, asc, desc, eq, inArray, isNotNull, type SQL } from 'drizzle-orm';
import {
  academicYears,
  assessmentParticipants,
  assessmentResults,
  assessments,
  classes,
  learningObjectives,
  questions,
  semesters,
  studentAnswers,
  studentProgress,
  students,
  subjects,
  users,
} from '@ais/schema';
import { db } from '../../db/client.js';
import { notFound } from '../../errors.js';
import { resolveSchoolId } from '../../services/scope.js';
import type { AuthContext } from '../../types.js';
import type { AnalyticsFilterInput } from './schemas.js';

export interface AnalyticsFilters {
  schoolId: string;
  assessmentId?: string;
  classId?: string;
  subjectId?: string;
  academicYearId?: string;
  semesterId?: string;
  studentId?: string;
}

function combine(...conditions: Array<SQL | undefined>): SQL | undefined {
  const list = conditions.filter((condition): condition is SQL => Boolean(condition));
  if (!list.length) return undefined;
  return list.reduce((current, next) => and(current, next)!);
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function average(values: readonly number[]): number {
  if (!values.length) return 0;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function percent(part: number, total: number): number {
  return total ? round((part / total) * 100) : 0;
}

/**
 * Filter analytics selalu terikat pada sekolah dari token (atau pilihan super admin).
 * Siswa hanya boleh melihat data diri sendiri, berapapun `studentId` yang dikirim klien.
 */
export async function resolveFilters(
  ctx: AuthContext,
  input: AnalyticsFilterInput,
): Promise<AnalyticsFilters> {
  const schoolId = resolveSchoolId(ctx, input.schoolId);
  let studentId = input.studentId;
  const isStudent = !ctx.isSuperAdmin && ctx.roles.includes('student');
  if (isStudent) {
    const [profile] = await db
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.userId, ctx.userId), eq(students.schoolId, schoolId)))
      .limit(1);
    if (!profile) throw notFound('Profil siswa');
    studentId = profile.id;
  }
  return {
    schoolId,
    assessmentId: input.assessmentId,
    classId: input.classId,
    subjectId: input.subjectId,
    academicYearId: input.academicYearId,
    semesterId: input.semesterId,
    studentId,
  };
}

interface ResultRow {
  assessmentId: string;
  assessmentName: string;
  mode: string;
  subjectId: string;
  subjectName: string;
  classId: string | null;
  className: string | null;
  studentId: string;
  studentName: string;
  totalScore: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  computedAt: Date;
  finishedAt: Date | null;
}

export async function resultRows(filters: AnalyticsFilters): Promise<ResultRow[]> {
  return db
    .select({
      assessmentId: assessments.id,
      assessmentName: assessments.name,
      mode: assessments.mode,
      subjectId: subjects.id,
      subjectName: subjects.name,
      classId: classes.id,
      className: classes.name,
      studentId: students.id,
      studentName: users.fullName,
      totalScore: assessmentResults.totalScore,
      maxScore: assessmentResults.maxScore,
      percentage: assessmentResults.percentage,
      passed: assessmentResults.passed,
      computedAt: assessmentResults.computedAt,
      finishedAt: assessmentParticipants.finishedAt,
    })
    .from(assessmentResults)
    .innerJoin(assessmentParticipants, eq(assessmentResults.participantId, assessmentParticipants.id))
    .innerJoin(assessments, eq(assessmentResults.assessmentId, assessments.id))
    .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
    .innerJoin(students, eq(assessmentParticipants.studentId, students.id))
    .innerJoin(users, eq(students.userId, users.id))
    .leftJoin(classes, eq(assessmentParticipants.classId, classes.id))
    .where(
      combine(
        eq(assessments.schoolId, filters.schoolId),
        filters.assessmentId ? eq(assessments.id, filters.assessmentId) : undefined,
        filters.classId ? eq(assessmentParticipants.classId, filters.classId) : undefined,
        filters.subjectId ? eq(assessments.subjectId, filters.subjectId) : undefined,
        filters.academicYearId ? eq(assessments.academicYearId, filters.academicYearId) : undefined,
        filters.semesterId ? eq(assessments.semesterId, filters.semesterId) : undefined,
        filters.studentId ? eq(assessmentParticipants.studentId, filters.studentId) : undefined,
      ),
    )
    .orderBy(desc(assessmentResults.computedAt));
}

export async function overview(filters: AnalyticsFilters) {
  const [rows, assessmentsInScope, participantsInScope] = await Promise.all([
    resultRows(filters),
    db
      .select({ id: assessments.id })
      .from(assessments)
      .where(
        combine(
          eq(assessments.schoolId, filters.schoolId),
          filters.assessmentId ? eq(assessments.id, filters.assessmentId) : undefined,
          filters.subjectId ? eq(assessments.subjectId, filters.subjectId) : undefined,
          filters.academicYearId ? eq(assessments.academicYearId, filters.academicYearId) : undefined,
          filters.semesterId ? eq(assessments.semesterId, filters.semesterId) : undefined,
        ),
      ),
    db
      .select({ id: assessmentParticipants.id })
      .from(assessmentParticipants)
      .innerJoin(assessments, eq(assessmentParticipants.assessmentId, assessments.id))
      .where(
        combine(
          eq(assessments.schoolId, filters.schoolId),
          filters.assessmentId ? eq(assessments.id, filters.assessmentId) : undefined,
          filters.classId ? eq(assessmentParticipants.classId, filters.classId) : undefined,
          filters.subjectId ? eq(assessments.subjectId, filters.subjectId) : undefined,
          filters.academicYearId ? eq(assessments.academicYearId, filters.academicYearId) : undefined,
          filters.semesterId ? eq(assessments.semesterId, filters.semesterId) : undefined,
          filters.studentId ? eq(assessmentParticipants.studentId, filters.studentId) : undefined,
        ),
      ),
  ]);

  const distribution = [
    { label: '0–20', min: 0, max: 20, count: 0 },
    { label: '21–40', min: 21, max: 40, count: 0 },
    { label: '41–60', min: 41, max: 60, count: 0 },
    { label: '61–80', min: 61, max: 80, count: 0 },
    { label: '81–100', min: 81, max: 100, count: 0 },
  ];
  const trendMap = new Map<string, { total: number; count: number }>();
  const modeMap = new Map<string, { total: number; count: number }>();
  const byAssessment = new Map<string, ResultRow[]>();
  for (const row of rows) {
    const bucket = distribution.find((item) => row.percentage >= item.min && row.percentage <= item.max);
    if (bucket) bucket.count += 1;
    const day = row.computedAt.toISOString().slice(0, 10);
    const trend = trendMap.get(day) ?? { total: 0, count: 0 };
    trend.total += row.percentage;
    trend.count += 1;
    trendMap.set(day, trend);
    const mode = modeMap.get(row.mode) ?? { total: 0, count: 0 };
    mode.total += row.percentage;
    mode.count += 1;
    modeMap.set(row.mode, mode);
    const group = byAssessment.get(row.assessmentId) ?? [];
    group.push(row);
    byAssessment.set(row.assessmentId, group);
  }

  const trend = [...trendMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, average: round(value.total / value.count), count: value.count }));

  return {
    filters,
    summary: {
      assessments: assessmentsInScope.length,
      participants: participantsInScope.length,
      completed: rows.length,
      completionRate: percent(rows.length, participantsInScope.length),
      averageScore: round(average(rows.map((row) => row.percentage))),
      passRate: percent(rows.filter((row) => row.passed).length, rows.length),
      latestScore: rows[0]?.percentage ?? 0,
    },
    distribution: distribution.map(({ label, count }) => ({ label, count })),
    trend,
    modes: [...modeMap.entries()]
      .map(([mode, value]) => ({ mode, average: round(value.total / value.count), count: value.count }))
      .sort((a, b) => b.count - a.count),
    recent: rows.slice(0, 8),
    assessmentScores: [...byAssessment.entries()]
      .slice(0, 12)
      .map(([assessmentId, group]) => ({
        assessmentId,
        name: group[0]!.assessmentName,
        mode: group[0]!.mode,
        average: round(average(group.map((row) => row.percentage))),
        count: group.length,
      })),
  };
}

export async function classAnalytics(filters: AnalyticsFilters) {
  const rows = await resultRows({ ...filters, studentId: undefined });
  const participants = await db
    .select({ id: assessmentParticipants.id, classId: assessmentParticipants.classId })
    .from(assessmentParticipants)
    .innerJoin(assessments, eq(assessmentParticipants.assessmentId, assessments.id))
    .where(
      combine(
        eq(assessments.schoolId, filters.schoolId),
        filters.assessmentId ? eq(assessments.id, filters.assessmentId) : undefined,
        filters.classId ? eq(assessmentParticipants.classId, filters.classId) : undefined,
        filters.subjectId ? eq(assessments.subjectId, filters.subjectId) : undefined,
        filters.academicYearId ? eq(assessments.academicYearId, filters.academicYearId) : undefined,
        filters.semesterId ? eq(assessments.semesterId, filters.semesterId) : undefined,
      ),
    );
  const classMap = new Map<string, {
    classId: string;
    className: string;
    participants: number;
    completed: number;
    total: number;
    passed: number;
    assessments: Set<string>;
    students: Set<string>;
  }>();
  for (const row of rows) {
    if (!row.classId || !row.className) continue;
    const entry = classMap.get(row.classId) ?? {
      classId: row.classId,
      className: row.className,
      participants: 0,
      completed: 0,
      total: 0,
      passed: 0,
      assessments: new Set<string>(),
      students: new Set<string>(),
    };
    entry.completed += 1;
    entry.total += row.percentage;
    if (row.passed) entry.passed += 1;
    entry.assessments.add(row.assessmentId);
    entry.students.add(row.studentId);
    classMap.set(row.classId, entry);
  }
  for (const participant of participants) {
    if (!participant.classId) continue;
    const entry = classMap.get(participant.classId);
    if (entry) entry.participants += 1;
  }
  return [...classMap.values()]
    .map((entry) => ({
      classId: entry.classId,
      className: entry.className,
      participants: entry.participants,
      studentsWithResults: entry.students.size,
      assessments: entry.assessments.size,
      completed: entry.completed,
      completionRate: percent(entry.completed, entry.participants),
      averageScore: round(entry.total / Math.max(1, entry.completed)),
      passRate: percent(entry.passed, entry.completed),
    }))
    .sort((a, b) => b.averageScore - a.averageScore);
}

interface AnswerRow {
  tpId: string | null;
  tpCode: string | null;
  tpDescription: string | null;
  studentId: string;
  questionId: string;
  isCorrect: boolean | null;
  score: number | null;
}

async function answerRows(filters: AnalyticsFilters): Promise<AnswerRow[]> {
  return db
    .select({
      tpId: questions.tpId,
      tpCode: learningObjectives.code,
      tpDescription: learningObjectives.description,
      studentId: assessmentParticipants.studentId,
      questionId: studentAnswers.questionId,
      isCorrect: studentAnswers.isCorrect,
      score: studentAnswers.score,
    })
    .from(studentAnswers)
    .innerJoin(assessmentParticipants, eq(studentAnswers.participantId, assessmentParticipants.id))
    .innerJoin(assessments, eq(assessmentParticipants.assessmentId, assessments.id))
    .innerJoin(questions, eq(studentAnswers.questionId, questions.id))
    .leftJoin(learningObjectives, eq(questions.tpId, learningObjectives.id))
    .where(
      combine(
        eq(assessments.schoolId, filters.schoolId),
        filters.assessmentId ? eq(assessments.id, filters.assessmentId) : undefined,
        filters.classId ? eq(assessmentParticipants.classId, filters.classId) : undefined,
        filters.subjectId ? eq(assessments.subjectId, filters.subjectId) : undefined,
        filters.academicYearId ? eq(assessments.academicYearId, filters.academicYearId) : undefined,
        filters.semesterId ? eq(assessments.semesterId, filters.semesterId) : undefined,
        filters.studentId ? eq(assessmentParticipants.studentId, filters.studentId) : undefined,
        isNotNull(studentAnswers.answer),
      ),
    );
}

function isCorrect(answer: AnswerRow): boolean {
  return answer.isCorrect === true || (answer.isCorrect === null && (answer.score ?? 0) > 0);
}

export async function learningObjectiveAnalytics(filters: AnalyticsFilters) {
  const rows = await answerRows(filters);
  const grouped = new Map<string, {
    tpId: string;
    code: string;
    description: string;
    answered: number;
    correct: number;
    byStudent: Map<string, { answered: number; correct: number }>;
  }>();
  for (const row of rows) {
    if (!row.tpId) continue;
    const entry = grouped.get(row.tpId) ?? {
      tpId: row.tpId,
      code: row.tpCode ?? 'TP',
      description: row.tpDescription ?? '',
      answered: 0,
      correct: 0,
      byStudent: new Map(),
    };
    const correct = isCorrect(row);
    entry.answered += 1;
    if (correct) entry.correct += 1;
    const student = entry.byStudent.get(row.studentId) ?? { answered: 0, correct: 0 };
    student.answered += 1;
    if (correct) student.correct += 1;
    entry.byStudent.set(row.studentId, student);
    grouped.set(row.tpId, entry);
  }
  return [...grouped.values()]
    .map((entry) => {
      const masteredStudents = [...entry.byStudent.values()].filter(
        (student) => student.answered > 0 && student.correct / student.answered >= 0.8,
      ).length;
      const mastery = percent(entry.correct, entry.answered);
      return {
        tpId: entry.tpId,
        code: entry.code,
        description: entry.description,
        answered: entry.answered,
        correct: entry.correct,
        mastery,
        students: entry.byStudent.size,
        masteredStudents,
        masteryLevel: mastery >= 80 ? 'mahir' : mastery >= 60 ? 'mengembang' : 'perlu-bimbingan',
      };
    })
    .sort((a, b) => a.mastery - b.mastery);
}

export async function studentAnalytics(filters: AnalyticsFilters, studentId: string) {
  if (filters.studentId && filters.studentId !== studentId) throw notFound('Siswa');
  const [student] = await db
    .select({ id: students.id, name: users.fullName, nisn: students.nisn, schoolId: students.schoolId })
    .from(students)
    .innerJoin(users, eq(students.userId, users.id))
    .where(and(eq(students.id, studentId), eq(students.schoolId, filters.schoolId)))
    .limit(1);
  if (!student) throw notFound('Siswa');

  const scoped = { ...filters, studentId };
  const [results, objectives] = await Promise.all([resultRows(scoped), learningObjectiveAnalytics(scoped)]);
  const recent = [...results].reverse().slice(-8);
  return {
    student,
    summary: {
      assessments: results.length,
      averageScore: round(average(results.map((row) => row.percentage))),
      passRate: percent(results.filter((row) => row.passed).length, results.length),
      highestScore: results.reduce((max, row) => Math.max(max, row.percentage), 0),
      lowestScore: results.length ? results.reduce((min, row) => Math.min(min, row.percentage), 100) : 0,
    },
    results: results.map((row) => ({
      assessmentId: row.assessmentId,
      assessmentName: row.assessmentName,
      mode: row.mode,
      subjectName: row.subjectName,
      className: row.className,
      score: row.percentage,
      totalScore: row.totalScore,
      maxScore: row.maxScore,
      passed: row.passed,
      computedAt: row.computedAt,
    })),
    trend: recent.map((row) => ({
      date: row.computedAt.toISOString().slice(0, 10),
      assessment: row.assessmentName,
      score: row.percentage,
    })),
    objectives,
    recommendations: objectives
      .filter((objective) => objective.mastery < 75)
      .slice(0, 8)
      .map((objective) => ({
        tpId: objective.tpId,
        code: objective.code,
        mastery: objective.mastery,
        action: objective.mastery < 50 ? 'remedial' : 'pengayaan',
        note: `Ketercapaian ${objective.code} sebesar ${objective.mastery}%; berikan latihan terarah.`,
      })),
  };
}

export async function pretestPosttest(filters: AnalyticsFilters) {
  const rows = await resultRows(filters);
  const assessmentsInScope = await db
    .select({
      id: assessments.id,
      name: assessments.name,
      mode: assessments.mode,
      subjectId: assessments.subjectId,
      subjectName: subjects.name,
      createdAt: assessments.createdAt,
    })
    .from(assessments)
    .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
    .where(
      combine(
        eq(assessments.schoolId, filters.schoolId),
        filters.assessmentId ? eq(assessments.id, filters.assessmentId) : undefined,
        filters.subjectId ? eq(assessments.subjectId, filters.subjectId) : undefined,
        filters.academicYearId ? eq(assessments.academicYearId, filters.academicYearId) : undefined,
        filters.semesterId ? eq(assessments.semesterId, filters.semesterId) : undefined,
      ),
    );

  const pairs: Array<{
    key: string;
    subjectId: string;
    subjectName: string;
    classId: string | null;
    className: string | null;
    pretest?: { id: string; name: string; at: Date };
    posttest?: { id: string; name: string; at: Date };
  }> = [];
  for (const assessment of assessmentsInScope) {
    if (assessment.mode !== 'pretest' && assessment.mode !== 'posttest') continue;
    const candidates = rows.filter((row) => row.assessmentId === assessment.id);
    for (const classId of new Set(candidates.map((row) => row.classId))) {
      const key = `${assessment.subjectId}:${classId ?? 'all'}`;
      let pair = pairs.find((item) => item.key === key);
      if (!pair) {
        pair = {
          key,
          subjectId: assessment.subjectId,
          subjectName: assessment.subjectName,
          classId,
          className: candidates.find((row) => row.classId === classId)?.className ?? null,
        };
        pairs.push(pair);
      }
      const current = { id: assessment.id, name: assessment.name, at: assessment.createdAt };
      const slot = assessment.mode === 'pretest' ? 'pretest' : 'posttest';
      const existing = pair[slot];
      if (!existing || current.at > existing.at) pair[slot] = current;
    }
  }

  return pairs
    .filter((pair) => pair.pretest && pair.posttest)
    .map((pair) => {
      const before = rows.filter((row) => row.assessmentId === pair.pretest!.id && row.classId === pair.classId);
      const after = rows.filter((row) => row.assessmentId === pair.posttest!.id && row.classId === pair.classId);
      const matchedIds = new Set(
        before.map((row) => row.studentId).filter((id) => after.some((row) => row.studentId === id)),
      );
      const preAverage = round(average(before.filter((row) => matchedIds.has(row.studentId)).map((row) => row.percentage)));
      const postAverage = round(average(after.filter((row) => matchedIds.has(row.studentId)).map((row) => row.percentage)));
      return {
        subjectId: pair.subjectId,
        subjectName: pair.subjectName,
        classId: pair.classId,
        className: pair.className,
        pretestId: pair.pretest!.id,
        pretestName: pair.pretest!.name,
        posttestId: pair.posttest!.id,
        posttestName: pair.posttest!.name,
        matchedStudents: matchedIds.size,
        pretestAverage: preAverage,
        posttestAverage: postAverage,
        gain: round(postAverage - preAverage),
        effect: postAverage >= preAverage ? 'meningkat' : 'menurun',
      };
    })
    .sort((a, b) => b.gain - a.gain);
}

export async function recomputeProgress(filters: AnalyticsFilters) {
  const answers = await answerRows(filters);
  const byStudent = new Map<string, Map<string, { answered: number; correct: number }>>();
  for (const row of answers) {
    if (!row.tpId) continue;
    const studentMap = byStudent.get(row.studentId) ?? new Map();
    const entry = studentMap.get(row.tpId) ?? { answered: 0, correct: 0 };
    entry.answered += 1;
    if (isCorrect(row)) entry.correct += 1;
    studentMap.set(row.tpId, entry);
    byStudent.set(row.studentId, studentMap);
  }
  const values = [...byStudent.entries()].flatMap(([studentId, studentMap]) =>
    [...studentMap.entries()].map(([tpId, entry]) => {
      const score = percent(entry.correct, entry.answered);
      return {
        schoolId: filters.schoolId,
        studentId,
        tpId,
        masteryLevel: score >= 80 ? 'mahir' : score >= 60 ? 'mengembang' : 'perlu-bimbingan',
        score,
        trend: score >= 80 ? 'naik' : score >= 60 ? 'stabil' : 'turun',
        evidence: { answered: entry.answered, correct: entry.correct },
      };
    }),
  );

  await db.transaction(async (tx) => {
    const conditions: SQL[] = [eq(students.schoolId, filters.schoolId)];
    if (filters.classId) conditions.push(eq(students.classId, filters.classId));
    if (filters.studentId) conditions.push(eq(students.id, filters.studentId));
    const scopedStudents = await tx.select({ id: students.id }).from(students).where(and(...conditions));
    const ids = scopedStudents.map((row) => row.id);
    if (ids.length) await tx.delete(studentProgress).where(inArray(studentProgress.studentId, ids));
    if (values.length) await tx.insert(studentProgress).values(values);
  });

  return { rows: values.length, students: byStudent.size };
}

export async function listOptions(schoolId: string) {
  const [classRows, subjectRows, years, terms] = await Promise.all([
    db
      .select({ id: classes.id, name: classes.name, academicYearId: classes.academicYearId })
      .from(classes)
      .where(eq(classes.schoolId, schoolId))
      .orderBy(asc(classes.name)),
    db
      .select({ id: subjects.id, name: subjects.name })
      .from(subjects)
      .where(eq(subjects.schoolId, schoolId))
      .orderBy(asc(subjects.name)),
    db
      .select({ id: academicYears.id, name: academicYears.name })
      .from(academicYears)
      .where(eq(academicYears.schoolId, schoolId))
      .orderBy(desc(academicYears.startDate)),
    db
      .select({ id: semesters.id, name: semesters.name, academicYearId: semesters.academicYearId })
      .from(semesters)
      .innerJoin(academicYears, eq(semesters.academicYearId, academicYears.id))
      .where(eq(academicYears.schoolId, schoolId))
      .orderBy(asc(semesters.name)),
  ]);
  return { classes: classRows, subjects: subjectRows, academicYears: years, semesters: terms };
}

export async function studentOptions(filters: AnalyticsFilters) {
  return db
    .select({ id: students.id, name: users.fullName, nisn: students.nisn, classId: students.classId })
    .from(students)
    .innerJoin(users, eq(students.userId, users.id))
    .where(
      combine(
        eq(students.schoolId, filters.schoolId),
        filters.classId ? eq(students.classId, filters.classId) : undefined,
      ),
    )
    .orderBy(asc(users.fullName));
}

export async function assertStudentAccessible(filters: AnalyticsFilters, studentId: string) {
  const [row] = await db
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.id, studentId), eq(students.schoolId, filters.schoolId)))
    .limit(1);
  if (!row) throw notFound('Siswa');
}
