import { Suspense, useEffect, useState, type ReactNode } from 'react';
import {
  BrowserRouter,
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarRange,
  ChevronDown,
  ClipboardCheck,
  DatabaseBackup,
  FileText,
  Gauge,
  GraduationCap,
  LayoutDashboard,
  LibraryBig,
  LogOut,
  Menu,
  Moon,
  School,
  ScrollText,
  ShieldCheck,
  Sun,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button } from './components/ui/button';
import { Loader2 } from 'lucide-react';
import { apiClient, getSchoolContext, setSchoolContext } from './lib/api';
import { AuthProvider, useAuth } from './lib/auth';
import { ThemeProvider, useTheme } from './lib/theme';
import { ToastProvider } from './components/ui/toast';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import {
  AcademicYearsPage,
  ClassesPage,
  DepartmentsPage,
  SchoolsPage,
  SemestersPage,
  StudentsPage,
  SubjectsPage,
  TeachersPage,
} from './pages/MasterPages';
import { CurriculumPage } from './pages/CurriculumPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { BackupPage } from './pages/BackupPage';
import { QuestionsPage } from './pages/QuestionsPage';
import { AssessmentsPage } from './pages/AssessmentsPage';
import { ExamPage } from './pages/ExamPage';
import { MonitorPage } from './pages/MonitorPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { PsychometricsPage } from './pages/PsychometricsPage';
import { ReportsPage } from './pages/ReportsPage';
import { cn } from './lib/utils';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  permission: string | null;
  studentOnly?: boolean;
  teacherOnly?: boolean;
}

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Ringkasan',
    items: [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, permission: null }],
  },
  {
    label: 'Data Pokok',
    items: [
      { to: '/master/schools', label: 'Sekolah', icon: School, permission: 'school:read' },
      { to: '/master/students', label: 'Siswa', icon: Users, permission: 'user:read' },
      { to: '/master/teachers', label: 'Guru', icon: GraduationCap, permission: 'user:read' },
      { to: '/master/classes', label: 'Kelas', icon: LibraryBig, permission: 'master:read' },
      { to: '/master/subjects', label: 'Mata Pelajaran', icon: BookOpen, permission: 'master:read' },
      { to: '/master/academic-years', label: 'Tahun Pelajaran', icon: CalendarRange, permission: 'master:read' },
      { to: '/master/semesters', label: 'Semester', icon: ClipboardCheck, permission: 'master:read' },
      { to: '/master/departments', label: 'Jurusan', icon: ShieldCheck, permission: 'master:read' },
    ],
  },
  {
    label: 'Pembelajaran',
    items: [
      { to: '/curriculum', label: 'CP, TP & Indikator', icon: BookOpen, permission: 'curriculum:read' },
      { to: '/questions', label: 'Bank Soal', icon: ClipboardCheck, permission: 'question:read' },
      { to: '/assessments', label: 'Asesmen', icon: ClipboardCheck, permission: 'assessment:read' },
      { to: '/monitor', label: 'Pengawasan Ujian', icon: Activity, permission: 'exam:monitor' },
      { to: '/analytics', label: 'Analitik', icon: BarChart3, permission: 'analytics:read' },
      { to: '/psychometrics', label: 'Psikometrik', icon: Gauge, permission: 'analytics:read', teacherOnly: true },
      { to: '/reports', label: 'Laporan & Ekspor', icon: FileText, permission: 'report:export', teacherOnly: true },
      { to: '/exam', label: 'Ujian Saya', icon: ScrollText, permission: 'exam:take', studentOnly: true },
    ],
  },
  {
    label: 'Sistem',
    items: [
      { to: '/audit', label: 'Audit Log', icon: ScrollText, permission: 'audit:read' },
      { to: '/system/backups', label: 'Backup & Pulihkan', icon: DatabaseBackup, permission: 'system:backup' },
    ],
  },
];

