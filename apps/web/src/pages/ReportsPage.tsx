import { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Label, Select } from '../components/ui/field';
import { useToast } from '../components/ui/toast';
import { apiClient, getCsrfToken, getSchoolContext } from '../lib/api';
import { formatDateTime, formatNumber } from '../lib/utils';

type Format = 'pdf' | 'xlsx' | 'csv' | 'docx';
type Option = { id: string; name: string };

interface Filters {
  assessmentId: string;
  classId: string;
  subjectId: string;
  academicYearId: string;
  semesterId: string;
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
}

const emptyFilters: Filters = {
  assessmentId: '',
  classId: '',
  subjectId: '',
  academicYearId: '',
  semesterId: '',
};

const formats: Array<{ value: Format; label: string; description: string; icon: typeof FileText }> = [
  { value: 'pdf', label: 'PDF', description: 'Laporan cetak ringkas dengan tabel dan ringkasan.', icon: FileText },
  { value: 'xlsx', label: 'Excel', description: 'Beberapa worksheet untuk analisis lanjutan.', icon: FileSpreadsheet },
  { value: 'csv', label: 'CSV', description: 'Data hasil ujian untuk impor cepat.', icon: Download },
  { value: 'docx', label: 'Word', description: 'Dokumen naratif siap diedit.', icon: FileText },
];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Permintaan gagal.';
}

export function ReportsPage() {
  const { toast } = useToast();
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [assessments, setAssessments] = useState<Option[]>([]);
  const [classes, setClasses] = useState<Option[]>([]);
  const [subjects, setSubjects] = useState<Option[]>([]);
  const [years, setYears] = useState<Option[]>([]);
  const [semesters, setSemesters] = useState<Option[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState<Format | null>(null);

  const query = useCallback(() => {
    const params = new URLSearchParams();
    const schoolId = getSchoolContext();
    if (schoolId) params.set('schoolId', schoolId);
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    return params.toString();
  }, [filters]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiClient.get<Option[]>('/psychometrics/assessments'),
      apiClient.get<{ classes: Option[]; subjects: Option[]; academicYears: Option[]; semesters: Option[] }>('/analytics/options'),
    ])
      .then(([assessmentRows, options]) => {
        if (!active) return;
        setAssessments(assessmentRows);
        setClasses(options.classes);
        setSubjects(options.subjects);
        setYears(options.academicYears);
        setSemesters(options.semesters);
      })
      .catch((error: unknown) => toast(messageOf(error), 'error'));
    return () => {
      active = false;
    };
  }, [toast]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void apiClient
      .get<Overview>(`/analytics/overview?${query()}`)
      .then((data) => {
        if (active) setOverview(data);
      })
      .catch((error: unknown) => toast(messageOf(error), 'error'))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, toast]);

  const setFilter = (key: keyof Filters, value: string) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  async function download(format: Format) {
    setDownloading(format);
    try {
      const params = new URLSearchParams(query());
      params.set('format', format);
      const url = new URL(`/api/reports/export?${params.toString()}`, window.location.origin);
      const csrf = getCsrfToken();
      const response = await fetch(url, {
        credentials: 'include',
        headers: csrf ? { 'X-CSRF-Token': csrf } : {},
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? `Gagal membuat laporan (${response.status}).`);
      }
      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') ?? '';
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? `laporan-ais.${format}`;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      toast(`Laporan ${format.toUpperCase()} berhasil diunduh.`, 'success');
    } catch (error) {
      toast(messageOf(error), 'error');
    } finally {
      setDownloading(null);
    }
  }

  const stats = overview
    ? [
        { label: 'Asesmen', value: formatNumber(overview.summary.assessments) },
        { label: 'Peserta', value: formatNumber(overview.summary.participants) },
        { label: 'Selesai', value: formatNumber(overview.summary.completed) },
        { label: 'Rata-rata', value: `${formatNumber(overview.summary.averageScore)}%` },
        { label: 'Kelulusan', value: `${formatNumber(overview.summary.passRate)}%` },
      ]
    : [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Laporan &amp; Ekspor</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Hasilkan laporan resmi dari data tersimpan di server, bukan dari tampilan browser.
        </p>
      </div>

      <Card>
        <CardHeader title="Filter laporan" description="Semua format memakai filter dan cakupan sekolah yang sama." />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <Label htmlFor="report-assessment">Asesmen</Label>
            <Select id="report-assessment" value={filters.assessmentId} onChange={(event) => setFilter('assessmentId', event.target.value)}>
              <option value="">Semua asesmen</option>
              {assessments.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="report-class">Kelas</Label>
            <Select id="report-class" value={filters.classId} onChange={(event) => setFilter('classId', event.target.value)}>
              <option value="">Semua kelas</option>
              {classes.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="report-subject">Mata pelajaran</Label>
            <Select id="report-subject" value={filters.subjectId} onChange={(event) => setFilter('subjectId', event.target.value)}>
              <option value="">Semua mapel</option>
              {subjects.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="report-year">Tahun pelajaran</Label>
            <Select id="report-year" value={filters.academicYearId} onChange={(event) => setFilter('academicYearId', event.target.value)}>
              <option value="">Semua tahun</option>
              {years.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="report-semester">Semester</Label>
            <Select id="report-semester" value={filters.semesterId} onChange={(event) => setFilter('semesterId', event.target.value)}>
              <option value="">Semua semester</option>
              {semesters.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </Select>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Pratinjau cakupan data"
          description={loading ? 'Memuat pratinjau...' : `Diperbarui ${formatDateTime(new Date().toISOString())}`}
        />
        <CardBody>
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Memuat...</div>
          ) : stats.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {stats.map((stat) => (
                <div key={stat.label} className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-slate-900 dark:text-white">{stat.value}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500">Tidak ada data pada filter yang dipilih.</p>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {formats.map((format) => (
          <Card key={format.value}>
            <CardBody className="flex h-full flex-col gap-3 p-5">
              <div className="flex items-center justify-between">
                <format.icon className="h-6 w-6 text-brand-600" />
                <Badge tone="brand">{format.label}</Badge>
              </div>
              <div className="flex-1">
                <p className="font-semibold text-slate-900 dark:text-white">Unduh {format.label}</p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{format.description}</p>
              </div>
              <Button onClick={() => void download(format.value)} loading={downloading === format.value}>
                <Download className="h-4 w-4" /> Unduh {format.label}
              </Button>
            </CardBody>
          </Card>
        ))}
      </div>

      <Card>
        <CardBody className="flex items-start gap-3 p-4 text-sm text-slate-600 dark:text-slate-300">
          <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
          <p>
            Setiap ekspor dicatat di audit log dengan format, sekolah, asesmen, dan jumlah baris. Analisis butir,
            reliabilitas, capaian TP, pretest/posttest, dan rekomendasi tindak lanjut disertakan sesuai cakupan data.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
