import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { GraduationCap, LockKeyhole, User } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input, Label } from '../components/ui/field';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { Moon, Sun } from 'lucide-react';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await login(username, password);
      navigate(user.mustChangePassword ? '/ganti-password' : '/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login gagal. Periksa koneksi Anda.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-50 via-slate-50 to-sky-50 p-4 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <button
        type="button"
        onClick={toggle}
        aria-label="Ganti tema"
        className="fixed right-4 top-4 rounded-lg border border-slate-200 bg-white p-2 text-slate-600 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
      >
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/25">
            <GraduationCap className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Assessment Intelligence System
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Asesmen pembelajaran yang akurat, autentik, dan bermakna.
          </p>
        </div>

        <form
          onSubmit={(event) => void submit(event)}
          className="rounded-2xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/50 dark:border-slate-800 dark:bg-slate-900 dark:shadow-none"
        >
          <h2 className="mb-6 text-lg font-semibold text-slate-900 dark:text-white">Masuk ke akun Anda</h2>

          {error ? (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-300">
              {error}
            </div>
          ) : null}

          <div className="space-y-4">
            <div>
              <Label htmlFor="username" required>
                Username
              </Label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <Input
                  id="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="username"
                  autoComplete="username"
                  required
                  className="pl-9"
                />
              </div>
            </div>
            <div>
              <Label htmlFor="password" required>
                Password
              </Label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                  className="pl-9"
                />
              </div>
            </div>
          </div>

          <Button type="submit" className="mt-6 w-full" loading={loading}>
            Masuk
          </Button>
          <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-400">
            Aktivitas login akan dicatat dalam audit log. Hubungi admin sekolah jika lupa password.
          </p>
        </form>
      </div>
    </div>
  );
}