function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const { user, can, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <>
      {mobileOpen ? (
        <button type="button" aria-label="Tutup menu" className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden" onClick={onClose} />
      ) : null}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-200 bg-white transition-transform duration-200 dark:border-slate-800 dark:bg-slate-900 lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white">AIS</p>
            <p className="truncate text-[10px] uppercase tracking-widest text-slate-400">Assessment Intelligence</p>
          </div>
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={onClose} aria-label="Tutup menu">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5">
          {navGroups.map((group) => {
            const items = group.items.filter(
              (item) =>
                (!item.permission || can(item.permission)) &&
                !(item.studentOnly && user?.isSuperAdmin) &&
                !(item.teacherOnly && user?.roles.every((role) => role === 'student')),
            );
            if (!items.length) return null;
            return (
              <div key={group.label}>
                <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">{group.label}</p>
                <div className="space-y-0.5">
                  {items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={onClose}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                          isActive
                            ? 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                        )
                      }
                    >
                      <item.icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-slate-200 p-3 dark:border-slate-800">
          <div className="mb-2 flex items-center gap-3 rounded-lg px-2 py-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {user?.fullName.slice(0, 2).toUpperCase() ?? 'AI'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{user?.fullName}</p>
              <p className="truncate text-[11px] text-slate-400">{user?.roles.join(', ') || 'pengguna'}</p>
            </div>
          </div>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              className="flex-1 justify-start text-xs"
              onClick={() => {
                void logout().finally(() => navigate('/login', { replace: true }));
              }}
            >
              <LogOut className="h-4 w-4" /> Keluar
            </Button>
            <Link
              to="/ganti-password"
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-lg px-3 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Password
            </Link>
          </div>
        </div>
      </aside>
    </>
  );
}

interface SchoolOption {
  id: string;
  name: string;
}

function Header({ onMenu }: { onMenu: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [schoolId, setSchoolId] = useState(getSchoolContext());
  const location = useLocation();

  const title =
    navGroups.flatMap((group) => group.items).find((item) => item.to === location.pathname)?.label ?? 'AIS';

  useEffect(() => setOpen(false), [location.pathname]);

  useEffect(() => {
    if (!user?.isSuperAdmin) return;
    let active = true;
    void apiClient
      .get<{ items: SchoolOption[] }>('/schools?page=1&perPage=200')
      .then((data) => {
        if (!active) return;
        setSchools(data.items);
        const current = getSchoolContext();
        const valid = data.items.some((school) => school.id === current);
        if (!valid && data.items.length === 1) {
          setSchoolContext(data.items[0]!.id);
          setSchoolId(data.items[0]!.id);
        } else if (!valid) {
          setSchoolContext('');
          setSchoolId('');
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.isSuperAdmin, location.pathname]);

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 sm:px-6">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Buka menu">
        <Menu className="h-5 w-5" />
      </Button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</p>
        {user?.isSuperAdmin ? (
          <select
            aria-label="Pilih sekolah aktif"
            value={schoolId}
            onChange={(event) => {
              setSchoolContext(event.target.value);
              setSchoolId(event.target.value);
              window.location.reload();
            }}
            className="hidden max-w-[280px] cursor-pointer rounded-md border border-slate-200 bg-transparent px-2 py-0.5 text-[11px] text-slate-500 outline-none focus:border-brand-500 sm:block dark:border-slate-700 dark:text-slate-400"
          >
            <option value="">Semua sekolah (pilih untuk mengelola data)</option>
            {schools.map((school) => (
              <option key={school.id} value={school.id}>
                {school.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="hidden text-[11px] text-slate-400 sm:block">Sekolah Anda</p>
        )}
      </div>
      <Button variant="ghost" size="icon" onClick={toggle} aria-label="Ganti tema">
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </Button>
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <span className="hidden sm:inline">{user?.fullName ?? 'Pengguna'}</span>
          <ChevronDown className="h-4 w-4" />
        </button>
        {open ? (
          <div className="absolute right-0 top-full z-30 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{user?.email}</p>
              <p className="text-[11px] text-slate-400">@{user?.username}</p>
            </div>
            <Link
              to="/ganti-password"
              className="block rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Ganti password
            </Link>
            <button
              type="button"
              onClick={() => {
                void logout().finally(() => navigate('/login', { replace: true }));
              }}
              className="block w-full rounded-lg px-3 py-2 text-left text-sm text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950"
            >
              Keluar
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}

function ProtectedLayout({ children }: { children?: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (user.mustChangePassword && location.pathname !== '/ganti-password') {
    return <Navigate to="/ganti-password" replace />;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="lg:pl-72">
        <Header onMenu={() => setMobileOpen(true)} />
        <main className="mx-auto max-w-[1500px] p-4 sm:p-6">{children ?? <Outlet />}</main>
      </div>
    </div>
  );
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
      </div>
    );
  }
  if (user) return <Navigate to={user.mustChangePassword ? '/ganti-password' : '/dashboard'} replace />;
  return <>{children}</>;
}

function NotFoundPage() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
      <p className="text-4xl font-bold text-slate-300 dark:text-slate-700">404</p>
      <p className="mt-2 text-sm text-slate-500">Halaman tidak ditemukan.</p>
      <Link to="/dashboard" className="mt-4 inline-block text-sm font-medium text-brand-600 hover:underline">
        Kembali ke dashboard
      </Link>
    </div>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
      <Route element={<ProtectedLayout />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/ganti-password" element={<ChangePasswordPage />} />
        <Route path="/master/schools" element={<SchoolsPage />} />
        <Route path="/master/academic-years" element={<AcademicYearsPage />} />
        <Route path="/master/semesters" element={<SemestersPage />} />
        <Route path="/master/departments" element={<DepartmentsPage />} />
        <Route path="/master/subjects" element={<SubjectsPage />} />
        <Route path="/master/classes" element={<ClassesPage />} />
        <Route path="/master/students" element={<StudentsPage />} />
        <Route path="/master/teachers" element={<TeachersPage />} />
        <Route path="/curriculum" element={<CurriculumPage />} />
        <Route path="/questions" element={<QuestionsPage />} />
        <Route path="/assessments" element={<AssessmentsPage />} />
        <Route path="/monitor" element={<MonitorPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/psychometrics" element={<PsychometricsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/exam" element={<ExamPage />} />
        <Route path="/audit" element={<AuditLogsPage />} />
        <Route path="/system/backups" element={<BackupPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default function App() {
  useEffect(() => {
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);

  return (
    <BrowserRouter>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-brand-600" /></div>}>
              <AppRoutes />
            </Suspense>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
