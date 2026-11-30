import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BookOpen,
  Gauge,
  GraduationCap,
  Layers3,
  School,
  ShieldCheck,
  Target,
  Users,
  ClipboardList,
  FileText,
  ArrowUpRight,
} from 'lucide-react';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { apiClient } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime, formatNumber } from '../lib/utils';

interface Summary {
  schoolId: string | null;
  counts: {
    schools: number;
    students: number;
    teachers: number;
    classes: number;
    subjects: number;
    learningObjectives: number;
    questions: number;
    assessments: number;
    activeUsers: number;
  };
  recentAudit: Array<{
    id: string;
    action: string;
    entity: string;
    actorUsername: string | null;
    createdAt: string;
  }>;
  role: string[];
}

const quickLinks = [
  { to: '/master/students', label: 'Data Siswa', icon: Users, permission: 'user:read' },
  { to: '/master/teachers', label: 'Data Guru', icon: GraduationCap, permission: 'user:read' },
  { to: '/master/classes', label: 'Kelas', icon: Layers3, permission: 'master:read' },
  { to: '/curriculum', label: 'CP & TP', icon: Target, permission: 'curriculum:read' },
  { to: '/master/subjects', label: 'Mata Pelajaran', icon: BookOpen, permission: 'master:read' },
  { to: '/monitor', label: 'Pengawasan Ujian', icon: Activity, permission: 'exam:monitor' },
  { to: '/analytics', label: 'Analitik', icon: BarChart3, permission: 'analytics:read' },
  { to: '/psychometrics', label: 'Psikometrik', icon: Gauge, permission: 'analytics:read' },
  { to: '/reports', label: 'Laporan & Ekspor', icon: FileText, permission: 'report:export' },
  { to: '/audit', label: 'Audit Log', icon: ShieldCheck, permission: 'audit:read' },
];

export function DashboardPage() {
  const { user, can } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void apiClient
      .get<Summary>('/dashboard/summary')
      .then(setSummary)
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan.'));
  }, []);

  const stats = [
    { label: 'Sekolah', value: summary?.counts.schools ?? 0, icon: School, tone: 'text-brand-600 bg-brand-50 dark:bg-brand-950' },
    { label: 'Siswa', value: summary?.counts.students ?? 0, icon: Users, tone: 'text-sky-600 bg-sky-50 dark:bg-sky-950' },
    { label: 'Guru', value: summary?.counts.teachers ?? 0, icon: GraduationCap, tone: 'text-violet-600 bg-violet-50 dark:bg-violet-950' },
    { label: 'Kelas', value: summary?.counts.classes ?? 0, icon: Layers3, tone: 'text-amber-600 bg-amber-50 dark:bg-amber-950' },
    { label: 'Mata Pelajaran', value: summary?.counts.subjects ?? 0, icon: BookOpen, tone: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950' },
    { label: 'Tujuan Pembelajaran', value: summary?.counts.learningObjectives ?? 0, icon: Target, tone: 'text-rose-600 bg-rose-50 dark:bg-rose-950' },
    { label: 'Bank Soal', value: summary?.counts.questions ?? 0, icon: ClipboardList, tone: 'text-teal-600 bg-teal-50 dark:bg-teal-950' },
    { label: 'Asesmen', value: summary?.counts.assessments ?? 0, icon: ShieldCheck, tone: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Selamat datang, {user?.fullName ?? 'Pengguna'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Ringkasan sistem asesmen pembelajaran Anda.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {user?.roles.map((role) => (
            <Badge key={role} tone="brand">
              {role.replaceAll('_', ' ')}
            </Badge>
          ))}
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardBody className="flex items-center gap-4 p-4">
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${stat.tone}`}>
                <stat.icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatNumber(stat.value)}
                </p>
              </div>
            </CardBody>
          </Card>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Akses cepat" description="Navigasi langsung ke data yang sering digunakan" />
          <CardBody>
            <div className="grid gap-3 sm:grid-cols-2">
              {quickLinks
                .filter((link) => can(link.permission))
                .map((link) => (
                  <Link
                    key={link.to}
                    to={link.to}
                    className="group flex items-center justify-between rounded-xl border border-slate-200 p-3.5 transition hover:border-brand-300 hover:bg-brand-50/50 dark:border-slate-800 dark:hover:bg-slate-800"
                  >
                    <span className="flex items-center gap-3">
                      <link.icon className="h-5 w-5 text-brand-600" />
                      <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{link.label}</span>
                    </span>
                    <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-brand-600" />
                  </Link>
                ))}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Aktivitas terbaru" description="Tindakan penting yang tercatat" />
          <CardBody className="space-y-3">
            {summary?.recentAudit.length ? (
              summary.recentAudit.map((item) => (
                <div key={item.id} className="border-b border-slate-100 pb-2 last:border-0 dark:border-slate-800">
                  <p className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">{item.action}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {item.actorUsername ?? 'sistem'} · {formatDateTime(item.createdAt)}
                  </p>
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">Belum ada aktivitas tercatat.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
