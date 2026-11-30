import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Input, Label } from '../components/ui/field';
import { useToast } from '../components/ui/toast';
import { apiClient, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

export function ChangePasswordPage() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi password tidak sama.');
      return;
    }
    setLoading(true);
    try {
      await apiClient.post('/auth/change-password', { oldPassword, newPassword });
      await refresh();
      toast('Password berhasil diperbarui.');
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengubah password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <CardHeader title="Ganti password" description="Password baru minimal 10 karakter." />
        <CardBody>
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            {error ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-300">
                {error}
              </div>
            ) : null}
            <div>
              <Label htmlFor="old" required>Password saat ini</Label>
              <Input id="old" type="password" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="new" required>Password baru</Label>
              <Input id="new" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={10} required />
            </div>
            <div>
              <Label htmlFor="confirm" required>Ulangi password baru</Label>
              <Input id="confirm" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={10} required />
            </div>
            <Button type="submit" loading={loading} className="w-full">
              <KeyRound className="h-4 w-4" /> Simpan password
            </Button>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}
