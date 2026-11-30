import { useEffect, useState } from 'react';
import { Clock3, DatabaseBackup, Download, Play, RotateCcw } from 'lucide-react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { Input, Label, Select } from '../components/ui/field';
import { DataTable } from '../components/ui/table';
import { useToast } from '../components/ui/toast';
import { apiClient, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/utils';

interface BackupRecord {
  id: string;
  filename: string;
  kind: string;
  sizeBytes: number;
  checksum: string;
  createdAt: string;
  restoredAt: string | null;
  note: string | null;
}

interface BackupSchedule {
  enabled: boolean;
  intervalHours: number;
  retentionDays: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

const intervalOptions = [1, 6, 12, 24, 48, 72, 168];
const retentionOptions = [0, 7, 14, 30, 60, 90, 180, 365];

export function BackupPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState<BackupRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState('');
  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [schedule, setSchedule] = useState<BackupSchedule | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [runningSchedule, setRunningSchedule] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void apiClient
      .get<{ items: BackupRecord[] }>('/system/backups?page=1&perPage=50')
      .then((data) => {
        if (active) setRows(data.items);
      })
      .catch((error: unknown) => toast(error instanceof ApiError ? error.message : 'Gagal memuat backup.', 'error'))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, toast]);

  useEffect(() => {
    let active = true;
    void apiClient
      .get<BackupSchedule>('/system/backup-schedule')
      .then((data) => {
        if (active) setSchedule(data);
      })
      .catch((error: unknown) => toast(error instanceof ApiError ? error.message : 'Gagal memuat jadwal backup.', 'error'));
    return () => {
      active = false;
    };
  }, [toast]);

  const saveSchedule = async () => {
    if (!schedule) return;
    setSavingSchedule(true);
    try {
      const saved = await apiClient.patch<BackupSchedule>('/system/backup-schedule', {
        enabled: schedule.enabled,
        intervalHours: Number(schedule.intervalHours),
        retentionDays: Number(schedule.retentionDays),
      });
      setSchedule(saved);
      toast(saved.enabled ? 'Jadwal backup otomatis disimpan.' : 'Backup otomatis dinonaktifkan.');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Gagal menyimpan jadwal backup.', 'error');
    } finally {
      setSavingSchedule(false);
    }
  };

  const runScheduleNow = async () => {
    setRunningSchedule(true);
    try {
      await apiClient.post('/system/backup-schedule/run');
      const [saved, list] = await Promise.all([
        apiClient.get<BackupSchedule>('/system/backup-schedule'),
        apiClient.get<{ items: BackupRecord[] }>('/system/backups?page=1&perPage=50'),
      ]);
      setSchedule(saved);
      setRows(list.items);
      toast('Backup terjadwal berhasil dijalankan sekarang.');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Gagal menjalankan backup.', 'error');
    } finally {
      setRunningSchedule(false);
    }
  };

  const create = async () => {
    setCreating(true);
    try {
      await apiClient.post('/system/backups', { note: note || undefined });
      setNote('');
      setRefreshKey((key) => key + 1);
      toast('Backup penuh berhasil dibuat.');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Gagal membuat backup.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const download = (record: BackupRecord) => {
    const token = document.cookie.match(/(?:^|;\s*)ais_csrf=([^;]+)/)?.[1];
    void fetch(`/api/system/backups/${record.id}/download`, {
      credentials: 'include',
      headers: token ? { 'X-CSRF-Token': decodeURIComponent(token) } : {},
    })
      .then((response) => {
        if (!response.ok) throw new Error('Gagal mengunduh backup.');
        return response.blob();
      })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = record.filename;
        link.click();
        URL.revokeObjectURL(url);
      })
      .catch((error: unknown) => toast(error instanceof Error ? error.message : 'Gagal mengunduh.', 'error'));
  };

  const restore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      await apiClient.post(`/system/backups/${restoreTarget.id}/restore`);
      setRestoreTarget(null);
      setRefreshKey((key) => key + 1);
      toast('Backup berhasil dipulihkan. Muat ulang halaman untuk melihat data terbaru.');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Gagal memulihkan backup.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Backup &amp; Pemulihan</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Cadangkan seluruh data penting dan pulihkan ketika diperlukan.
        </p>
      </div>

      {can('system:backup') ? (
        <Card>
          <CardHeader title="Buat backup baru" description="Backup disimpan di folder data server ( apps/api/.data/backups )." />
          <CardBody className="flex flex-wrap items-end gap-3">
            <div className="min-w-64 flex-1">
              <label htmlFor="backup-note" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Catatan (opsional)
              </label>
              <Input id="backup-note" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Misal: sebelum ujian akhir semester" />
            </div>
            <Button onClick={() => void create()} loading={creating}>
              <DatabaseBackup className="h-4 w-4" /> Buat backup
            </Button>
          </CardBody>
        </Card>
      ) : null}

      {can('system:backup') && schedule ? (
        <Card>
          <CardHeader
            title="Backup otomatis"
            description="Jadwal disimpan di berkas backup-schedule.json pada folder data server."
          />
          <CardBody className="space-y-4">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                checked={schedule.enabled}
                onChange={(event) => setSchedule({ ...schedule, enabled: event.target.checked })}
              />
              Aktifkan backup otomatis
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <Label htmlFor="backup-interval">Interval</Label>
                <Select
                  id="backup-interval"
                  value={String(schedule.intervalHours)}
                  onChange={(event) => setSchedule({ ...schedule, intervalHours: Number(event.target.value) })}
                >
                  {intervalOptions.map((hours) => (
                    <option key={hours} value={hours}>{hours === 1 ? '1 jam' : `${hours} jam`}</option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="backup-retention">Simpan selama</Label>
                <Select
                  id="backup-retention"
                  value={String(schedule.retentionDays)}
                  onChange={(event) => setSchedule({ ...schedule, retentionDays: Number(event.target.value) })}
                >
                  {retentionOptions.map((days) => (
                    <option key={days} value={days}>{days === 0 ? 'Selamanya' : `${days} hari`}</option>
                  ))}
                </Select>
              </div>
              <div className="flex items-end">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  <p><Clock3 className="mr-1 inline h-3 w-3" /> Berikutnya: {schedule.nextRunAt ? formatDateTime(schedule.nextRunAt) : 'Belum dijadwalkan'}</p>
                  <p>Terakhir: {schedule.lastRunAt ? formatDateTime(schedule.lastRunAt) : 'Belum pernah'}</p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void saveSchedule()} loading={savingSchedule}>Simpan jadwal</Button>
              <Button variant="outline" onClick={() => void runScheduleNow()} loading={runningSchedule}>
                <Play className="h-4 w-4" /> Jalankan sekarang
              </Button>
            </div>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Riwayat backup" description={`${rows.length} berkas cadangan tersedia`} />
        <div className="border-t border-slate-100 dark:border-slate-800">
          <DataTable<BackupRecord>
            columns={[
              { key: 'filename', label: 'Berkas' },
              { key: 'createdAt', label: 'Dibuat', render: (row) => formatDateTime(row.createdAt) },
              { key: 'sizeBytes', label: 'Ukuran', render: (row) => `${(row.sizeBytes / 1024).toFixed(1)} KB` },
              {
                key: 'restoredAt',
                label: 'Status',
                render: (row) =>
                  row.restoredAt ? (
                    <Badge tone="success">Dipulihkan {formatDateTime(row.restoredAt)}</Badge>
                  ) : (
                    <Badge tone="neutral">Tersimpan</Badge>
                  ),
              },
              { key: 'note', label: 'Catatan', render: (row) => row.note ?? '—' },
            ]}
            rows={rows}
            rowKey={(row) => row.id}
            loading={loading}
            emptyMessage="Belum ada backup. Buat backup pertama Anda."
            actions={(row) => (
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon" onClick={() => download(row)} title="Unduh">
                  <Download className="h-4 w-4" />
                </Button>
                {can('system:restore') ? (
                  <Button variant="ghost" size="icon" onClick={() => setRestoreTarget(row)} title="Pulihkan">
                    <RotateCcw className="h-4 w-4 text-amber-600" />
                  </Button>
                ) : null}
              </div>
            )}
          />
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        title="Pulihkan backup"
        message={`Seluruh data saat ini akan diganti dengan isi berkas ${restoreTarget?.filename ?? ''}. Tindakan ini tidak dapat dibatalkan dan akan dicatat dalam audit log.`}
        confirmLabel="Pulihkan sekarang"
        loading={restoring}
        onCancel={() => setRestoreTarget(null)}
        onConfirm={() => void restore()}
      />
    </div>
  );
}
