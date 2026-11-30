import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, CheckCircle2, GraduationCap, Loader2, RefreshCw, Target, TrendingUp, Users } from 'lucide-react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Label, Select } from '../components/ui/field';
import { Modal } from '../components/ui/modal';
import { DataTable } from '../components/ui/table';
import { useToast } from '../components/ui/toast';
import { apiClient, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/utils';

type Row = Record<string, unknown>;
const str = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const num = (value: unknown) => Number(value ?? 0);

interface FilterState {
  classId: string;
  subjectId: string;
  academicYearId: string;
  semesterId: string;
  studentId: string;
}

interface Options {
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  subjects: Array<{ id: string; name: string }>;
  academicYears: Array<{ id: string; name: string }>;
  semesters: Array<{ id: string; name: string; academicYearId: string }>;
}

interface Overview {
  summary: {
    assessments: number;
    participants: number;
    completed: number;
    completionRate: number;
    averageScore: number;
    passRate: number;
    latestScore: number;
  };
  distribution: Array<{ label: string; count: number }>;
  trend: Array<{ date: string; average: number; count: number }>;
  modes: Array<{ mode: string; average: number; count: number }>;
  recent: Row[];
  assessmentScores: Array<{ assessmentId: string; name: string; mode: string; average: number; count: number }>;
}

interface Objective {
  tpId: string;
  code: string;
  description: string;
  answered: number;
  correct: number;
  mastery: number;
  students: number;
  masteredStudents: number;
  masteryLevel: string;
}

interface ClassRow {
  classId: string;
  className: string;
  participants: number;
  studentsWithResults: number;
  assessments: number;
  completed: number;
  completionRate: number;
  averageScore: number;
  passRate: number;
}

interface StudentDetail {
  student: { id: string; name: string; nisn: string };
  summary: { assessments: number; averageScore: number; passRate: number; highestScore: number; lowestScore: number };
  results: Row[];
  trend: Array<{ date: string; assessment: string; score: number }>;
  objectives: Objective[];
  recommendations: Array<{ tpId: string; code: string; mastery: number; action: string; note: string }>;
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Permintaan gagal.';
}

function masteryTone(level: string): 'success' | 'warning' | 'danger' | 'info' {
  if (level === 'mahir') return 'success';
  if (level === 'mengembang') return 'warning';
  if (level === 'perlu-bimbingan') return 'danger';
  return 'info';
}

export function AnalyticsPage() {
  const { user, can } = useAuth();
  const { toast } = useToast();
  const isStudent = Boolean(user?.roles.includes('student')) && !user?.isSuperAdmin;
  const [options, setOptions] = useState<Options>({ classes: [], subjects: [], academicYears: [], semesters: [] });
  const [filters, setFilters] = useState<FilterState>({ classId: '', subjectId: '', academicYearId: '', semesterId: '', studentId: '' });
  const [students, setStudents] = useState<Array<{ id: string; name: string; nisn: string; classId: string | null }>>([]);
  const [overviewData, setOverviewData] = useState<Overview | null>(null);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [objectives, setObjectives] = useState<Objective[]>([]);
  const [pairs, setPairs] = useState<Row[]>([]);
  const [detail, setDetail] = useState<StudentDetail | null>(null);
  const [classDrill, setClassDrill] = useState<ClassRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const query = useCallback(() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value && !(isStudent && key === 'studentId')) params.set(key, value);
    }
    return `?${params.toString()}`;
  }, [filters, isStudent]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const suffix = query();
    try {
      const [overview, classRows, objectiveRows, pairsRows, studentRows] = await Promise.all([
        apiClient.get<Overview>(`/analytics/overview${suffix}`),
        apiClient.get<ClassRow[]>(`/analytics/classes${suffix}`),
        apiClient.get<Objective[]>(`/analytics/objectives${suffix}`),
        apiClient.get<Row[]>(`/analytics/pretest-posttest${suffix}`),
        apiClient.get<Array<{ id: string; name: string; nisn: string; classId: string | null }>>(`/analytics/students${suffix}`),
      ]);
      setOverviewData(overview);
      setClasses(classRows);
      setObjectives(objectiveRows);
      setPairs(pairsRows);
      setStudents(studentRows);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    if (!can('analytics:read')) return;
    void apiClient
      .get<Options>('/analytics/options')
      .then(setOptions)
      .catch((err) => toast(messageOf(err), 'error'));
  }, [can, toast]);

  useEffect(() => {
    if (!can('analytics:read')) return;
    void load();
  }, [can, load]);

  async function openStudent(studentId: string) {
    try {
      const data = await apiClient.get<StudentDetail>(`/analytics/students/${studentId}${query()}`);
      setDetail(data);
      setClassDrill(null);
    } catch (err) {
      toast(messageOf(err), 'error');
    }
  }

  async function recompute() {
    setBusy(true);
    try {
      const result = await apiClient.post<{ rows: number; students: number }>(`/analytics/progress/recompute${query()}`);
      toast(`Progres diperbarui: ${result.rows} capaian TP dari ${result.students} siswa.`, 'success');
      void load();
    } catch (err) {
      toast(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (!can('analytics:read')) {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-rose-600">Anda tidak memiliki izin untuk melihat analitik.</p>
        </CardBody>
      </Card>
    );
  }

  const stats = [
    { label: 'Asesmen', value: overviewData?.summary.assessments ?? 0, icon: BarChart3, tone: 'text-brand-600 bg-brand-50 dark:bg-brand-950' },
    { label: 'Siswa terdaftar', value: overviewData?.summary.participants ?? 0, icon: Users, tone: 'text-sky-600 bg-sky-50 dark:bg-sky-950' },
    { label: 'Rata-rata nilai', value: `${overviewData?.summary.averageScore ?? 0}%`, icon: TrendingUp, tone: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950' },
    { label: 'Tingkat kelulusan', value: `${overviewData?.summary.passRate ?? 0}%`, icon: CheckCircle2, tone: 'text-violet-600 bg-violet-50 dark:bg-violet-950' },
  ];

  const filteredStudents = classDrill
    ? students.filter((student) => student.classId === classDrill.classId)
    : students;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Analitik Pembelajaran</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Nilai, ketercapaian TP, statistik kelas, dan perbandingan pretest/posttest dari data ujian nyata.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Muat ulang
          </Button>
          <Button size="sm" onClick={() => void recompute()} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Target className="h-4 w-4" />} Hitung ulang progres
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      <Card>
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label htmlFor="filter-year">Tahun pelajaran</Label>
              <Select id="filter-year" value={filters.academicYearId} onChange={(event) => setFilters((f) => ({ ...f, academicYearId: event.target.value, semesterId: '' }))}>
                <option value="">Semua tahun</option>
                {options.academicYears.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor="filter-semester">Semester</Label>
              <Select id="filter-semester" value={filters.semesterId} onChange={(event) => setFilters((f) => ({ ...f, semesterId: event.target.value }))}>
                <option value="">Semua semester</option>
                {options.semesters
                  .filter((item) => !filters.academicYearId || item.academicYearId === filters.academicYearId)
                  .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor="filter-subject">Mata pelajaran</Label>
              <Select id="filter-subject" value={filters.subjectId} onChange={(event) => setFilters((f) => ({ ...f, subjectId: event.target.value }))}>
                <option value="">Semua mapel</option>
                {options.subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor="filter-class">Kelas</Label>
              <Select id="filter-class" value={filters.classId} onChange={(event) => setFilters((f) => ({ ...f, classId: event.target.value, studentId: '' }))}>
                <option value="">Semua kelas</option>
                {options.classes
                  .filter((item) => !filters.academicYearId || item.academicYearId === filters.academicYearId)
                  .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </div>
          </div>
          {!isStudent ? (
            <div className="mt-3 max-w-sm">
              <Label htmlFor="filter-student">Siswa (opsional)</Label>
              <Select id="filter-student" value={filters.studentId} onChange={(event) => setFilters((f) => ({ ...f, studentId: event.target.value }))}>
                <option value="">Semua siswa</option>
                {students.map((item) => <option key={item.id} value={item.id}>{item.name} — {item.nisn}</option>)}
              </Select>
            </div>
          ) : null}
        </CardBody>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardBody className="flex items-center gap-4 p-4">
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${stat.tone}`}>
                <stat.icon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p className="text-xl font-bold text-slate-900 dark:text-white">{stat.value}</p>
              </div>
            </CardBody>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Tren nilai" description="Rata-rata persentase per tanggal penilaian" />
          <CardBody className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={overviewData?.trend ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line type="monotone" dataKey="average" name="Rata-rata (%)" stroke="#4f46e5" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Distribusi nilai" description="Jumlah capaian pada tiap rentang nilai" />
          <CardBody className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overviewData?.distribution ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Jumlah siswa" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Statistik kelas" description="Klik detail siswa untuk drill-down per individu" />
        <DataTable<ClassRow>
          columns={[
            { key: 'className', label: 'Kelas', render: (row) => <span className="font-medium">{row.className}</span> },
            { key: 'participants', label: 'Peserta', render: (row) => num(row.participants) },
            { key: 'assessments', label: 'Asesmen', render: (row) => num(row.assessments) },
            { key: 'completionRate', label: 'Selesai', render: (row) => `${num(row.completionRate)}%` },
            { key: 'averageScore', label: 'Rata-rata', render: (row) => `${num(row.averageScore)}%` },
            { key: 'passRate', label: 'Lulus', render: (row) => <Badge tone={num(row.passRate) >= 75 ? 'success' : 'warning'}>{num(row.passRate)}%</Badge> },
          ]}
          rows={classes}
          rowKey={(row) => row.classId}
          loading={loading}
          emptyMessage="Belum ada hasil ujian pada filter ini."
          actions={(row) => (
            <Button variant="ghost" size="sm" onClick={() => setClassDrill(row)}>Lihat siswa</Button>
          )}
        />
      </Card>

      <Card>
        <CardHeader title="Ketercapaian Tujuan Pembelajaran" description="Dihitung dari jawaban siswa yang tersinkron" />
        <DataTable<Objective>
          columns={[
            { key: 'code', label: 'TP', render: (row) => <span className="font-medium">{row.code}</span> },
            { key: 'description', label: 'Deskripsi', render: (row) => <span className="line-clamp-1 max-w-md">{str(row.description) || '—'}</span> },
            { key: 'answered', label: 'Dijawab', render: (row) => num(row.answered) },
            { key: 'mastery', label: 'Penguasaan', render: (row) => (
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, num(row.mastery))}%` }} />
                </div>
                <span className="text-xs font-semibold">{num(row.mastery)}%</span>
              </div>
            ) },
            { key: 'students', label: 'Siswa', render: (row) => `${num(row.masteredStudents)}/${num(row.students)} mahir` },
            { key: 'masteryLevel', label: 'Status', render: (row) => <Badge tone={masteryTone(row.masteryLevel)}>{row.masteryLevel}</Badge> },
          ]}
          rows={objectives}
          rowKey={(row) => row.tpId}
          loading={loading}
          emptyMessage="Belum ada jawaban yang dapat dianalisis."
        />
      </Card>

      <Card>
        <CardHeader title="Pretest vs Posttest" description="Perbandingan nilai siswa yang mengikuti kedua asesmen" />
        <DataTable<Row>
          columns={[
            { key: 'subjectName', label: 'Mapel' },
            { key: 'className', label: 'Kelas', render: (row) => str(row.className) || '—' },
            { key: 'matchedStudents', label: 'Siswa berpasangan', render: (row) => num(row.matchedStudents) },
            { key: 'pretestAverage', label: 'Pretest', render: (row) => `${num(row.pretestAverage)}%` },
            { key: 'posttestAverage', label: 'Posttest', render: (row) => `${num(row.posttestAverage)}%` },
            { key: 'gain', label: 'Gain', render: (row) => <Badge tone={num(row.gain) >= 0 ? 'success' : 'danger'}>{num(row.gain) >= 0 ? '+' : ''}{num(row.gain)}</Badge> },
          ]}
          rows={pairs}
          rowKey={(row) => `${str(row.subjectId)}-${str(row.classId)}-${str(row.pretestId)}-${str(row.posttestId)}`}
          loading={loading}
          emptyMessage="Belum ada pasangan asesmen pretest dan posttest dengan hasil."
        />
      </Card>

      <Modal
        open={Boolean(classDrill)}
        title={classDrill ? `Siswa kelas ${classDrill.className}` : 'Detail kelas'}
        description="Pilih siswa untuk melihat analitik per individu."
        onClose={() => setClassDrill(null)}
        size="lg"
      >
        <DataTable<{ id: string; name: string; nisn: string; classId: string | null }>
          columns={[
            { key: 'name', label: 'Nama', render: (row) => <span className="font-medium">{row.name}</span> },
            { key: 'nisn', label: 'NISN' },
          ]}
          rows={filteredStudents as Array<{ id: string; name: string; nisn: string; classId: string | null }>}
          rowKey={(row) => row.id}
          emptyMessage="Belum ada siswa dengan hasil pada kelas ini."
          actions={(row) => <Button variant="ghost" size="sm" onClick={() => void openStudent(row.id)}>Detail</Button>}
        />
      </Modal>

      <Modal
        open={Boolean(detail)}
        title={detail ? `Analitik ${detail.student.name}` : 'Analitik siswa'}
        description={detail ? `NISN ${detail.student.nisn}` : undefined}
        onClose={() => setDetail(null)}
        size="lg"
      >
        {detail ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Asesmen', value: detail.summary.assessments },
                { label: 'Rata-rata', value: `${detail.summary.averageScore}%` },
                { label: 'Tertinggi', value: `${detail.summary.highestScore}%` },
                { label: 'Terendah', value: `${detail.summary.lowestScore}%` },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                  <p className="text-[11px] uppercase text-slate-500">{item.label}</p>
                  <p className="text-lg font-bold text-slate-900 dark:text-white">{item.value}</p>
                </div>
              ))}
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={detail.trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="score" name="Nilai (%)" stroke="#059669" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div>
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                <GraduationCap className="h-4 w-4" /> Rekomendasi
              </p>
              {detail.recommendations.length ? (
                <ul className="space-y-2">
                  {detail.recommendations.map((item) => (
                    <li key={item.tpId} className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <Badge tone={item.action === 'remedial' ? 'danger' : 'info'}>{item.action}</Badge>{' '}
                      <strong>{item.code}</strong> — {item.note}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">Semua TP sudah berada di atas ambang batas.</p>
              )}
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">Riwayat nilai</p>
              <div className="space-y-1.5">
                {detail.results.map((row, index) => (
                  <div key={`${str(row.assessmentId)}-${index}`} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-slate-800">
                    <span>{str(row.assessmentName)} <span className="text-slate-400">· {str(row.subjectName)}</span></span>
                    <span className="font-semibold">{num(row.score)}% · {formatDateTime(str(row.computedAt))}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
